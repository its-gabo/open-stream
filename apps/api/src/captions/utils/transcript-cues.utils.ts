import { toWebVttCueText } from "../../libraries/utils/webvtt.utils"
import {
  CAPTION_LAYOUTS,
  CAPTION_TIMING,
  CLAUSE_END_PATTERN,
  CUE_COSTS,
  DEFAULT_CAPTION_LAYOUT,
  INITIAL_PATTERN,
  LINE_COSTS,
  MAX_CUE_LINES,
  ORPHAN_MAX_LENGTH,
  SENTENCE_END_PATTERN,
  SHORTEST_MEASURED_SECONDS,
  SHORT_WORD_PATTERN,
} from "../constants/transcript.constants"
import type {
  CaptionCue,
  CaptionLayout,
  CueDivision,
  DraftCue,
  SpokenPassage,
  TranscriptWord,
} from "../types/captions.types"
import { toPrimaryLanguage } from "./caption-language.utils"

const endsSentence = ({ text }: TranscriptWord) =>
  SENTENCE_END_PATTERN.test(text) && !INITIAL_PATTERN.test(text)

const endsClause = (word: TranscriptWord) =>
  endsSentence(word) || CLAUSE_END_PATTERN.test(word.text)

const isShortWord = ({ text }: TranscriptWord) => SHORT_WORD_PATTERN.test(text)

const toText = (words: TranscriptWord[]) =>
  words
    .map(({ text, startsWithSpace }, index) =>
      index > 0 && startsWithSpace ? ` ${text}` : text
    )
    .join("")

const countCharacters = (lines: string[]) =>
  lines.reduce((sum, line) => sum + line.length, 0)

/**
 * The words in as few lines as they need, split where it reads best: after
 * a clause and into lines of similar length. Null when they do not fit. A
 * word longer than a line has one to itself.
 */
function breakIntoLines(words: TranscriptWord[], maxLineLength: number) {
  const text = toText(words)

  if (text.length <= maxLineLength || words.length === 1) return [text]

  let best: { lines: string[]; cost: number } | null = null

  for (let index = 1; index < words.length; index++) {
    const top = toText(words.slice(0, index))
    const bottom = toText(words.slice(index))

    if (top.length > maxLineLength || bottom.length > maxLineLength) continue

    const lastOfTop = words[index - 1]!
    const cost =
      (endsClause(lastOfTop) ? 0 : LINE_COSTS.MID_CLAUSE) +
      (isShortWord(lastOfTop) ? LINE_COSTS.SHORT_WORD : 0) +
      (LINE_COSTS.IMBALANCE * Math.abs(top.length - bottom.length)) /
        maxLineLength

    if (!best || cost < best.cost) best = { lines: [top, bottom], cost }
  }

  return best?.lines ?? null
}

/** When speech goes on after the words before `until`. */
const followingStartOf = (
  { words, nextStartSeconds }: SpokenPassage,
  until: number
) => words[until]?.startSeconds ?? nextStartSeconds

/** Whether a cue of these words would be too long to read or to show, as would any longer one. */
function exceedsCueLimits(words: TranscriptWord[], layout: CaptionLayout) {
  if (words.length === 1) return false

  const spokenSeconds = words.at(-1)!.endSeconds - words[0]!.startSeconds
  const maxLength = layout.maxLineLength * MAX_CUE_LINES + 1

  return (
    spokenSeconds > CAPTION_TIMING.MAX_SECONDS ||
    toText(words).length > maxLength
  )
}

/** What ending a cue before `until` costs: nothing after a sentence, most in the middle of a clause. */
function costOfEndingAt(passage: SpokenPassage, until: number) {
  const last = passage.words[until - 1]!

  if (until === passage.words.length || endsSentence(last)) return 0

  const pauseSeconds = followingStartOf(passage, until) - last.endSeconds

  return (
    (endsClause(last) ? CUE_COSTS.ENDS_AT_CLAUSE : CUE_COSTS.ENDS_MID_CLAUSE) -
    (pauseSeconds >= CAPTION_TIMING.SHORT_PAUSE_SECONDS
      ? CUE_COSTS.PAUSE_RELIEF
      : 0) +
    (isShortWord(last) ? CUE_COSTS.ENDS_WITH_SHORT_WORD : 0)
  )
}

/** What a cue costs for being shown too briefly or having to be read too fast. */
function costOfReading(
  characters: number,
  availableSeconds: number,
  layout: CaptionLayout
) {
  const shownSeconds = Math.max(SHORTEST_MEASURED_SECONDS, availableSeconds)
  const excessSpeed =
    characters / shownSeconds / layout.maxCharactersPerSecond - 1

  return (
    (shownSeconds < CAPTION_TIMING.MIN_SECONDS ? CUE_COSTS.TOO_BRIEF : 0) +
    CUE_COSTS.TOO_FAST * Math.max(0, excessSpeed)
  )
}

/** What a cue of the words from `from` to before `until` costs for what it holds. */
function costOfCue(
  passage: SpokenPassage,
  { from, until, lines }: { from: number; until: number; lines: string[] },
  layout: CaptionLayout
) {
  const { words } = passage
  const characters = countCharacters(lines)
  const availableSeconds =
    followingStartOf(passage, until) -
    CAPTION_TIMING.GAP_SECONDS -
    words[from]!.startSeconds
  const heldSentenceEnds = words
    .slice(from, until - 1)
    .filter(endsSentence).length
  const startsSentence = from === 0 || endsSentence(words[from - 1]!)
  const isWholeSentence =
    startsSentence &&
    (until === words.length || endsSentence(words[until - 1]!))
  const isOrphan = characters < ORPHAN_MAX_LENGTH && !isWholeSentence

  return (
    CUE_COSTS.CUE +
    CUE_COSTS.HOLDS_SENTENCE_END * heldSentenceEnds +
    costOfReading(characters, availableSeconds, layout) +
    (isOrphan ? CUE_COSTS.ORPHAN : 0)
  )
}

