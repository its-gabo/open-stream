import {
  activityActorOfApiKey,
  readActivityRequestSource,
} from "../../activity/utils/activity-actor.utils"
import { DomainError } from "../../common/errors/domain-error"
import { toRateLimitAddress } from "../../common/http/client-ip.utils"
import { enforceRateLimit } from "../../common/http/middleware/rate-limit.middleware"
import { RATE_LIMIT_POLICIES } from "../../common/rate-limit/rate-limit.constants"
import type { RateLimiterService } from "../../common/rate-limit/rate-limiter.service"
import type { LibraryApiKeyScope } from "@workspace/shared"
import type { Context, MiddlewareHandler } from "hono"
import { LIBRARY_ERRORS } from "../errors/libraries.errors"
import type { LibraryApiAccessService } from "../services/library-api-access.service"
import type { LibraryApiEnv } from "../types/libraries.types"
import { readBearerApiKey } from "../utils/library-api.utils"

type LibraryApiKeyGuardOptions = {
  /** Which requests count against the key's `requestsPerMinute`; all by default. Refused ones always do. */
  isCounted?: (c: Context<LibraryApiEnv>) => boolean
}

/** Middleware that lets a library API request through only with a key holding `requiredScope`. */
export type RequireLibraryApiKey = (
  requiredScope: LibraryApiKeyScope,
  options?: LibraryApiKeyGuardOptions
) => MiddlewareHandler<LibraryApiEnv>

const isInvalidApiKeyError = (error: unknown) =>
  error instanceof DomainError &&
  error.definition.code === LIBRARY_ERRORS.API_KEY_INVALID.code

/**
 * Authenticates library API requests: the `:libraryId` param must name the
 * library whose key is sent as `Authorization: Bearer <key>`, and the key must
 * hold the route's scope. Each key may then make its own `requestsPerMinute`.
 * An address that keeps sending invalid keys gets 429 for those, while valid
 * keys sent from it keep working.
 * Exposes `c.get("library")`, `c.get("apiKey")` and `c.get("activityActor")`.
 */
export const createLibraryApiKeyGuard =
  (
    libraryApiAccessService: LibraryApiAccessService,
    rateLimiterService: RateLimiterService
  ): RequireLibraryApiKey =>
  (requiredScope, { isCounted = () => true } = {}) =>
  async (c, next) => {
    const authentication = await libraryApiAccessService
      .authenticateLibrary(
        c.req.param("libraryId") ?? "",
        readBearerApiKey(c.req.header("authorization"))
      )
      .catch(async (error: unknown) => {
        const { clientIp } = c.var
        const refused =
          clientIp && isInvalidApiKeyError(error)
            ? await enforceRateLimit(
                c,
                rateLimiterService,
                RATE_LIMIT_POLICIES.INVALID_LIBRARY_API_KEYS_PER_IP,
                toRateLimitAddress(clientIp)
              )
            : null

        if (refused) return refused

        throw error
      })

    if (authentication instanceof Response) return authentication

    const { library, apiKey } = authentication
    const refusal = libraryApiAccessService.findAccessRefusal(
      authentication,
      requiredScope
    )
    const limited =
      refusal || isCounted(c)
        ? await enforceRateLimit(
            c,
            rateLimiterService,
            RATE_LIMIT_POLICIES.LIBRARY_API_KEY,
            apiKey.id,
            apiKey.requestsPerMinute
          )
        : null

    if (limited) return limited
    if (refusal) throw refusal

    await libraryApiAccessService.recordApiKeyUse(apiKey)

    c.set("library", library)
    c.set("apiKey", apiKey)
    c.set(
      "activityActor",
      activityActorOfApiKey(apiKey, readActivityRequestSource(c))
    )

    await next()
  }
