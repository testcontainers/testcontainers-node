import { AbstractStartedContainer, GenericContainer, type StartedTestContainer, Wait } from "testcontainers";

const SMTP_PORT = 1025;
const HTTP_PORT = 8025;

export class MailpitContainer extends GenericContainer {
  private smtpUsername?: string;
  private smtpPassword?: string;

  constructor(image: string) {
    super(image);
    this.withExposedPorts(SMTP_PORT, HTTP_PORT)
      .withWaitStrategy(Wait.forHttp("/readyz", HTTP_PORT).forStatusCode(200))
      .withStartupTimeout(120_000);
  }

  public withSmtpAuth(username: string, password: string): this {
    if (username === "" || password === "") {
      throw new Error("Mailpit SMTP username and password must not be empty");
    }
    if (username.includes(":")) {
      throw new Error("Mailpit SMTP username must not contain ':'");
    }
    this.smtpUsername = username;
    this.smtpPassword = password;
    return this;
  }

  public override async start(): Promise<StartedMailpitContainer> {
    if (this.smtpUsername !== undefined && this.smtpPassword !== undefined) {
      this.withEnvironment({
        MP_SMTP_AUTH: `${this.smtpUsername}:${this.smtpPassword}`,
        MP_SMTP_AUTH_ALLOW_INSECURE: "true",
      });
    }
    return new StartedMailpitContainer(await super.start(), this.smtpUsername, this.smtpPassword);
  }
}

export class StartedMailpitContainer extends AbstractStartedContainer {
  constructor(
    startedTestContainer: StartedTestContainer,
    private readonly smtpUsername?: string,
    private readonly smtpPassword?: string
  ) {
    super(startedTestContainer);
  }

  public getSmtpPort(): number {
    return this.getMappedPort(SMTP_PORT);
  }

  public getHttpPort(): number {
    return this.getMappedPort(HTTP_PORT);
  }

  public getHttpUrl(): string {
    return `http://${this.getHost()}:${this.getHttpPort()}`;
  }

  public getSmtpUsername(): string | undefined {
    return this.smtpUsername;
  }

  public getSmtpPassword(): string | undefined {
    return this.smtpPassword;
  }
}
