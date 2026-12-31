import type { StartedTestContainer, StopOptions, StoppedTestContainer } from "../test-container";

export class AbstractStoppedContainer implements StoppedTestContainer {
  constructor(protected readonly stoppedTestContainer: StoppedTestContainer) {}

  start(): Promise<StartedTestContainer> {
    return this.stoppedTestContainer.start();
  }

  remove(options?: Partial<Pick<StopOptions, "removeVolumes">>): Promise<void> {
    return this.stoppedTestContainer.remove(options);
  }

  getId(): string {
    return this.stoppedTestContainer.getId();
  }

  copyArchiveFromContainer(path: string): Promise<NodeJS.ReadableStream> {
    return this.stoppedTestContainer.copyArchiveFromContainer(path);
  }
}
