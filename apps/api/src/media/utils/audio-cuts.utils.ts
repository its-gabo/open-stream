import {
  AUDIO_CUT,
  AUDIO_LEVEL_WINDOW_SECONDS,
  SILENT_LEVEL_DB,
} from "../constants/media.constants"

/** The level a line of ffmpeg's `ametadata` output carries, in dB; null for other lines. */
export function parseAudioLevelLine(line: string) {
  const value = line.match(/^lavfi\.astats\.Overall\.RMS_level=(.+)$/)?.[1]

  if (value === undefined) return null

  const level = Number(value)

  return Number.isFinite(level)
    ? Math.max(level, SILENT_LEVEL_DB)
    : SILENT_LEVEL_DB
}

/**
 * Where to cut sound so no piece is longer than `maxSeconds`: each cut is
 * in the middle of the quietest pause near the end of its piece. `levels`
 * holds one level for each `AUDIO_LEVEL_WINDOW_SECONDS`.
 */
export function findAudioCuts(levels: number[], maxSeconds: number) {
  const maxWindows = Math.floor(maxSeconds / AUDIO_LEVEL_WINDOW_SECONDS)
  const searchedWindows = Math.max(
    1,
    Math.floor(maxWindows * AUDIO_CUT.SEARCH_SHARE)
  )
  const pauseWindows = Math.min(
    searchedWindows,
    Math.round(AUDIO_CUT.PAUSE_SECONDS / AUDIO_LEVEL_WINDOW_SECONDS)
  )
  const cuts: number[] = []
  let pieceStart = 0

  while (levels.length - pieceStart > maxWindows) {
    const pieceEnd = pieceStart + maxWindows
    let quietest = { start: pieceEnd - pauseWindows, loudestLevel: Infinity }

    for (
      let start = pieceEnd - pauseWindows;
      start >= pieceEnd - searchedWindows;
      start--
    ) {
      const loudestLevel = Math.max(
        ...levels.slice(start, start + pauseWindows)
      )

      if (loudestLevel < quietest.loudestLevel) {
        quietest = { start, loudestLevel }
      }
    }

    pieceStart = quietest.start + Math.ceil(pauseWindows / 2)
    cuts.push(pieceStart * AUDIO_LEVEL_WINDOW_SECONDS)
  }

  return cuts
}
