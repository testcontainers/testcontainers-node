import type { Readable } from "node:stream";
import type { StartedNetwork } from "./network/network";
import type {
  ArchiveToCopy,
  BindMount,
  CommitOptions,
  ContentToCopy,
  CopyToContainerOptions,
  DirectoryToCopy,
  Environment,
  ExecOptions,
  ExecResult,
  ExtraHost,
  FileToCopy,
  HealthCheck,
  Labels,
  ResourcesQuota,
  TmpFs,
  Ulimits,
} from "./types";
import type { PortWithOptionalBinding } from "./utils/port";
import type { ImagePullPolicy } from "./utils/pull-policy";
import type { WaitStrategy } from "./wait-strategies/wait-strategy";

export interface TestContainer {
  start(): Promise<StartedTestContainer>;
  withEnvironment(environment: Environment): this;
  withCommand(command: string[]): this;
  withEntrypoint(entrypoint: string[]): this;
  withName(name: string): this;
  withLabels(labels: Labels): this;
  withTmpFs(tmpFs: TmpFs): this;
  withUlimits(ulimits: Ulimits): this;
  withSecurityOpt(...securityOptions: string[]): this;
  withAddedCapabilities(...capabilities: string[]): this;
  withDroppedCapabilities(...capabilities: string[]): this;
  withExposedPorts(...ports: PortWithOptionalBinding[]): this;
  withBindMounts(bindMounts: BindMount[]): this;
  withHealthCheck(healthCheck: HealthCheck): this;
  withWaitStrategy(waitStrategy: WaitStrategy): this;
  withStartupTimeout(startupTimeoutMs: number): this;
  withNetwork(network: StartedNetwork): this;
  withNetworkMode(networkMode: string): this;
  withNetworkAliases(...networkAliases: string[]): this;
  withExtraHosts(extraHosts: ExtraHost[]): this;
  withDefaultLogDriver(): this;
  withPrivilegedMode(): this;
  withPlatform(platform: string): this;
  withUser(user: string): this;
  withPullPolicy(pullPolicy: ImagePullPolicy): this;
  withIpcMode(ipcMode: string): this;
  withReuse(): this;
  withAutoCleanup(autoCleanup: boolean): this;
  withAutoRemove(autoRemove: boolean): this;
  withCopyFilesToContainer(filesToCopy: FileToCopy[]): this;
  withCopyDirectoriesToContainer(directoriesToCopy: DirectoryToCopy[]): this;
  withCopyContentToContainer(contentsToCopy: ContentToCopy[]): this;
  withCopyArchivesToContainer(archivesToCopy: ArchiveToCopy[]): this;
  withCopyToContainerOptions(copyToContainerOptions: CopyToContainerOptions): this;
  withWorkingDir(workingDir: string): this;
  withResourcesQuota(resourcesQuota: ResourcesQuota): this;
  withSharedMemorySize(bytes: number): this;
  withLogConsumer(logConsumer: (stream: Readable) => unknown): this;
  withHostname(hostname: string): this;
}

export interface RestartOptions {
  /** Time in milliseconds to wait for the container to stop before restarting. Defaults to 0. */
  timeout?: number;
}

export interface StopOptions {
  /** Time in milliseconds to wait for the container to stop. Defaults to 0. */
  timeout?: number;
  /** Remove the stopped container. Defaults to the container's auto-removal setting (true by default). */
  remove?: boolean;
  /** Remove anonymous volumes when removing the container. Defaults to true. */
  removeVolumes?: boolean;
}

export interface StartedTestContainer extends AsyncDisposable {
  stop(options?: StopOptions): Promise<StoppedTestContainer>;
  restart(options?: RestartOptions): Promise<void>;
  commit(options: CommitOptions): Promise<string>;
  getHost(): string;
  getHostname(): string;
  getFirstMappedPort(): number;
  getMappedPort(port: number, protocol?: string): number;
  getMappedPort(portWithProtocol: `${number}/${"tcp" | "udp"}`): number;
  getName(): string;
  getLabels(): Labels;
  getId(): string;
  getNetworkNames(): string[];
  getNetworkId(networkName: string): string;
  getIpAddress(networkName: string): string;
  copyArchiveFromContainer(path: string): Promise<NodeJS.ReadableStream>;
  copyArchiveToContainer(tar: Readable, target?: string, options?: CopyToContainerOptions): Promise<void>;
  copyDirectoriesToContainer(directoriesToCopy: DirectoryToCopy[]): Promise<void>;
  copyFilesToContainer(filesToCopy: FileToCopy[]): Promise<void>;
  copyContentToContainer(contentsToCopy: ContentToCopy[]): Promise<void>;
  exec(command: string | string[], opts?: ExecOptions): Promise<ExecResult>;
  logs(opts?: { since?: number; tail?: number }): Promise<Readable>;
}

export interface StoppedTestContainer {
  getId(): string;

  copyArchiveFromContainer(path: string): Promise<NodeJS.ReadableStream>;
}
