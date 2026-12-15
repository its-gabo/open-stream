import type {
  ChapterGenerationProviderKind,
  VideoChapter,
} from "@workspace/shared"
import type { z } from "zod"
import type { ActivityLogService } from "../../activity/services/activity-log.service"
import type { VideoCaptionsService } from "../../captions/services/video-captions.service"
import type { Logger } from "../../common/logging/logger"
import type { ValueOf } from "../../common/types/common.types"
import type { AppConfig } from "../../config/app.config"
import type { Database } from "../../db/database.types"
import type { ChapterGenerationProviderRecord } from "../../db/schema"
import type { OrganizationEnv } from "../../organizations/types/organizations.types"
import type { StorageSecretCipherService } from "../../storage/services/storage-secret-cipher.service"
import type { CHAPTER_GENERATION_FAILURES } from "../constants/chapter-generation.constants"
import type { proposedChaptersSchema } from "../schemas/proposed-chapters.schema"

export type ChapterGenerationModuleDependencies = {
  db: Database
  config: AppConfig
  logger: Logger
  activityLogService: ActivityLogService
  storageSecretCipherService: StorageSecretCipherService
  videoCaptionsService: VideoCaptionsService
  /** Replaces the HTTP client of providers, e.g. in tests. */
  chapterGenerationClient?: ChapterGenerationClient
}

/** Where a provider is reached and how, with its API key in the clear. */
export type ChapterGenerationEndpoint = {
  kind: ChapterGenerationProviderKind
  baseUrl: string
  model: string
  apiKey: string | null
}

/** What a model is told about a video besides its transcript. */
export type ChapteredVideo = {
  title: string
  description: string | null
  durationSeconds: number
}

/** A sentence said in a video, as a line of the transcript a model reads. */
export type TranscriptSentence = {
  /** Its place in the whole transcript, from 1. */
  id: number
  startSeconds: number
  text: string
  /** The silence before it; null unless it is a long one. */
  pauseBeforeSeconds: number | null
}

/** The part of a transcript one request is about. */
export type TranscriptSection = {
  /** Its own sentences, and some of its neighbors' for context. */
  sentences: TranscriptSentence[]
  /** Its own sentences are those from this one to `lastSentenceId`. */
  firstSentenceId: number
  lastSentenceId: number
  /** Its place among the sections, from 1. */
  number: number
  sectionCount: number
}

export type ChapterRequest = {
  section: TranscriptSection
  prompt: string
  inputTokens: number
}

export type ChapterCountRange = { min: number; max: number }

/** A chapter as a model proposes it, not yet checked against the transcript. */
export type ProposedChapter = z.infer<
  typeof proposedChaptersSchema
>["chapters"][number]

/** What a model proposed for one section. */
export type SectionChapters = {
  section: TranscriptSection
  chapters: ProposedChapter[]
}

/** What a model answered, and the tokens it used as the provider counted them. */
export type ChapterProposal = {
  chapters: ProposedChapter[]
  /** Null when the provider did not say. */
  tokens: number | null
}

export type ChapterGenerationConnectionTest = {
  /** The provider answered at all. */
  isReachable: boolean
  /** The provider took the API key; false when it refused it. */
  isAuthorized: boolean
}

/** Speaks a provider's HTTP API; one implementation covers OpenAI and servers compatible with it. */
export type ChapterGenerationClient = {
  /** Throws `ChapterGenerationProviderError` when the provider fails, refuses, or answers with nothing usable. */
  proposeChapters(
    endpoint: ChapterGenerationEndpoint,
    request: {
      prompt: string
      /** The longest answer allowed, reasoning included. */
      maxOutputTokens: number
      /** Cancels the request, e.g. when the member's connection closes. */
      abortSignal?: AbortSignal
    }
  ): Promise<ChapterProposal>
  testConnection(
    endpoint: ChapterGenerationEndpoint
  ): Promise<ChapterGenerationConnectionTest>
}

/** The settings a provider's HTTP client needs. */
export type ChapterGenerationClientConfig = Pick<
  AppConfig,
  | "CHAPTER_GENERATION_REQUEST_TIMEOUT_MS"
  | "CHAPTER_GENERATION_ALLOW_PRIVATE_ENDPOINTS"
>

export type ChapterGenerationFailure = ValueOf<
  typeof CHAPTER_GENERATION_FAILURES
>

/** Which usage counts toward a monthly limit. */
export type TokenUsageWindow = {
  /** When the month began. */
  since: Date
  /** Reservations never settled count only when made after this, as their request may still be running. */
  unsettledSince: Date
}

/** A hold on a provider's monthly limit, and the longest each answer may be. */
export type TokenReservation = {
  usageId: string
  maxOutputTokens: number
}

/** A library's choice of provider. */
export type LibraryChapterGenerationSettings = {
  providerId: string | null
}

export type ChapterGenerationProviderSummary =
  ChapterGenerationProviderRecord & {
    libraryCount: number
    /** Tokens counted toward its limit this calendar month (UTC). */
    tokensUsedThisMonth: number
  }

export type ChapterGenerationProviderEnv = OrganizationEnv & {
  Variables: { chapterGenerationProvider: ChapterGenerationProviderRecord }
}

export type VideoChapterSuggestions = { chapters: VideoChapter[] }
