import { VIDEO_CHAPTER_LIMITS } from "@workspace/shared"
import { SUGGESTED_CHAPTER_LENGTH } from "../constants/chapter-generation.constants"
import type { ChapterCountRange } from "../types/chapter-generation.types"

/** The shortest chapter worth suggesting: longer in longer videos, within `SUGGESTED_CHAPTER_LENGTH`. */
export const minSuggestedChapterSeconds = (durationSeconds: number) =>
  Math.min(
    SUGGESTED_CHAPTER_LENGTH.LONG_VIDEO_MIN_SECONDS,
    Math.max(
      SUGGESTED_CHAPTER_LENGTH.MIN_SECONDS,
      Math.round(durationSeconds * SUGGESTED_CHAPTER_LENGTH.MIN_VIDEO_SHARE)
    )
  )

/**
 * How many chapters viewers expect of a video this long. It grows with the
 * square root of the length, as longer videos have longer chapters too:
 * 3 to 6 for 10 minutes, 8 to 15 for an hour.
 */
export function suggestedChapterCount(
  durationSeconds: number
): ChapterCountRange {
  const root = Math.sqrt(durationSeconds / 60)
  const toAllowedCount = (count: number) =>
    Math.min(VIDEO_CHAPTER_LIMITS.MAX_PER_VIDEO, Math.max(1, Math.round(count)))

  return { min: toAllowedCount(root), max: toAllowedCount(root * 2) }
}
