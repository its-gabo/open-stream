import type { AppConfig } from "../../config/app.config"
import type { Logger } from "../logging/logger"
import { RateLimiterService } from "./rate-limiter.service"
import type { RateLimitStore } from "./rate-limit.types"
import { RedisRateLimitStore } from "./redis-rate-limit.store"

export type RateLimitModuleDependencies = {
  config: Pick<AppConfig, "RATE_LIMIT_ENABLED" | "REDIS_URL">
  logger: Logger
  /** Replaces the Redis store, e.g. in tests. */
  rateLimitStore?: RateLimitStore
}

export function createRateLimitModule({
  config,
  logger,
  rateLimitStore,
}: RateLimitModuleDependencies) {
  const store = config.RATE_LIMIT_ENABLED
    ? (rateLimitStore ?? new RedisRateLimitStore(config.REDIS_URL))
    : null

  return {
    rateLimiterService: new RateLimiterService(
      store,
      logger.child("rate-limit")
    ),
  }
}

export type RateLimitModule = ReturnType<typeof createRateLimitModule>
