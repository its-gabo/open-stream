import { z } from "zod"

/** The structured answer the model must give; the API checks it against the transcript afterwards. */
export const proposedChaptersSchema = z.object({
  chapters: z.array(
    z.object({
      startLine: z
        .number()
        .describe("Number of the transcript line where the chapter begins"),
      title: z.string().describe("Short title of the chapter"),
    })
  ),
})
