import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import type Dockerode from "dockerode";
import { getContainerRuntimeClient } from "./container-runtime";
import { parseComposeContainerName } from "./container-runtime/clients/compose/parse-compose-container-name";
import { DockerImageClient } from "./container-runtime/clients/image/docker-image-client";
import { ImageName } from "./container-runtime/image-name";
import type { ContainerRuntimeClientStrategyResult } from "./container-runtime/strategies/types";
import { pullImage } from "./container-runtime/utils/pull-image";
import { resolveHost } from "./container-runtime/utils/resolve-host";
import { inspectContainerUntilPortsExposed } from "./generic-container/inspect-container-util-ports-exposed";
import {
  BoundPorts,
  ContainerExitedError,
  ContainerFetchError,
  ContainerLaunchError,
  ContainerNotFoundError,
  ContainerRuntimeError,
  GenericContainer,
  getContainerPort,
  PortBindingError,
  PullPolicy,
  StartedDockerComposeEnvironment,
  StartupCheckStrategy,
  type StartupStatus,
  StartupTimeoutError,
  TestcontainersError,
  Wait,
} from "./index";
import { resolveHostPortBinding } from "./utils/bound-ports";
import { CompositeWaitStrategy } from "./wait-strategies/composite-wait-strategy";
import { AbstractWaitStrategy } from "./wait-strategies/wait-strategy";

vi.mock("./container-runtime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./container-runtime")>();
  return {
    ...actual,
    getContainerRuntimeClient: vi.fn(),
  };
});

