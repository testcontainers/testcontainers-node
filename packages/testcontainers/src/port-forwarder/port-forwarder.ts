import { once } from "node:events";
import net from "node:net";
import type Dockerode from "dockerode";
import type { ContainerInfo } from "dockerode";
import { Client } from "ssh2";
import { log, withFileLock } from "../common";
import { type ContainerRuntimeClient, getContainerRuntimeClient, ImageName } from "../container-runtime";
// biome-ignore lint/suspicious/noImportCycles: Ryuk and sshd run as GenericContainers; only dereferenced at runtime
import { GenericContainer } from "../generic-container/generic-container";
// biome-ignore lint/suspicious/noImportCycles: Ryuk and sshd run as GenericContainers; only dereferenced at runtime
import { getReaper } from "../reaper/reaper";
import { LABEL_TESTCONTAINERS_SESSION_ID, LABEL_TESTCONTAINERS_SSHD } from "../utils/labels";
import type { PortWithOptionalBinding } from "../utils/port";

export const SSHD_IMAGE = process.env.SSHD_CONTAINER_IMAGE
  ? ImageName.fromString(process.env.SSHD_CONTAINER_IMAGE).string
  : ImageName.fromString("testcontainers/sshd:1.4.0").string;

class PortForwarder {
  constructor(
    private readonly sshClient: Client,
    private readonly containerId: string,
    private readonly networkId: string,
    private readonly ipAddress: string
  ) {}

  public async exposeHostPort(port: number): Promise<void> {
    log.info(`Exposing host port ${port}...`);
    await new Promise<void>((resolve, reject) =>
      this.sshClient.forwardIn("localhost", port, (err) => (err ? reject(err) : resolve()))
    );
    log.info(`Exposed host port ${port}`);
  }

  public getContainerId(): string {
    return this.containerId;
  }

  public getNetworkId(): string {
    return this.networkId;
  }

  public getIpAddress(): string {
    return this.ipAddress;
  }
}

const USERNAME = "root";
const PASSWORD = "root";

let instance: Promise<PortForwarder> | undefined;

export function isPortForwarderRunning(): boolean {
  return instance !== undefined;
}

export async function getPortForwarder(): Promise<PortForwarder> {
  if (instance !== undefined) {
    return instance;
  }

  return withFileLock("testcontainers-node-sshd.lock", async () => {
    const client = await getContainerRuntimeClient();
    const reaper = await getReaper(client);
    const sessionId = reaper.sessionId;
    const portForwarderContainer = await findPortForwarderContainer(client, sessionId);

    instance = portForwarderContainer ? reuseInstance(client, portForwarderContainer, sessionId) : createInstance();
    return instance;
  });
}

async function findPortForwarderContainer(
  client: ContainerRuntimeClient,
  sessionId: string
): Promise<ContainerInfo | undefined> {
  const containers = await client.container.list();

  return containers.find(
    (container) =>
      container.State === "running" &&
      container.Labels[LABEL_TESTCONTAINERS_SSHD] === "true" &&
      container.Labels[LABEL_TESTCONTAINERS_SESSION_ID] === sessionId
  );
}

async function reuseInstance(
  client: ContainerRuntimeClient,
  container: Dockerode.ContainerInfo,
  sessionId: string
): Promise<PortForwarder> {
  log.debug(`Reusing existing PortForwarder for session "${sessionId}"...`);

  const host = client.info.containerRuntime.host;
  const port = container.Ports.find((mapping) => mapping.PrivatePort === 22)?.PublicPort;
  if (!port) {
    throw new Error("Expected PortForwarder to map exposed port 22");
  }

  const sshClient = await connect(host, port, 100_000);

  const containerId = container.Id;
  const networks = Object.entries(container.NetworkSettings.Networks);
  const networkName = networks[0][0];
  const networkId = container.NetworkSettings.Networks[networkName].NetworkID;
  const ipAddress = container.NetworkSettings.Networks[networkName].IPAddress;

  return new PortForwarder(sshClient, containerId, networkId, ipAddress);
}

async function createInstance(): Promise<PortForwarder> {
  log.debug(`Creating new Port Forwarder...`);

  const client = await getContainerRuntimeClient();
  const reaper = await getReaper(client);

  const containerPort: PortWithOptionalBinding = process.env.TESTCONTAINERS_SSHD_PORT
    ? { container: 22, host: Number(process.env.TESTCONTAINERS_SSHD_PORT) }
    : 22;

  const container = await new GenericContainer(SSHD_IMAGE)
    .withName(`testcontainers-port-forwarder-${reaper.sessionId}`)
    .withExposedPorts(containerPort)
    .withEnvironment({ PASSWORD })
    .withLabels({ [LABEL_TESTCONTAINERS_SSHD]: "true" })
    .start();

  const host = client.info.containerRuntime.host;
  const port = container.getMappedPort(22);

  const sshClient = await connect(host, port);

  const containerId = container.getId();
  const networkName = container.getNetworkNames()[0];
  const networkId = container.getNetworkId(networkName);
  const ipAddress = container.getIpAddress(networkName);

  return new PortForwarder(sshClient, containerId, networkId, ipAddress);
}

async function connect(host: string, port: number, readyTimeout?: number): Promise<Client> {
  log.debug(`Connecting to Port Forwarder on "${host}:${port}"...`);
  const sock = net.connect(port, host);
  const sshClient = new Client().on("tcp connection", (info, accept) => {
    const stream = accept();
    stream.pause();
    const socket = net.connect(info.destPort, info.destIP, () => {
      stream.pipe(socket);
      socket.pipe(stream);
      stream.resume();
    });
    socket.on("error", () => stream.close());
    stream.on("error", () => socket.destroy());
  });
  sshClient.connect({
    sock,
    username: USERNAME,
    password: PASSWORD,
    readyTimeout,
  });
  await once(sshClient, "ready");
  sock.unref();
  log.debug(`Connected to Port Forwarder on "${host}:${port}"`);
  return sshClient;
}
