/** How many requests one key may make per window, e.g. sign-ins per address. */
export type RateLimitPolicy = {
  /** Names the counter, so policies never share one. */
  name: string
  limit: number
  windowMs: number
}

/** A counter after one more request was counted. */
export type RateLimitHit = {
  count: number
  /** Until the window ends and the counter starts again. */
  resetInMs: number
}

/** Where counters live; shared by every API instance so their limits add up. */
export interface RateLimitStore {
  hit(key: string, windowMs: number): Promise<RateLimitHit>
  close(): Promise<void>
}

export type RateLimitDecision = {
  allowed: boolean
  limit: number
  remaining: number
  resetInMs: number
}
