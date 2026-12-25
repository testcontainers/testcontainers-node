import type { Readable } from "node:stream";
import { containerLog } from "../common";
import { checkContainerIsHealthy } from "../utils/test-helper";
import { Wait } from "../wait-strategies/wait";
import { GenericContainer } from "./generic-container";

describe("GenericContainer logs", { timeout: 180_000 }, () => {
  it("should stream logs from a container before start", async () => {
    const line = await new Promise((resolve) => {
      return new GenericContainer("cristianrgreco/testcontainer:1.1.14")
        .withExposedPorts(8080)
        .withLogConsumer((stream) => stream.on("data", (chunk) => resolve(chunk)))
        .start()
        .then((startedContainer) => startedContainer.stop());
    });

    expect(line).toContain("Listening on port 8080");
  });

  it("should stream logs from a started container", async () => {
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withExposedPorts(8080)
      .start();

    const stream = await container.logs();
    const log = await new Promise((resolve) => stream.on("data", (line) => resolve(line)));
    expect(log).toContain("Listening on port 8080");
  });

  it("should stream logs with since option from a started container", async () => {
    const pauseMs = 5 * 1000;
    const logBeforeSleep = "first";
    const logAfterSleep = "second";
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withEntrypoint([
        "/bin/sh",
        "-c",
        `echo ${logBeforeSleep} && sleep ${pauseMs / 1000} && echo ${logAfterSleep} && sleep infinity`,
      ])
      .withWaitStrategy(Wait.forLogMessage(logBeforeSleep))
      .start();

    await new Promise((resolve) => setTimeout(resolve, pauseMs));

    const inSleepTimestamp = Date.now() - pauseMs + 1000;
    const since = Math.floor(inSleepTimestamp / 1000);

    const stream = await container.logs({ since });
    const log: string = await new Promise((resolve) => stream.on("data", (line) => resolve(line.trim())));

    expect(log).toBe(logAfterSleep);
  });

  it("should stream logs from a running container after restart", { concurrent: false }, async () => {
    const containerLogTraceSpy = vi.spyOn(containerLog, "trace");
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withExposedPorts(8080)
      .start();

    await container.restart();

    const logs = containerLogTraceSpy.mock.calls;
    expect(logs.some((line) => line.includes("Listening on port 8080"))).toBe(true);
  });

  it("should keep streaming logs to the log consumer after restart", async () => {
    const lines: string[] = [];
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withExposedPorts(8080)
      .withLogConsumer((stream) => stream.on("data", (line) => lines.push(line)))
      .start();
    await vi.waitFor(() => expect(lines.filter((l) => l.includes("Listening on port 8080"))).toHaveLength(1));

    await container.restart();

    await vi.waitFor(() => expect(lines.filter((l) => l.includes("Listening on port 8080"))).toHaveLength(2));
  });

  it("should not repeat or lose log lines when restarting", async () => {
    let logs = "";
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withEntrypoint([
        "sh",
        "-c",
        "run=$(cat /proc/sys/kernel/random/uuid); trap 'echo $run stopped; exit' TERM; i=0; while true; do i=$((i+1)); echo $run $i; sleep 0.02; done",
      ])
      .withWaitStrategy(Wait.forLogMessage(/ 10$/m))
      .withLogConsumer((stream) => stream.on("data", (data) => (logs += data)))
      .start();

    await container.restart({ timeout: 10_000 });

    const lines = logs.trim().split("\n");
    expect(lines).toEqual([...new Set(lines)]);
    const [firstRun] = lines[0].split(" ");
    expect(lines).toContain(`${firstRun} stopped`);
  });

  it("should restart when the log consumer does not read the stream", async () => {
    const streams: Readable[] = [];
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withExposedPorts(8080)
      .withLogConsumer((stream) => streams.push(stream))
      .start();

    await container.restart();

    expect(streams.map((stream) => stream.destroyed)).toEqual([true, false]);
    await checkContainerIsHealthy(container);
  });
});
