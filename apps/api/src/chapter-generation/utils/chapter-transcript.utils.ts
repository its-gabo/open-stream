import type { CaptionCue } from "../../captions/types/captions.types"
import {
  TRANSCRIPT_SECTION_LAYOUT,
  TRANSCRIPT_SENTENCE_LAYOUT,
} from "../constants/chapter-generation.constants"
import type {
  TranscriptSection,
  TranscriptSentence,
} from "../types/chapter-generation.types"

const TAG = /<[^>]*>/g
const SENTENCE_SEGMENTER = new Intl.Segmenter(undefined, {
  granularity: "sentence",
})

const toPlainText = (text: string) =>
  text
    .replace(TAG, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()

/** Cues grouped so that no pause of `PAUSE_SECONDS` or longer falls inside a group. */
function splitAtPauses(cues: CaptionCue[]) {
  const passages: CaptionCue[][] = []

  for (const cue of cues) {
    const passage = passages.at(-1)
    const previous = passage?.at(-1)

    if (
      passage &&
      previous &&
      cue.startSeconds - previous.endSeconds <
        TRANSCRIPT_SENTENCE_LAYOUT.PAUSE_SECONDS
    ) {
      passage.push(cue)
    } else {
      passages.push([cue])
    }
  }

  return passages
}

/**
 * The sentences of cues spoken without a long pause. One that starts inside
 * a cue is timed by how far into the cue's text it is. Speech written
 * without punctuation is split at a cue every `MAX_SECONDS` instead.
 */
function splitIntoSentences(cues: CaptionCue[]) {
  const passage = cues.map(({ text }) => text).join(" ")
  const sentenceOffsets = new Set(
    Array.from(SENTENCE_SEGMENTER.segment(passage), ({ index }) => index)
  )
  const starts: { offset: number; startSeconds: number }[] = []
  let cueOffset = 0

  for (const { startSeconds, endSeconds, text } of cues) {
    for (let index = 0; index < text.length; index++) {
      const offset = cueOffset + index
      const spokenAt =
        startSeconds + (endSeconds - startSeconds) * (index / text.length)
      const previous = starts.at(-1)
      const isOverdue =
        index === 0 &&
        previous !== undefined &&
        spokenAt - previous.startSeconds >=
          TRANSCRIPT_SENTENCE_LAYOUT.MAX_SECONDS

      if (sentenceOffsets.has(offset) || isOverdue) {
        starts.push({ offset, startSeconds: spokenAt })
      }
    }

    cueOffset += text.length + 1
  }

  return starts.map(({ offset, startSeconds }, index) => ({
    startSeconds,
    text: passage.slice(offset, starts[index + 1]?.offset).trim(),
  }))
}

/**
 * What a track says, sentence by sentence and without markup, numbered from
 * 1 so a model can point at a sentence instead of writing a time.
 */
export function toTranscriptSentences(
  cues: CaptionCue[]
): TranscriptSentence[] {
  const spokenCues = cues
    .map((cue) => ({ ...cue, text: toPlainText(cue.text) }))
    .filter(({ text }) => text !== "")
  const passages = splitAtPauses(spokenCues)

  return passages
    .flatMap((passage, passageIndex) => {
      const previousCue = passages[passageIndex - 1]?.at(-1)
      const pauseSeconds = previousCue
        ? passage[0]!.startSeconds - previousCue.endSeconds
        : null

      return splitIntoSentences(passage).map((sentence, index) => ({
        ...sentence,
        pauseBeforeSeconds: index === 0 ? pauseSeconds : null,
      }))
    })
    .map((sentence, index) => ({ id: index + 1, ...sentence }))
}

/**
 * The transcript in parts of at most about `MAX_CHARACTERS`, each asked
 * about on its own. Every sentence belongs to one section, which alone may
 * start a chapter there; sections also show `OVERLAP_CHARACTERS` of their
 * neighbors, so a topic change at their edges is read in context.
 */
export function toTranscriptSections(
  sentences: TranscriptSentence[]
): TranscriptSection[] {
  let totalCharacters = 0
  const positioned = sentences.map((sentence) => {
    const position = totalCharacters

    totalCharacters += sentence.text.length

    return { sentence, position }
  })
  const sectionCount = Math.ceil(
    totalCharacters / TRANSCRIPT_SECTION_LAYOUT.MAX_CHARACTERS
  )
  const sectionCharacters = totalCharacters / sectionCount
  const sentencesBetween = (start: number, end: number) =>
    positioned
      .filter(({ position }) => position >= start && position < end)
      .map(({ sentence }) => sentence)

  return Array.from({ length: sectionCount }, (_, index) => {
    const start = index * sectionCharacters
    const end = start + sectionCharacters
    const ownSentences = sentencesBetween(start, end)

    return {
      sentences: sentencesBetween(
        start - TRANSCRIPT_SECTION_LAYOUT.OVERLAP_CHARACTERS,
        end + TRANSCRIPT_SECTION_LAYOUT.OVERLAP_CHARACTERS
      ),
      firstSentenceId: ownSentences.at(0)?.id ?? 0,
      lastSentenceId: ownSentences.at(-1)?.id ?? 0,
      number: index + 1,
      sectionCount,
    }
  }).filter(({ firstSentenceId }) => firstSentenceId > 0)
}
