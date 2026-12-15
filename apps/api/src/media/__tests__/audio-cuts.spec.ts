import { describe, expect, it } from "bun:test"

import { findAudioCuts, parseAudioLevelLine } from "../utils/audio-cuts.utils"

/** Levels of speech at -20 dB with pauses at -50 dB, ten for each second. */
const speechWithPauses = (seconds: number, pauses: [number, number][]) =>
  Array.from({ length: seconds * 10 }, (_, index) =>
    pauses.some(([from, to]) => index >= from * 10 && index < to * 10)
      ? -50
      : -20
  )

describe("Audio cuts", () => {
  it("cuts in the middle of the pause nearest the end of each piece", () => {
    const cuts = findAudioCuts(
      speechWithPauses(250, [
        [50, 52],
        [93, 94],
        [96, 96.5],
        [190, 191],
      ]),
      100
    )

    expect(cuts).toHaveLength(2)
    expect(cuts[0]).toBeGreaterThan(96)
    expect(cuts[0]).toBeLessThan(96.5)
    expect(cuts[1]).toBeGreaterThan(190)
    expect(cuts[1]).toBeLessThan(191)
  })

  it("never leaves a piece longer than allowed, even without a pause", () => {
    const cuts = [0, ...findAudioCuts(speechWithPauses(1000, []), 100), 1000]

    cuts
      .slice(1)
      .forEach((cut, index) =>
        expect(cut - cuts[index]!).toBeLessThanOrEqual(100)
      )
  })

  it("leaves short sound whole", () => {
    expect(findAudioCuts(speechWithPauses(100, []), 100)).toEqual([])
  })

  it("reads ffmpeg's levels, digital silence included", () => {
    expect(
      [
        "frame:0    pts:0       pts_time:0",
        "lavfi.astats.Overall.RMS_level=-21.5",
        "lavfi.astats.Overall.RMS_level=-inf",
      ].map(parseAudioLevelLine)
    ).toEqual([null, -21.5, -100])
  })
})
