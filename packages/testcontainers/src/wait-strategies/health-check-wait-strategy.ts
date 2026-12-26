import type Dockerode from "dockerode";
import { IntervalRetry, log } from "../common";
import { getContainerRuntimeClient } from "../container-runtime";
import { ContainerLaunchError, StartupTimeoutError } from "../errors";
import { getHealthCheckStatusFromInspect } from "./utils/health-check";
import { AbstractWaitStrategy } from "./wait-strategy";

export class HealthCheckWaitStrategy extends AbstractWaitStrategy {
  public async waitUntilReady(container: Dockerode.Container): Promise<void> {
    log.debug(`Waiting for health check...`, { containerId: container.id });
    const client = await getContainerRuntimeClient();

    const status = await new IntervalRetry<string | undefined, Error>(100).retryUntil(
      async () => getHealthCheckStatusFromInspect(await client.container.inspect(container)),
      (healthCheckStatus) => healthCheckStatus === "healthy" || healthCheckStatus === "unhealthy",
      () => {
        const timeout = this.startupTimeoutMs;
        const message = `Health check not healthy after ${timeout}ms`;
        log.error(message, { containerId: container.id });
        throw new StartupTimeoutError(message, {
          strategy: "HealthCheckWaitStrategy",
          timeout,
          containerId: container.id,
        });
      },
      this.startupTimeoutMs
    );

    if (status !== "healthy") {
      const message = `Health check failed: ${status}`;
      log.error(message, { containerId: container.id });
      throw new ContainerLaunchError(message, { containerId: container.id });
    }

    log.debug(`Health check wait strategy complete`, { containerId: container.id });
  }
}
