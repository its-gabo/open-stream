/**
 * How H.264 is encoded: `x264` on the CPU works everywhere; the others use
 * the GPU, which must exist on the worker host: VideoToolbox on Macs, NVENC
 * on NVIDIA cards. GPUs spare the CPU but are not always faster: on an M1
 * Pro, VideoToolbox encoded at half the speed of x264 on all ten cores.
 */
export const VIDEO_ENCODERS = {
  X264: "x264",
  VIDEOTOOLBOX: "videotoolbox",
  NVENC: "nvenc",
} as const

/**
 * x264 presets from fastest to slowest. At the same bitrate a faster one
 * gives a slightly lower quality: on a 60-second 1080p source, `superfast`
 * took 30% less time than `veryfast`, and `ultrafast` 44% less.
 */
export const X264_PRESETS = {
  ULTRAFAST: "ultrafast",
  SUPERFAST: "superfast",
  VERYFAST: "veryfast",
  FASTER: "faster",
  FAST: "fast",
  MEDIUM: "medium",
} as const

/** How long ffmpeg may keep reading a source URL; a transcode outlasting it fails and is retried. */
export const SOURCE_URL_TTL_SECONDS = 12 * 60 * 60

/** Characters of ffmpeg's error output kept in a failure message. */
export const ERROR_OUTPUT_TAIL_LENGTH = 2000

/** Files an audio extraction writes to its output folder. */
export const AUDIO_FILE_NAME = "audio.mp3"
export const AUDIO_CHUNK_LIST_NAME = "chunks.csv"
export const AUDIO_CHUNK_PATTERN = "chunk_%03d.mp3"

/** How long each measured stretch of sound is when looking for a quiet place to cut it. */
export const AUDIO_LEVEL_WINDOW_SECONDS = 0.1

/**
 * Where a cut may fall: in the last tenth of a chunk, at the middle of the
 * quietest half second, which is long enough to be a pause and not the gap
 * inside a word.
 */
export const AUDIO_CUT = {
  SEARCH_SHARE: 0.1,
  PAUSE_SECONDS: 0.5,
} as const

/** The level digital silence counts as, which ffmpeg reports as minus infinity. */
export const SILENT_LEVEL_DB = -100

/** Samples per second of sound extracted for speech recognition, which needs no more. */
export const SPEECH_SAMPLE_RATE = 16_000
