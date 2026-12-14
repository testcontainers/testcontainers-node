import type { Readable } from "node:stream";
import type { Container } from "dockerode";
import { containerLog } from "../common";
import type { ContainerRuntimeClient } from "../container-runtime";

export async function consumeContainerLogs(
  client: ContainerRuntimeClient,
  container: Container,
  logConsumer?: (stream: Readable) => unknown,
  since?: number
): Promise<void> {
  if (logConsumer !== undefined) {
    logConsumer(await client.container.logs(container, { since }));
  }

  if (containerLog.enabled()) {
    (await client.container.logs(container, { since }))
      .on("data", (data) => containerLog.trace(data.trim(), { containerId: container.id }))
      .on("err", (data) => containerLog.error(data.trim(), { containerId: container.id }));
  }
}
