import type { RateLimitKeyReader } from "../../common/http/middleware/rate-limit.middleware"
import type { OrganizationEnv } from "../types/organizations.types"

/** Counts a request by its organization, for routes after `requireOrganizationMembership`. */
export const byOrganization: RateLimitKeyReader<OrganizationEnv> = (c) =>
  c.get("organizationAccess").organization.id
