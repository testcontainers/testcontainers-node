import {
  AbstractStartedContainer,
  GenericContainer,
  type PortGenerator,
  RandomPortGenerator,
  type StartedTestContainer,
  Wait,
  type WaitStrategy,
} from "testcontainers";

type Protocol = "http" | "https";

const DEFAULT_KEY = "C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw=="; // default key for Cosmos DB Emulator
const DEFAULT_PROTOCOL = "http";
const DEFAULT_TELEMETRY_ENABLED = false;
const DEFAULT_EXPLORER_ENABLED = false;

export class AzureCosmosDbEmulatorContainer extends GenericContainer {
  private readonly key = DEFAULT_KEY;
  private protocol: Protocol = DEFAULT_PROTOCOL;
  private telemetryEnabled = DEFAULT_TELEMETRY_ENABLED;
  private readonly explorerEnabled = DEFAULT_EXPLORER_ENABLED;
  private readonly portGenerator: PortGenerator;
  private defaultWaitStrategy?: WaitStrategy;

  constructor(image: string) {
    super(image);
    this.portGenerator = new RandomPortGenerator();
  }

  public withProtocol(protocol: Protocol): this {
    this.protocol = protocol;
    return this;
  }

  public withTelemetryEnabled(telemetryEnabled: boolean): this {
    this.telemetryEnabled = telemetryEnabled;
    return this;
  }

  public override async start(): Promise<StartedAzureCosmosDbEmulatorContainer> {
    const port = await this.portGenerator.generatePort();
    this.withExposedPorts({
      host: port,
      container: port,
    });
    this.withEnvironment({
      PROTOCOL: this.protocol,
      PORT: port.toString(),
      ENABLE_TELEMETRY: this.telemetryEnabled.toString(),
      ENABLE_EXPLORER: this.explorerEnabled.toString(),
    });
    if (this.waitStrategy === this.defaultWaitStrategy) {
      this.defaultWaitStrategy = this.createDefaultWaitStrategy(port);
      this.withWaitStrategy(this.defaultWaitStrategy);
    }

    return new StartedAzureCosmosDbEmulatorContainer(await super.start(), this.key, port, this.protocol);
  }

  // The gateway can be listening before its database is set up. Listing databases fails until it is.
  private createDefaultWaitStrategy(port: number): WaitStrategy {
    const waitStrategy = Wait.forHttp("/dbs", port, { abortOnContainerExit: true }).forStatusCode(200);
    return this.protocol === "https" ? waitStrategy.usingTls().allowInsecure() : waitStrategy;
  }
}

export class StartedAzureCosmosDbEmulatorContainer extends AbstractStartedContainer {
  constructor(
    startedContainer: StartedTestContainer,
    private readonly key: string,
    private readonly port: number,
    private readonly protocol: Protocol
  ) {
    super(startedContainer);
  }

  public getPort(): number {
    return this.port;
  }

  public getKey(): string {
    return this.key;
  }

  public getEndpoint(): string {
    const proto = this.protocol === "http" ? "http" : "https";
    return `${proto}://${this.getHost()}:${this.getPort()}`;
  }

  /**
   * Returns a connection URI in the format:
   * AccountEndpoint=[protocol]://[host]:[port];AccountKey=[key];
   */
  public getConnectionUri(): string {
    return `AccountEndpoint=${this.getEndpoint()};AccountKey=${this.getKey()};`;
  }
}
