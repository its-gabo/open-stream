import { VIDEO_TRANSCRIPTION_FAILURE_REASONS } from "@workspace/shared"
import {
  ELEVENLABS_ERROR_CODES,
  ELEVENLABS_WORD_TYPES,
} from "../constants/transcription-client.constants"
import { TranscriptionProviderError } from "../errors/transcription-provider.error"
import { elevenLabsErrorSchema } from "../schemas/transcription-answers.schemas"
import type {
  ElevenLabsTranscript,
  TranscriptWord,
  TranscriptionAnswer,
  TranscriptionEndpoint,
} from "../types/captions.types"
import { isUnspacedText } from "./script.utils"
import {
  isKeyAccepted,
  parseTranscriptionJson,
} from "./transcription-answer.utils"

export const toElevenLabsHeaders = ({
  apiKey,
}: TranscriptionEndpoint): Record<string, string> =>
  apiKey ? { "xi-api-key": apiKey } : {}

const hasErrorCode = (text: string, code: string) => {
  const parsed = elevenLabsErrorSchema.safeParse(parseTranscriptionJson(text))

  return (
    parsed.success &&
    [parsed.data.detail.status, parsed.data.detail.code].includes(code)
  )
}

/** A key limited to speech to text may not list models, but works. */
export const isElevenLabsKeyAccepted = (answer: TranscriptionAnswer) =>
  isKeyAccepted(answer) ||
  hasErrorCode(answer.text, ELEVENLABS_ERROR_CODES.MISSING_PERMISSIONS)

/** Throws when the account has no credits left, which is answered like a wrong key. */
export function assertElevenLabsCreditsLeft({ text }: TranscriptionAnswer) {
  if (!hasErrorCode(text, ELEVENLABS_ERROR_CODES.QUOTA_EXCEEDED)) return

  throw new TranscriptionProviderError(
    "The provider's account has no credits left",
    VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_REJECTED,
    true
  )
}

/** Spaces come as entries of their own, and languages written without them have none. */
export function toElevenLabsWords(entries: ElevenLabsTranscript["words"]) {
  const words: TranscriptWord[] = []
  let startsWithSpace = false

  for (const { type, text, start, end } of entries) {
    if (type === ELEVENLABS_WORD_TYPES.SPACING) {
      startsWithSpace = true
    } else if (type === ELEVENLABS_WORD_TYPES.WORD && text.trim()) {
      const startSeconds = start ?? words.at(-1)?.endSeconds ?? 0

      words.push({
        text: text.trim(),
        startSeconds,
        endSeconds: Math.max(startSeconds, end ?? startSeconds),
        startsWithSpace:
          words.length === 0 ? !isUnspacedText(text) : startsWithSpace,
      })
      startsWithSpace = false
    }
  }

  return words
}
