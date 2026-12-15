import { getApiCode } from "./api-toast-message"

const RATE_LIMITED_CODE = "common.rate_limited"

/** Whether the API refused the request only because there were too many. */
export const isRateLimitedError = (error: unknown) =>
  getApiCode(error) === RATE_LIMITED_CODE
