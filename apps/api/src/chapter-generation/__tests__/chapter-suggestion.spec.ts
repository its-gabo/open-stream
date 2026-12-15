import { describe, expect, it } from "bun:test"

import { VIDEO_CHAPTER_LIMITS } from "@workspace/shared"

import { countTokens } from "gpt-tokenizer/encoding/o200k_base"

import {
  CHAPTER_GENERATION_INPUT_TOKEN_MARGIN,
  CHAPTER_GENERATION_INSTRUCTIONS,
  CHAPTER_GENERATION_REQUEST_OVERHEAD_TOKENS,
  TRANSCRIPT_SECTION_LAYOUT,
} from "../constants/chapter-generation.constants"
import {
  minSuggestedChapterSeconds,
  suggestedChapterCount,
} from "../utils/chapter-length.utils"
import {
  buildChapterPrompt,
  buildChapterRequests,
  estimatePromptTokens,
} from "../utils/chapter-prompt.utils"
import { toSuggestedChapters } from "../utils/chapter-suggestion.utils"
import {
  toTranscriptSections,
  toTranscriptSentences,
} from "../utils/chapter-transcript.utils"

const cue = (startSeconds: number, endSeconds: number, text: string) => ({
  startSeconds,
  endSeconds,
  text,
})

/** A sentence every `everySeconds`, each `characters` long. */
const createSentences = (
  count: number,
  { everySeconds = 10, characters = 20 } = {}
) =>
  Array.from({ length: count }, (_, index) => ({
    id: index + 1,
    startSeconds: index * everySeconds,
    text: "x".repeat(characters),
    pauseBeforeSeconds: null,
  }))

describe("toTranscriptSentences", () => {
  it("joins a sentence over its cues, without markup, starting at its first cue", () => {
    expect(
      toTranscriptSentences([
        cue(1, 3, "Hello <b>there</b>"),
        cue(3, 5, "&amp; welcome."),
        cue(5, 6, "   "),
        cue(6, 8, "<v Ana>Next topic.</v>"),
      ])
    ).toEqual([
      {
        id: 1,
        startSeconds: 1,
        text: "Hello there & welcome.",
        pauseBeforeSeconds: null,
      },
      { id: 2, startSeconds: 6, text: "Next topic.", pauseBeforeSeconds: null },
    ])
  })

  it("times a sentence that starts inside a cue by its place in the text", () => {
    const [, second] = toTranscriptSentences([
      cue(10, 20, "Done now. Next up."),
    ])

    expect(second!.text).toBe("Next up.")
    expect(second!.startSeconds).toBeCloseTo(10 + 10 * (10 / 18))
  })

  it("ends a sentence at a long pause and notes how long it was", () => {
    expect(
      toTranscriptSentences([cue(0, 2, "and so on"), cue(6, 8, "the kitchen")])
    ).toEqual([
      { id: 1, startSeconds: 0, text: "and so on", pauseBeforeSeconds: null },
      { id: 2, startSeconds: 6, text: "the kitchen", pauseBeforeSeconds: 4 },
    ])
  })

  it("splits speech without punctuation at cues", () => {
    const cues = Array.from({ length: 12 }, (_, index) =>
      cue(index * 5, index * 5 + 5, "words without an end")
    )

    expect(
      toTranscriptSentences(cues).map(({ startSeconds }) => startSeconds)
    ).toEqual([0, 15, 30, 45])
  })

  it("tells sentences apart in scripts without spaces", () => {
    expect(
      toTranscriptSentences([cue(0, 10, "今日は天気です。次へ行きます。")]).map(
        ({ text }) => text
      )
    ).toEqual(["今日は天気です。", "次へ行きます。"])
  })
})

describe("toTranscriptSections", () => {
  it("keeps a transcript that fits in one section", () => {
    const sentences = createSentences(3)

    expect(toTranscriptSections(sentences)).toEqual([
      {
        sentences,
        firstSentenceId: 1,
        lastSentenceId: 3,
        number: 1,
        sectionCount: 1,
      },
    ])
    expect(toTranscriptSections([])).toEqual([])
  })

  it("gives every sentence of a long transcript to one section, and shows sections their neighbors' edges", () => {
    const characters = 1_000
    const sentences = createSentences(250, { characters })
    const sections = toTranscriptSections(sentences)
    const ownIds = sections.flatMap(({ firstSentenceId, lastSentenceId }) =>
      Array.from(
        { length: lastSentenceId - firstSentenceId + 1 },
        (_, index) => firstSentenceId + index
      )
    )
    const overlap = TRANSCRIPT_SECTION_LAYOUT.OVERLAP_CHARACTERS / characters
    const [first, second] = sections

    expect(sections).toHaveLength(3)
    expect(ownIds).toEqual(sentences.map(({ id }) => id))
    expect(first!.sentences.at(-1)!.id).toBe(first!.lastSentenceId + overlap)
    expect(second!.sentences.at(0)!.id).toBe(second!.firstSentenceId - overlap)
  })
})

