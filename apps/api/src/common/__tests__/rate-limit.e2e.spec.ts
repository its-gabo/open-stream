import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { randomUUID } from "node:crypto"
import {
  LIBRARY_API_KEY_SCOPES,
  ORGANIZATION_DELETE_CONFIRMATION_PHRASE,
} from "@workspace/shared"

import { createLibraryFactory } from "../../../test/factory/library.factory"
import { createOrganizationFactory } from "../../../test/factory/organization.factory"
import { createStorageFactory } from "../../../test/factory/storage.factory"
import { createUserFactory } from "../../../test/factory/user.factory"
import { createApiClient, signInAsUser } from "../../../test/helpers/api-client"
import { fakeMediaToolkit } from "../../../test/helpers/fake-media-toolkit"
import { createLibraryApiClient } from "../../../test/helpers/library-api-client"
import {
  findPublishedEmails,
  findVideoProcessingRequests,
} from "../../../test/helpers/outbox"
import { TEST_REDIS_URL, createTestApp } from "../../../test/helpers/test-app"
import { createTusClient, requireLocation } from "../../../test/helpers/tus"
import {
  VIDEO_FILE_HEADERS,
  createFileBytes,
} from "../../../test/helpers/video-files"
import { HTTP_ERROR_RESPONSES } from "../http/errors/http-error.constants"
import {
  RATE_LIMIT_HEADERS,
  RATE_LIMIT_POLICIES,
} from "../rate-limit/rate-limit.constants"
import { RedisRateLimitStore } from "../rate-limit/redis-rate-limit.store"
import { SHARED_ORGANIZATION_LIMIT_CASES } from "./rate-limit.scenarios"

import type { UserCredentials } from "../../../test/factory/user.factory"
import type { ApiClient } from "../../../test/helpers/api-client"
import type { TestApp } from "../../../test/helpers/test-app"
import type { RateLimitPolicy } from "../rate-limit/rate-limit.types"

/** Sends `count` requests one after another and returns their statuses. */
const sendTimes = async (
  count: number,
  send: (index: number) => Response | Promise<Response>
) => {
  const statuses: number[] = []

  for (let index = 0; index < count; index++) {
    statuses.push((await send(index)).status)
  }

  return statuses
}

const expectRateLimited = async (response: Response, limit: number) => {
  expect(response.status).toBe(429)
  expect(await response.json()).toEqual(HTTP_ERROR_RESPONSES.RATE_LIMITED)
  expect(response.headers.get(RATE_LIMIT_HEADERS.LIMIT)).toBe(String(limit))
  expect(response.headers.get(RATE_LIMIT_HEADERS.REMAINING)).toBe("0")
  expect(
    Number(response.headers.get(RATE_LIMIT_HEADERS.RETRY_AFTER))
  ).toBeGreaterThan(0)
}

const readUserId = async (client: ApiClient) =>
  (await (await client.get("/auth/session")).json()).data.user.id as string

