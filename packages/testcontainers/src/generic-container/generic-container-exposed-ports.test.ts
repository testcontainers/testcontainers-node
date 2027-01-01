import { describe, expectTypeOf } from "vitest";
import type { StartedTestContainer, TestContainer } from "../test-container";
import { AbstractStartedContainer } from "./abstract-started-container";
import { GenericContainer } from "./generic-container";

const IMAGE = "cristianrgreco/testcontainer:1.1.14";

describe("GenericContainer exposed port types", () => {
  it("narrows the started container to the exposed ports", () => {
    const start = () =>
      new GenericContainer(IMAGE).withExposedPorts(8080, "53/udp", { container: 9000, host: 19000 }).start();

    expectTypeOf(start).returns.resolves.toEqualTypeOf<StartedTestContainer<8080 | 53 | 9000>>();
  });

  it("keeps the ports through later builder calls and repeated withExposedPorts calls", () => {
    const start = () =>
      new GenericContainer(IMAGE)
        .withExposedPorts(8080)
        .withEnvironment({ KEY: "value" })
        .withExposedPorts(9000)
        .start();

    expectTypeOf(start).returns.resolves.toEqualTypeOf<StartedTestContainer<8080 | 9000>>();
  });

  it("narrows the started container when the builder is typed as TestContainer", () => {
    const start = (container: TestContainer) => container.withExposedPorts(8080).start();

    expectTypeOf(start).returns.resolves.toEqualTypeOf<StartedTestContainer<8080>>();
  });

  it("keeps the ports through AbstractStartedContainer", () => {
    const getMappedPorts = (started: StartedTestContainer<8080>) => {
      const container = new AbstractStartedContainer(started);
      return [
        container.getMappedPort(8080),
        container.getMappedPort("8080/tcp"),
        // @ts-expect-error 8081 was not exposed
        container.getMappedPort(8081),
        // @ts-expect-error 8081 was not exposed
        container.getMappedPort("8081/tcp"),
      ];
    };

    expectTypeOf(getMappedPorts).returns.toEqualTypeOf<number[]>();
  });

  it("accepts any port when the ports are not known statically", () => {
    const port: number = 8080;
    const builder: GenericContainer = new GenericContainer(IMAGE).withExposedPorts(8080);
    const fromVariable = () => new GenericContainer(IMAGE).withExposedPorts(port).start();
    const fromTypedBuilder = () => builder.start();
    const withoutExposedPorts = () => new GenericContainer(IMAGE).start();

    expectTypeOf(fromVariable).returns.resolves.toEqualTypeOf<StartedTestContainer>();
    expectTypeOf(fromTypedBuilder).returns.resolves.toEqualTypeOf<StartedTestContainer>();
    expectTypeOf(withoutExposedPorts).returns.resolves.toEqualTypeOf<StartedTestContainer>();
  });

  it("rejects mapped ports that were not exposed", () => {
    const getMappedPorts = (container: StartedTestContainer<8080 | 53>) => [
      container.getMappedPort(8080),
      container.getMappedPort(53, "udp"),
      container.getMappedPort("53/udp"),
      // @ts-expect-error 8081 was not exposed
      container.getMappedPort(8081),
      // @ts-expect-error 8081 was not exposed
      container.getMappedPort("8081/tcp"),
    ];

    expectTypeOf(getMappedPorts).returns.toEqualTypeOf<number[]>();
  });
});
