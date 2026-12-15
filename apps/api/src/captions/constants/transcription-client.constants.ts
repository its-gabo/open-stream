/** Last characters of an API key shown to owners. */
export const PROVIDER_API_KEY_HINT_LENGTH = 4

export const PROVIDER_AUTH_FAILURE_STATUSES = [401, 403]
/** The provider will refuse the same request again, e.g. an unknown model or a file it cannot read. */
export const PROVIDER_REJECTED_STATUSES = [400, 402, 404, 405, 413, 415, 422]

/** How a server may refuse word timings it does not support. */
export const WORD_TIMINGS_REFUSED_STATUSES = [400, 422]

/** What the entries of an ElevenLabs transcript are; sounds have a type of their own. */
export const ELEVENLABS_WORD_TYPES = {
  WORD: "word",
  SPACING: "spacing",
} as const

/** Why ElevenLabs refused a request, beyond its status. */
export const ELEVENLABS_ERROR_CODES = {
  /** The key is right but may not do this, e.g. one limited to speech to text asked for models. */
  MISSING_PERMISSIONS: "missing_permissions",
  /** The account has no credits left. */
  QUOTA_EXCEEDED: "quota_exceeded",
} as const
