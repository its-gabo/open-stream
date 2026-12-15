import type { z } from "zod"
import type { Logger } from "../../common/logging/logger"
import type { ActivityLogService } from "../../activity/services/activity-log.service"
import type { AppConfig } from "../../config/app.config"
import type { Database } from "../../db/database.types"
import type { LibraryStorageService } from "../../libraries/services/library-storage.service"
import type { VideoPlaybackService } from "../../libraries/services/video-playback.service"
import type { VideoScope } from "../../libraries/types/libraries.types"
import type { MediaToolkit } from "../../media/types/media.types"
import type { OutboxService } from "../../outbox/services/outbox.service"
import type { StorageSecretCipherService } from "../../storage/services/storage-secret-cipher.service"
import type { ObjectStorage } from "../../storage/types/storage.types"
import type { WebhookEventsService } from "../../webhooks/services/webhook-events.service"
import type {
  TranscriptionProviderKind,
  VideoTranscriptionFailureReason,
} from "@workspace/shared"
import type { TranscriptionProviderRecord } from "../../db/schema"
import type { OrganizationEnv } from "../../organizations/types/organizations.types"
import type {
  elevenLabsTranscriptSchema,
  whisperTranscriptSchema,
} from "../schemas/transcription-answers.schemas"

export type CaptionsModuleDependencies = {
  db: Database
  config: AppConfig
  logger: Logger
  outboxService: OutboxService
  activityLogService: ActivityLogService
  webhookEventsService: WebhookEventsService
  videoPlaybackService: VideoPlaybackService
  libraryStorageService: LibraryStorageService
  storageSecretCipherService: StorageSecretCipherService
  objectStorage: ObjectStorage
  mediaToolkit: MediaToolkit
  /** Replaces the HTTP client of providers, e.g. in tests. */
  transcriptionClient?: TranscriptionClient
}

/** Identifies a caption track only together with the video, library and organization it must belong to. */
export type VideoCaptionScope = VideoScope & { captionId: string }

export type CaptionCue = {
  startSeconds: number
  endSeconds: number
  /** Sanitized WebVTT cue text; lines are separated by `\n`. */
  text: string
}

export type TimeRange = {
  startSeconds: number
  endSeconds: number
}

/** Something said and when, its text not yet escaped. */
export type TimedText = TimeRange & { text: string }

/** A word with the punctuation written on it. */
export type TranscriptWord = TimedText & {
  /** Whether a space comes before it; languages such as Japanese write none. */
  startsWithSpace: boolean
}

/** A segment with what Whisper says about how sure it is; null where a server does not tell. */
export type WhisperSegment = TimedText & {
  noSpeechProbability: number | null
  averageLogProbability: number | null
  compressionRatio: number | null
}

/** A word of a segment; its time is null while it is not found among the words heard. */
export type AlignedWord = {
  text: string
  startsWithSpace: boolean
  time: TimeRange | null
}

/** A cue before its times are fitted to reading. */
export type DraftCue = TimeRange & { lines: string[] }

/** Words said without a long pause, and when speech goes on after them. */
export type SpokenPassage = {
  words: TranscriptWord[]
  nextStartSeconds: number
}

/** The cheapest way to divide words into cues, by the last of them: where it starts and its lines. */
export type CueDivision = {
  cost: number
  from: number
  lines: string[]
}

/** The letters heard, joined, and when each one was said. */
export type HeardLetters = {
  letters: string
  times: TimeRange[]
}

export type WhisperTranscript = z.infer<typeof whisperTranscriptSchema>
export type ElevenLabsTranscript = z.infer<typeof elevenLabsTranscriptSchema>

/** How much text a cue may show. */
export type CaptionLayout = {
  maxLineLength: number
  maxCharactersPerSecond: number
}

export type Transcript = {
  /** As the provider reported it, e.g. `english` or `en`; null when it did not say. */
  language: string | null
  words: TranscriptWord[]
}

/** Where a provider is reached and how, with its API key in the clear. */
export type TranscriptionEndpoint = {
  kind: TranscriptionProviderKind
  baseUrl: string
  model: string
  apiKey: string | null
}

/** What the providers' HTTP client needs of the config. */
export type TranscriptionHttpConfig = Pick<
  AppConfig,
  "TRANSCRIPTION_ALLOW_PRIVATE_ENDPOINTS" | "TRANSCRIPTION_REQUEST_TIMEOUT_MS"
>

export type TranscriptionAudioFile = {
  path: string
  fileName: string
}

export type TranscriptionFormField = [name: string, value: string]

export type TranscriptionAnswer = {
  status: number
  text: string
}

export type TranscriptionConnectionTest = {
  /** The provider answered at all. */
  isReachable: boolean
  /** The provider took the API key; false when it refused it. */
  isAuthorized: boolean
}

/** Speaks a provider's HTTP API. */
export type TranscriptionClient = {
  /** Throws `TranscriptionProviderError` when the provider fails or refuses. */
  transcribeAudio(
    endpoint: TranscriptionEndpoint,
    audio: TranscriptionAudioFile,
    options: { language: string | null }
  ): Promise<Transcript>
  testConnection(
    endpoint: TranscriptionEndpoint
  ): Promise<TranscriptionConnectionTest>
}

export type TranscribeVideoPayload = {
  transcriptionId: string
}

export type VideoProcessedPayload = {
  videoId: string
}

/** What a provider's failure means for the transcription. */
export type TranscriptionFailure = {
  reason: VideoTranscriptionFailureReason
  /** Retrying cannot help, e.g. the key was refused. */
  isPermanent: boolean
}

/** A library's choice of provider and how its videos are transcribed. */
export type LibraryTranscriptionSettings = {
  providerId: string | null
  autoTranscribe: boolean
  language: string | null
}

export type TranscriptionProviderSummary = TranscriptionProviderRecord & {
  libraryCount: number
  /** Seconds of audio counted toward its limit this calendar month (UTC). */
  usedAudioSecondsThisMonth: number
}

export type TranscriptionProviderEnv = OrganizationEnv & {
  Variables: { transcriptionProvider: TranscriptionProviderRecord }
}

/** The caption files a transaction wrote, and those of the tracks it replaced. */
export type CaptionFileChanges = {
  written: string[]
  replaced: string[]
}
