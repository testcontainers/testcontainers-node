import byline from "byline";
import type Dockerode from "dockerode";
import { log, pullLog } from "../../common";
import { ContainerFetchError } from "../../errors";
import { getAuthConfig } from "../auth/get-auth-config";
import type { ImageName } from "../image-name";
import { imageExists } from "./image-exists";

export type PullImageOptions = {
  imageName: ImageName;
  force: boolean;
};

export const pullImage = async (
  dockerode: Dockerode,
  indexServerAddress: string,
  options: PullImageOptions
): Promise<void> => {
  try {
    if (!options.force && (await imageExists(dockerode, options.imageName))) {
      log.debug(`Not pulling image "${options.imageName.string}" as it already exists`);
      return;
    }

    log.info(`Pulling image "${options.imageName.string}"...`);
    const authconfig = await getAuthConfig(options.imageName.registry ?? indexServerAddress);
    const stream = await dockerode.pull(options.imageName.string, { authconfig });
    return new Promise<void>((resolve) => {
      byline(stream).on("data", (line) => {
        if (pullLog.enabled()) {
          pullLog.trace(line, { imageName: options.imageName.string });
        }
      });
      stream.on("end", resolve);
    });
  } catch (err) {
    log.error(`Failed to pull image "${options.imageName.string}": ${err}`);
    const message = err instanceof Error ? err.message : String(err);
    throw new ContainerFetchError(`Failed to pull image "${options.imageName.string}": ${message}`, {
      imageName: options.imageName.string,
      cause: err,
    });
  }
};
