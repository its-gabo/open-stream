export type ReceivedTranscriptionRequest = {
  path: string
  authorization: string | null
  /** The `xi-api-key` header, which ElevenLabs takes its key in. */
  elevenLabsKey: string | null
  /** The form fields sent with an audio file, without the file itself; repeated ones joined by commas. */
  fields: Record<string, string>
  fileName: string | null
}

type TranscriptionAnswer = {
  status: number
  body: unknown
}

/**
 * A local server standing in for OpenAI's or ElevenLabs' transcription API. It records each
 * request, and answers each audio file with the next of `answers`, or the
 * last one once they run out; `/models` answers `modelsStatus`.
 */
export function startTranscriptionServer() {
  const received: ReceivedTranscriptionRequest[] = []
  const server = {
    answers: [
      {
        status: 200,
        body: transcriptAnswer("english", [
          { start: 0, end: 1.5, text: " Hello there." },
        ]),
      },
    ] as TranscriptionAnswer[],
    modelsStatus: 200,
    modelsBody: { data: [] } as unknown,
    received,
    baseUrl: "",
    stop: () => http.stop(true),
  }
  const http = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(request) {
      const path = new URL(request.url).pathname
      const authorization = request.headers.get("authorization")
      const elevenLabsKey = request.headers.get("xi-api-key")

      if (request.method === "GET" && path === "/v1/models") {
        received.push({
          path,
          authorization,
          elevenLabsKey,
          fields: {},
          fileName: null,
        })

        return Response.json(server.modelsBody, { status: server.modelsStatus })
      }

      const form = await request.formData()
      const file = form.get("file")
      const fields = Object.fromEntries(
        [...new Set(form.keys())]
          .filter((name) => name !== "file")
          .map((name) => [name, form.getAll(name).join(",")])
      )

      received.push({
        path,
        authorization,
        elevenLabsKey,
        fields,
        fileName: file instanceof File ? file.name : null,
      })

      const audioRequests = received.filter(
        ({ fileName }) => fileName !== null
      ).length
      const answer =
        server.answers[Math.min(audioRequests, server.answers.length) - 1]!

      return Response.json(answer.body, { status: answer.status })
    },
  })

  server.baseUrl = `http://127.0.0.1:${http.port}/v1`

  return server
}

/** An answer as OpenAI's `verbose_json` gives it. */
export const transcriptAnswer = (
  language: string,
  segments: { start: number; end: number; text: string }[]
) => ({
  task: "transcribe",
  language,
  duration: segments.at(-1)?.end ?? 0,
  text: segments.map(({ text }) => text).join(""),
  segments: segments.map((segment, id) => ({ id, ...segment })),
})

/** An answer as ElevenLabs gives it: words timed back to back, with spaces between them. */
export const elevenLabsAnswer = (
  language: string,
  words: { text: string; start: number; end: number }[]
) => ({
  language_code: language,
  language_probability: 0.99,
  text: words.map(({ text }) => text).join(" "),
  words: words.flatMap((word, index) => [
    ...(index > 0
      ? [{ text: " ", start: word.start, end: word.start, type: "spacing" }]
      : []),
    { ...word, type: "word", logprob: -0.1 },
  ]),
})
