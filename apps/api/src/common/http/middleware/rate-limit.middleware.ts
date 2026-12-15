import type { Context, Env, MiddlewareHandler } from "hono"
import { RATE_LIMIT_HEADERS } from "../../rate-limit/rate-limit.constants"
import type { RateLimiterService } from "../../rate-limit/rate-limiter.service"
import type {
  RateLimitDecision,
  RateLimitPolicy,
} from "../../rate-limit/rate-limit.types"
import { toRateLimitAddress } from "../client-ip.utils"
import { HTTP_ERROR_RESPONSES } from "../errors/http-error.constants"

/** What a request is counted by under a policy; null counts nothing. */
export type RateLimitKeyReader<E extends Env = Env> = (
  c: Context<E>
) => string | null | Promise<string | null>

const toSeconds = (ms: number) => Math.max(1, Math.ceil(ms / 1000))

/** The fewest requests left under any policy already applied to a request. */
const remainingByRequest = new WeakMap<Request, number>()

/**
 * Sets the `RateLimit-*` headers, keeping those of the policy closest to its
 * limit when a route has several.
 */
const setRateLimitHeaders = <E extends Env>(
  c: Context<E>,
  decision: RateLimitDecision
) => {
  const fewest = remainingByRequest.get(c.req.raw)

  if (fewest !== undefined && fewest <= decision.remaining) return

  remainingByRequest.set(c.req.raw, decision.remaining)
  c.header(RATE_LIMIT_HEADERS.LIMIT, String(decision.limit))
  c.header(RATE_LIMIT_HEADERS.REMAINING, String(decision.remaining))
  c.header(RATE_LIMIT_HEADERS.RESET, String(toSeconds(decision.resetInMs)))
}

const refuseRequest = <E extends Env>(
  c: Context<E>,
  decision: RateLimitDecision
) => {
  setRateLimitHeaders(c, decision)
  c.header(
    RATE_LIMIT_HEADERS.RETRY_AFTER,
    String(toSeconds(decision.resetInMs))
  )

  return c.json(HTTP_ERROR_RESPONSES.RATE_LIMITED, 429)
}

/**
 * Counts the request under `policy` and answers 429 with `Retry-After` once
 * the key is over the limit; `limit` may replace the policy's. Null lets the
 * request continue.
 */
export async function enforceRateLimit<E extends Env>(
  c: Context<E>,
  rateLimiter: RateLimiterService,
  policy: RateLimitPolicy,
  identifier: string,
  limit?: number
): Promise<Response | null> {
  const decision = await rateLimiter.consume(policy, identifier, limit)

  if (!decision) return null
  if (!decision.allowed) return refuseRequest(c, decision)

  setRateLimitHeaders(c, decision)

  return null
}

/** Limits the route under `policy`, counting each request by `readKey`. */
export const rateLimit =
  <E extends Env = Env>(
    rateLimiter: RateLimiterService,
    policy: RateLimitPolicy,
    readKey: RateLimitKeyReader<E>
  ): MiddlewareHandler<E> =>
  async (c, next) => {
    const identifier = await readKey(c)
    const limited =
      identifier === null
        ? null
        : await enforceRateLimit(c, rateLimiter, policy, identifier)

    if (limited) return limited

    await next()
  }

/** The client address as limits count it; null when it is unknown. */
const readRateLimitAddress = (c: Context) =>
  c.var.clientIp ? toRateLimitAddress(c.var.clientIp) : null

/** Ids match in any letter case, so each must count as one key in all of them. */
const readIdParam = (c: Context, param: string) =>
  c.req.param(param)?.toLowerCase() ?? null

/** The client address. */
export const byClientIp = (c: Context) => readRateLimitAddress(c)

/** The client address with an id in the route, e.g. the video a view is of. */
export const byClientIpAndParam =
  (param: string): RateLimitKeyReader =>
  (c) => {
    const address = readRateLimitAddress(c)

    return address ? `${address}|${readIdParam(c, param) ?? ""}` : null
  }

/** An id in the route alone, e.g. the view whose progress is reported. */
export const byParam =
  (param: string): RateLimitKeyReader =>
  (c) =>
    readIdParam(c, param)

/** The email in the JSON body, compared without case; null without one. */
const readBodyEmail = async (c: Context) => {
  const body: unknown = await c.req.json().catch(() => null)
  const email =
    body && typeof body === "object" && "email" in body ? body.email : null

  return typeof email === "string" && email.trim()
    ? email.trim().toLowerCase()
    : null
}

/** The client address with the email in the JSON body. */
export const byClientIpAndBodyEmail: RateLimitKeyReader = async (c) => {
  const address = readRateLimitAddress(c)
  const email = await readBodyEmail(c)

  return address && email ? `${address}|${email}` : null
}
