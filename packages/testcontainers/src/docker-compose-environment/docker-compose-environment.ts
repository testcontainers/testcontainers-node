import type { ContainerInfo } from "dockerode";
import { containerLog, log, RandomUuid, type Uuid } from "../common";
import {
  type ComposeOptions,
  type ContainerRuntimeClient,
  getContainerRuntimeClient,
  parseComposeContainerName,
} from "../container-runtime";
import { StartedGenericContainer } from "../generic-container/started-generic-container";
import { getReaper } from "../reaper/reaper";
import type { Environment } from "../types";
import { BoundPorts } from "../utils/bound-ports";
import { mapInspectResult } from "../utils/map-inspect-result";
import { type ImagePullPolicy, PullPolicy } from "../utils/pull-policy";
import { selectWaitStrategy } from "../wait-strategies/utils/wait-strategy-selector";
import { waitForContainer } from "../wait-strategies/wait-for-container";
import type { WaitStrategy } from "../wait-strategies/wait-strategy";
import { composeContainerReference } from "./compose-container-reference";
import { StartedDockerComposeEnvironment } from "./started-docker-compose-environment";

export class DockerComposeEnvironment {
  private readonly composeDirectory: string;
  private readonly composeFiles: string | string[];
  private readonly defaultProjectName: string;

  private projectName?: string;
  private build = false;
  private autoCleanup = true;
  private recreate = true;
  private environmentFile = "";
  private profiles: string[] = [];
  private environment: Environment = {};
  private pullPolicy: ImagePullPolicy = PullPolicy.defaultPolicy();
  private defaultWaitStrategy: WaitStrategy | undefined;
  private readonly waitStrategies = new Map<string, WaitStrategy>();
  private startupTimeoutMs?: number;
  private clientOptions: Partial<ComposeOptions> = {};

  constructor(composeDirectory: string, composeFiles: string | string[], uuid: Uuid = new RandomUuid()) {
    this.composeDirectory = composeDirectory;
    this.composeFiles = composeFiles;
    this.defaultProjectName = `testcontainers-${uuid.nextUuid()}`;
  }

  public withBuild(): this {
    this.build = true;
    return this;
  }

  public withAutoCleanup(autoCleanup: boolean): this {
    this.autoCleanup = autoCleanup;
    return this;
  }

  public withEnvironment(environment: Environment): this {
    this.environment = { ...this.environment, ...environment };
    return this;
  }

  public withEnvironmentFile(environmentFile: string): this {
    this.environmentFile = environmentFile;
    return this;
  }

  public withProfiles(...profiles: string[]): this {
    this.profiles = [...this.profiles, ...profiles];
    return this;
  }

  public withNoRecreate(): this {
    this.recreate = false;
    return this;
  }

  public withPullPolicy(pullPolicy: ImagePullPolicy): this {
    this.pullPolicy = pullPolicy;
    return this;
  }

  public withDefaultWaitStrategy(waitStrategy: WaitStrategy): this {
    this.defaultWaitStrategy = waitStrategy;
    return this;
  }

  public withWaitStrategy(name: string, waitStrategy: WaitStrategy, replica?: number): this {
    this.waitStrategies.set(composeContainerReference(name, replica), waitStrategy);
    return this;
  }

  public withStartupTimeout(startupTimeoutMs: number): this {
    this.startupTimeoutMs = startupTimeoutMs;
    return this;
  }

  public withProjectName(projectName: string): this {
    this.projectName = projectName;
    return this;
  }

  public withClientOptions(
    options: Partial<Omit<ComposeOptions, "filePath" | "files" | "projectName" | "environment">>
  ): this {
    this.clientOptions = { ...this.clientOptions, ...options };
    return this;
  }

  public async up(services?: Array<string>): Promise<StartedDockerComposeEnvironment> {
    const projectName = this.getProjectName();
    log.info(`Starting DockerCompose environment "${projectName}"...`);
    const client = await getContainerRuntimeClient();
    if (this.autoCleanup) {
      const reaper = await getReaper(client);
      reaper.addComposeProject(projectName);
    }

    const {
      composeOptions: clientComposeOptions = [],
      commandOptions: clientCommandOptions = [],
      ...remainingClientOptions
    } = this.clientOptions;

    const options = {
      ...remainingClientOptions,
      filePath: this.composeDirectory,
      files: this.composeFiles,
      projectName,
    };

    const shouldPull = this.pullPolicy.shouldPull();
    const commandOptions = this.createCommandOptions(clientCommandOptions, shouldPull);
    const composeOptions = this.createComposeOptions(clientComposeOptions);

    if (shouldPull === true) {
      await client.compose.pull(options, services);
    }
    await client.compose.up(
      {
        ...options,
        commandOptions,
        composeOptions,
        environment: { ...this.environment },
      },
      services
    );

    const startedGenericContainers = await this.waitForStartedContainers(client, options);

    log.info(`DockerCompose environment started`);

    return new StartedDockerComposeEnvironment(startedGenericContainers, {
      ...options,
      composeOptions,
      environment: this.environment,
    });
  }

