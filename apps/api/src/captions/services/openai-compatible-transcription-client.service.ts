import { WORD_TIMINGS_REFUSED_STATUSES } from "../constants/transcription-client.constants"
import { whisperTranscriptSchema } from "../schemas/transcription-answers.schemas"
import type {
  Transcript,
  TranscriptionAudioFile,
  TranscriptionClient,
  TranscriptionEndpoint,
  TranscriptionFormField,
} from "../types/captions.types"
import {
  isKeyAccepted,
  parseTranscriptionAnswer,
  toBearerHeaders,
} from "../utils/transcription-answer.utils"
import { toWhisperWords } from "../utils/whisper-transcript.utils"
import type { TranscriptionHttpClientService } from "./transcription-http-client.service"

/**
 * Talks to OpenAI's audio API, or a server offering the same one: posts a
 * chunk of audio to `<baseUrl>/audio/transcriptions` and asks for the
 * timings of words and segments. Servers refusing word timings are asked
 * for segments only, and the words' times are then estimated.
 */
export class OpenAiCompatibleTranscriptionClientService implements TranscriptionClient {
  constructor(
    private readonly transcriptionHttpClientService: TranscriptionHttpClientService
  ) {}

  async transcribeAudio(
    endpoint: TranscriptionEndpoint,
    audio: TranscriptionAudioFile,
    { language }: { language: string | null }
  ): Promise<Transcript> {
    const requestTimings = (timings: ("word" | "segment")[]) => {
      const fields: TranscriptionFormField[] = [
        ["model", endpoint.model],
        ["response_format", "verbose_json"],
      ]

      for (const timing of timings) {
        fields.push(["timestamp_granularities[]", timing])
      }

      if (language) fields.push(["language", language])

      return this.transcriptionHttpClientService.postAudio(
        `${endpoint.baseUrl}/audio/transcriptions`,
        audio,
        fields,
        toBearerHeaders(endpoint)
      )
    }

    let answer = await requestTimings(["word", "segment"])

    if (WORD_TIMINGS_REFUSED_STATUSES.includes(answer.status)) {
      answer = await requestTimings(["segment"])
    }

    const transcript = parseTranscriptionAnswer(answer, whisperTranscriptSchema)

    return {
      language: transcript.language ?? null,
      words: toWhisperWords(transcript),
    }
  }

  testConnection(endpoint: TranscriptionEndpoint) {
    return this.transcriptionHttpClientService.testConnection(
      `${endpoint.baseUrl}/models`,
      toBearerHeaders(endpoint),
      isKeyAccepted
    )
  }
}
