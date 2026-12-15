import { ChapterGenerationProviderError } from "../errors/chapter-generation-provider.error"
import type {
  ChapterProposal,
  ChapterRequest,
} from "../types/chapter-generation.types"

/**
 * The tokens finished requests used, as the provider counted them. An
 * answer without a count is taken to have used all it was allowed; a failed
 * request nothing, unless the provider said otherwise.
 */
export const sumTokensUsed = (
  outcomes: PromiseSettledResult<ChapterProposal>[],
  requests: ChapterRequest[],
  maxOutputTokens: number
) =>
  outcomes.reduce((sum, outcome, index) => {
    if (outcome.status === "fulfilled") {
      return (
        sum +
        (outcome.value.tokens ?? requests[index]!.inputTokens + maxOutputTokens)
      )
    }

    return outcome.reason instanceof ChapterGenerationProviderError
      ? sum + (outcome.reason.tokens ?? 0)
      : sum
  }, 0)