describe("Rate limits (e2e)", () => {
  let testApp: TestApp
  let organizationId: string
  let owner: UserCredentials
  let ownerClient: ApiClient
  let libraryId: string
  let libraryPath: string
  const anonymous = () => createApiClient(testApp)

  beforeEach(async () => {
    testApp = await createTestApp(
      { RATE_LIMIT_ENABLED: "true" },
      {
        mediaToolkit: fakeMediaToolkit,
        rateLimitStore: new RedisRateLimitStore(
          TEST_REDIS_URL,
          `rate-limit-test:${randomUUID()}:`
        ),
      }
    )
    owner = await createUserFactory(testApp).create()
    await createOrganizationFactory(testApp)
      .ownedBy(owner)
      .create({ name: "Acme", slug: "acme" })
    libraryId = (
      await createLibraryFactory(testApp)
        .inOrganization("acme", owner)
        .create({ name: "Marketing" })
    ).id
    libraryPath = `/organizations/acme/libraries/${libraryId}`
    ownerClient = await signInAsUser(testApp, owner)
    organizationId = (
      await (await ownerClient.get("/organizations/acme")).json()
    ).data.organization.id
  })

  /** Uses up a policy but for `left` requests, without sending them. */
  const useUp = async (
    policy: RateLimitPolicy,
    identifier: string,
    left = 0
  ) => {
    for (let count = left; count < policy.limit; count++) {
      await testApp.appModule.rateLimiterService.consume(policy, identifier)
    }
  }

  const createVideosKey = async () =>
    (
      await (
        await ownerClient.post(`${libraryPath}/api-keys`, {
          name: "Server",
          scopes: [
            LIBRARY_API_KEY_SCOPES.VIDEOS_READ,
            LIBRARY_API_KEY_SCOPES.VIDEOS_UPLOAD,
            LIBRARY_API_KEY_SCOPES.VIDEOS_MANAGE,
          ],
        })
      ).json()
    ).data.secret as string

  afterEach(() => testApp.close())

  const signIn = (email: string, ip: string, password = "wrong-password") =>
    anonymous().request("/auth/sign-in/email", {
      method: "POST",
      body: { email, password },
      headers: { "x-forwarded-for": ip },
    })

  describe("sign-in", () => {
    const { limit } = RATE_LIMIT_POLICIES.SIGN_IN_PER_IP_AND_EMAIL

    it("refuses an address that keeps guessing one account's password, with the headers to wait by", async () => {
      expect(
        await sendTimes(limit, () => signIn(owner.email, "203.0.113.1"))
      ).toEqual(Array(limit).fill(401))

      const refused = await signIn(owner.email, "203.0.113.1", owner.password)

      await expectRateLimited(refused, limit)
    })

    it("answers alike for an email without an account, so limits reveal no accounts", async () => {
      await sendTimes(limit, () => signIn("nobody@example.com", "203.0.113.1"))

      await expectRateLimited(
        await signIn("nobody@example.com", "203.0.113.1"),
        limit
      )
    })

    it("locks no one out: the account still signs in from another address", async () => {
      await sendTimes(limit + 1, () => signIn(owner.email, "203.0.113.1"))

      expect(
        (await signIn(owner.email, "198.51.100.2", owner.password)).status
      ).toBe(200)
    })

    it("refuses an IPv6 client that changes its address within its /64", async () => {
      await sendTimes(limit, (index) =>
        signIn(owner.email, `2001:db8:1:2::${index + 1}`)
      )

      expect((await signIn(owner.email, "2001:db8:1:2:a:b:c:d")).status).toBe(
        429
      )
      expect((await signIn(owner.email, "2001:db8:1:3::1")).status).toBe(401)
    })

    it("refuses an address trying many accounts", async () => {
      const perIp = RATE_LIMIT_POLICIES.SIGN_IN_PER_IP.limit

      await sendTimes(perIp, (index) =>
        signIn(`guess-${index}@example.com`, "203.0.113.1")
      )

      await expectRateLimited(
        await signIn("another@example.com", "203.0.113.1"),
        perIp
      )
    })

    it("counts the address the proxy saw, not one the client forged before it", async () => {
      await sendTimes(limit, (index) =>
        anonymous().request("/auth/sign-in/email", {
          method: "POST",
          body: { email: owner.email, password: "wrong-password" },
          headers: { "x-forwarded-for": `10.0.0.${index}, 203.0.113.1` },
        })
      )

      expect((await signIn(owner.email, "203.0.113.1")).status).toBe(429)
    })
  })

  describe("password reset emails", () => {
    const perAddress = RATE_LIMIT_POLICIES.PASSWORD_RESET_EMAIL_PER_IP_AND_EMAIL
    const perInbox = RATE_LIMIT_POLICIES.PASSWORD_RESET_EMAIL_PER_EMAIL
    const requestReset = (ip: string) =>
      anonymous().request("/auth/forgot-password", {
        method: "POST",
        body: { email: owner.email.toUpperCase() },
        headers: { "x-forwarded-for": ip },
      })
    const countEmails = async () =>
      (await findPublishedEmails(testApp, owner.email)).length

    it("refuses an address that keeps asking, while the owner still gets an email elsewhere", async () => {
      expect(
        await sendTimes(perAddress.limit, () => requestReset("203.0.113.1"))
      ).toEqual(Array(perAddress.limit).fill(200))
      await expectRateLimited(
        await requestReset("203.0.113.1"),
        perAddress.limit
      )

      const emailsBefore = await countEmails()

      expect((await requestReset("198.51.100.9")).status).toBe(200)
      expect(await countEmails()).toBe(emailsBefore + 1)
    })

    it("bounds the emails one inbox gets without refusing anyone", async () => {
      await useUp(perInbox, owner.email.toLowerCase(), 1)

      const emailsBefore = await countEmails()
      const sent = await requestReset("203.0.113.1")
      const skipped = await requestReset("198.51.100.9")

      expect(skipped.status).toBe(200)
      expect(await skipped.json()).toEqual(await sent.json())
      expect(await countEmails()).toBe(emailsBefore + 1)
    })
  })

  describe("library API keys", () => {
    const createKey = async (requestsPerMinute?: number) =>
      (
        await (
          await ownerClient.post(`${libraryPath}/api-keys`, {
            name: "Server",
            scopes: [LIBRARY_API_KEY_SCOPES.VIDEOS_READ],
            ...(requestsPerMinute && { requestsPerMinute }),
          })
        ).json()
      ).data as {
        secret: string
        apiKey: { id: string; requestsPerMinute: number }
      }

    const listVideos = (secret: string) =>
      createLibraryApiClient(testApp, secret).get(
        `/libraries/${libraryId}/videos`
      )

    it("gives each key 600 requests a minute unless it says otherwise", async () => {
      const { secret, apiKey } = await createKey()
      const response = await listVideos(secret)

      expect(apiKey.requestsPerMinute).toBe(600)
      expect(response.status).toBe(200)
      expect(response.headers.get(RATE_LIMIT_HEADERS.LIMIT)).toBe("600")
      expect(response.headers.get(RATE_LIMIT_HEADERS.REMAINING)).toBe("599")
    })

    it("limits each key by its own requests per minute, apart from other keys", async () => {
      const limited = await createKey(10)
      const other = await createKey(10)

      expect(await sendTimes(10, () => listVideos(limited.secret))).toEqual(
        Array(10).fill(200)
      )
      await expectRateLimited(await listVideos(limited.secret), 10)
      expect((await listVideos(other.secret)).status).toBe(200)
    })

    it("counts requests the key has no permission for", async () => {
      const { secret } = await createKey(10)
      const reprocess = () =>
        createLibraryApiClient(testApp, secret).post(
          `/libraries/${libraryId}/videos/${randomUUID()}/reprocess`
        )

      expect(await sendTimes(10, reprocess)).toEqual(Array(10).fill(403))
      await expectRateLimited(await reprocess(), 10)
    })

    it("counts upload chunks the key has no permission for", async () => {
      const { secret } = await createKey(10)
      const tusClient = createTusClient(
        createLibraryApiClient(testApp, secret),
        `/libraries/${libraryId}/videos/${randomUUID()}`
      )
      const location = `/api/v1/libraries/${libraryId}/videos/${randomUUID()}/uploads/${randomUUID()}`
      const sendChunk = () => tusClient.patch(location, 0, new Uint8Array(1))

      expect(await sendTimes(10, sendChunk)).toEqual(Array(10).fill(403))
      await expectRateLimited(await sendChunk(), 10)
    })

    it("applies a changed limit at once", async () => {
      const { secret, apiKey } = await createKey(10)

      await sendTimes(11, () => listVideos(secret))
      const updated = await ownerClient.patch(
        `${libraryPath}/api-keys/${apiKey.id}`,
        { requestsPerMinute: 20 }
      )

      expect((await updated.json()).data.apiKey.requestsPerMinute).toBe(20)
      expect((await listVideos(secret)).status).toBe(200)
    })
  })

  it("counts starting an upload by API key, but not its chunks", async () => {
    const { secret, apiKey } = (
      await (
        await ownerClient.post(`${libraryPath}/api-keys`, {
          name: "Uploader",
          scopes: [LIBRARY_API_KEY_SCOPES.VIDEOS_UPLOAD],
          requestsPerMinute: 10,
        })
      ).json()
    ).data
    const { video } = (
      await (
        await ownerClient.post(`${libraryPath}/videos`, { title: "Demo" })
      ).json()
    ).data
    const tusClient = createTusClient(
      createLibraryApiClient(testApp, secret),
      `/libraries/${libraryId}/videos/${video.id}`
    )
    const bytes = createFileBytes(VIDEO_FILE_HEADERS.MP4, 1024)
    const useUpKey = async (left: number) => {
      for (let count = left; count < apiKey.requestsPerMinute; count++) {
        await testApp.appModule.rateLimiterService.consume(
          RATE_LIMIT_POLICIES.LIBRARY_API_KEY,
          apiKey.id
        )
      }
    }

    await useUpKey(1)

    const location = requireLocation(
      await tusClient.create(bytes.byteLength, "clip.mp4")
    )

    expect((await tusClient.head(location)).status).toBe(200)
    expect((await tusClient.patch(location, 0, bytes)).status).toBe(204)
    await expectRateLimited(
      await tusClient.create(bytes.byteLength, "clip.mp4"),
      apiKey.requestsPerMinute
    )
  })

  describe("call to action leads", () => {
    const submitLead = (videoId: string, viewId: string) =>
      createLibraryApiClient(testApp).request(
        `/libraries/${libraryId}/videos/${videoId}/views/${viewId}/ctas/${randomUUID()}/leads`,
        {
          method: "POST",
          body: { email: "viewer@example.com", consent: true },
          headers: { "x-forwarded-for": "203.0.113.1" },
        }
      )

    it("leaves room for many viewers behind one address", async () => {
      const policy = RATE_LIMIT_POLICIES.CTA_LEAD_PER_IP_AND_VIDEO
      const videoId = randomUUID()

      expect(policy.limit).toBe(
        RATE_LIMIT_POLICIES.VIEW_START_PER_IP_AND_VIDEO.limit
      )
      await useUp(policy, `203.0.113.1|${videoId}`, 1)
      expect((await submitLead(videoId, randomUUID())).status).toBe(404)
      await expectRateLimited(
        await submitLead(videoId, randomUUID()),
        policy.limit
      )
    })

    it("counts an id as one in any letter case", async () => {
      const { limit } = RATE_LIMIT_POLICIES.CTA_LEAD_PER_VIEW
      const videoId = "abcdefab-cdef-4abc-8def-abcdefabcdef"
      const viewId = "fedcbafe-dcba-4fed-8cba-fedcbafedcba"

      await sendTimes(limit, () => submitLead(videoId, viewId))
      await expectRateLimited(
        await submitLead(videoId.toUpperCase(), viewId.toUpperCase()),
        limit
      )
    })

    it("stops one view from submitting over and over", async () => {
      const { limit } = RATE_LIMIT_POLICIES.CTA_LEAD_PER_VIEW
      const videoId = randomUUID()
      const viewId = randomUUID()

      expect(await sendTimes(limit, () => submitLead(videoId, viewId))).toEqual(
        Array(limit).fill(404)
      )
      await expectRateLimited(await submitLead(videoId, viewId), limit)
    })
  })

  it("bounds player reports from one address, whatever ids they name", async () => {
    const policy = RATE_LIMIT_POLICIES.PLAYER_REPORTS_PER_IP
    const report = (path: string, body: object, ip = "203.0.113.1") =>
      createLibraryApiClient(testApp).request(
        `/libraries/${libraryId}/videos/${randomUUID()}/views${path}`,
        { method: "POST", body, headers: { "x-forwarded-for": ip } }
      )
    const progress = { watchedSeconds: 0, positionSeconds: 0 }
    const ctaPath = () => `/${randomUUID()}/ctas/${randomUUID()}`

    await useUp(policy, "203.0.113.1")

    for (const response of [
      await report("", {}),
      await report(`/${randomUUID()}/progress`, progress),
      await report(`${ctaPath()}/events`, { type: "clicked" }),
      await report(`${ctaPath()}/leads`, {
        email: "viewer@example.com",
        consent: true,
      }),
    ]) {
      await expectRateLimited(response, policy.limit)
    }

    expect(
      (await report(`/${randomUUID()}/progress`, progress, "198.51.100.2"))
        .status
    ).toBe(404)
  })

  it("stops progress reports of one view beyond what a player sends", async () => {
    const { video } = (
      await (
        await ownerClient.post(`${libraryPath}/videos`, { title: "Demo" })
      ).json()
    ).data
    const bytes = createFileBytes(VIDEO_FILE_HEADERS.MP4, 1024)

    await createTusClient(
      ownerClient,
      `${libraryPath}/videos/${video.id}`
    ).upload(bytes, "clip.mp4", bytes.byteLength)
    const request = (await findVideoProcessingRequests(testApp)).find(
      (each) => each.videoId === video.id
    )

    await testApp.appModule.videoProcessingService.processVideo(request!, {
      isFinalAttempt: true,
    })

    const viewer = createLibraryApiClient(testApp)
    const viewsPath = `/libraries/${libraryId}/videos/${video.id}/views`
    const viewId = (
      await (
        await viewer.request(viewsPath, {
          method: "POST",
          body: {},
          headers: { "x-forwarded-for": "203.0.113.1" },
        })
      ).json()
    ).data.view.id as string
    const { limit } = RATE_LIMIT_POLICIES.VIEW_PROGRESS_PER_VIEW
    const report = () =>
      viewer.post(`${viewsPath}/${viewId}/progress`, {
        watchedSeconds: 0,
        positionSeconds: 0,
      })

    const statuses = await sendTimes(limit, report)

    expect(statuses).not.toContain(429)
    await expectRateLimited(await report(), limit)
  })

  describe("signed-in users", () => {
    const policy = RATE_LIMIT_POLICIES.SESSION_REQUESTS_PER_USER
    const arrangeMember = async () => {
      const member = await createUserFactory(testApp).create()
      const client = await signInAsUser(testApp, member)

      return { client, userId: await readUserId(client) }
    }

    it("counts a request once, however many routers require the session", async () => {
      const { client } = await arrangeMember()
      const response = await client.get(
        `/organizations/acme/libraries/${libraryId}`
      )

      expect(response.headers.get(RATE_LIMIT_HEADERS.REMAINING)).toBe(
        String(policy.limit - 1)
      )
    })

    it("limits each user apart from others", async () => {
      const { client, userId } = await arrangeMember()

      await useUp(policy, userId)
      await expectRateLimited(
        await client.get("/organizations/context"),
        policy.limit
      )
      expect((await ownerClient.get("/organizations/context")).status).toBe(200)
    })

    it("keeps playing videos for a user over the limit", async () => {
      const { client, userId } = await arrangeMember()

      await useUp(policy, userId)
      expect(
        (
          await client.get(
            `${libraryPath}/videos/${randomUUID()}/hls/master.m3u8`
          )
        ).status
      ).toBe(404)
    })
  })

  it.each(SHARED_ORGANIZATION_LIMIT_CASES)(
    "counts $action of the dashboard and of API keys together",
    async ({ action, policy, body }) => {
      const apiClient = createLibraryApiClient(testApp, await createVideosKey())
      const videoPath = `videos/${randomUUID()}/${action}`
      const startByApi = () =>
        apiClient.post(`/libraries/${libraryId}/${videoPath}`, body)
      const startInDashboard = () =>
        ownerClient.post(`${libraryPath}/${videoPath}`, body)

      await useUp(policy, organizationId, 1)
      expect((await startByApi()).status).not.toBe(429)
      await expectRateLimited(await startByApi(), policy.limit)
      await expectRateLimited(await startInDashboard(), policy.limit)
    }
  )

  it("limits checks of storages and AI providers together", async () => {
    const policy = RATE_LIMIT_POLICIES.CONNECTION_TESTS_PER_ORGANIZATION
    const connection = {
      endpoint: "https://s3.example.com",
      region: "auto",
      bucket: "videos",
      forcePathStyle: true,
      accessKeyId: "key",
      secretAccessKey: "secret",
    }
    const storage = await createStorageFactory(testApp)
      .inOrganization("acme", owner)
      .create()
    const provider = {
      kind: "openai_compatible",
      name: "Ours",
      baseUrl: "http://127.0.0.1:1/v1",
      model: "model",
      apiKey: null,
    }
    const createProvider = async (path: string, body: object) =>
      (await (await ownerClient.post(path, body)).json()).data.provider
        .id as string
    const transcriptionPath = "/organizations/acme/transcription-providers"
    const chaptersPath = "/organizations/acme/chapter-generation-providers"
    const transcriptionId = await createProvider(transcriptionPath, provider)
    const chaptersId = await createProvider(chaptersPath, provider)

    await useUp(policy, organizationId)

    for (const response of [
      await ownerClient.post(
        "/organizations/acme/storages/connection-tests",
        connection
      ),
      await ownerClient.post(
        `/organizations/acme/storages/${storage.id}/connection-tests`
      ),
      await ownerClient.post("/organizations/acme/storages", {
        ...connection,
        name: "Another",
        pathTemplate: storage.pathTemplate,
      }),
      await ownerClient.patch(`/organizations/acme/storages/${storage.id}`, {
        name: "Renamed",
        endpoint: storage.endpoint,
        region: storage.region,
        bucket: storage.bucket,
        forcePathStyle: storage.forcePathStyle,
        pathTemplate: storage.pathTemplate,
      }),
      await ownerClient.post(
        `${transcriptionPath}/${transcriptionId}/connection-tests`
      ),
      await ownerClient.post(`${chaptersPath}/${chaptersId}/connection-tests`),
    ]) {
      await expectRateLimited(response, policy.limit)
    }
  })

  it("limits webhook tests and resent deliveries together", async () => {
    const policy = RATE_LIMIT_POLICIES.WEBHOOK_SENDS_PER_ORGANIZATION

    await useUp(policy, organizationId)
    await expectRateLimited(
      await ownerClient.post(`${libraryPath}/webhook/test`),
      policy.limit
    )
    await expectRateLimited(
      await ownerClient.post(
        `${libraryPath}/webhook/deliveries/${randomUUID()}/resend`
      ),
      policy.limit
    )
  })

  it("limits scheduling deletions, but never canceling one", async () => {
    const policy = RATE_LIMIT_POLICIES.ORGANIZATION_DELETIONS_PER_USER
    const { id: userId } = (
      await (await ownerClient.get("/auth/session")).json()
    ).data.user
    const schedule = () =>
      ownerClient.post("/organizations/acme/deletion", {
        organizationName: "Acme",
        confirmationPhrase: ORGANIZATION_DELETE_CONFIRMATION_PHRASE,
      })
    const cancel = () => ownerClient.delete("/organizations/acme/deletion")

    await useUp(policy, await readUserId(ownerClient), 1)
    expect((await schedule()).status).toBe(200)
    expect((await cancel()).status).toBe(200)
    await expectRateLimited(await schedule(), policy.limit)
  })

  it("refuses invalid API keys an address keeps sending, but no valid key", async () => {
    const policy = RATE_LIMIT_POLICIES.INVALID_LIBRARY_API_KEYS_PER_IP
    const secret = await createVideosKey()
    const listVideos = (key: string, ip: string) =>
      createLibraryApiClient(testApp, key).request(
        `/libraries/${libraryId}/videos`,
        { headers: { "x-forwarded-for": ip } }
      )

    // Requests with a valid key do not count.
    expect((await listVideos(secret, "203.0.113.1")).status).toBe(200)
    expect(
      await sendTimes(policy.limit, (index) =>
        listVideos(`osk_wrong-${index}`, "203.0.113.1")
      )
    ).toEqual(Array(policy.limit).fill(401))
    await expectRateLimited(
      await listVideos("osk_wrong", "203.0.113.1"),
      policy.limit
    )
    expect((await listVideos(secret, "203.0.113.1")).status).toBe(200)
    expect((await listVideos("osk_wrong", "198.51.100.2")).status).toBe(401)
  })

  it("limits the invitation emails an organization sends", async () => {
    const { limit } = RATE_LIMIT_POLICIES.INVITATION_EMAILS_PER_ORGANIZATION
    const invite = (index: number) =>
      ownerClient.post("/organizations/acme/team/invitations", {
        email: `invitee-${index}@example.com`,
      })

    expect(await sendTimes(limit, invite)).toEqual(Array(limit).fill(201))
    await expectRateLimited(await invite(limit), limit)
  })
})

describe("Rate limits without Redis (e2e)", () => {
  let testApp: TestApp

  beforeEach(async () => {
    // Nothing listens on port 1, so every limit check fails.
    testApp = await createTestApp({
      RATE_LIMIT_ENABLED: "true",
      REDIS_URL: "redis://127.0.0.1:1",
    })
  })

  afterEach(() => testApp.close())

  it("lets requests through rather than refusing them", async () => {
    const { limit } = RATE_LIMIT_POLICIES.SIGN_IN_PER_IP_AND_EMAIL
    const statuses = await sendTimes(limit + 2, () =>
      createApiClient(testApp).request("/auth/sign-in/email", {
        method: "POST",
        body: { email: "someone@example.com", password: "wrong-password" },
        headers: { "x-forwarded-for": "203.0.113.1" },
      })
    )

    expect(statuses).toEqual(Array(limit + 2).fill(401))
  })
})
