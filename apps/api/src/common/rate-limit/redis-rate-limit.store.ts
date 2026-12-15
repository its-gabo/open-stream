import { Redis } from "ioredis"
import {
  RATE_LIMIT_KEY_PREFIX,
  RATE_LIMIT_REDIS_TIMEOUT_MS,
} from "./rate-limit.constants"
import type { RateLimitHit, RateLimitStore } from "./rate-limit.types"

/**
 * Counts a request and starts the window on the first one, in one round
 * trip. The expiry is set again if it is missing, so a counter never lives
 * forever.
 */
const HIT_SCRIPT = `
local count = redis.call("INCR", KEYS[1])
local ttl = redis.call("PTTL", KEYS[1])
if ttl < 0 then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`

/**
 * Fixed-window counters in Redis. Commands are not queued while Redis is
 * unreachable, so a hit then fails at once instead of holding the request.
 */
export class RedisRateLimitStore implements RateLimitStore {
  private readonly redis: Redis
  private connecting: Promise<void> | null = null

  constructor(
    url: string,
    private readonly keyPrefix = RATE_LIMIT_KEY_PREFIX
  ) {
    this.redis = new Redis(url, {
      lazyConnect: true,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: RATE_LIMIT_REDIS_TIMEOUT_MS,
      commandTimeout: RATE_LIMIT_REDIS_TIMEOUT_MS,
    })
    // Failures reach the caller of `hit`; without a listener ioredis prints each one.
    this.redis.on("error", () => {})
  }

  async hit(key: string, windowMs: number): Promise<RateLimitHit> {
    await this.ensureConnected()

    const [count, resetInMs] = (await this.redis.eval(
      HIT_SCRIPT,
      1,
      `${this.keyPrefix}${key}`,
      windowMs
    )) as [number, number]

    return { count, resetInMs }
  }

  async close() {
    if (this.redis.status === "wait") return

    await this.redis.quit().catch(() => this.redis.disconnect())
  }

  /** Connects on first use, so processes that never limit anything, like the worker, never connect. */
  private async ensureConnected() {
    if (this.redis.status !== "wait") return

    this.connecting ??= this.redis.connect().finally(() => {
      this.connecting = null
    })

    await this.connecting
  }
}
