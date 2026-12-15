import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  elevenLabsAnswer,
  startTranscriptionServer,
  transcriptAnswer,
} from "../../../test/helpers/transcription-server"
import { createTranscriptionClient } from "../captions.module"

import type { TranscriptionEndpoint } from "../types/captions.types"

describe("Transcription clients", () => {
  let server: ReturnType<typeof startTranscriptionServer>
  let workDir: string
  let audio: { path: string; fileName: string }

  const client = createTranscriptionClient({
    TRANSCRIPTION_ALLOW_PRIVATE_ENDPOINTS: true,
    TRANSCRIPTION_REQUEST_TIMEOUT_MS: 5000,
  })
  const endpoint = (
    kind: TranscriptionEndpoint["kind"]
  ): TranscriptionEndpoint => ({
    kind,
    baseUrl: server.baseUrl,
    model: "any",
    apiKey: "key",
  })
  const transcribe = (kind: TranscriptionEndpoint["kind"]) =>
    client.transcribeAudio(endpoint(kind), audio, { language: null })

  beforeEach(async () => {
    server = startTranscriptionServer()
    workDir = await mkdtemp(join(tmpdir(), "transcription-clients-"))
    audio = { path: join(workDir, "chunk.mp3"), fileName: "chunk.mp3" }
    await Bun.write(audio.path, new Uint8Array([0xff, 0xfb]))
  })

  afterEach(async () => {
    server.stop()
    await rm(workDir, { recursive: true, force: true })
  })

  describe("Whisper", () => {
    it("joins the punctuation of segments with the times of words", async () => {
      server.answers = [
        {
          status: 200,
          body: {
            ...transcriptAnswer("english", [
              { start: 0, end: 4, text: " Hello, state-of-the-art — world!" },
            ]),
            words: [
              { word: "Hello", start: 0.2, end: 0.6 },
              { word: "state", start: 1, end: 1.2 },
              { word: "of", start: 1.2, end: 1.3 },
              { word: "the", start: 1.3, end: 1.4 },
              { word: "art", start: 1.4, end: 1.8 },
              { word: "world", start: 3, end: 3.5 },
            ],
          },
        },
      ]

      const { words } = await transcribe("openai")

      expect(
        words.map(({ text, startSeconds, endSeconds }) => [
          text,
          +startSeconds.toFixed(2),
          +endSeconds.toFixed(2),
        ])
      ).toEqual([
        ["Hello,", 0.2, 0.6],
        ["state-of-the-art", 1, 1.8],
        ["—", 1.8, 3],
        ["world!", 3, 3.5],
      ])
    })

    it("finds its place again after a word the timings miss", async () => {
      server.answers = [
        {
          status: 200,
          body: {
            ...transcriptAnswer("english", [
              { start: 0, end: 3, text: " It costs $5 today" },
            ]),
            words: [
              { word: "It", start: 0, end: 0.2 },
              { word: "costs", start: 0.3, end: 0.6 },
              { word: "five", start: 0.7, end: 1 },
              { word: "dollars", start: 1, end: 1.5 },
              { word: "today", start: 2, end: 2.4 },
            ],
          },
        },
      ]

      const { words } = await transcribe("openai_compatible")

      expect(words.at(-1)).toMatchObject({ text: "today", startSeconds: 2 })
      expect(words[2]).toMatchObject({ text: "$5", endSeconds: 2 })
      expect(words[2]!.startSeconds).toBeCloseTo(0.6)
    })

    it("splits Japanese into words, without spaces between them", async () => {
      server.answers = [
        {
          status: 200,
          body: transcriptAnswer("japanese", [
            { start: 0, end: 2, text: "今日はいい天気ですね。" },
          ]),
        },
      ]

      const { words } = await transcribe("openai_compatible")

      expect(words.length).toBeGreaterThan(3)
      expect(words.map(({ text }) => text).join("")).toBe(
        "今日はいい天気ですね。"
      )
      expect(words.some(({ startsWithSpace }) => startsWithSpace)).toBe(false)
    })

    it("asks for segments only when the server refuses word timings", async () => {
      server.answers = [
        { status: 400, body: { error: "unsupported" } },
        {
          status: 200,
          body: transcriptAnswer("english", [
            { start: 0, end: 2, text: " Hello there." },
          ]),
        },
      ]

      const { words } = await transcribe("openai_compatible")

      expect(
        server.received.map(({ fields }) => fields["timestamp_granularities[]"])
      ).toEqual(["word,segment", "segment"])
      expect(words).toMatchObject([
        { text: "Hello", startSeconds: 0 },
        { text: "there.", endSeconds: 2 },
      ])
    })

    it("drops what was made up in silence, and loops, but not quiet speech", async () => {
      const segment = (text: string, start: number, details: object) => ({
        ...details,
        text,
        start,
        end: start + 1,
      })
      server.answers = [
        {
          status: 200,
          body: {
            language: "english",
            segments: [
              segment(" Quiet.", 0, { no_speech_prob: 0.8, avg_logprob: -0.2 }),
              segment(" Thanks for watching!", 1, {
                no_speech_prob: 0.9,
                avg_logprob: -1.4,
              }),
              segment(" Again.", 2, { compression_ratio: 3 }),
              segment(" Again.", 3, { compression_ratio: 3 }),
            ],
          },
        },
      ]

      const { words } = await transcribe("openai_compatible")

      expect(words.map(({ text }) => text)).toEqual(["Quiet.", "Again."])
    })
  })

  describe("ElevenLabs", () => {
    it("keeps words only, noting where spaces are", async () => {
      server.answers = [
        {
          status: 200,
          body: {
            language_code: "eng",
            words: [
              { type: "word", text: "Well,", start: 0, end: 0.4 },
              { type: "spacing", text: " ", start: 0.4, end: 0.5 },
              { type: "audio_event", text: "(laughter)", start: 0.5, end: 1 },
              { type: "spacing", text: " ", start: 1, end: 1.1 },
              { type: "word", text: "hello.", start: 1.1, end: 1.5 },
            ],
          },
        },
      ]

      expect(await transcribe("elevenlabs")).toEqual({
        language: "eng",
        words: [
          {
            text: "Well,",
            startSeconds: 0,
            endSeconds: 0.4,
            startsWithSpace: true,
          },
          {
            text: "hello.",
            startSeconds: 1.1,
            endSeconds: 1.5,
            startsWithSpace: true,
          },
        ],
      })
    })

    it("tells a wrong key from an account without credits", async () => {
      server.answers = [
        { status: 401, body: { detail: { status: "invalid_api_key" } } },
        { status: 401, body: { detail: { status: "quota_exceeded" } } },
        { status: 429, body: {} },
        { status: 200, body: elevenLabsAnswer("eng", []) },
      ]

      const outcomes = [
        await transcribe("elevenlabs").catch((error) => error),
        await transcribe("elevenlabs").catch((error) => error),
        await transcribe("elevenlabs").catch((error) => error),
      ]

      expect(outcomes).toMatchObject([
        { failureReason: "provider_auth", isPermanent: true },
        { failureReason: "provider_rejected", isPermanent: true },
        { failureReason: "provider_unreachable", isPermanent: false },
      ])
    })

    it("accepts a key that may only transcribe", async () => {
      server.modelsStatus = 401
      server.modelsBody = { detail: { status: "missing_permissions" } }
      const limited = await client.testConnection(endpoint("elevenlabs"))
      server.modelsBody = { detail: { status: "invalid_api_key" } }
      const wrong = await client.testConnection(endpoint("elevenlabs"))

      expect(limited).toEqual({ isReachable: true, isAuthorized: true })
      expect(wrong).toEqual({ isReachable: true, isAuthorized: false })
    })
  })
})
