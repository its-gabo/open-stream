import type { RateLimitKeyReader } from "../../common/http/middleware/rate-limit.middleware"
import type { LibraryApiEnv } from "../types/libraries.types"

/**
 * Counts a library API request by the library's organization, for routes
 * after the key guard, so keys and members share the organization's limits.
 */
export const byLibraryOrganization: RateLimitKeyReader<LibraryApiEnv> = (c) =>
  c.get("library").organizationId
