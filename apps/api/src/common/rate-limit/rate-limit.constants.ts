import type { RateLimitPolicy } from "./rate-limit.types"

/** Every counter's Redis key starts with this. */
export const RATE_LIMIT_KEY_PREFIX = "rate-limit:"

/** A limit check waits this long for Redis before the request goes through unlimited. */
export const RATE_LIMIT_REDIS_TIMEOUT_MS = 500

/** While Redis cannot be reached, its failure is logged at most this often. */
export const RATE_LIMIT_FAILURE_LOG_INTERVAL_MS = 60 * 1000

export const RATE_LIMIT_HEADERS = {
  LIMIT: "RateLimit-Limit",
  REMAINING: "RateLimit-Remaining",
  RESET: "RateLimit-Reset",
  RETRY_AFTER: "Retry-After",
} as const

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS

/**
 * Limits of public and costly routes. Keys pairing an address with an email
 * keep one address from guessing a password or sending emails, without
 * letting anyone block another person's sign-in from elsewhere.
 */
export const RATE_LIMIT_POLICIES = {
  SIGN_IN_PER_IP: { name: "sign-in:ip", limit: 30, windowMs: 15 * MINUTE_MS },
  SIGN_IN_PER_IP_AND_EMAIL: {
    name: "sign-in:ip-email",
    limit: 10,
    windowMs: 15 * MINUTE_MS,
  },
  SIGN_UP_PER_IP: { name: "sign-up:ip", limit: 10, windowMs: HOUR_MS },
  PASSWORD_RESET_EMAIL_PER_IP: {
    name: "password-reset-email:ip",
    limit: 10,
    windowMs: HOUR_MS,
  },
  PASSWORD_RESET_EMAIL_PER_IP_AND_EMAIL: {
    name: "password-reset-email:ip-email",
    limit: 5,
    windowMs: HOUR_MS,
  },
  /**
   * Bounds the reset emails one inbox gets, whoever asks for them. Beyond it
   * requests are answered as usual but send nothing. Well above what one
   * address may ask for, so no address can use it up for the inbox's owner.
   */
  PASSWORD_RESET_EMAIL_PER_EMAIL: {
    name: "password-reset-email:email",
    limit: 20,
    windowMs: HOUR_MS,
  },
  /** Reset and verification links, so their tokens cannot be guessed in bulk. */
  AUTH_LINK_PER_IP: {
    name: "auth-link:ip",
    limit: 20,
    windowMs: 15 * MINUTE_MS,
  },
  /**
   * Everything players report from one address, whatever ids they name: each
   * made-up id starts a counter of its own, so this bounds how many there are.
   * Leaves room for hundreds of viewers behind one address.
   */
  PLAYER_REPORTS_PER_IP: {
    name: "player-reports:ip",
    limit: 3000,
    windowMs: MINUTE_MS,
  },
  /** Room for a classroom or an office behind one address. */
  VIEW_START_PER_IP_AND_VIDEO: {
    name: "view-start:ip-video",
    limit: 120,
    windowMs: 10 * MINUTE_MS,
  },
  /** The player reports every 15 seconds, and on pause and when it ends. */
  VIEW_PROGRESS_PER_VIEW: {
    name: "view-progress:view",
    limit: 30,
    windowMs: MINUTE_MS,
  },
  CTA_EVENT_PER_VIEW: {
    name: "cta-event:view",
    limit: 60,
    windowMs: MINUTE_MS,
  },
  /** Stops one viewer from submitting a form over and over. */
  CTA_LEAD_PER_VIEW: {
    name: "cta-lead:view",
    limit: 10,
    windowMs: 10 * MINUTE_MS,
  },
  /** As many as views may start, since each of those viewers may leave an email. */
  CTA_LEAD_PER_IP_AND_VIDEO: {
    name: "cta-lead:ip-video",
    limit: 120,
    windowMs: 10 * MINUTE_MS,
  },
  /** Each library API key, except its upload chunks; its own `requestsPerMinute` replaces the limit. */
  LIBRARY_API_KEY: { name: "library-api:key", limit: 600, windowMs: MINUTE_MS },
  /** Only refused keys count, and only they are limited: valid keys behind the same address keep working. */
  INVALID_LIBRARY_API_KEYS_PER_IP: {
    name: "library-api:invalid-key-ip",
    limit: 60,
    windowMs: MINUTE_MS,
  },
  /** Everything a signed-in member does, except uploads and playback. */
  SESSION_REQUESTS_PER_USER: {
    name: "session-requests:user",
    limit: 300,
    windowMs: MINUTE_MS,
  },
  CHAPTER_SUGGESTIONS_PER_ORGANIZATION: {
    name: "chapter-suggestions:organization",
    limit: 30,
    windowMs: HOUR_MS,
  },
  TRANSCRIPTIONS_PER_ORGANIZATION: {
    name: "transcriptions:organization",
    limit: 60,
    windowMs: HOUR_MS,
  },
  VIDEO_IMPORTS_PER_ORGANIZATION: {
    name: "video-imports:organization",
    limit: 60,
    windowMs: HOUR_MS,
  },
  VIDEO_REPROCESSES_PER_ORGANIZATION: {
    name: "video-reprocesses:organization",
    limit: 120,
    windowMs: HOUR_MS,
  },
  /** Storages and AI providers; saving a storage checks its bucket too. */
  CONNECTION_TESTS_PER_ORGANIZATION: {
    name: "connection-tests:organization",
    limit: 30,
    windowMs: 10 * MINUTE_MS,
  },
  /** Test events and resent deliveries. */
  WEBHOOK_SENDS_PER_ORGANIZATION: {
    name: "webhook-sends:organization",
    limit: 120,
    windowMs: HOUR_MS,
  },
  /**
   * Scheduling a deletion emails the owner, and so does canceling it. Only
   * scheduling is limited, so a deletion can always be canceled.
   */
  ORGANIZATION_DELETIONS_PER_USER: {
    name: "organization-deletions:user",
    limit: 10,
    windowMs: HOUR_MS,
  },
  INVITATION_EMAILS_PER_ORGANIZATION: {
    name: "invitation-emails:organization",
    limit: 30,
    windowMs: HOUR_MS,
  },
} as const satisfies Record<string, RateLimitPolicy>
