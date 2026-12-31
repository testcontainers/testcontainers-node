import type { Readable } from "node:stream";
import { getContainerRuntimeClient } from "../container-runtime";
import { checkContainerIsHealthy } from "../utils/test-helper";
import { Wait } from "../wait-strategies/wait";
import { AbstractStartedContainer } from "./abstract-started-container";
import { AbstractStoppedContainer } from "./abstract-stopped-container";
import { GenericContainer } from "./generic-container";

const IMAGE = "cristianrgreco/testcontainer:1.1.14";

describe("StoppedGenericContainer", { timeout: 180_000 }, () => {
  it("should start a stopped container persisting state", async () => {
    await using container = await new GenericContainer(IMAGE).withExposedPorts(8080).start();
    await container.exec(["sh", "-c", "echo 'testconfig' >> config.txt"]);
    const stoppedContainer = await container.stop({ remove: false });

    const startedContainer = await stoppedContainer.start();

    expect(startedContainer.getId()).toBe(container.getId());
    await checkContainerIsHealthy(startedContainer);
    expect((await startedContainer.exec(["cat", "config.txt"])).output).toContain("testconfig");
  });

  it("should make the original container usable again", async () => {
    await using container = new AbstractStartedContainer(
      await new GenericContainer(IMAGE).withExposedPorts(8080).start()
    );
    const stoppedContainer = await container.stop({ remove: false });

    await stoppedContainer.start();

    await checkContainerIsHealthy(container);
  });

  it("should stop a container that was started again", async () => {
    const container = await new GenericContainer(IMAGE).withExposedPorts(8080).start();
    const stoppedContainer = await container.stop({ remove: false });
    await stoppedContainer.start();

    await container.stop();

    await expectContainerToBeRemoved(container.getId());
  });

  it("should apply the wait strategy to the new run", async () => {
    await using container = await new GenericContainer(IMAGE)
      .withEntrypoint(["sh", "-c", "[ -f /started ] || echo ready; touch /started; sleep infinity"])
      .withWaitStrategy(Wait.forLogMessage("ready").withStartupTimeout(3_000))
      .start();
    const stoppedContainer = await container.stop({ remove: false });

    await expect(stoppedContainer.start()).rejects.toThrow(`Log message "ready" not received after 3000ms`);
  });

  it("should stream logs to the log consumer after starting again", async () => {
    const streams: Readable[] = [];
    await using container = await new GenericContainer(IMAGE)
      .withExposedPorts(8080)
      .withLogConsumer((stream) => streams.push(stream))
      .start();
    const stoppedContainer = await container.stop({ remove: false });

    await stoppedContainer.start();

    expect(streams).toHaveLength(2);
    const line = await new Promise((resolve) => streams[1].on("data", resolve));
    expect(line).toContain("Listening on port 8080");
  });

  it("should remove a stopped container", async () => {
    const container = await new GenericContainer(IMAGE).withExposedPorts(8080).start();
    const stoppedContainer = await container.stop({ remove: false });

    await stoppedContainer.remove();

    await expectContainerToBeRemoved(container.getId());
  });

  it("should start and remove through AbstractStoppedContainer", async () => {
    const container = await new GenericContainer(IMAGE).withExposedPorts(8080).start();
    const stoppedContainer = new AbstractStoppedContainer(await container.stop({ remove: false }));

    await checkContainerIsHealthy(await stoppedContainer.start());
    await container.stop({ remove: false });
    await stoppedContainer.remove();

    await expectContainerToBeRemoved(container.getId());
  });

  async function expectContainerToBeRemoved(id: string): Promise<void> {
    const client = await getContainerRuntimeClient();
    await expect(client.container.getById(id).inspect()).rejects.toThrow(/no such container/i);
  }
});
