import { AbstractStartedContainer, GenericContainer, type StartedTestContainer, Wait } from "testcontainers";

const TYPESENSE_PORT = 8108;

export class TypesenseContainer extends GenericContainer {
  private apiKey = "test-api-key";

  constructor(image: string) {
    super(image);
    this.withExposedPorts(TYPESENSE_PORT)
      .withEnvironment({ TYPESENSE_DATA_DIR: "/tmp" })
      .withWaitStrategy(Wait.forHttp("/health", TYPESENSE_PORT).forStatusCode(200))
      .withStartupTimeout(120_000);
  }

  public withApiKey(apiKey: string): this {
    if (apiKey === "") {
      throw new Error("Typesense API key must not be empty");
    }
    this.apiKey = apiKey;
    return this;
  }

  public override async start(): Promise<StartedTypesenseContainer> {
    this.withEnvironment({ TYPESENSE_API_KEY: this.apiKey });
    return new StartedTypesenseContainer(await super.start(), this.apiKey);
  }
}

export class StartedTypesenseContainer extends AbstractStartedContainer {
  constructor(
    startedTestContainer: StartedTestContainer,
    private readonly apiKey: string
  ) {
    super(startedTestContainer);
  }

  public getPort(): number {
    return this.getMappedPort(TYPESENSE_PORT);
  }

  public getUrl(): string {
    return `http://${this.getHost()}:${this.getPort()}`;
  }

  public getApiKey(): string {
    return this.apiKey;
  }
}
