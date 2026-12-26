import type Dockerode from "dockerode";
import { IntervalRetry, log } from "../common";
import { getContainerRuntimeClient } from "../container-runtime";
import { StartupTimeoutError } from "../errors";
import { AbstractWaitStrategy } from "./wait-strategy";

export class ShellWaitStrategy extends AbstractWaitStrategy {
  constructor(private readonly command: string) {
    super();
  }

  public async waitUntilReady(container: Dockerode.Container): Promise<void> {
    log.debug(`Waiting for successful shell command "${this.command}"...`, { containerId: container.id });
    const client = await getContainerRuntimeClient();

    await new IntervalRetry<number, Error>(100).retryUntil(
      async () => {
        const { exitCode } = await client.container.exec(container, ["/bin/sh", "-c", this.command], {
          log: false,
        });
        return exitCode;
      },
      (exitCode) => exitCode === 0,
      () => {
        const message = `Shell command "${this.command}" not successful after ${this.startupTimeoutMs}ms`;
        log.error(message, { containerId: container.id });
        throw new StartupTimeoutError(message, {
          strategy: "ShellWaitStrategy",
          timeout: this.startupTimeoutMs,
          containerId: container.id,
        });
      },
      this.startupTimeoutMs
    );

    log.debug(`Shell wait strategy complete`, { containerId: container.id });
  }
}