describe("Typed errors", { concurrent: false }, () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("constructs exported error hierarchy with cause and metadata", () => {
    const rootCause = new Error("socket hang up");
    const timeoutErr = new StartupTimeoutError("timed out", {
      strategy: "HttpWaitStrategy",
      timeout: 5000,
      containerId: "abc",
      cause: rootCause,
    });
    const exitedErr = new ContainerExitedError("exited", {
      exitCode: 137,
      containerId: "abc",
      logs: "killed",
      cause: rootCause,
    });
    const fetchErr = new ContainerFetchError("pull failed", {
      imageName: "alpine:latest",
      output: "manifest unknown",
      cause: rootCause,
    });
    const portErr = new PortBindingError("missing port", { port: 8080 });
    const notFoundErr = new ContainerNotFoundError("not running", { containerName: "db" });
    const runtimeErr = new ContainerRuntimeError("no runtime", { cause: rootCause });

    expect(timeoutErr).toBeInstanceOf(Error);
    expect(timeoutErr).toBeInstanceOf(TestcontainersError);
    expect(timeoutErr).toBeInstanceOf(ContainerLaunchError);
    expect(timeoutErr).toBeInstanceOf(StartupTimeoutError);
    expect(timeoutErr.name).toBe("StartupTimeoutError");
    expect(timeoutErr.strategy).toBe("HttpWaitStrategy");
    expect(timeoutErr.timeout).toBe(5000);
    expect(timeoutErr.containerId).toBe("abc");
    expect(timeoutErr.cause).toBe(rootCause);

    expect(exitedErr).toBeInstanceOf(ContainerLaunchError);
    expect(exitedErr).toBeInstanceOf(ContainerExitedError);
    expect(exitedErr.name).toBe("ContainerExitedError");
    expect(exitedErr.exitCode).toBe(137);
    expect(exitedErr.logs).toBe("killed");
    expect(exitedErr.cause).toBe(rootCause);

    expect(fetchErr).toBeInstanceOf(TestcontainersError);
    expect(fetchErr.name).toBe("ContainerFetchError");
    expect(fetchErr.imageName).toBe("alpine:latest");
    expect(fetchErr.output).toBe("manifest unknown");
    expect(fetchErr.cause).toBe(rootCause);

    expect(portErr).toBeInstanceOf(TestcontainersError);
    expect(portErr.name).toBe("PortBindingError");
    expect(portErr.port).toBe(8080);

    expect(notFoundErr).toBeInstanceOf(TestcontainersError);
    expect(notFoundErr.name).toBe("ContainerNotFoundError");
    expect(notFoundErr.containerName).toBe("db");

    expect(runtimeErr).toBeInstanceOf(TestcontainersError);
    expect(runtimeErr.name).toBe("ContainerRuntimeError");
    expect(runtimeErr.cause).toBe(rootCause);
  });

  it("throws PortBindingError for missing port bindings and invalid port strings", () => {
    const boundPorts = new BoundPorts();

    expect(() => boundPorts.getBinding(8080)).toThrowError(PortBindingError);
    try {
      boundPorts.getBinding(8080);
    } catch (err) {
      expect(err).toBeInstanceOf(PortBindingError);
      expect((err as PortBindingError).message).toBe("No port binding found for :8080/tcp");
      expect((err as PortBindingError).port).toBe("8080/tcp");
    }

    expect(() => boundPorts.getFirstBinding()).toThrowError(PortBindingError);
    expect(() =>
      resolveHostPortBinding([{ address: "::1", family: 6 }], [{ hostIp: "0.0.0.0", hostPort: 5000 }])
    ).toThrowError(PortBindingError);
    expect(() => getContainerPort("invalid" as unknown as number)).toThrowError(PortBindingError);
  });

  it("throws ContainerNotFoundError for unknown Compose containers", () => {
    const env = new StartedDockerComposeEnvironment({}, { filePath: ".", files: ["compose.yml"], projectName: "proj" });

    expect(() => env.getContainer("missing")).toThrowError(ContainerNotFoundError);
    try {
      env.getContainer("missing");
    } catch (err) {
      expect(err).toBeInstanceOf(ContainerNotFoundError);
      expect((err as ContainerNotFoundError).containerName).toBe("missing");
      expect((err as ContainerNotFoundError).message).toBe('Cannot get container "missing" as it is not running');
    }

    expect(() => parseComposeContainerName("proj", "invalid-name")).toThrowError(ContainerNotFoundError);
  });

  it("throws StartupTimeoutError with strategy, timeout, and containerId when port exposure times out", async () => {
    const inspectFn = vi.fn().mockResolvedValue({
      HostConfig: { PortBindings: { "8080/tcp": [] } },
      NetworkSettings: { Ports: {} },
    });

    await expect(inspectContainerUntilPortsExposed(inspectFn, "cid-ports", 0)).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "inspectContainerUntilPortsExposed",
      timeout: 0,
      containerId: "cid-ports",
    });
  });

  it("throws StartupTimeoutError and ContainerExitedError in LogWaitStrategy", async () => {
    const stream = new PassThrough();
    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      container: { logs: vi.fn().mockResolvedValue(stream) },
    } as never);

    const container = { id: "cid-log" } as Dockerode.Container;
    const waitStrategy = Wait.forLogMessage("Ready").withStartupTimeout(10);

    await expect(waitStrategy.waitUntilReady(container, new BoundPorts())).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "LogWaitStrategy",
      timeout: 10,
      containerId: "cid-log",
    });

    const endedStream = new PassThrough();
    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      container: { logs: vi.fn().mockResolvedValue(endedStream) },
    } as never);
    const endPromise = Wait.forLogMessage("Ready").withStartupTimeout(5000).waitUntilReady(container, new BoundPorts());
    setImmediate(() => endedStream.end());

    await expect(endPromise).rejects.toMatchObject({
      name: "ContainerExitedError",
      containerId: "cid-log",
    });
  });

  it("throws StartupTimeoutError with network cause and ContainerExitedError with exitCode in HttpWaitStrategy", async () => {
    const boundPorts = new BoundPorts();
    boundPorts.setBinding(8080, 1);

    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      info: { containerRuntime: { host: "127.0.0.1" } },
      container: {
        inspect: vi.fn().mockResolvedValue({ State: { Status: "running", ExitCode: 0 } }),
        logs: vi.fn(),
      },
    } as never);

    const container = { id: "cid-http" } as Dockerode.Container;
    let caughtTimeout: unknown;
    try {
      await Wait.forHttp("/health", 8080)
        .withStartupTimeout(0)
        .withReadTimeout(50)
        .waitUntilReady(container, boundPorts);
    } catch (err) {
      caughtTimeout = err;
    }
    expect(caughtTimeout).toBeInstanceOf(StartupTimeoutError);
    expect(caughtTimeout).toMatchObject({
      strategy: "HttpWaitStrategy",
      timeout: 0,
      containerId: "cid-http",
    });
    expect((caughtTimeout as StartupTimeoutError).cause).toBeDefined();

    const logStream = new PassThrough();
    logStream.end("fatal error\n");
    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      info: { containerRuntime: { host: "127.0.0.1" } },
      container: {
        inspect: vi.fn().mockResolvedValue({ State: { Status: "exited", ExitCode: 137 } }),
        logs: vi.fn().mockResolvedValue(logStream),
      },
    } as never);

    await expect(
      Wait.forHttp("/health", 8080, { abortOnContainerExit: true })
        .withStartupTimeout(5000)
        .waitUntilReady(container, boundPorts)
    ).rejects.toMatchObject({
      name: "ContainerExitedError",
      exitCode: 137,
      containerId: "cid-http",
      logs: "fatal error",
    });

    const logsError = new Error("logs unavailable");
    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      info: { containerRuntime: { host: "127.0.0.1" } },
      container: {
        inspect: vi.fn().mockResolvedValue({ State: { Status: "exited", ExitCode: 2 } }),
        logs: vi.fn().mockRejectedValue(logsError),
      },
    } as never);

    await expect(
      Wait.forHttp("/health", 8080, { abortOnContainerExit: true })
        .withStartupTimeout(5000)
        .waitUntilReady(container, boundPorts)
    ).rejects.toMatchObject({
      name: "ContainerExitedError",
      exitCode: 2,
      containerId: "cid-http",
      cause: logsError,
    });
  });

  it("throws StartupTimeoutError and ContainerLaunchError in remaining wait strategies", async () => {
    const container = { id: "cid-ws" } as Dockerode.Container;
    const boundPorts = new BoundPorts();

    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      container: {
        inspect: vi.fn().mockResolvedValue({ State: { Health: { Status: "unhealthy" } } }),
        exec: vi.fn().mockResolvedValue({ exitCode: 1, output: "", stdout: "", stderr: "" }),
      },
    } as never);

    await expect(Wait.forHealthCheck().waitUntilReady(container, boundPorts)).rejects.toMatchObject({
      name: "ContainerLaunchError",
      containerId: "cid-ws",
    });

    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      container: {
        inspect: vi.fn().mockResolvedValue({ State: { Health: { Status: "starting" } } }),
        exec: vi.fn().mockResolvedValue({ exitCode: 1, output: "", stdout: "", stderr: "" }),
      },
    } as never);

    await expect(
      Wait.forHealthCheck().withStartupTimeout(0).waitUntilReady(container, boundPorts)
    ).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "HealthCheckWaitStrategy",
      timeout: 0,
      containerId: "cid-ws",
    });

    await expect(
      Wait.forSuccessfulCommand("true").withStartupTimeout(0).waitUntilReady(container)
    ).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "ShellWaitStrategy",
      timeout: 0,
      containerId: "cid-ws",
    });

    class NeverReadyStrategy extends AbstractWaitStrategy {
      public async waitUntilReady(): Promise<void> {
        return new Promise(() => undefined);
      }
    }
    const composite = new CompositeWaitStrategy([new NeverReadyStrategy()]).withDeadline(10);
    await expect(composite.waitUntilReady(container, boundPorts)).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "CompositeWaitStrategy",
      timeout: 10,
      containerId: "cid-ws",
    });

    const failingStartup = new (class extends StartupCheckStrategy {
      public override async checkStartupState(): Promise<StartupStatus> {
        return "FAIL";
      }
    })();
    await expect(failingStartup.waitUntilReady(container)).rejects.toMatchObject({
      name: "ContainerLaunchError",
      containerId: "cid-ws",
    });

    const timeoutStartup = new (class CustomStartupStrategy extends StartupCheckStrategy {
      public override async checkStartupState(): Promise<StartupStatus> {
        return "PENDING";
      }
    })().withStartupTimeout(0);
    await expect(timeoutStartup.waitUntilReady(container)).rejects.toMatchObject({
      name: "StartupTimeoutError",
      strategy: "CustomStartupStrategy",
      timeout: 0,
      containerId: "cid-ws",
    });
  });

  it("throws ContainerFetchError with imageName and cause on image pull/build failures", async () => {
    vi.mocked(getContainerRuntimeClient).mockResolvedValue({
      image: { exists: vi.fn().mockResolvedValue(false) },
    } as never);

    await expect(
      new GenericContainer("alpine:3.20").withPullPolicy(PullPolicy.neverPull()).start()
    ).rejects.toMatchObject({
      name: "ContainerFetchError",
      imageName: "alpine:3.20",
    });

    await expect(
      GenericContainer.fromDockerfile(".").withPullPolicy(PullPolicy.neverPull()).build()
    ).rejects.toMatchObject({
      name: "ContainerFetchError",
    });

    const pullCause = new Error("manifest unknown");
    const mockDockerode = {
      getImage: vi.fn(() => ({ inspect: vi.fn().mockRejectedValue(new Error("no such image")) })),
      pull: vi.fn().mockRejectedValue(pullCause),
      buildImage: vi.fn().mockRejectedValue(pullCause),
    } as unknown as Dockerode;

    const imageClient = new DockerImageClient(mockDockerode, "index.docker.io");
    await expect(imageClient.pull(ImageName.fromString("alpine:missing"))).rejects.toMatchObject({
      name: "ContainerFetchError",
      imageName: "alpine:missing",
      cause: pullCause,
    });

    const emptyContext = mkdtempSync(path.join(tmpdir(), "tc-build-err-"));
    try {
      await expect(imageClient.build(emptyContext, { t: "custom:tag" })).rejects.toMatchObject({
        name: "ContainerFetchError",
        imageName: "custom:tag",
        cause: pullCause,
      });
    } finally {
      rmSync(emptyContext, { recursive: true, force: true });
    }

    await expect(
      pullImage(mockDockerode, "index.docker.io", { imageName: ImageName.fromString("alpine:missing"), force: true })
    ).rejects.toMatchObject({
      name: "ContainerFetchError",
      imageName: "alpine:missing",
      cause: pullCause,
    });
  });

  it("throws ContainerRuntimeError on unsupported runtime protocol", async () => {
    await expect(
      resolveHost(
        new EventEmitter() as unknown as Dockerode,
        { uri: "ftp://docker:21", allowUserOverrides: false } as ContainerRuntimeClientStrategyResult,
        "index"
      )
    ).rejects.toBeInstanceOf(ContainerRuntimeError);
  });
});
