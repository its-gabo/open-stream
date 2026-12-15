import { VIDEO_TRANSCRIPTION_FAILURE_REASONS } from "@workspace/shared"
import type { z } from "zod"
import {
  PROVIDER_AUTH_FAILURE_STATUSES,
  PROVIDER_REJECTED_STATUSES,
} from "../constants/transcription-client.constants"
import { TranscriptionProviderError } from "../errors/transcription-provider.error"
import type {
  TranscriptionAnswer,
  TranscriptionEndpoint,
} from "../types/captions.types"

/** Throws what an answer's status means for the transcription, unless it is a success. */
function assertTranscriptionAccepted(status: number) {
  if (status >= 200 && status < 300) return

  if (PROVIDER_AUTH_FAILURE_STATUSES.includes(status)) {
    throw new TranscriptionProviderError(
      `The provider refused the API key (${status})`,
      VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_AUTH,
      true
    )
  }

  if (
    PROVIDER_REJECTED_STATUSES.includes(status) ||
    (status >= 300 && status < 400)
  ) {
    throw new TranscriptionProviderError(
      `The provider refused the request (${status})`,
      VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_REJECTED,
      true
    )
  }

  throw new TranscriptionProviderError(
    `The provider answered ${status}`,
    VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_UNREACHABLE,
    false
  )
}

/** The answer's JSON; null when it is not JSON. */
export const parseTranscriptionJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The answer as `schema` describes it; throws when the provider refused, or answered something else. */
export function parseTranscriptionAnswer<TSchema extends z.ZodType>(
  { status, text }: TranscriptionAnswer,
  schema: TSchema
): z.output<TSchema> {
  assertTranscriptionAccepted(status)

  const parsed = schema.safeParse(parseTranscriptionJson(text))

  if (!parsed.success) {
    throw new TranscriptionProviderError(
      "The provider's answer has no transcript with timings",
      VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_REJECTED,
      true
    )
  }

  return parsed.data
}

/** Whether the provider took the key, as far as its status tells. */
export const isKeyAccepted = ({ status }: TranscriptionAnswer) =>
  !PROVIDER_AUTH_FAILURE_STATUSES.includes(status)

export const toBearerHeaders = ({
  apiKey,
}: TranscriptionEndpoint): Record<string, string> =>
  apiKey ? { authorization: `Bearer ${apiKey}` } : {}