describe("chapter lengths", () => {
  it.each([
    { durationSeconds: 5, minSeconds: 10, min: 1, max: 1 },
    { durationSeconds: 2 * 60, minSeconds: 10, min: 1, max: 3 },
    { durationSeconds: 10 * 60, minSeconds: 30, min: 3, max: 6 },
    { durationSeconds: 60 * 60, minSeconds: 60, min: 8, max: 15 },
    { durationSeconds: 24 * 60 * 60, minSeconds: 60, min: 38, max: 50 },
  ])(
    "asks for $min to $max chapters of at least $minSeconds seconds in $durationSeconds seconds",
    ({ durationSeconds, minSeconds, min, max }) => {
      expect(minSuggestedChapterSeconds(durationSeconds)).toBe(minSeconds)
      expect(suggestedChapterCount(durationSeconds)).toEqual({ min, max })
    }
  )
})

describe("buildChapterPrompt", () => {
  const video = {
    title: "Cooking with Zofia",
    description: "Pierogi from scratch",
    durationSeconds: 3_900,
  }

  it("gives the video's context, how many chapters to write, and numbered sentences with their pauses", () => {
    const [request] = buildChapterRequests(video, [
      cue(1, 3, "Welcome."),
      cue(3_605, 3_608, "Now the dough."),
    ])

    expect(request!.prompt).toBe(
      [
        "Video title: Cooking with Zofia",
        "Video description: Pierogi from scratch",
        "The video lasts 1:05:00.",
        "Aim for 8 to 16 chapters, each at least 60 seconds long.",
        "The first chapter starts at line 1.",
        "",
        "Transcript:",
        "[1] (0:01) Welcome.",
        "(pause of 3602 seconds)",
        "[2] (1:00:05) Now the dough.",
      ].join("\n")
    )
  })

  it("tells the model which lines of a section are its own", () => {
    const [, second] = toTranscriptSections(
      createSentences(200, { characters: 1_000 })
    )
    const prompt = buildChapterPrompt({ ...video, description: null }, second!)

    expect(prompt).toContain("This is part 2 of 2")
    expect(prompt).toContain("only at lines 101 to 200")
    expect(prompt).toContain("Aim for 4 to 8 chapters")
    expect(prompt).not.toContain("The first chapter starts")
    expect(prompt).not.toContain("Video description")
  })

  it("has its tokens counted with OpenAI's tokenizer, plus a margin and the request's overhead", () => {
    const prompt = "Hello and welcome to the course."
    const counted =
      countTokens(CHAPTER_GENERATION_INSTRUCTIONS) + countTokens(prompt)

    expect(estimatePromptTokens(prompt)).toBe(
      Math.ceil(counted * CHAPTER_GENERATION_INPUT_TOKEN_MARGIN) +
        CHAPTER_GENERATION_REQUEST_OVERHEAD_TOKENS
    )
  })
})

describe("toSuggestedChapters", () => {
  const [section] = toTranscriptSections(createSentences(12))

  it("returns nothing when no proposal names a sentence", () => {
    expect(
      toSuggestedChapters(
        [
          {
            section: section!,
            chapters: [
              { startLine: 0, title: "Before" },
              { startLine: 1.5, title: "Between" },
              { startLine: 500, title: "Too late" },
            ],
          },
        ],
        120
      )
    ).toEqual([])
  })

  it("starts the first chapter at 0:00 and cuts long titles to the limit", () => {
    expect(
      toSuggestedChapters(
        [
          {
            section: section!,
            chapters: [{ startLine: 4, title: "x".repeat(300) }],
          },
        ],
        120
      )
    ).toEqual([
      {
        startSeconds: 0,
        title: "x".repeat(VIDEO_CHAPTER_LIMITS.TITLE_MAX_LENGTH),
      },
    ])
  })

  it("leaves out chapters that would be too short, the last one included", () => {
    expect(
      toSuggestedChapters(
        [
          {
            section: section!,
            chapters: [
              { startLine: 1, title: "Start" },
              { startLine: 5, title: "Middle" },
              { startLine: 12, title: "Goodbye" },
            ],
          },
        ],
        115
      ).map(({ title }) => title)
    ).toEqual(["Start", "Middle"])
  })

  it("takes a chapter in an overlap only from the section the sentence belongs to", () => {
    const [first, second] = toTranscriptSections(
      createSentences(200, { characters: 1_000 })
    )

    expect(
      toSuggestedChapters(
        [
          {
            section: first!,
            chapters: [
              { startLine: 1, title: "Start" },
              { startLine: 102, title: "Seen by the first" },
            ],
          },
          {
            section: second!,
            chapters: [
              { startLine: 99, title: "Seen by the second" },
              { startLine: 102, title: "Second half" },
            ],
          },
        ],
        2_000
      )
    ).toEqual([
      { startSeconds: 0, title: "Start" },
      { startSeconds: 1_010, title: "Second half" },
    ])
  })

  it("drops the shortest chapters, not the last ones, when there are too many", () => {
    const sentences = createSentences(61, { everySeconds: 100 })
    const chapters = toSuggestedChapters(
      [
        {
          section: toTranscriptSections(sentences)[0]!,
          chapters: sentences.map(({ id }) => ({
            startLine: id,
            title: `Chapter ${id}`,
          })),
        },
      ],
      6_500
    )

    expect(chapters).toHaveLength(VIDEO_CHAPTER_LIMITS.MAX_PER_VIDEO)
    expect(chapters.at(0)!.startSeconds).toBe(0)
    expect(chapters.at(-1)).toEqual({
      startSeconds: 6_000,
      title: "Chapter 61",
    })
  })
})
