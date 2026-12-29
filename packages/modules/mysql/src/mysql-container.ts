import path from "node:path";
import { AbstractStartedContainer, GenericContainer, type StartedTestContainer } from "testcontainers";

const MYSQL_PORT = 3306;
const MYSQL_INIT_SCRIPTS_PATH = "/docker-entrypoint-initdb.d";

export class MySqlContainer extends GenericContainer {
  private database = "test";
  private username = "test";
  private userPassword = "test";
  private rootPassword = "test";
  private initScriptCount = 0;

  constructor(image: string) {
    super(image);
    this.withExposedPorts(MYSQL_PORT).withStartupTimeout(120_000);
  }

  public withDatabase(database: string): this {
    this.database = database;
    return this;
  }

  public withUsername(username: string): this {
    this.username = username;
    return this;
  }

  public withRootPassword(rootPassword: string): this {
    this.rootPassword = rootPassword;
    return this;
  }

  public withUserPassword(userPassword: string): this {
    this.userPassword = userPassword;
    return this;
  }

  public withInitScripts(...paths: string[]): this {
    return this.withCopyFilesToContainer(
      paths.map((source) => {
        const order = String(this.initScriptCount++).padStart(3, "0");
        return { source, target: `${MYSQL_INIT_SCRIPTS_PATH}/${order}-${path.basename(source)}` };
      })
    );
  }

  public override async start(): Promise<StartedMySqlContainer> {
    this.withEnvironment({
      MYSQL_DATABASE: this.database,
      MYSQL_ROOT_PASSWORD: this.rootPassword,
      MYSQL_USER: this.username,
      MYSQL_PASSWORD: this.userPassword,
    });
    return new StartedMySqlContainer(
      await super.start(),
      this.database,
      this.username,
      this.userPassword,
      this.rootPassword
    );
  }
}

export class StartedMySqlContainer extends AbstractStartedContainer {
  constructor(
    startedTestContainer: StartedTestContainer,
    private readonly database: string,
    private readonly username: string,
    private readonly userPassword: string,
    private readonly rootPassword: string
  ) {
    super(startedTestContainer);
  }

  public getPort(): number {
    return this.startedTestContainer.getMappedPort(MYSQL_PORT);
  }

  public getDatabase(): string {
    return this.database;
  }

  public getUsername(): string {
    return this.username;
  }

  public getUserPassword(): string {
    return this.userPassword;
  }

  public getRootPassword(): string {
    return this.rootPassword;
  }

  public getConnectionUri(isRoot = false): string {
    const url = new URL("", "mysql://");
    url.hostname = this.getHost();
    url.port = this.getPort().toString();
    url.pathname = this.getDatabase();
    url.username = isRoot ? "root" : this.getUsername();
    url.password = isRoot ? this.getRootPassword() : this.getUserPassword();
    return url.toString();
  }

  public async executeQuery(query: string, additionalFlags: string[] = [], isRoot = false): Promise<string> {
    const result = await this.startedTestContainer.exec([
      "mysql",
      "-h",
      "127.0.0.1",
      "-u",
      isRoot ? "root" : this.username,
      `-p${isRoot ? this.getRootPassword() : this.getUserPassword()}`,
      "-e",
      `${query};`,
      ...additionalFlags,
    ]);
    if (result.exitCode !== 0) {
      throw new Error(`executeQuery failed with exit code ${result.exitCode} for query: ${query}`);
    }
    return result.output;
  }
}
