import { describe, expect, it } from "bun:test"
import { Hono } from "hono"

import { createLogCapture } from "../../../test/helpers/log-capture"
import { readClientIp, toRateLimitAddress } from "../http/client-ip.utils"
import { Logger } from "../logging/logger"
import { RateLimiterService } from "../rate-limit/rate-limiter.service"
import {
  CLIENT_IP_CASES,
  RATE_LIMIT_ADDRESS_CASES,
} from "./rate-limit.scenarios"

import type { RateLimitStore } from "../rate-limit/rate-limit.types"

const SOCKET_ADDRESS = "192.0.2.10"

/** Answers with the client address as `readClientIp` reads it, from a Bun-like server env. */
const readIp = async (
  trustedProxyHops: number,
  forwardedFor?: string,
  withSocket = true
) => {
  const app = new Hono().get("/", (c) =>
    c.text(readClientIp(c, trustedProxyHops) ?? "unknown")
  )
  const env = withSocket
    ? { requestIP: () => ({ address: SOCKET_ADDRESS }) }
    : undefined
  const response = await app.request(
    "/",
    { headers: forwardedFor ? { "x-forwarded-for": forwardedFor } : {} },
    env
  )

  return response.text()
}

/** Counts in memory, like Redis would. */
const createMemoryStore = (): RateLimitStore => {
  const counts = new Map<string, number>()

  return {
    async hit(key, windowMs) {
      const count = (counts.get(key) ?? 0) + 1

      counts.set(key, count)

      return { count, resetInMs: windowMs }
    },
    close: async () => {},
  }
}

const SILENT_LOGGER = new Logger({
  level: "silent",
  format: "json",
  useColor: false,
  sink: { write: () => {} },
})

const POLICY = { name: "test", limit: 2, windowMs: 60_000 }

describe("client address", () => {
  it.each(CLIENT_IP_CASES)(
    "reads $description",
    async ({ trustedProxyHops, forwardedFor, expected }) => {
      expect(await readIp(trustedProxyHops, forwardedFor)).toBe(expected)
    }
  )

  it("is unknown without a connection or a trusted header", async () => {
    expect(await readIp(0, "203.0.113.7", false)).toBe("unknown")
    expect(await readIp(1, undefined, false)).toBe("unknown")
  })
})

describe("rate limit address", () => {
  it.each(RATE_LIMIT_ADDRESS_CASES)(
    "counts $clientIp as $expected",
    ({ clientIp, expected }) => {
      expect(toRateLimitAddress(clientIp)).toBe(expected)
    }
  )
})

describe("rate limiter", () => {
  it("allows requests up to the limit and refuses the rest", async () => {
    const limiter = new RateLimiterService(createMemoryStore(), SILENT_LOGGER)

    const decisions = [
      await limiter.consume(POLICY, "a"),
      await limiter.consume(POLICY, "a"),
      await limiter.consume(POLICY, "a"),
    ]

    expect(decisions.map((decision) => decision?.allowed)).toEqual([
      true,
      true,
      false,
    ])
    expect(decisions.map((decision) => decision?.remaining)).toEqual([1, 0, 0])
    expect((await limiter.consume(POLICY, "b"))?.allowed).toBe(true)
  })

  it("lets a key's own limit replace the policy's", async () => {
    const limiter = new RateLimiterService(createMemoryStore(), SILENT_LOGGER)

    await limiter.consume(POLICY, "a", 3)
    await limiter.consume(POLICY, "a", 3)

    expect(await limiter.consume(POLICY, "a", 3)).toMatchObject({
      allowed: true,
      limit: 3,
      remaining: 0,
    })
  })

  it("counts nothing when turned off", async () => {
    const limiter = new RateLimiterService(null, SILENT_LOGGER)

    expect(await limiter.consume(POLICY, "a")).toBeNull()
  })

  it("lets requests through when its store fails, logging that once a minute", async () => {
    const logs = createLogCapture()
    const failingStore: RateLimitStore = {
      hit: () => Promise.reject(new Error("Connection is closed.")),
      close: async () => {},
    }
    const limiter = new RateLimiterService(
      failingStore,
      new Logger({
        level: "warn",
        format: "json",
        useColor: false,
        sink: logs.sink,
      })
    )

    expect(await limiter.consume(POLICY, "a")).toBeNull()
    expect(await limiter.consume(POLICY, "a")).toBeNull()
    expect(logs.lines).toHaveLength(1)
    expect(logs.linesWith("Rate limits are not applied")).toHaveLength(1)
  })
})
