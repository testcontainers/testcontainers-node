import { Socket } from "node:net";
import { userInfo } from "node:os";
import type { ContainerInfo } from "dockerode";
import { IntervalRetry, log, RandomUuid, withFileLock } from "../common";
import { type ContainerRuntimeClient, ImageName } from "../container-runtime";
import { PortBindingError, StartupTimeoutError } from "../errors";
// biome-ignore lint/suspicious/noImportCycles: Ryuk and sshd run as GenericContainers; only dereferenced at runtime
import { GenericContainer } from "../generic-container/generic-container";
import { LABEL_TESTCONTAINERS_LANG, LABEL_TESTCONTAINERS_RYUK, LABEL_TESTCONTAINERS_SESSION_ID } from "../utils/labels";
import { Wait } from "../wait-strategies/wait";

/**
 * Resolve the Ryuk reaper image name. Read lazily so that callers (and tests)
 * can set `process.env.RYUK_CONTAINER_IMAGE` _after_ this module is imported —
 * including via `.env` files loaded by `dotenv` at runtime.
 *
 * See https://github.com/testcontainers/testcontainers-node/issues/1310.
 */
export function getReaperImage(): string {
  return process.env.RYUK_CONTAINER_IMAGE
    ? ImageName.fromString(process.env.RYUK_CONTAINER_IMAGE).string
    : ImageName.fromString("testcontainers/ryuk:0.14.0").string;
}

export interface Reaper {
  sessionId: string;

  containerId: string;

  addSession(sessionId: string): void;

  addComposeProject(projectName: string): void;
}

let reaper: Reaper;
let reaperSessionId: string;

export async function getReaper(client: ContainerRuntimeClient): Promise<Reaper> {
  if (reaper) {
    return reaper;
  }

  const userId = userInfo().uid;
  reaper = await withFileLock(`testcontainers-node-${userId}.lock`, async () => {
    const reaperContainers = await findReaperContainers(client);

    if (process.env.TESTCONTAINERS_RYUK_DISABLED === "true") {
      reaperSessionId = new RandomUuid().nextUuid();
      return new DisabledReaper(reaperSessionId, "");
    }

    for (const reaperContainer of reaperContainers) {
      try {
        reaperSessionId = reaperContainer.Labels[LABEL_TESTCONTAINERS_SESSION_ID];
        return await useExistingReaper(reaperContainer, reaperSessionId, client.info.containerRuntime.host);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(`Failed to reuse existing Reaper: ${message}. Trying another Reaper...`, {
          containerId: reaperContainer.Id,
        });
      }
    }

    reaperSessionId = new RandomUuid().nextUuid();
    return await createNewReaper(reaperSessionId, client.info.containerRuntime.remoteSocketPath);
  });

  reaper.addSession(reaperSessionId);
  return reaper;
}

async function findReaperContainers(client: ContainerRuntimeClient): Promise<ContainerInfo[]> {
  const containers = await client.container.list();
  return containers
    .filter(
      (container) =>
        container.State === "running" &&
        container.Labels[LABEL_TESTCONTAINERS_RYUK] === "true" &&
        container.Labels[LABEL_TESTCONTAINERS_LANG] === "node" &&
        !!container.Labels[LABEL_TESTCONTAINERS_SESSION_ID] &&
        container.Labels.TESTCONTAINERS_RYUK_TEST_LABEL !== "true"
    )
    .sort((a, b) => b.Created - a.Created);
}

async function useExistingReaper(reaperContainer: ContainerInfo, sessionId: string, host: string): Promise<Reaper> {
  log.debug(`Reusing existing Reaper for session "${sessionId}"...`);

  const reaperPort = reaperContainer.Ports.find((port) => port.PrivatePort === 8080)?.PublicPort;
  if (!reaperPort) {
    throw new PortBindingError("Expected Reaper to map exposed port 8080", { port: 8080 });
  }

  const socket = await connectToReaperSocket(host, reaperPort, reaperContainer.Id);

  return new RyukReaper(sessionId, reaperContainer.Id, socket);
}

