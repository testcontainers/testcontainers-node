import type { Readable } from "node:stream";
import { finished } from "node:stream/promises";
import type { Container } from "dockerode";
import { containerLog } from "../common";
import type { ContainerRuntimeClient } from "../container-runtime";

export async function consumeContainerLogs(
  client: ContainerRuntimeClient,
  container: Container,
  logConsumer?: (stream: Readable) => unknown,
  since?: number
): Promise<Readable[]> {
  const logStreams: Readable[] = [];

  if (logConsumer !== undefined) {
    const logStream = await client.container.logs(container, { since });
    logConsumer(logStream);
    logStreams.push(logStream);
  }

  if (containerLog.enabled()) {
    const logStream = await client.container.logs(container, { since });
    logStream
      .on("data", (data) => containerLog.trace(data.trim(), { containerId: container.id }))
      .on("err", (data) => containerLog.error(data.trim(), { containerId: container.id }));
    logStreams.push(logStream);
  }

  return logStreams;
}

export async function waitUntilLogStreamsEnd(logStreams: Readable[], timeout = 5_000): Promise<void> {
  await Promise.all(
    logStreams.map(async (logStream) => {
      try {
        await finished(logStream, { signal: AbortSignal.timeout(timeout) });
      } catch {
        logStream.destroy();
      }
    })
  );
}
