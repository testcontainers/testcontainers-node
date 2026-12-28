import type Dockerode from "dockerode";
import { log } from "../../common";
import { getAuthConfig } from "../auth/get-auth-config";
import type { ImageName } from "../image-name";
import { consumePullStream } from "./consume-pull-stream";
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
    await consumePullStream(stream, options.imageName);
  } catch (err) {
    log.error(`Failed to pull image "${options.imageName.string}": ${err}`);
    throw err;
  }
};
