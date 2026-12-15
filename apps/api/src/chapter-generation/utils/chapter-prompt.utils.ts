import { countTokens } from "gpt-tokenizer/encoding/o200k_base"
import type { CaptionCue } from "../../captions/types/captions.types"
import {
  CHAPTER_GENERATION_INPUT_TOKEN_MARGIN,
  CHAPTER_GENERATION_INSTRUCTIONS,
  CHAPTER_GENERATION_REQUEST_OVERHEAD_TOKENS,
} from "../constants/chapter-generation.constants"
import type {
  ChapterRequest,
  ChapteredVideo,
  TranscriptSection,
  TranscriptSentence,
} from "../types/chapter-generation.types"
import {
  minSuggestedChapterSeconds,
  suggestedChapterCount,
} from "./chapter-length.utils"
import {
  toTranscriptSections,
  toTranscriptSentences,
} from "./chapter-transcript.utils"

/** `M:SS`, or `H:MM:SS` from an hour on. */
function formatClockTime(seconds: number) {
  const wholeSeconds = Math.floor(seconds)
  const hours = Math.floor(wholeSeconds / 3600)
  const minutes = Math.floor((wholeSeconds % 3600) / 60)
  const remainder = String(wholeSeconds % 60).padStart(2, "0")

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}`
    : `${minutes}:${remainder}`
}

const formatSentence = ({
  id,
  startSeconds,
  text,
  pauseBeforeSeconds,
}: TranscriptSentence) => {
  const line = `[${id}] (${formatClockTime(startSeconds)}) ${text}`

  return pauseBeforeSeconds === null
    ? line
    : `(pause of ${Math.round(pauseBeforeSeconds)} seconds)\n${line}`
}

/** How many chapters a section should get: its share of the video's. */
function describeChapterCount(durationSeconds: number, sectionCount: number) {
  const { min, max } = suggestedChapterCount(durationSeconds)
  const fewest = Math.max(1, Math.floor(min / sectionCount))
  const most = Math.max(fewest, Math.ceil(max / sectionCount))

  return `Aim for ${fewest} to ${most} chapters, each at least ${minSuggestedChapterSeconds(durationSeconds)} seconds long.`
}

const describeSection = ({
  number,
  sectionCount,
  firstSentenceId,
  lastSentenceId,
}: TranscriptSection) =>
  [
    `This is part ${number} of ${sectionCount} of the transcript. Start chapters only at lines ${firstSentenceId} to ${lastSentenceId}; the lines around them are context.`,
    ...(number > 1
      ? ["The part may begin in the middle of a topic, which needs no chapter."]
      : []),
  ].join(" ")

/** What the model is asked about one section, after `CHAPTER_GENERATION_INSTRUCTIONS`. */
export const buildChapterPrompt = (
  { title, description, durationSeconds }: ChapteredVideo,
  section: TranscriptSection
) =>
  [
    `Video title: ${title}`,
    ...(description ? [`Video description: ${description}`] : []),
    `The video lasts ${formatClockTime(durationSeconds)}.`,
    describeChapterCount(durationSeconds, section.sectionCount),
    ...(section.number === 1
      ? [`The first chapter starts at line ${section.firstSentenceId}.`]
      : []),
    ...(section.sectionCount > 1 ? [describeSection(section)] : []),
    "",
    "Transcript:",
    ...section.sentences.map(formatSentence),
  ].join("\n")

/**
 * The tokens a model reads for `prompt`, counted with OpenAI's o200k
 * tokenizer: its instructions and text, the request's framing and schema,
 * and a margin for servers that split text differently.
 */
export const estimatePromptTokens = (prompt: string) =>
  Math.ceil(
    (countTokens(CHAPTER_GENERATION_INSTRUCTIONS) + countTokens(prompt)) *
      CHAPTER_GENERATION_INPUT_TOKEN_MARGIN
  ) + CHAPTER_GENERATION_REQUEST_OVERHEAD_TOKENS

/** What to ask a model to get chapters for a whole video, one request per section; none when the track says nothing. */
export const buildChapterRequests = (
  video: ChapteredVideo,
  cues: CaptionCue[]
): ChapterRequest[] =>
  toTranscriptSections(toTranscriptSentences(cues)).map((section) => {
    const prompt = buildChapterPrompt(video, section)

    return { section, prompt, inputTokens: estimatePromptTokens(prompt) }
  })
