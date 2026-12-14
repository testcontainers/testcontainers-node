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
    // Overrides only the timeout; other state on `this` stays on the caller's instance.
    let timeoutMs = startupTimeoutMs;
    return new Proxy(this, {
      get: (target, property, receiver) => {
        if (property === "startupTimeoutMs") {
          return timeoutMs;
        }
        if (property === "startupTimeoutSet") {
          return true;
        }
        return Reflect.get(target, property, receiver);
      },
      set: (target, property, value) => {
        if (property === "startupTimeoutMs") {
          timeoutMs = value;
          return true;
        }
        if (property === "startupTimeoutSet") {
          return true;
        }
        return Reflect.set(target, property, value);
      },
    });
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
