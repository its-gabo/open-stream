import { RATE_LIMIT_POLICIES } from "../rate-limit/rate-limit.constants"

/** How the client address is read, with the connection's peer at 192.0.2.10. */
export const CLIENT_IP_CASES = [
  {
    description: "the connection's peer when no proxy is trusted",
    trustedProxyHops: 0,
    forwardedFor: "203.0.113.7",
    expected: "192.0.2.10",
  },
  {
    description: "the entry the one trusted proxy appended",
    trustedProxyHops: 1,
    forwardedFor: "198.51.100.66, 203.0.113.7",
    expected: "203.0.113.7",
  },
  {
    description: "the entry before the last of two trusted proxies",
    trustedProxyHops: 2,
    forwardedFor: "198.51.100.66, 203.0.113.7, 10.0.0.2",
    expected: "203.0.113.7",
  },
  {
    description:
      "the first entry when there are fewer than the trusted proxies",
    trustedProxyHops: 2,
    forwardedFor: "203.0.113.7",
    expected: "203.0.113.7",
  },
  {
    description: "the connection's peer when a trusted proxy sent no header",
    trustedProxyHops: 1,
    forwardedFor: undefined,
    expected: "192.0.2.10",
  },
] as const

/** What addresses are counted by under rate limits. */
export const RATE_LIMIT_ADDRESS_CASES = [
  { clientIp: "203.0.113.7", expected: "203.0.113.7" },
  { clientIp: "2001:db8:1:2:3:4:5:6", expected: "2001:db8:1:2::/64" },
  { clientIp: "2001:DB8:1:2::9", expected: "2001:db8:1:2::/64" },
  { clientIp: "2001:0db8:0001:0003::9", expected: "2001:db8:1:3::/64" },
  { clientIp: "2001:db8::1", expected: "2001:db8:0:0::/64" },
  { clientIp: "::1", expected: "0:0:0:0::/64" },
  { clientIp: "fe80::1%en0", expected: "fe80:0:0:0::/64" },
  { clientIp: "::ffff:203.0.113.7", expected: "203.0.113.7" },
  { clientIp: "::ffff:cb00:7107", expected: "203.0.113.7" },
  { clientIp: "not-an-address", expected: "not-an-address" },
] as const

/** Costly work both the dashboard and the library API start, below a library's videos. */
export const SHARED_ORGANIZATION_LIMIT_CASES = [
  {
    action: "transcriptions",
    policy: RATE_LIMIT_POLICIES.TRANSCRIPTIONS_PER_ORGANIZATION,
    body: { language: null },
  },
  {
    action: "import",
    policy: RATE_LIMIT_POLICIES.VIDEO_IMPORTS_PER_ORGANIZATION,
    body: { url: "https://example.com/clip.mp4" },
  },
  {
    action: "reprocess",
    policy: RATE_LIMIT_POLICIES.VIDEO_REPROCESSES_PER_ORGANIZATION,
    body: undefined,
  },
] as const
