import { pipeline } from "node:stream/promises";
import byline from "byline";
import { pullLog } from "../../common";
import type { ImageName } from "../image-name";

export const consumePullStream = async (stream: NodeJS.ReadableStream, imageName: ImageName): Promise<void> => {
  await pipeline(stream, byline.createStream(), async (lines) => {
    for await (const line of lines) {
      if (pullLog.enabled()) {
        pullLog.trace(line, { imageName: imageName.string });
      }
      const { error, errorDetail } = JSON.parse(line);
      if (error || errorDetail) {
        throw new Error(errorDetail?.message ?? error);
      }
    }
  });
};
