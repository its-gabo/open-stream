import {
  ELEVENLABS_TRANSCRIPTION_DEFAULTS,
  OPENAI_TRANSCRIPTION_DEFAULTS,
  TRANSCRIPTION_PROVIDER_KINDS,
} from "@workspace/shared"
import type { TranscriptionProviderRecord } from "../../db/schema"

/** Where the provider's API is: the address saved for a server of one's own, or the service's. */
export const toProviderBaseUrl = ({
  kind,
  baseUrl,
}: Pick<TranscriptionProviderRecord, "kind" | "baseUrl">) =>
  baseUrl ??
  (kind === TRANSCRIPTION_PROVIDER_KINDS.ELEVENLABS
    ? ELEVENLABS_TRANSCRIPTION_DEFAULTS.BASE_URL
    : OPENAI_TRANSCRIPTION_DEFAULTS.BASE_URL)
