import type { Transcript } from "../types/captions.types"

/** The transcript of a piece of sound that starts `seconds` into the video. */
export const shiftTranscript = (
  { language, words }: Transcript,
  seconds: number
): Transcript => ({
  language,
  words: words.map((word) => ({
    ...word,
    startSeconds: word.startSeconds + seconds,
    endSeconds: word.endSeconds + seconds,
  })),
})

/**
 * The language most words were heard in, as the provider reported it; a
 * chunk holding only music may be given any language. Null when none was
 * reported.
 */
export function findMostSpokenLanguage(transcripts: Transcript[]) {
  const wordCounts = new Map<string, number>()

  for (const { language, words } of transcripts) {
    if (!language) continue

    wordCounts.set(language, (wordCounts.get(language) ?? 0) + words.length)
  }

  const [mostSpoken] = [...wordCounts].sort(
    ([, left], [, right]) => right - left
  )

  return mostSpoken?.[0] ?? null
}
