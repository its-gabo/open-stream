import { Hono } from "hono"
import type { RateLimitModule } from "../../common/rate-limit/rate-limit.module"
import type { AuthModule } from "../auth.module"
import { createAuthEmailVerificationRouter } from "./auth-email-verification.router"
import { createAuthPasswordRouter } from "./auth-password.router"
import { createAuthRegistrationRouter } from "./auth-registration.router"
import { createAuthSessionRouter } from "./auth-session.router"

/** Every auth route is public; protect other features with `requireSession`. */
export function createAuthRouter(authModule: AuthModule & RateLimitModule) {
  const { rateLimiterService } = authModule

  return new Hono()
    .route(
      "/",
      createAuthRegistrationRouter(
        authModule.authRegistrationService,
        rateLimiterService
      )
    )
    .route(
      "/",
      createAuthSessionRouter(
        authModule.authSessionService,
        authModule.authCookieService,
        rateLimiterService
      )
    )
    .route(
      "/",
      createAuthPasswordRouter(
        authModule.authPasswordResetService,
        rateLimiterService
      )
    )
    .route(
      "/",
      createAuthEmailVerificationRouter(
        authModule.authEmailVerificationService,
        rateLimiterService
      )
    )
}
