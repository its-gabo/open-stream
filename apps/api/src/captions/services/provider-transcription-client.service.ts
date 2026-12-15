import { TRANSCRIPTION_PROVIDER_KINDS } from "@workspace/shared"
import { match } from "ts-pattern"
import type {
  TranscriptionAudioFile,
  TranscriptionClient,
  TranscriptionEndpoint,
} from "../types/captions.types"

/** Passes each request to the client speaking the API of the provider's kind. */
export class ProviderTranscriptionClientService implements TranscriptionClient {
  constructor(
    private readonly elevenLabsTranscriptionClient: TranscriptionClient,
    private readonly openAiCompatibleTranscriptionClient: TranscriptionClient
  ) {}

  transcribeAudio(
    endpoint: TranscriptionEndpoint,
    audio: TranscriptionAudioFile,
    options: { language: string | null }
  ) {
    return this.clientFor(endpoint).transcribeAudio(endpoint, audio, options)
  }

  testConnection(endpoint: TranscriptionEndpoint) {
    return this.clientFor(endpoint).testConnection(endpoint)
  }

  private clientFor({ kind }: TranscriptionEndpoint) {
    return match(kind)
      .with(
        TRANSCRIPTION_PROVIDER_KINDS.ELEVENLABS,
        () => this.elevenLabsTranscriptionClient
      )
      .with(
        TRANSCRIPTION_PROVIDER_KINDS.OPENAI,
        TRANSCRIPTION_PROVIDER_KINDS.OPENAI_COMPATIBLE,
        () => this.openAiCompatibleTranscriptionClient
      )
      .exhaustive()
  }
}
