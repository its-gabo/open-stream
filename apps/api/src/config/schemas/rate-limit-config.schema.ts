import { z } from "zod"
import { booleanEnvSchema } from "./env.schemas"

export const rateLimitConfigSchema = z.object({
  /** Turns every rate limit off, e.g. for load tests. */
  RATE_LIMIT_ENABLED: booleanEnvSchema.default(true),
  /**
   * Reverse proxies in front of the API that append to `X-Forwarded-For`.
   * 0 uses the connection's address and ignores the header, which clients can
   * forge; set 1 behind one proxy such as Caddy or nginx. Defaults to 0, but
   * production must set it: behind a proxy, 0 counts all visitors as one.
   */
  TRUSTED_PROXY_HOPS: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.coerce.number().int().min(0).max(5).optional()
  ),
})
