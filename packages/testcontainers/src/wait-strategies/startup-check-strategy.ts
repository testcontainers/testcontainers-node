import type Dockerode from "dockerode";
import { IntervalRetry, log } from "../common";
import { getContainerRuntimeClient } from "../container-runtime";
import { ContainerLaunchError, StartupTimeoutError } from "../errors";
import { AbstractWaitStrategy } from "./wait-strategy";

export type StartupStatus = "PENDING" | "SUCCESS" | "FAIL";

export abstract class StartupCheckStrategy extends AbstractWaitStrategy {
  public abstract checkStartupState(dockerClient: Dockerode, containerId: string): Promise<StartupStatus>;

  public override async waitUntilReady(container: Dockerode.Container): Promise<void> {
    const client = await getContainerRuntimeClient();

    const startupStatus = await new IntervalRetry<StartupStatus, Error>(1000).retryUntil(
      async () => await this.checkStartupState(client.container.dockerode, container.id),
      (status) => status === "SUCCESS" || status === "FAIL",
      () => {
        const message = `Container not accessible after ${this.startupTimeoutMs}ms`;
        log.error(message, { containerId: container.id });
        return new StartupTimeoutError(message, {
          strategy: this.constructor.name,
          timeout: this.startupTimeoutMs,
          containerId: container.id,
        });
      },
      this.startupTimeoutMs
    );

    if (startupStatus instanceof Error) {
      throw startupStatus;
    }
    if (startupStatus === "FAIL") {
      throw new ContainerLaunchError(`Container failed to start for ${container.id}`, { containerId: container.id });
    }
  }
}