  private getProjectName(): string {
    if (this.projectName !== undefined) {
      return this.projectName;
    }
    return this.recreate ? this.defaultProjectName : "testcontainers-node";
  }

  private createCommandOptions(clientCommandOptions: string[], shouldPull: boolean | "never"): string[] {
    const commandOptions = [...clientCommandOptions];

    if (this.build) {
      commandOptions.push("--build");
    }
    if (shouldPull === "never") {
      commandOptions.push("--pull", "never");
    }
    if (!this.recreate) {
      commandOptions.push("--no-recreate");
    }

    return commandOptions;
  }

  private createComposeOptions(clientComposeOptions: string[]): string[] {
    const composeOptions = [...clientComposeOptions];
    if (this.environmentFile) {
      composeOptions.push("--env-file", this.environmentFile);
    }
    this.profiles.forEach((profile) => {
      composeOptions.push("--profile", profile);
    });

    return composeOptions;
  }

  private async waitForStartedContainers(
    client: ContainerRuntimeClient,
    options: ComposeOptions
  ): Promise<{ [containerName: string]: StartedGenericContainer }> {
    const startedContainers = (await client.container.list()).filter(
      (container) => container.Labels["com.docker.compose.project"] === options.projectName
    );
    const startedContainerNames = startedContainers.map((startedContainer: ContainerInfo) =>
      startedContainer.Names.join(", ")
    );
    log.info(`Started containers "${startedContainerNames.join('", "')}"`);

    const namedContainers = startedContainers.map((container) => ({
      container,
      name: parseComposeContainerName(options.projectName, container.Names[0]),
    }));
    const names = new Map(namedContainers.map(({ name }) => [name, name]));
    for (const { name, container } of namedContainers) {
      const service = container.Labels["com.docker.compose.service"];
      const replica = Number(container.Labels["com.docker.compose.container-number"]);
      if (service && Number.isInteger(replica) && replica > 0) {
        names.set(composeContainerReference(service, replica), name);
        // Keep an existing container-name lookup when it also names a different service.
        if (replica === 1 && !names.has(service)) {
          names.set(service, name);
        }
      }
    }

    const waits = new Map<string, WaitStrategy>();
    const unused: string[] = [];
    for (const [reference, strategy] of this.waitStrategies) {
      const name = names.get(reference);
      if (name !== undefined) {
        waits.set(name, strategy);
      } else {
        unused.push(reference);
      }
    }
    if (unused.length > 0) {
      log.warn(`No containers were started for the configured wait strategy names: "${unused.join('", "')}".`);
    }

    const containers = await Promise.all(
      namedContainers.map(({ name, container }) =>
        this.toStartedGenericContainer(client, options, container, name, waits.get(name))
      )
    );
    const byName = Object.fromEntries(containers.map((container) => [container.getName(), container]));
    return Object.fromEntries(Array.from(names, ([reference, name]) => [reference, byName[name]]));
  }

  private async toStartedGenericContainer(
    client: ContainerRuntimeClient,
    options: ComposeOptions,
    startedContainer: ContainerInfo,
    containerName: string,
    configuredWait: WaitStrategy | undefined
  ): Promise<StartedGenericContainer> {
    const container = client.container.getById(startedContainer.Id);

    const inspectResult = await client.container.inspect(container);
    const mappedInspectResult = mapInspectResult(inspectResult);
    const boundPorts = BoundPorts.fromInspectResult(client.info.containerRuntime.hostIps, mappedInspectResult);
    const waitStrategy = await selectWaitStrategy({
      client,
      inspectResult,
      waitStrategy: configuredWait ?? this.defaultWaitStrategy,
    });
    if (this.startupTimeoutMs !== undefined) {
      waitStrategy.withStartupTimeout(this.startupTimeoutMs);
    }

    if (containerLog.enabled()) {
      (await client.container.logs(container))
        .on("data", (data) => containerLog.trace(`${containerName}: ${data.trim()}`))
        .on("err", (data) => containerLog.error(`${containerName}: ${data.trim()}`));
    }

    try {
      await waitForContainer(client, container, waitStrategy, boundPorts);
    } catch (err) {
      try {
        await client.compose.down(options, { removeVolumes: true, timeout: 0 });
      } catch {
        log.warn(`Failed to stop DockerCompose environment after failed up`);
      }
      throw err;
    }

    return new StartedGenericContainer(
      container,
      client.info.containerRuntime.host,
      inspectResult,
      boundPorts,
      containerName,
      waitStrategy,
      true
    );
  }
}
