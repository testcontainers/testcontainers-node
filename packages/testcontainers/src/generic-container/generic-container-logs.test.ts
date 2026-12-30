import type { Readable } from "node:stream";
import { containerLog } from "../common";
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
    const streams: Readable[] = [];
    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withExposedPorts(8080)
      .withLogConsumer((stream) => streams.push(stream))
      .start();

    await container.restart();

    expect(streams).toHaveLength(2);
    const line = await new Promise((resolve) => streams[1].on("data", resolve));
    expect(line).toContain("Listening on port 8080");
  });

  it("should emit stdout and stderr on data and support filtering with stdout/stderr options", async () => {
    let consumerData = "";
    const consumerErr: unknown[] = [];

    await using container = await new GenericContainer("cristianrgreco/testcontainer:1.1.14")
      .withEntrypoint(["/bin/sh", "-c", "echo out-1; echo err-1 >&2; echo out-end; echo err-end >&2; sleep infinity"])
      .withLogConsumer((stream) => {
        stream.on("data", (chunk) => {
          consumerData += String(chunk);
        });
        stream.on("err", (chunk) => consumerErr.push(chunk));
      })
      .withWaitStrategy(Wait.forAll([Wait.forLogMessage("out-end"), Wait.forLogMessage("err-end")]))
      .start();

    const readUntil = async (
      opts: { stdout?: boolean; stderr?: boolean } | undefined,
      markers: string[]
    ): Promise<{ data: string; errEvents: unknown[] }> => {
      const stream = await container.logs(opts);
      const errEvents: unknown[] = [];
      let data = "";
      try {
        await new Promise<void>((resolve, reject) => {
          stream.on("error", reject);
          stream.on("err", (chunk) => errEvents.push(chunk));
          stream.on("data", (chunk) => {
            data += String(chunk);
            if (markers.every((marker) => data.includes(marker))) {
              resolve();
            }
          });
        });
      } finally {
        stream.destroy();
      }
      return { data, errEvents };
    };

    const all = await readUntil(undefined, ["out-1", "err-1", "out-end", "err-end"]);
    expect(all.errEvents).toEqual([]);

    expect(consumerData).toContain("out-1");
    expect(consumerData).toContain("err-1");
    expect(consumerErr).toEqual([]);

    const stdoutOnly = await readUntil({ stdout: true, stderr: false }, ["out-1", "out-end"]);
    expect(stdoutOnly.data).not.toContain("err-1");
    expect(stdoutOnly.data).not.toContain("err-end");
    expect(stdoutOnly.errEvents).toEqual([]);

    const stderrOnly = await readUntil({ stdout: false, stderr: true }, ["err-1", "err-end"]);
    expect(stderrOnly.data).not.toContain("out-1");
    expect(stderrOnly.data).not.toContain("out-end");
    expect(stderrOnly.errEvents).toEqual([]);

    await expect(container.logs({ stdout: false, stderr: false })).rejects.toThrow(
      "At least one of stdout or stderr must be enabled"
    );
  });
});
