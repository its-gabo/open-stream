import { VIDEO_TRANSCRIPTION_FAILURE_REASONS } from "@workspace/shared"
import {
  PrivateAddressError,
  lookupPublicAddress,
} from "../../common/network/public-address-lookup.utils"
import { getErrorMessage } from "../../common/utils/error.utils"
import {
  TRANSCRIPTION_AUDIO_CONTENT_TYPE,
  TRANSCRIPTION_CONNECTION_TEST_TIMEOUT_MS,
  TRANSCRIPTION_RESPONSE_MAX_BYTES,
  TRANSCRIPTION_USER_AGENT,
} from "../constants/captions.constants"
import { TranscriptionProviderError } from "../errors/transcription-provider.error"
import type {
  TranscriptionAnswer,
  TranscriptionAudioFile,
  TranscriptionConnectionTest,
  TranscriptionFormField,
  TranscriptionHttpConfig,
} from "../types/captions.types"
import {
  encodeMultipartForm,
  sendTranscriptionRequest,
} from "../utils/transcription-request.utils"

/**
 * Sends requests to transcription providers. Redirects are not followed,
 * and unless the config allows private endpoints, a host resolving to a
 * private address is refused at connection time.
 */
export class TranscriptionHttpClientService {
  constructor(private readonly config: TranscriptionHttpConfig) {}

  /** Posts an audio file as the form field `file`, next to `fields`; a field may repeat. */
  async postAudio(
    url: string,
    audio: TranscriptionAudioFile,
    fields: TranscriptionFormField[],
    headers: Record<string, string>
  ) {
    const form = new FormData()

    form.append(
      "file",
      new File([await Bun.file(audio.path).bytes()], audio.fileName, {
        type: TRANSCRIPTION_AUDIO_CONTENT_TYPE,
      })
    )
    fields.forEach(([name, value]) => form.append(name, value))

    const { body, contentType } = await encodeMultipartForm(form)

    return this.sendRequest(url, {
      method: "POST",
      headers: { ...headers, "content-type": contentType },
      body,
      timeoutMs: this.config.TRANSCRIPTION_REQUEST_TIMEOUT_MS,
    })
  }

  /** Requests something that needs the key but costs nothing, to see whether the provider answers and takes it. */
  async testConnection(
    url: string,
    headers: Record<string, string>,
    isAuthorizedBy: (answer: TranscriptionAnswer) => boolean
  ): Promise<TranscriptionConnectionTest> {
    try {
      const answer = await this.sendRequest(url, {
        method: "GET",
        headers,
        timeoutMs: TRANSCRIPTION_CONNECTION_TEST_TIMEOUT_MS,
      })

      return { isReachable: true, isAuthorized: isAuthorizedBy(answer) }
    } catch {
      return { isReachable: false, isAuthorized: false }
    }
  }

  private async sendRequest(
    url: string,
    request: {
      method: "GET" | "POST"
      headers: Record<string, string>
      body?: Uint8Array
      timeoutMs: number
    }
  ) {
    try {
      return await sendTranscriptionRequest(url, {
        ...request,
        headers: {
          ...request.headers,
          accept: "application/json",
          "user-agent": TRANSCRIPTION_USER_AGENT,
        },
        maxResponseBytes: TRANSCRIPTION_RESPONSE_MAX_BYTES,
        lookup: this.config.TRANSCRIPTION_ALLOW_PRIVATE_ENDPOINTS
          ? undefined
          : lookupPublicAddress,
      })
    } catch (error) {
      throw new TranscriptionProviderError(
        `The provider could not be reached: ${getErrorMessage(error)}`,
        VIDEO_TRANSCRIPTION_FAILURE_REASONS.PROVIDER_UNREACHABLE,
        error instanceof PrivateAddressError
      )
    }
  }
}
