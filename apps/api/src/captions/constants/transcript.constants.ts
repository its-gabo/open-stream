import type { CaptionLayout } from "../types/captions.types"

/**
 * When cues show, after Netflix's timed text style guide: from 5/6 of a
 * second to 7 seconds, two frames apart.
 */
export const CAPTION_TIMING = {
  MIN_SECONDS: 5 / 6,
  MAX_SECONDS: 7,
  GAP_SECONDS: 2 / 24,
  /** A shorter gap between two cues is closed down to `GAP_SECONDS`. */
  CLOSED_GAP_SECONDS: 0.5,
  /** A pause worth ending a cue at. */
  SHORT_PAUSE_SECONDS: 0.3,
  /** A pause no cue continues across. */
  LONG_PAUSE_SECONDS: 1,
} as const

/** Line length and reading speed for adults, from the same guide's rules for captions in the spoken language. */
export const DEFAULT_CAPTION_LAYOUT: CaptionLayout = {
  maxLineLength: 42,
  maxCharactersPerSecond: 20,
}

/** Languages whose characters say more than a letter, by primary subtag. */
export const CAPTION_LAYOUTS: Record<string, CaptionLayout> = {
  ja: { maxLineLength: 16, maxCharactersPerSecond: 7 },
  ko: { maxLineLength: 16, maxCharactersPerSecond: 14 },
  yue: { maxLineLength: 16, maxCharactersPerSecond: 11 },
  zh: { maxLineLength: 16, maxCharactersPerSecond: 11 },
}

export const MAX_CUE_LINES = 2

/** Beyond these, Whisper itself takes a segment for silence or a loop. */
export const INVENTED_SPEECH_THRESHOLDS = {
  NO_SPEECH_PROBABILITY: 0.6,
  AVERAGE_LOG_PROBABILITY: -1,
  COMPRESSION_RATIO: 2.4,
} as const

const CLOSING_MARKS = `["'”’»)\\]」』）]*$`
export const SENTENCE_END_PATTERN = new RegExp(
  `[.!?…。！？]${CLOSING_MARKS}`,
  "u"
)
export const CLAUSE_END_PATTERN = new RegExp(
  `[,;:–—、，；：]${CLOSING_MARKS}`,
  "u"
)
/** An initial, e.g. the `J.` of `J. Smith`, does not end a sentence. */
export const INITIAL_PATTERN = /^\p{Lu}\.$/u
/** Articles and prepositions such as `a`, `of`, `w` or `na`, which belong with the word after them. */
export const SHORT_WORD_PATTERN = /^\p{L}{1,2}$/u

/**
 * What makes one way of dividing speech into cues worse than another; the
 * division with the lowest sum wins.
 */
export const CUE_COSTS = {
  /** Each cue, so there are no more than needed. */
  CUE: 2,
  ENDS_MID_CLAUSE: 4,
  ENDS_AT_CLAUSE: 1,
  /** Taken off when the speaker pauses after the cue. */
  PAUSE_RELIEF: 1,
  ENDS_WITH_SHORT_WORD: 1,
  /** A sentence ends inside the cue. */
  HOLDS_SENTENCE_END: 2.5,
  TOO_BRIEF: 4,
  /** Times the share by which reading the cue exceeds the comfortable speed. */
  TOO_FAST: 3,
  /** A few words cut off from the rest of their sentence. */
  ORPHAN: 2,
} as const
/** Shorter cues look cut off, unless they are a whole sentence. */
export const ORPHAN_MAX_LENGTH = 12

/** Stands in for no time at all when measuring how fast a cue must be read. */
export const SHORTEST_MEASURED_SECONDS = 0.01

/** What makes one way of breaking a cue into two lines worse than another. */
export const LINE_COSTS = {
  MID_CLAUSE: 1,
  SHORT_WORD: 1,
  IMBALANCE: 3,
} as const

/** Scripts written without spaces between words. */
export const UNSPACED_SCRIPTS_PATTERN =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

export const OPENING_PUNCTUATION_PATTERN = /^[\p{Ps}\p{Pi}]+$/u
/** How far ahead a word is looked for after others were not found, in letters. */
export const ALIGNMENT_LOOKAHEAD = 60
/** Shorter words are found by chance too often to be looked for ahead. */
export const MIN_SEARCHED_LENGTH = 3
/** How far outside its segment a word may be timed. */
export const SEGMENT_TOLERANCE_SECONDS = 1
