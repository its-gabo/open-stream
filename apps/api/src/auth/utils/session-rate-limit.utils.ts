import type { RateLimitKeyReader } from "../../common/http/middleware/rate-limit.middleware"
import type { AuthenticatedEnv } from "../types/auth.types"

/**
 * Below a video's dashboard URL: upload chunks and the files its player
 * reads. One upload or one seek sends many of them, so they are not counted.
 */
const UPLOAD_OR_PLAYBACK_PATH =
  /\/videos\/[^/]+\/(?:uploads(?:\/|$)|hls\/|thumbnails\/|poster\.jpg$|captions\/[^/]+\/file$)/

export const isUploadOrPlaybackPath = (path: string) =>
  UPLOAD_OR_PLAYBACK_PATH.test(path)

/** Counts a request by the signed-in user, for routes after `requireSession`. */
export const byUser: RateLimitKeyReader<AuthenticatedEnv> = (c) =>
  c.get("authSession").userId
