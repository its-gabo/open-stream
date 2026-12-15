import { isIPv6 } from "node:net"
import type { Context } from "hono"

type SocketAddressReader = {
  requestIP?: (request: Request) => { address: string } | null
}

/** The peer of the TCP connection, which Bun passes to `fetch` as the server; null in-process, e.g. in tests. */
const readSocketAddress = (c: Context): string | null => {
  const server = c.env as SocketAddressReader | undefined

  if (typeof server?.requestIP !== "function") return null

  return server.requestIP(c.req.raw)?.address || null
}

/**
 * The address of the client, trusting `trustedProxyHops` reverse proxies in
 * front of the API. Each proxy appends the address it received the request
 * from to `X-Forwarded-For`, so the client is the entry that many places from
 * the end; entries before it were sent by the client and can be anything.
 * With no trusted proxies the header is ignored and the socket peer is used.
 */
export const readClientIp = (
  c: Context,
  trustedProxyHops: number
): string | null => {
  if (trustedProxyHops === 0) return readSocketAddress(c)

  const forwarded = (c.req.header("x-forwarded-for") ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)

  return forwarded.at(-trustedProxyHops) ?? forwarded[0] ?? readSocketAddress(c)
}

/** The eight groups of a valid IPv6 address, without leading zeros. */
const readIpv6Groups = (address: string) => {
  const canonical = new URL(`http://[${address}]`).hostname.slice(1, -1)
  const [head = "", tail] = canonical.split("::")
  const headGroups = head ? head.split(":") : []
  const tailGroups = tail ? tail.split(":") : []
  const omitted = Array<string>(8 - headGroups.length - tailGroups.length).fill(
    "0"
  )

  return [...headGroups, ...omitted, ...tailGroups]
}

/**
 * What a client is counted by under rate limits. One IPv6 client usually
 * holds a whole /64 and can send each request from another address of it, so
 * the /64 is counted. IPv4 addresses written as IPv6 count as IPv4.
 */
export const toRateLimitAddress = (clientIp: string): string => {
  const [address = clientIp] = clientIp.split("%")

  if (!isIPv6(address)) return clientIp

  const groups = readIpv6Groups(address)
  const isIpv4Mapped =
    groups.slice(0, 5).every((group) => group === "0") && groups[5] === "ffff"

  if (isIpv4Mapped) {
    return groups
      .slice(6)
      .map((group) => Number.parseInt(group, 16))
      .flatMap((value) => [value >> 8, value & 0xff])
      .join(".")
  }

  return `${groups.slice(0, 4).join(":")}::/64`
}
