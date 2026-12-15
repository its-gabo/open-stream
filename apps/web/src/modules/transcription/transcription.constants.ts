import {
  ELEVENLABS_TRANSCRIPTION_DEFAULTS,
  OPENAI_TRANSCRIPTION_DEFAULTS,
  TRANSCRIPTION_PROVIDER_KINDS,
} from "@workspace/shared"

import type { TranscriptionProviderKind } from "@workspace/shared"

/** Select value for a library without a provider. */
export const NO_TRANSCRIPTION_PROVIDER = "none"

/** The model the form suggests for each kind of provider; servers of one's own name theirs differently. */
export const DEFAULT_TRANSCRIPTION_MODELS: Record<
  TranscriptionProviderKind,
  string
> = {
  [TRANSCRIPTION_PROVIDER_KINDS.ELEVENLABS]:
    ELEVENLABS_TRANSCRIPTION_DEFAULTS.MODEL,
  [TRANSCRIPTION_PROVIDER_KINDS.OPENAI]: OPENAI_TRANSCRIPTION_DEFAULTS.MODEL,
  [TRANSCRIPTION_PROVIDER_KINDS.OPENAI_COMPATIBLE]: "",
}
