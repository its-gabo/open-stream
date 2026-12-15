import { elevenLabsTranscriptSchema } from "../schemas/transcription-answers.schemas"
import type {
  Transcript,
  TranscriptionAudioFile,
  TranscriptionClient,
  TranscriptionEndpoint,
  TranscriptionFormField,
} from "../types/captions.types"
import {
  assertElevenLabsCreditsLeft,
  isElevenLabsKeyAccepted,
  toElevenLabsHeaders,
  toElevenLabsWords,
} from "../utils/elevenlabs-answer.utils"
import { parseTranscriptionAnswer } from "../utils/transcription-answer.utils"
import type { TranscriptionHttpClientService } from "./transcription-http-client.service"

/** Talks to ElevenLabs' speech-to-text API, which times every word. */
export class ElevenLabsTranscriptionClientService implements TranscriptionClient {
  constructor(
    private readonly transcriptionHttpClientService: TranscriptionHttpClientService
  ) {}

  async transcribeAudio(
    endpoint: TranscriptionEndpoint,
    audio: TranscriptionAudioFile,
    { language }: { language: string | null }
  ): Promise<Transcript> {
    const fields: TranscriptionFormField[] = [
      ["model_id", endpoint.model],
      ["timestamps_granularity", "word"],
      ["tag_audio_events", "false"],
      ["diarize", "false"],
    ]

    if (language) fields.push(["language_code", language])

    const answer = await this.transcriptionHttpClientService.postAudio(
      `${endpoint.baseUrl}/speech-to-text`,
      audio,
      fields,
      toElevenLabsHeaders(endpoint)
    )

    assertElevenLabsCreditsLeft(answer)

    const transcript = parseTranscriptionAnswer(
      answer,
      elevenLabsTranscriptSchema
    )

    return {
      language: transcript.language_code ?? null,
      words: toElevenLabsWords(transcript.words),
    }
  }

  testConnection(endpoint: TranscriptionEndpoint) {
    return this.transcriptionHttpClientService.testConnection(
      `${endpoint.baseUrl}/models`,
      toElevenLabsHeaders(endpoint),
      isElevenLabsKeyAccepted
    )
  }
}
