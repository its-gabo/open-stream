import { createHash } from "node:crypto"
import type { Logger } from "../logging/logger"
import { toError } from "../utils/error.utils"
import { RATE_LIMIT_FAILURE_LOG_INTERVAL_MS } from "./rate-limit.constants"
import type {
  RateLimitDecision,
  RateLimitHit,
  RateLimitPolicy,
  RateLimitStore,
} from "./rate-limit.types"

/**
 * Counts requests against policies. Without a store, i.e. with rate limiting
 * turned off, nothing is counted. When the store fails the request is let
 * through: an outage of Redis must not stop sign-ins or playback.
 */
export class RateLimiterService {
  private lastFailureLoggedAt = Number.NEGATIVE_INFINITY

  constructor(
    private readonly store: RateLimitStore | null,
    private readonly logger: Logger
  ) {}

  /**
   * Counts one request of `identifier`, e.g. an address, under `policy`; the
   * key's `limit` may replace the policy's. Null when nothing was counted.
   */
  async consume(
    policy: RateLimitPolicy,
    identifier: string,
    limit: number = policy.limit
  ): Promise<RateLimitDecision | null> {
    const hit = await this.askStore((store) =>
      store.hit(toCounterKey(policy, identifier), policy.windowMs)
    )

    return (
      hit && {
        allowed: hit.count <= limit,
        limit,
        remaining: Math.max(0, limit - hit.count),
        resetInMs: hit.resetInMs,
      }
    )
  }

  close() {
    return this.store?.close() ?? Promise.resolve()
  }

  /** Null without a store, or when it fails. */
  private async askStore(
    ask: (store: RateLimitStore) => Promise<RateLimitHit>
  ) {
    if (!this.store) return null

    try {
      return await ask(this.store)
    } catch (error) {
      this.logFailure(error)

      return null
    }
  }

  private logFailure(error: unknown) {
    const now = Date.now()

    if (now - this.lastFailureLoggedAt < RATE_LIMIT_FAILURE_LOG_INTERVAL_MS) {
      return
    }

    this.lastFailureLoggedAt = now
    this.logger.warn("Rate limits are not applied: their store failed", {
      error: toError(error),
    })
  }
}

const toCounterKey = (policy: RateLimitPolicy, identifier: string) =>
  `${policy.name}:${hashIdentifier(identifier)}`

/** Keys hold no addresses or emails in the clear. */
const hashIdentifier = (identifier: string) =>
  createHash("sha256").update(identifier).digest("base64url").slice(0, 32)
