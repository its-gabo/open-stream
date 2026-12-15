import { describe, expect, it } from "bun:test"

import { CAPTION_TIMING } from "../constants/transcript.constants"
import { buildTranscriptCues } from "../utils/transcript-cues.utils"

import type { TranscriptWord } from "../types/captions.types"

/** Words said back to back, each letter taking the same time. */
const speak = (
  text: string,
  { from = 0, lettersPerSecond = 14 } = {}
): TranscriptWord[] => {
  let startSeconds = from

  return text.split(" ").map((word) => {
    const endSeconds = startSeconds + word.length / lettersPerSecond
    const spoken = {
      text: word,
      startSeconds,
      endSeconds,
      startsWithSpace: true,
    }

    startSeconds = endSeconds + 0.05

    return spoken
  })
}

const build = (words: TranscriptWord[], language = "en") =>
  buildTranscriptCues(words, { durationSeconds: 600, language })

describe("Transcript cues", () => {
  it("ends cues at sentences and clauses, in two balanced lines", () => {
    const cues = build(
      speak(
        "Welcome back to the course. Today we are going to look at how adaptive streaming works, and why almost every video platform uses it."
      )
    )

    expect(cues.map(({ text }) => text)).toEqual([
      "Welcome back to the course.",
      "Today we are going to look\nat how adaptive streaming works,",
      "and why almost every\nvideo platform uses it.",
    ])
  })

  it("keeps every word and every limit in fast speech without punctuation", () => {
    const text = Array(30)
      .fill("so then we went to see what it was all about and it was great")
      .join(" ")
    const cues = build(speak(text, { lettersPerSecond: 30 }))

    expect(cues.map((cue) => cue.text.replace(/\n/g, " ")).join(" ")).toBe(text)

    for (const [index, cue] of cues.entries()) {
      const seconds = cue.endSeconds - cue.startSeconds
      const lines = cue.text.split("\n")

      expect(lines.length).toBeLessThanOrEqual(2)
      expect(lines.every((line) => line.length <= 42)).toBe(true)
      expect(seconds).toBeGreaterThanOrEqual(CAPTION_TIMING.MIN_SECONDS - 0.001)
      expect(seconds).toBeLessThanOrEqual(CAPTION_TIMING.MAX_SECONDS)

      if (cues[index + 1]) {
        expect(
          cues[index + 1]!.startSeconds - cue.endSeconds
        ).toBeGreaterThanOrEqual(CAPTION_TIMING.GAP_SECONDS - 0.001)
      }
    }
  })

  it("does not carry a cue across a long pause", () => {
    const cues = build([
      ...speak("And then"),
      ...speak("it stopped.", { from: 5 }),
    ])

    expect(cues.map(({ text }) => text)).toEqual(["And then", "it stopped."])
    expect(cues[1]!.startSeconds).toBe(5)
  })

  it("keeps a cue up long enough to read when silence follows", () => {
    const [cue] = build(
      speak("Extraordinarily complicated terminology.", {
        lettersPerSecond: 40,
      })
    )

    expect(cue!.endSeconds - cue!.startSeconds).toBeCloseTo(
      cue!.text.length / 20
    )
  })

  it("lays out Japanese in short lines without spaces", () => {
    const words = [
      "今日は",
      "新しい",
      "機能を",
      "一つずつ",
      "紹介します。",
    ].map((text, index) => ({
      text,
      startSeconds: index,
      endSeconds: index + 0.9,
      startsWithSpace: false,
    }))
    const cues = build(words, "ja")

    expect(cues.map(({ text }) => text.replace("\n", "")).join("")).toBe(
      "今日は新しい機能を一つずつ紹介します。"
    )
    expect(
      cues
        .flatMap(({ text }) => text.split("\n"))
        .every((line) => line.length <= 16)
    ).toBe(true)
  })

  it("orders words, escapes them, and drops blank ones and those after the end", () => {
    const word = (text: string, startSeconds: number, endSeconds: number) => ({
      text,
      startSeconds,
      endSeconds,
      startsWithSpace: true,
    })

    expect(
      buildTranscriptCues(
        [
          word("<one>.", 5, 7),
          word("First.", 0, 2),
          word("  ", 8, 9),
          word("Late.", 12, 13),
        ],
        { durationSeconds: 10, language: "en" }
      )
    ).toEqual([
      { startSeconds: 0, endSeconds: 2, text: "First." },
      { startSeconds: 5, endSeconds: 7, text: "&lt;one&gt;." },
    ])
  })

  it("gives words timed on top of each other cues that can still be seen", () => {
    const text = Array(40).fill("overlapping").join(" ")
    const cues = build(
      speak(text).map((word) => ({ ...word, startSeconds: 3, endSeconds: 3 }))
    )

    expect(cues.map((cue) => cue.text.replace(/\n/g, " ")).join(" ")).toBe(text)
  })
})