async function createNewReaper(sessionId: string, remoteSocketPath: string): Promise<Reaper> {
  log.debug(`Creating new Reaper for session "${sessionId}" with socket path "${remoteSocketPath}"...`);

  const container = new GenericContainer(getReaperImage())
    .withName(`testcontainers-ryuk-${sessionId}`)
    .withExposedPorts(
      process.env.TESTCONTAINERS_RYUK_PORT
        ? { container: 8080, host: parseInt(process.env.TESTCONTAINERS_RYUK_PORT, 10) }
        : 8080
    )
    .withBindMounts([{ source: remoteSocketPath, target: "/var/run/docker.sock" }])
    .withLabels({ [LABEL_TESTCONTAINERS_SESSION_ID]: sessionId })
    .withWaitStrategy(Wait.forLogMessage(/.*Started.*/));
  if (process.env.TESTCONTAINERS_RYUK_VERBOSE) {
    container.withEnvironment({ RYUK_VERBOSE: process.env.TESTCONTAINERS_RYUK_VERBOSE });
  }
  if (process.env.TESTCONTAINERS_RYUK_RECONNECTION_TIMEOUT) {
    container.withEnvironment({ RYUK_RECONNECTION_TIMEOUT: process.env.TESTCONTAINERS_RYUK_RECONNECTION_TIMEOUT });
  }
  if (process.env.TESTCONTAINERS_RYUK_PRIVILEGED === "true") {
    container.withPrivilegedMode();
  }
  if (process.env.TESTCONTAINERS_RYUK_TEST_LABEL === "true") {
    container.withLabels({ TESTCONTAINERS_RYUK_TEST_LABEL: "true" });
  }

  const startedContainer = await container.start();

  const socket = await connectToReaperSocket(
    startedContainer.getHost(),
    startedContainer.getMappedPort(8080),
    startedContainer.getId()
  );

  return new RyukReaper(sessionId, startedContainer.getId(), socket);
}

async function connectToReaperSocket(host: string, port: number, containerId: string): Promise<Socket> {
  let lastError: unknown;
  const retryResult = await new IntervalRetry<Socket | undefined, Error>(1000).retryUntil(
    (attempt) => {
      return new Promise((resolve) => {
        log.debug(`Connecting to Reaper (attempt ${attempt + 1}) on "${host}:${port}"...`, { containerId });
        const socket = new Socket();
        socket
          .unref()
          .on("timeout", () => log.error(`Reaper ${containerId} socket timed out`))
          .on("error", (err) => {
            lastError = err;
            log.error(`Reaper ${containerId} socket error: ${err}`);
          })
          .on("close", (hadError) => {
            if (hadError) {
              log.error(`Connection to Reaper closed with error`, { containerId });
            } else {
              log.warn(`Connection to Reaper closed`, { containerId });
            }
            resolve(undefined);
          })
          .connect(port, host, () => {
            log.debug(`Connected to Reaper`, { containerId });
            resolve(socket);
          });
      });
    },
    (result) => result !== undefined,
    () => {
      const message = `Failed to connect to Reaper`;
      log.error(message, { containerId });
      return new StartupTimeoutError(message, {
        strategy: "Reaper",
        timeout: 4000,
        containerId,
        cause: lastError,
      });
    },
    4000
  );

  if (retryResult instanceof Socket) {
    return retryResult;
  }
  throw retryResult;
}

class RyukReaper implements Reaper {
  constructor(
    public readonly sessionId: string,
    public readonly containerId: string,
    private readonly socket: Socket
  ) {}

  addComposeProject(projectName: string): void {
    this.socket.write(`label=com.docker.compose.project=${projectName}\r\n`);
  }

  addSession(sessionId: string): void {
    this.socket.write(`label=${LABEL_TESTCONTAINERS_SESSION_ID}=${sessionId}\r\n`);
  }
}

class DisabledReaper implements Reaper {
  constructor(
    public readonly sessionId: string,
    public readonly containerId: string
  ) {}

  addComposeProject(): void {}

  addSession(): void {}
}
