import { UNSPACED_SCRIPTS_PATTERN } from "../constants/transcript.constants"

/** Whether the text is in a script that writes no spaces between words, e.g. Japanese. */
export const isUnspacedText = (text: string) =>
  UNSPACED_SCRIPTS_PATTERN.test(text)
