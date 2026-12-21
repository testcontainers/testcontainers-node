import { text } from "node:stream/consumers";
import type Dockerode from "dockerode";
import { Agent, request } from "undici";
import { IntervalRetry, log } from "../common";
import { type ContainerRuntimeClient, getContainerRuntimeClient } from "../container-runtime";
import { ContainerExitedError, StartupTimeoutError } from "../errors";
import type { BoundPorts } from "../utils/bound-ports";
import { undiciResponseToFetchResponse } from "./utils/undici-response-parser";
import { AbstractWaitStrategy } from "./wait-strategy";

export interface HttpWaitStrategyOptions {
  abortOnContainerExit?: boolean;
}

export class HttpWaitStrategy extends AbstractWaitStrategy {
  private protocol = "http";
  private method = "GET";
  private headers: { [key: string]: string } = {};
  private readonly predicates: Array<(response: Response) => Promise<boolean>> = [];
  private _allowInsecure = false;
  private readTimeoutMs = 1000;

  constructor(
    private readonly path: string,
    private readonly port: number,
    private readonly options: HttpWaitStrategyOptions
  ) {
    super();
  }

  public forStatusCode(statusCode: number): this {
    this.predicates.push(async (response: Response) => response.status === statusCode);
    return this;
  }

  public forStatusCodeMatching(predicate: (statusCode: number) => boolean): this {
    this.predicates.push(async (response: Response) => predicate(response.status));
    return this;
  }

  public forResponsePredicate(predicate: (response: string) => boolean): this {
    this.predicates.push(async (response: Response) => predicate(await response.text()));
    return this;
  }

  public withMethod(method: string): this {
    this.method = method;
    return this;
  }

  public withHeaders(headers: { [key: string]: string }): this {
    this.headers = { ...this.headers, ...headers };
    return this;
  }

  public withBasicCredentials(username: string, password: string): this {
    const base64Encoded = Buffer.from(`${username}:${password}`).toString("base64");
    this.headers = { ...this.headers, Authorization: `Basic ${base64Encoded}` };
    return this;
  }

  public withReadTimeout(readTimeoutMs: number): this {
    this.readTimeoutMs = readTimeoutMs;
    return this;
  }

  public usingTls(): this {
    this.protocol = "https";
    return this;
  }

  public allowInsecure(): this {
    this._allowInsecure = true;
    return this;
  }

  public async waitUntilReady(container: Dockerode.Container, boundPorts: BoundPorts): Promise<void> {
    log.debug(`Waiting for HTTP...`, { containerId: container.id });

    let containerExited = false;
    let exitCode: number | undefined;
    let lastError: unknown;
    const client = await getContainerRuntimeClient();
    const { abortOnContainerExit } = this.options;
    // Scoped per invocation: one strategy instance can drive concurrent waits, so a shared
    // agent would let one finished wait destroy a dispatcher another is still using.
    const agent = this.createInsecureAgent();

    try {
      await new IntervalRetry<Response | undefined, Error>(this.readTimeoutMs).retryUntil(
        async () => {
          try {
            const probe = await this.probeEndpoint(container, boundPorts, client, agent, abortOnContainerExit);
            containerExited = probe.containerExited;
            exitCode = probe.exitCode;
            return probe.response;
          } catch (err) {
            lastError = err;
            return undefined;
          }
        },
        async (response) => (abortOnContainerExit && containerExited ? true : this.matchesPredicates(response)),
        () => {
          const message = `URL ${this.path} not accessible after ${this.startupTimeoutMs}ms`;
          log.error(message, { containerId: container.id });
          throw new StartupTimeoutError(message, {
            strategy: "HttpWaitStrategy",
            timeout: this.startupTimeoutMs,
            containerId: container.id,
            cause: lastError,
          });
        },
        this.startupTimeoutMs
      );
    } finally {
      // Force-close: status-only predicates never read the body, so a graceful close() could
      // hang waiting on unreleased connections. Nothing left to drain once the wait is done.
      await agent?.destroy();
    }

    if (abortOnContainerExit && containerExited) {
      return this.handleContainerExit(container, exitCode);
    }

    log.debug(`HTTP wait strategy complete`, { containerId: container.id });
  }

  private async probeEndpoint(
    container: Dockerode.Container,
    boundPorts: BoundPorts,
    client: ContainerRuntimeClient,
    agent: Agent | undefined,
    abortOnContainerExit?: boolean
  ): Promise<{ containerExited: boolean; exitCode?: number; response?: Response }> {
    if (abortOnContainerExit) {
      const containerState = (await client.container.inspect(container)).State;

      if (containerState.Status === "exited") {
        return { containerExited: true, exitCode: containerState.ExitCode };
      }
    }

    const url = `${this.protocol}://${client.info.containerRuntime.host}:${boundPorts.getBinding(this.port)}${this.path}`;
    return { containerExited: false, response: await this.sendRequest(url, agent) };
  }

  private async sendRequest(url: string, agent: Agent | undefined): Promise<Response> {
    return undiciResponseToFetchResponse(
      await request(url, {
        method: this.method,
        signal: AbortSignal.timeout(this.readTimeoutMs),
        headers: this.headers,
        dispatcher: agent,
      })
    );
  }

  private async matchesPredicates(response: Response | undefined): Promise<boolean> {
    if (response === undefined) {
      return false;
    }
    if (!this.predicates.length) {
      return response.ok;
    }
    for (const predicate of this.predicates) {
      const result = await predicate(response);
      if (!result) {
        return false;
      }
    }
    return true;
  }

  private async handleContainerExit(container: Dockerode.Container, exitCode?: number) {
    const tail = 50;
    const client = await getContainerRuntimeClient();

    try {
      const lastLogs = (await text(await client.container.logs(container, { tail }))).trim();
      const message = `Container exited during HTTP healthCheck, last ${tail} logs: ${lastLogs}`;
      log.error(message, { containerId: container.id });
      throw new ContainerExitedError(message, { containerId: container.id, exitCode, logs: lastLogs });
    } catch (err) {
      if (err instanceof ContainerExitedError) {
        throw err;
      }
      const message = "Container exited during HTTP healthCheck, failed to get last logs";
      log.error(message, { containerId: container.id });
      throw new ContainerExitedError(message, { containerId: container.id, exitCode, cause: err });
    }
  }

  private createInsecureAgent(): Agent | undefined {
    if (!this._allowInsecure) {
      return undefined;
    }

    return new Agent({
      connect: {
        rejectUnauthorized: false,
      },
    });
  }
}
