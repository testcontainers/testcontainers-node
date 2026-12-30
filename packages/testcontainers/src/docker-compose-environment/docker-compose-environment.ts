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
import { StartedDockerComposeEnvironment } from "./started-docker-compose-environment";

export class DockerComposeEnvironment {
  private readonly composeFilePath: string;
  private readonly composeFiles: string | string[];
  private readonly defaultProjectName: string;
  private definition?: string;

  private projectName?: string;
  private build = false;
  private autoCleanup = true;
  private recreate = true;
  private environmentFile = "";
  private profiles: string[] = [];
  private environment: Environment = {};
  private pullPolicy: ImagePullPolicy = PullPolicy.defaultPolicy();
  private defaultWaitStrategy: WaitStrategy | undefined;
  private readonly waitStrategy: { [containerName: string]: WaitStrategy } = {};
  private startupTimeoutMs?: number;
  private clientOptions: Partial<ComposeOptions> = {};

  constructor(composeFilePath: string, composeFiles: string | string[], uuid: Uuid = new RandomUuid()) {
    this.composeFilePath = composeFilePath;
    this.composeFiles = composeFiles;
    this.defaultProjectName = `testcontainers-${uuid.nextUuid()}`;
  }

  public static fromDefinition(
    definition: string | Record<string, unknown>,
    directory: string = process.cwd()
  ): DockerComposeEnvironment {
    return new DockerComposeEnvironment(directory, []).withDefinition(
      typeof definition === "string" ? definition : JSON.stringify(definition)
    );
  }

  private withDefinition(definition: string): this {
    this.definition = definition;
    return this;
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

  public withWaitStrategy(containerName: string, waitStrategy: WaitStrategy): this {
    this.waitStrategy[containerName] = waitStrategy;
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
    options: Partial<Omit<ComposeOptions, "filePath" | "files" | "definition" | "projectName" | "environment">>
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
      filePath: this.composeFilePath,
      files: this.composeFiles,
      definition: this.definition,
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

    const startedContainerNameSet = new Set(
      startedContainers.map((startedContainer) =>
        parseComposeContainerName(options.projectName, startedContainer.Names[0])
      )
    );
    this.warnForUnusedWaitStrategies(startedContainerNameSet);

    return (
      await Promise.all(
        startedContainers.map((startedContainer) => this.toStartedGenericContainer(client, options, startedContainer))
      )
    ).reduce<{ [containerName: string]: StartedGenericContainer }>((map, startedGenericContainer) => {
      // defineProperty rather than assignment: a container named "__proto__" would otherwise
      // set the prototype instead of creating an own property.
      Object.defineProperty(map, startedGenericContainer.getName(), {
        value: startedGenericContainer,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      return map;
    }, {});
  }

  private async toStartedGenericContainer(
    client: ContainerRuntimeClient,
    options: ComposeOptions,
    startedContainer: ContainerInfo
  ): Promise<StartedGenericContainer> {
    const container = client.container.getById(startedContainer.Id);
    const containerName = parseComposeContainerName(options.projectName, startedContainer.Names[0]);

    const inspectResult = await client.container.inspect(container);
    const mappedInspectResult = mapInspectResult(inspectResult);
    const boundPorts = BoundPorts.fromInspectResult(client.info.containerRuntime.hostIps, mappedInspectResult);
    const waitStrategy = await selectWaitStrategy({
      client,
      inspectResult,
      waitStrategy: this.waitStrategy[containerName] ?? this.defaultWaitStrategy,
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

  private warnForUnusedWaitStrategies(startedContainerNames: Set<string>): void {
    const unusedWaitStrategyContainerNames = Object.keys(this.waitStrategy).filter(
      (configuredContainerName) => !startedContainerNames.has(configuredContainerName)
    );
    if (unusedWaitStrategyContainerNames.length > 0) {
      log.warn(
        `No containers were started for the configured wait strategy names: "${unusedWaitStrategyContainerNames.join('", "')}". Wait strategies are matched against container names (for example "redis-1"), not service names.`
      );
    }
  }
}
