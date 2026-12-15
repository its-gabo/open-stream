import { VIDEO_CHAPTER_LIMITS, type VideoChapter } from "@workspace/shared"
import type { SectionChapters } from "../types/chapter-generation.types"
import { minSuggestedChapterSeconds } from "./chapter-length.utils"

const toTitle = (title: string) =>
  title
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, VIDEO_CHAPTER_LIMITS.TITLE_MAX_LENGTH)
    .trim()

/** A section's proposals as chapters, without those that start at another section's sentence or at none. */
function toSectionChapters({
  section,
  chapters,
}: SectionChapters): VideoChapter[] {
  const startsById = new Map(
    section.sentences
      .filter(
        ({ id }) =>
          id >= section.firstSentenceId && id <= section.lastSentenceId
      )
      .map(({ id, startSeconds }) => [id, startSeconds])
  )

  return chapters.flatMap(({ startLine, title }) => {
    const startSeconds = startsById.get(startLine)

    return startSeconds === undefined
      ? []
      : [
          {
            startSeconds: Math.round(startSeconds * 1000) / 1000,
            title: toTitle(title),
          },
        ]
  })
}

/** Joins the shortest chapters to the ones before them until the video accepts the rest. */
function dropShortestChapters(
  chapters: VideoChapter[],
  durationSeconds: number
): VideoChapter[] {
  const kept = [...chapters]

  while (kept.length > VIDEO_CHAPTER_LIMITS.MAX_PER_VIDEO) {
    const lengths = kept.map(
      ({ startSeconds }, index) =>
        (kept[index + 1]?.startSeconds ?? durationSeconds) - startSeconds
    )
    // The first chapter stays, as chapters must start at 0:00.
    const shortest = Math.min(...lengths.slice(1))

    kept.splice(lengths.indexOf(shortest, 1), 1)
  }

  return kept
}

/**
 * Turns what a model proposed for each section into chapters the video
 * accepts: sorted, the first at 0:00, later ones at the start of their
 * sentence and at least `minSuggestedChapterSeconds` long, titles trimmed
 * to the limit and empty ones left out.
 */
export function toSuggestedChapters(
  proposed: SectionChapters[],
  durationSeconds: number
): VideoChapter[] {
  const minSeconds = minSuggestedChapterSeconds(durationSeconds)
  const candidates = proposed
    .flatMap(toSectionChapters)
    .filter(({ title }) => title !== "")
    .sort((first, second) => first.startSeconds - second.startSeconds)
  const chapters: VideoChapter[] = []

  for (const candidate of candidates) {
    const previous = chapters.at(-1)

    if (!previous) {
      chapters.push({ ...candidate, startSeconds: 0 })
    } else if (
      candidate.startSeconds - previous.startSeconds >= minSeconds &&
      durationSeconds - candidate.startSeconds >= minSeconds
    ) {
      chapters.push(candidate)
    }
  }

  return dropShortestChapters(chapters, durationSeconds)
}
