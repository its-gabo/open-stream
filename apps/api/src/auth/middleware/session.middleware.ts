import {
  activityActorOfUser,
  readActivityRequestSource,
} from "../../activity/utils/activity-actor.utils"
import type { MiddlewareHandler } from "hono"
import { DomainError } from "../../common/errors/domain-error"
import { enforceRateLimit } from "../../common/http/middleware/rate-limit.middleware"
import { RATE_LIMIT_POLICIES } from "../../common/rate-limit/rate-limit.constants"
import type { RateLimiterService } from "../../common/rate-limit/rate-limiter.service"
import { AUTH_ERRORS } from "../errors/auth.errors"
import type { AuthCookieService } from "../services/auth-cookie.service"
import type { AuthSessionService } from "../services/auth-session.service"
import type { AuthenticatedEnv } from "../types/auth.types"
import { isUploadOrPlaybackPath } from "../utils/session-rate-limit.utils"

/**
 * Rejects requests without a valid session cookie and exposes the session
 * to handlers as `c.get("authSession")`, and the member as `c.get("activityActor")`.
 * Each user may then make a number of requests a minute, besides uploads and playback.
 */
export const requireSession =
  (
    authSessionService: AuthSessionService,
    authCookieService: AuthCookieService,
    rateLimiterService: RateLimiterService
  ): MiddlewareHandler<AuthenticatedEnv> =>
  async (c, next) => {
    // Routers sharing a path each apply this; the first one has done the work.
    if (c.get("authSession")) return next()

    const session = await authSessionService.getSession(
      authCookieService.readSessionToken(c)
    )

    if (!session) throw new DomainError(AUTH_ERRORS.SESSION_REQUIRED)

    const limited = isUploadOrPlaybackPath(c.req.path)
      ? null
      : await enforceRateLimit(
          c,
          rateLimiterService,
          RATE_LIMIT_POLICIES.SESSION_REQUESTS_PER_USER,
          session.userId
        )

    if (limited) return limited

    c.set("authSession", session)
    c.set(
      "activityActor",
      activityActorOfUser(session, readActivityRequestSource(c))
    )

    await next()
  }
