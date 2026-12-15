import { z } from "zod"

const secondsSchema = z.number().nonnegative()

const wordsSchema = z
  .array(
    z.object({ word: z.string(), start: secondsSchema, end: secondsSchema })
  )
  .nullish()
  .catch(null)

/**
 * OpenAI's `verbose_json`, which Whisper servers compatible with it answer
 * too. Servers differ in how much they tell beyond the segments' text and
 * timings; some put the words inside their segments.
 */
export const whisperTranscriptSchema = z.object({
  language: z.string().nullish(),
  words: wordsSchema,
  segments: z
    .array(
      z.object({
        start: secondsSchema,
        end: secondsSchema,
        text: z.string(),
        words: wordsSchema,
        no_speech_prob: z.number().nullish().catch(null),
        avg_logprob: z.number().nullish().catch(null),
        compression_ratio: z.number().nullish().catch(null),
      })
    )
    .nullish(),
})

/** What ElevenLabs heard: words, the spaces between them, and sounds. */
export const elevenLabsTranscriptSchema = z.object({
  language_code: z.string().nullish(),
  words: z.array(
    z.object({
      text: z.string(),
      type: z.string(),
      start: z.number().nonnegative().nullish(),
      end: z.number().nonnegative().nullish(),
    })
  ),
})

/** ElevenLabs answers 401 for more than a wrong key; `status` or `code` says why. */
export const elevenLabsErrorSchema = z.object({
  detail: z.object({
    status: z.string().nullish(),
    code: z.string().nullish(),
  }),
})
