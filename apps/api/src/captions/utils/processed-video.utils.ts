import { VIDEO_PROCESSING_STATUSES } from "@workspace/shared"
import { DomainError } from "../../common/errors/domain-error"
import type { VideoRecord } from "../../db/schema"
import { LIBRARY_ERRORS } from "../../libraries/errors/libraries.errors"
import { VIDEO_CAPTION_ERRORS } from "../errors/captions.errors"

/** Tracks belong to processed videos, whose duration their cues must fit. */
export function assertProcessed(video: VideoRecord) {
  if (
    video.processingStatus !== VIDEO_PROCESSING_STATUSES.READY ||
    video.durationSeconds === null ||
    !video.sourceObjectKey
  ) {
    throw new DomainError(LIBRARY_ERRORS.VIDEO_NOT_READY)
  }

  return {
    durationSeconds: video.durationSeconds,
    sourceObjectKey: video.sourceObjectKey,
  }
}

/** Only processed videos with sound can be transcribed. */
export function assertTranscribable(video: VideoRecord) {
  const processed = assertProcessed(video)

  if (!video.audioCodec) throw new DomainError(VIDEO_CAPTION_ERRORS.NO_AUDIO)

  return processed
}
