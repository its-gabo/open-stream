import type { ActivityActor } from "../../activity/types/activity.types"
import type { VideoCaptionsService } from "../../captions/services/video-captions.service"
import { DomainError } from "../../common/errors/domain-error"
import type { Logger } from "../../common/logging/logger"
import { toError } from "../../common/utils/error.utils"
import type { LibraryProfile } from "../../libraries/types/libraries.types"
import type { VideoChapterSuggestionRequestBody } from "../dto/chapter-generation.schemas"
import { ChapterGenerationProviderError } from "../errors/chapter-generation-provider.error"
import { CHAPTER_GENERATION_ERRORS } from "../errors/chapter-generation.errors"
import type { ChapterGenerationProvidersRepository } from "../repository/chapter-generation-providers.repository"
import type {
  ChapterGenerationClient,
  VideoChapterSuggestions,
} from "../types/chapter-generation.types"
import { toChapterGenerationError } from "../utils/chapter-generation-failure.utils"
import { buildChapterRequests } from "../utils/chapter-prompt.utils"
import { toSuggestedChapters } from "../utils/chapter-suggestion.utils"
import { sumTokensUsed } from "../utils/chapter-usage.utils"
import type { ChapterGenerationProvidersService } from "./chapter-generation-providers.service"

/**
 * Proposes chapters for a processed video from one of its caption tracks,
 * with the library's provider. Nothing is saved: the member reviews the
 * chapters and saves them like ones they typed.
 */
export class VideoChapterSuggestionsService {
  constructor(
    private readonly chapterGenerationProvidersRepository: ChapterGenerationProvidersRepository,
    private readonly chapterGenerationProvidersService: ChapterGenerationProvidersService,
    private readonly chapterGenerationClient: ChapterGenerationClient,
    private readonly videoCaptionsService: VideoCaptionsService,
    private readonly logger: Logger
  ) {}

  /**
   * A long transcript is asked about in sections, all at once. Tokens for
   * every request are reserved from the provider's monthly limit before it
   * is asked, and replaced by what they used once all have finished: the
   * provider's own count, or the reservation when it gives none. A failed
   * request counts only the tokens the provider says it used, and fails the
   * suggestion. `abortSignal`, e.g. the member's connection closing,
   * cancels the requests to the provider.
   */
  async suggestChapters(
    library: LibraryProfile,
    actor: ActivityActor,
    videoId: string,
    { captionId }: VideoChapterSuggestionRequestBody,
    abortSignal?: AbortSignal
  ): Promise<VideoChapterSuggestions> {
    const provider =
      await this.chapterGenerationProvidersRepository.findLibraryProvider(
        library.id
      )

    if (!provider)
      throw new DomainError(CHAPTER_GENERATION_ERRORS.NOT_CONFIGURED)

    const { cues, ...video } = await this.videoCaptionsService.readCaptionCues(
      library,
      {
        videoId,
        captionId,
      }
    )
    const requests = buildChapterRequests(video, cues ?? [])

    if (requests.length === 0) {
      throw new DomainError(CHAPTER_GENERATION_ERRORS.NO_SPEECH)
    }

    const endpoint = this.chapterGenerationProvidersService.toEndpoint(provider)

    if (
      !this.chapterGenerationProvidersService.isEndpointAllowed(
        endpoint.baseUrl
      )
    ) {
      throw new DomainError(
        CHAPTER_GENERATION_ERRORS.PROVIDER_ENDPOINT_NOT_ALLOWED
      )
    }

    const reservation =
      await this.chapterGenerationProvidersService.reserveTokens(provider, {
        videoId,
        requestedById: actor.userId,
        inputTokens: requests.reduce(
          (sum, { inputTokens }) => sum + inputTokens,
          0
        ),
        answerCount: requests.length,
      })
    const proposals = requests.map(({ prompt }) =>
      this.chapterGenerationClient.proposeChapters(endpoint, {
        prompt,
        maxOutputTokens: reservation.maxOutputTokens,
        abortSignal,
      })
    )
    const outcomes = await Promise.allSettled(proposals)

    await this.settleTokens(
      reservation.usageId,
      sumTokensUsed(outcomes, requests, reservation.maxOutputTokens)
    )

    const answers = await Promise.all(proposals).catch((error: unknown) => {
      throw this.toSuggestionError(error, { videoId, providerId: provider.id })
    })
    const chapters = toSuggestedChapters(
      requests.map(({ section }, index) => ({
        section,
        chapters: answers[index]!.chapters,
      })),
      video.durationSeconds
    )

    if (chapters.length === 0) {
      this.logger.warn("A provider proposed no chapter within the video", {
        videoId,
        providerId: provider.id,
      })

      throw new DomainError(CHAPTER_GENERATION_ERRORS.INVALID_ANSWER)
    }

    return { chapters }
  }

  /** Logs why the provider failed and returns what the member is told; other errors are returned as they are. */
  private toSuggestionError(
    error: unknown,
    context: { videoId: string; providerId: string }
  ) {
    if (!(error instanceof ChapterGenerationProviderError)) return error

    this.logger.warn("A provider could not write a video's chapters", {
      ...context,
      failure: error.failure,
      error: error.message,
    })

    return new DomainError(toChapterGenerationError(error.failure))
  }

  /**
   * Records what the requests used. A failure here is logged rather than
   * thrown, so the member still gets the provider's answer; the
   * reservation then stops counting once its requests would have timed out.
   */
  private async settleTokens(usageId: string, tokens: number) {
    try {
      await this.chapterGenerationProvidersService.settleTokens(usageId, tokens)
    } catch (error) {
      this.logger.error("Could not record the tokens a suggestion used", {
        usageId,
        tokens,
        error: toError(error),
      })
    }
  }
}
