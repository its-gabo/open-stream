import type { MiddlewareHandler } from "hono"
import { readClientIp } from "../client-ip.utils"

declare module "hono" {
  interface ContextVariableMap {
    /** The client address, read once per request; null when it cannot be known. */
    clientIp: string | null
  }
}

/** Exposes `c.var.clientIp` to everything after it, trusting `trustedProxyHops` proxies. */
export const resolveClientIp =
  (trustedProxyHops: number): MiddlewareHandler =>
  async (c, next) => {
    c.set("clientIp", readClientIp(c, trustedProxyHops))

    await next()
  }
