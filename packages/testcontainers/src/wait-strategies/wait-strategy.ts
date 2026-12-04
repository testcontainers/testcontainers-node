import type Dockerode from "dockerode";
import type { BoundPorts } from "../utils/bound-ports";

export interface WaitStrategy {
  waitUntilReady(container: Dockerode.Container, boundPorts: BoundPorts, startTime?: Date): Promise<void>;

  withStartupTimeout(startupTimeoutMs: number): WaitStrategy;

  isStartupTimeoutSet(): boolean;

  getStartupTimeout(): number;
}

export abstract class AbstractWaitStrategy implements WaitStrategy {
  protected startupTimeoutMs = 60_000;
  private startupTimeoutSet = false;

  public abstract waitUntilReady(
    container: Dockerode.Container,
    boundPorts: BoundPorts,
    startTime?: Date
  ): Promise<void>;

  public withStartupTimeout(startupTimeoutMs: number): this {
    this.startupTimeoutMs = startupTimeoutMs;
    this.startupTimeoutSet = true;
    return this;
  }

  public isStartupTimeoutSet(): boolean {
    return this.startupTimeoutSet;
  }

  public getStartupTimeout(): number {
    return this.startupTimeoutMs;
  }

  public withDefaultStartupTimeout(startupTimeoutMs: number): WaitStrategy {
    if (this.startupTimeoutSet) {
      return this;
    }
    const clone: this = Object.assign(Object.create(Object.getPrototypeOf(this)), this);
    return clone.withStartupTimeout(startupTimeoutMs);
  }
}

export function applyDefaultStartupTimeout(waitStrategy: WaitStrategy, startupTimeoutMs: number): WaitStrategy {
  if (waitStrategy instanceof AbstractWaitStrategy) {
    return waitStrategy.withDefaultStartupTimeout(startupTimeoutMs);
  }
  if (!waitStrategy.isStartupTimeoutSet()) {
    waitStrategy.withStartupTimeout(startupTimeoutMs);
  }
  return waitStrategy;
}
