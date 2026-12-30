import type Dockerode from "dockerode";
import type { ContainerRuntimeClient } from "../container-runtime";
import { StartedNetwork } from "../network/network";
import { BoundPorts } from "../utils/bound-ports";
import { Wait } from "../wait-strategies/wait";
import { AbstractStartedContainer } from "./abstract-started-container";
import { StartedGenericContainer } from "./started-generic-container";

const networks = {
  app: { NetworkID: "app-id", IPAddress: "172.18.0.2" },
  bridge: { NetworkID: "bridge-id", IPAddress: "172.17.0.2" },
};

function startedContainer(
  attachedNetworks: Record<string, { NetworkID: string; IPAddress: string }> = networks
): StartedGenericContainer {
  return new StartedGenericContainer(
    { id: "container-id" } as Dockerode.Container,
    "localhost",
    { NetworkSettings: { Networks: attachedNetworks } } as Dockerode.ContainerInspectInfo,
    new BoundPorts(),
    "container",
    Wait.forListeningPorts(),
    true
  );
}

function startedNetwork(name: string): StartedNetwork {
  return new StartedNetwork({} as ContainerRuntimeClient, name, { id: `${name}-id` } as Dockerode.Network);
}

describe.each([
  { method: "getIpAddress", expected: networks.app.IPAddress },
  { method: "getNetworkId", expected: networks.app.NetworkID },
] as const)("$method", ({ method, expected }) => {
  it("looks up a network by name", () => {
    expect(startedContainer()[method]("app")).toBe(expected);
  });

  it("looks up a StartedNetwork", () => {
    expect(startedContainer()[method](startedNetwork("app"))).toBe(expected);
  });

  it.each(["missing", "constructor", "toString"])("rejects the unknown network name %s", (name) => {
    expect(() => startedContainer()[method](name)).toThrow(
      `Container "container-id" is not connected to network "${name}". Connected networks: app, bridge`
    );
  });

  it("rejects an unknown StartedNetwork", () => {
    expect(() => startedContainer()[method](startedNetwork("missing"))).toThrow(
      'Container "container-id" is not connected to network "missing". Connected networks: app, bridge'
    );
  });

  it("reports when the container has no networks", () => {
    expect(() => startedContainer({})[method]("app")).toThrow(
      'Container "container-id" is not connected to network "app". Connected networks: none'
    );
  });

  it("forwards a StartedNetwork through AbstractStartedContainer", () => {
    const container = new AbstractStartedContainer(startedContainer());
    expect(container[method](startedNetwork("app"))).toBe(expected);
  });
});
