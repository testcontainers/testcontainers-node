import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import dockerIgnore from "@balena/dockerignore";
import AsyncLock from "async-lock";
import byline from "byline";
import type Dockerode from "dockerode";
import type { ImageBuildOptions, ImageInspectInfo } from "dockerode";
import tar from "tar-fs";
import { buildLog, log, pullLog } from "../../../common";
import { ContainerFetchError } from "../../../errors";
import { getAuthConfig } from "../../auth/get-auth-config";
import type { ImageName } from "../../image-name";
import type { ImageClient } from "./image-client";

export class DockerImageClient implements ImageClient {
  private readonly existingImages = new Set<string>();
  private readonly imageExistsLock = new AsyncLock();

  constructor(
    protected readonly dockerode: Dockerode,
    protected readonly indexServerAddress: string
  ) {}

  async build(context: string, opts: ImageBuildOptions): Promise<void> {
    try {
      log.debug(`Building image "${opts.t}" with context "${context}"...`);
      const tarPackOptions = await this.createTarPackOptions(context, opts.dockerfile ?? "Dockerfile");
      const tarStream = Readable.from(tar.pack(context, tarPackOptions));
      await new Promise<void>((resolve, reject) => {
        this.dockerode
          .buildImage(tarStream, opts)
          .then((stream) => byline(stream))
          .then((stream) => {
            stream.setEncoding("utf-8");
            stream.on("data", (line) => {
              if (buildLog.enabled()) {
                buildLog.trace(line, { imageName: opts.t });
              }
            });
            stream.on("error", reject);
            stream.on("end", () => resolve());
          })
          .catch(reject);
      });
      log.debug(`Built image "${opts.t}" with context "${context}"`);
    } catch (err) {
      log.error(`Failed to build image: ${err}`);
      const message = err instanceof Error ? err.message : String(err);
      throw new ContainerFetchError(`Failed to build image "${opts.t}": ${message}`, {
        imageName: typeof opts.t === "string" ? opts.t : undefined,
        cause: err,
      });
    }
  }

  private async createTarPackOptions(context: string, dockerfileName: string): Promise<{ entries?: string[] }> {
    const dockerIgnoreFilePath = path.join(context, ".dockerignore");
    if (!existsSync(dockerIgnoreFilePath)) {
      return {};
    }

    const dockerIgnorePatterns = await fs.readFile(dockerIgnoreFilePath, { encoding: "utf-8" });
    const instance = dockerIgnore({ ignorecase: false });
    instance.add(dockerIgnorePatterns);
    const allEntries = await this.listContextEntries(context);
    const includedEntries = instance.filter(allEntries);

    const dockerfilePath = this.normalizePathForDockerIgnore(path.normalize(dockerfileName));
    if (!includedEntries.includes(dockerfilePath)) {
      includedEntries.push(dockerfilePath);
    }

    return { entries: includedEntries };
  }

  private async listContextEntries(context: string): Promise<string[]> {
    const entries: string[] = [];
    const directoriesToVisit = [""];

    while (directoriesToVisit.length > 0) {
      const directory = directoriesToVisit.pop();
      if (directory === undefined) {
        continue;
      }

      const absoluteDirectory = directory.length > 0 ? path.join(context, directory) : context;
      const directoryEntries = await fs.readdir(absoluteDirectory, { withFileTypes: true });

      for (const directoryEntry of directoryEntries) {
        const relativeEntry = directory.length > 0 ? path.join(directory, directoryEntry.name) : directoryEntry.name;
        if (directoryEntry.isDirectory()) {
          directoriesToVisit.push(relativeEntry);
        } else {
          entries.push(this.normalizePathForDockerIgnore(relativeEntry));
        }
      }
    }

    return entries;
  }

  private normalizePathForDockerIgnore(aPath: string): string {
    return aPath.replace(/\\/gu, "/");
  }

  async inspect(imageName: ImageName): Promise<ImageInspectInfo> {
    try {
      log.debug(`Inspecting image: "${imageName.string}"...`);
      const imageInfo = await this.dockerode.getImage(imageName.string).inspect();
      log.debug(`Inspected image: "${imageName.string}"`);
      return imageInfo;
    } catch (err) {
      log.debug(`Failed to inspect image "${imageName.string}"`);
      throw err;
    }
  }

  async exists(imageName: ImageName): Promise<boolean> {
    return this.imageExistsLock.acquire(imageName.string, async () => {
      if (this.existingImages.has(imageName.string)) {
        return true;
      }
      try {
        log.debug(`Checking if image exists "${imageName.string}"...`);
        await this.dockerode.getImage(imageName.string).inspect();
        this.existingImages.add(imageName.string);
        log.debug(`Checked if image exists "${imageName.string}"`);
        return true;
      } catch (err) {
        if (err instanceof Error && err.message.toLowerCase().includes("no such image")) {
          log.debug(`Checked if image exists "${imageName.string}"`);
          return false;
        }
        log.debug(`Failed to check if image exists "${imageName.string}"`);
        throw err;
      }
    });
  }

  async pull(imageName: ImageName, opts?: { force: boolean; platform: string | undefined }): Promise<void> {
    try {
      if (!opts?.force && (await this.exists(imageName))) {
        log.debug(`Image "${imageName.string}" already exists`);
        return;
      }

      log.debug(`Pulling image "${imageName.string}"...`);
      const authconfig = await getAuthConfig(imageName.registry ?? this.indexServerAddress);
      const stream = await this.dockerode.pull(imageName.string, {
        authconfig,
        platform: opts?.platform,
      });
      await new Promise<void>((resolve) => {
        byline(stream).on("data", (line) => {
          if (pullLog.enabled()) {
            pullLog.trace(line, { imageName: imageName.string });
          }
        });
        stream.on("end", resolve);
      });
      log.debug(`Pulled image "${imageName.string}"`);
    } catch (err) {
      log.error(`Failed to pull image "${imageName.string}": ${err}`);
      const message = err instanceof Error ? err.message : String(err);
      throw new ContainerFetchError(`Failed to pull image "${imageName.string}": ${message}`, {
        imageName: imageName.string,
        cause: err,
      });
    }
  }
}
