import type Dockerode from "dockerode";
import { log } from "../common";
import { getContainerRuntimeClient } from "../container-runtime";
import type { StartedTestContainer, StopOptions, StoppedTestContainer } from "../test-container";

export class StoppedGenericContainer implements StoppedTestContainer {
  constructor(
    private readonly container: Dockerode.Container,
    private readonly startContainer: () => Promise<StartedTestContainer>
  ) {}

  async start(): Promise<StartedTestContainer> {
    return this.startContainer();
  }

  async remove(options: Partial<Pick<StopOptions, "removeVolumes">> = {}): Promise<void> {
    log.info(`Removing container...`, { containerId: this.container.id });
    const client = await getContainerRuntimeClient();
    await client.container.remove(this.container, { removeVolumes: true, ...options });
    log.info(`Removed container`, { containerId: this.container.id });
  }

  getId(): string {
    return this.container.id;
  }

  async copyArchiveFromContainer(path: string): Promise<NodeJS.ReadableStream> {
    log.debug(`Copying archive "${path}" from container...`, { containerId: this.container.id });
    const client = await getContainerRuntimeClient();
    const stream = await client.container.fetchArchive(this.container, path);
    log.debug(`Copied archive "${path}" from container`, { containerId: this.container.id });
    return stream;
  }
}