/**
 * Divides words said without a long pause into cues, weighing every
 * division that fits the limits. The cheapest one up to each word is built
 * from the cheapest ones up to the words before it.
 */
function divideIntoCues(
  passage: SpokenPassage,
  layout: CaptionLayout
): DraftCue[] {
  const { words } = passage
  const divisions: CueDivision[] = [{ cost: 0, from: 0, lines: [] }]

  for (let until = 1; until <= words.length; until++) {
    const endCost = costOfEndingAt(passage, until)

    for (let from = until - 1; from >= 0; from--) {
      const cueWords = words.slice(from, until)

      if (exceedsCueLimits(cueWords, layout)) break

      const lines = breakIntoLines(cueWords, layout.maxLineLength)

      if (!lines) continue

      const cost =
        divisions[from]!.cost +
        endCost +
        costOfCue(passage, { from, until, lines }, layout)
      const cheapest = divisions[until]

      if (!cheapest || cost < cheapest.cost) {
        divisions[until] = { cost, from, lines }
      }
    }
  }

  return collectCues(words, divisions)
}

/** The cues of the cheapest division, followed back from its last one. */
function collectCues(words: TranscriptWord[], divisions: CueDivision[]) {
  const cues: DraftCue[] = []
  let until = words.length

  while (until > 0) {
    const { from, lines } = divisions[until]!

    cues.push({
      startSeconds: words[from]!.startSeconds,
      endSeconds: words[until - 1]!.endSeconds,
      lines,
    })
    until = from
  }

  return cues.reverse()
}

/** In order, within the video, and never overlapping. */
function tidyWords(words: TranscriptWord[], durationSeconds: number) {
  const ordered = words
    .filter(
      ({ text, startSeconds }) => text.trim() && startSeconds < durationSeconds
    )
    .sort((left, right) => left.startSeconds - right.startSeconds)

  return ordered.map((word, index) => {
    const nextStart = ordered[index + 1]?.startSeconds ?? durationSeconds

    return {
      ...word,
      endSeconds: Math.max(
        word.startSeconds,
        Math.min(word.endSeconds, nextStart)
      ),
    }
  })
}

/** The words between one long pause and the next. */
function splitAtLongPauses(words: TranscriptWord[], durationSeconds: number) {
  const passages: SpokenPassage[] = []
  let from = 0

  words.forEach((word, index) => {
    const nextStartSeconds = words[index + 1]?.startSeconds ?? durationSeconds
    const isLongPause =
      nextStartSeconds - word.endSeconds >= CAPTION_TIMING.LONG_PAUSE_SECONDS

    if (!isLongPause && index < words.length - 1) return

    passages.push({ words: words.slice(from, index + 1), nextStartSeconds })
    from = index + 1
  })

  return passages
}

/** When each cue appears: with its first word, or later when the cue before needs the time to be seen. */
function findCueStarts(drafts: DraftCue[]) {
  let earliestStart = 0

  return drafts.map(({ startSeconds }) => {
    const start = Math.max(startSeconds, earliestStart)

    earliestStart =
      start + CAPTION_TIMING.MIN_SECONDS + CAPTION_TIMING.GAP_SECONDS

    return start
  })
}

/**
 * Cues stay on screen after their last word while it takes to read them,
 * but at most until shortly before the next one; a blink between two cues
 * is closed, as it only distracts.
 */
function timeCues(
  drafts: DraftCue[],
  durationSeconds: number,
  layout: CaptionLayout
): CaptionCue[] {
  const starts = findCueStarts(drafts)

  return drafts.map(({ endSeconds, lines }, index) => {
    const startSeconds = starts[index]!
    const nextStart = starts[index + 1]
    const latestEnd = Math.min(
      durationSeconds,
      nextStart === undefined
        ? durationSeconds
        : nextStart - CAPTION_TIMING.GAP_SECONDS
    )
    const readingSeconds =
      countCharacters(lines) / layout.maxCharactersPerSecond
    const wantedEnd = Math.max(
      endSeconds,
      startSeconds + Math.max(CAPTION_TIMING.MIN_SECONDS, readingSeconds)
    )
    const closesGap =
      nextStart !== undefined &&
      latestEnd - wantedEnd < CAPTION_TIMING.CLOSED_GAP_SECONDS

    return {
      startSeconds,
      endSeconds: Math.min(
        closesGap ? latestEnd : wantedEnd,
        latestEnd,
        startSeconds + CAPTION_TIMING.MAX_SECONDS
      ),
      text: lines.map(toWebVttCueText).join("\n"),
    }
  })
}

/**
 * Cues from the words a provider heard, laid out as subtitles are by
 * convention: they end where sentences, clauses or pauses do, hold two
 * balanced lines at most, and stay long enough to read.
 */
export function buildTranscriptCues(
  words: TranscriptWord[],
  { durationSeconds, language }: { durationSeconds: number; language: string }
): CaptionCue[] {
  const layout =
    CAPTION_LAYOUTS[toPrimaryLanguage(language)] ?? DEFAULT_CAPTION_LAYOUT
  const drafts = splitAtLongPauses(
    tidyWords(words, durationSeconds),
    durationSeconds
  ).flatMap((passage) => divideIntoCues(passage, layout))

  return timeCues(drafts, durationSeconds, layout).filter(
    ({ startSeconds, endSeconds }) => endSeconds > startSeconds
  )
}
