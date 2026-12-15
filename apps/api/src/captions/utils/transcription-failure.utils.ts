import { VIDEO_TRANSCRIPTION_FAILURE_REASONS } from "@workspace/shared"
import { DomainError } from "../../common/errors/domain-error"
import { LIBRARY_ERRORS } from "../../libraries/errors/libraries.errors"
import { VIDEO_CAPTION_ERRORS } from "../errors/captions.errors"
import { TranscriptionProviderError } from "../errors/transcription-provider.error"
import type { TranscriptionFailure } from "../types/captions.types"

/** What a failed attempt means: provider errors say it themselves; a video that cannot be transcribed any more is permanent. */
export function toTranscriptionFailure(error: unknown): TranscriptionFailure {
  if (error instanceof TranscriptionProviderError) {
    return { reason: error.failureReason, isPermanent: error.isPermanent }
  }

  if (error instanceof DomainError) {
    return {
      reason:
        error.definition === VIDEO_CAPTION_ERRORS.NO_AUDIO
          ? VIDEO_TRANSCRIPTION_FAILURE_REASONS.NO_AUDIO
          : VIDEO_TRANSCRIPTION_FAILURE_REASONS.TRANSCRIPTION_FAILED,
      isPermanent: error.definition !== LIBRARY_ERRORS.STORAGE_UNAVAILABLE,
    }
  }

  return {
    reason: VIDEO_TRANSCRIPTION_FAILURE_REASONS.TRANSCRIPTION_FAILED,
    isPermanent: false,
  }
}
