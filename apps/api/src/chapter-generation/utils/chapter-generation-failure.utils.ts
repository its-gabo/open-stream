import { match } from "ts-pattern"
import { CHAPTER_GENERATION_FAILURES } from "../constants/chapter-generation.constants"
import { CHAPTER_GENERATION_ERRORS } from "../errors/chapter-generation.errors"
import type { ChapterGenerationFailure } from "../types/chapter-generation.types"

/** What the member is told when a provider could not write chapters. */
export const toChapterGenerationError = (failure: ChapterGenerationFailure) =>
  match(failure)
    .with(
      CHAPTER_GENERATION_FAILURES.PROVIDER_AUTH,
      () => CHAPTER_GENERATION_ERRORS.PROVIDER_AUTH_FAILED
    )
    .with(
      CHAPTER_GENERATION_FAILURES.PROVIDER_REJECTED,
      () => CHAPTER_GENERATION_ERRORS.PROVIDER_REJECTED
    )
    .with(
      CHAPTER_GENERATION_FAILURES.PROVIDER_UNREACHABLE,
      () => CHAPTER_GENERATION_ERRORS.PROVIDER_UNAVAILABLE
    )
    .with(
      CHAPTER_GENERATION_FAILURES.INVALID_ANSWER,
      () => CHAPTER_GENERATION_ERRORS.INVALID_ANSWER
    )
    .exhaustive()
