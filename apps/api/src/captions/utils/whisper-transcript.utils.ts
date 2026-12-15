import {
  ALIGNMENT_LOOKAHEAD,
  INVENTED_SPEECH_THRESHOLDS,
  MIN_SEARCHED_LENGTH,
  OPENING_PUNCTUATION_PATTERN,
  SEGMENT_TOLERANCE_SECONDS,
} from "../constants/transcript.constants"
import type {
  AlignedWord,
  HeardLetters,
  TimeRange,
  TimedText,
  TranscriptWord,
  WhisperSegment,
  WhisperTranscript,
} from "../types/captions.types"
import { isUnspacedText } from "./script.utils"

const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" })

/** Only letters and digits, so `Hello,` and `hello` compare equal. */
const toComparable = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]/gu, "")

/** A stretch without spaces, in a script that has none, as words that keep their punctuation. */
function splitUnspacedText(text: string) {
  const words: string[] = []
  let opening = ""

  for (const { segment, isWordLike } of wordSegmenter.segment(text)) {
    if (isWordLike || words.length === 0) {
      words.push(opening + segment)
      opening = ""
    } else if (OPENING_PUNCTUATION_PATTERN.test(segment)) {
      opening += segment
    } else {
      words[words.length - 1] += segment
    }
  }

  if (opening) words[words.length - 1] += opening

  return words
}

const splitIntoWords = (text: string) =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((spaced, spacedIndex) => {
      const isUnspaced = isUnspacedText(spaced)

      return (isUnspaced ? splitUnspacedText(spaced) : [spaced]).map(
        (word, index) => ({
          text: word,
          startsWithSpace: index === 0 && (spacedIndex > 0 || !isUnspaced),
        })
      )
    })

/** Gives each word a share of the time by its length. */
function shareTime(
  words: AlignedWord[],
  fromSeconds: number,
  untilSeconds: number
): TranscriptWord[] {
  const totalLength = words.reduce((sum, { text }) => sum + text.length, 0)
  const sharedSeconds = Math.max(0, untilSeconds - fromSeconds)
  let startSeconds = fromSeconds

  return words.map(({ text, startsWithSpace }) => {
    const endSeconds =
      startSeconds + (sharedSeconds * text.length) / totalLength
    const word = { text, startsWithSpace, startSeconds, endSeconds }

    startSeconds = endSeconds

    return word
  })
}

/** Words that were not found share the time between their neighbours, or the ends of the segment. */
function estimateMissingTimes(words: AlignedWord[], segment: TimedText) {
  const timed: TranscriptWord[] = []
  let missing: AlignedWord[] = []

  const placeMissingUntil = (untilSeconds: number) => {
    const fromSeconds = timed.at(-1)?.endSeconds ?? segment.startSeconds

    timed.push(...shareTime(missing, fromSeconds, untilSeconds))
    missing = []
  }

  for (const word of words) {
    if (!word.time) {
      missing.push(word)
      continue
    }

    placeMissingUntil(word.time.startSeconds)
    timed.push({
      text: word.text,
      startsWithSpace: word.startsWithSpace,
      ...word.time,
    })
  }

  placeMissingUntil(segment.endSeconds)

  return timed
}

/** Compared by letters, as segments and words may be split differently. */
function toHeardLetters(heardWords: TimedText[]): HeardLetters {
  const comparableWords = heardWords.map((word) => ({
    ...word,
    letters: toComparable(word.text),
  }))

  return {
    letters: comparableWords.map(({ letters }) => letters).join(""),
    times: comparableWords.flatMap(({ letters, startSeconds, endSeconds }) => {
      const letterSeconds =
        Math.max(0, endSeconds - startSeconds) / letters.length

      return Array.from({ length: letters.length }, (_, index) => ({
        startSeconds: startSeconds + letterSeconds * index,
        endSeconds: startSeconds + letterSeconds * (index + 1),
      }))
    }),
  }
}

/** Where `letters` come at or soon after `cursor`; null when they do not. */
function findLetters(heard: string, letters: string, cursor: number) {
  if (heard.startsWith(letters, cursor)) return cursor
  if (letters.length < MIN_SEARCHED_LENGTH) return null

  const offset = heard
    .slice(cursor, cursor + ALIGNMENT_LOOKAHEAD + letters.length)
    .indexOf(letters)

  return offset === -1 ? null : cursor + offset
}

const isNearSegment = ({ startSeconds }: TimeRange, segment: TimedText) =>
  startSeconds >= segment.startSeconds - SEGMENT_TOLERANCE_SECONDS &&
  startSeconds <= segment.endSeconds + SEGMENT_TOLERANCE_SECONDS

/**
 * The words of each segment with their times. Whisper's segments carry the
 * punctuation and its words the timings, so each word of a segment is
 * looked up among `heardWords` by its letters; those not found, or all of
 * them when the server timed no words, get an estimate.
 */
export function alignSegmentsToWords(
  segments: TimedText[],
  heardWords: TimedText[]
): TranscriptWord[][] {
  const heard = toHeardLetters(heardWords)
  let cursor = 0

  const findTime = (text: string, segment: TimedText): TimeRange | null => {
    const letters = toComparable(text)
    const first = letters ? findLetters(heard.letters, letters, cursor) : null

    if (first === null) return null

    const time = {
      startSeconds: heard.times[first]!.startSeconds,
      endSeconds: heard.times[first + letters.length - 1]!.endSeconds,
    }

    if (!isNearSegment(time, segment)) return null

    cursor = first + letters.length

    return time
  }

  return segments.map((segment) => {
    const words = splitIntoWords(segment.text).map((word) => ({
      ...word,
      time: findTime(word.text, segment),
    }))

    return estimateMissingTimes(words, segment)
  })
}

/**
 * Whether Whisper likely made the segment up, which it does in silence and
 * music: it doubts both that there was speech and what was said, or it is
 * stuck repeating itself.
 */
function isInventedSegment(
  segment: WhisperSegment,
  previous: WhisperSegment | null
) {
  const isDoubtful =
    (segment.noSpeechProbability ?? 0) >
      INVENTED_SPEECH_THRESHOLDS.NO_SPEECH_PROBABILITY &&
    (segment.averageLogProbability ?? 0) <
      INVENTED_SPEECH_THRESHOLDS.AVERAGE_LOG_PROBABILITY
  const isStuck =
    (segment.compressionRatio ?? 0) >
      INVENTED_SPEECH_THRESHOLDS.COMPRESSION_RATIO &&
    previous !== null &&
    toComparable(previous.text) === toComparable(segment.text)

  return isDoubtful || isStuck
}

/** The words of a Whisper server's answer, without those it likely made up. */
export function toWhisperWords(transcript: WhisperTranscript) {
  const answeredSegments = transcript.segments ?? []
  const heardWords =
    transcript.words ?? answeredSegments.flatMap(({ words }) => words ?? [])
  const segments = answeredSegments.map((segment): WhisperSegment => ({
    text: segment.text,
    startSeconds: segment.start,
    endSeconds: segment.end,
    noSpeechProbability: segment.no_speech_prob ?? null,
    averageLogProbability: segment.avg_logprob ?? null,
    compressionRatio: segment.compression_ratio ?? null,
  }))

  return alignSegmentsToWords(
    segments,
    heardWords.map(({ word, start, end }) => ({
      text: word,
      startSeconds: start,
      endSeconds: end,
    }))
  )
    .filter(
      (_, index) =>
        !isInventedSegment(segments[index]!, segments[index - 1] ?? null)
    )
    .flat()
}
