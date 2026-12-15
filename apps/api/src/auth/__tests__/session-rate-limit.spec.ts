import { describe, expect, it } from "bun:test"

import { isUploadOrPlaybackPath } from "../utils/session-rate-limit.utils"
import {
  COUNTED_VIDEO_PATHS,
  UNCOUNTED_VIDEO_PATHS,
} from "./session-rate-limit.scenarios"

describe("paths the limit of signed-in users skips", () => {
  const videoPath = "/api/v1/organizations/acme/libraries/1/videos/2"

  it.each(UNCOUNTED_VIDEO_PATHS)("skips %s", (path) => {
    expect(isUploadOrPlaybackPath(`${videoPath}${path}`)).toBe(true)
  })

  it.each(COUNTED_VIDEO_PATHS)("counts a video's '%s'", (path) => {
    expect(isUploadOrPlaybackPath(`${videoPath}${path}`)).toBe(false)
  })
})
