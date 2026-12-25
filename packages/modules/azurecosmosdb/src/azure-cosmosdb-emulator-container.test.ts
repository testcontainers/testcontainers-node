import https from "node:https";
import { CosmosClient, PartitionKeyKind } from "@azure/cosmos";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { AzureCosmosDbEmulatorContainer } from "./azure-cosmosdb-emulator-container";

const IMAGE = getImage(__dirname);

describe("AzureCosmosDbEmulatorContainer", { timeout: 180_000 }, async () => {
  it("should set https protocol", async () => {
    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE).withProtocol("https").start();
    const connectionUri = container.getConnectionUri();
    expect(connectionUri).toContain("AccountEndpoint=https://");
  });

  it("should set http protocol if no protocol is specified", async () => {
    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE).start();
    const connectionUri = container.getConnectionUri();
    expect(connectionUri).toContain("AccountEndpoint=http://");
  });

  // httpCreateDB {
  it("should be able to create a database using http", async () => {
    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE).withProtocol("http").start();
    const cosmosClient = new CosmosClient({
      endpoint: container.getEndpoint(),
      key: container.getKey(),
    });

    const dbName = "testdb";
    const createResponse = await cosmosClient.databases.createIfNotExists({
      id: dbName,
    });
    expect(createResponse.statusCode).toBe(201);

    const db = await cosmosClient.database(dbName).read();
    expect(db.database.id).toBe(dbName);
  });
  // }

  it("should be able to create a database using https", async () => {
    // httpsCreateDB {
    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE).withProtocol("https").start();

    const cosmosClient = new CosmosClient({
      endpoint: container.getEndpoint(),
      key: container.getKey(),
      agent: new https.Agent({
        rejectUnauthorized: false,
      }),
    });
    // }

    const dbName = "testdb";
    const createResponse = await cosmosClient.databases.createIfNotExists({
      id: dbName,
    });
    expect(createResponse.statusCode).toBe(201);

    const db = await cosmosClient.database(dbName).read();
    expect(db.database.id).toBe(dbName);
  });

  it("should wait for the database schema when the gateway is listening first", async () => {
    const holdSchemaUntilRequestFails = `#!/bin/bash
      if [[ "$*" == *"CREATE EXTENSION pgcosmos"* ]]; then
        until grep -q 'schema "cosmos_api" does not exist' /logs/pglog.log; do sleep 0.1; done
      fi
      exec /usr/bin/psql "$@"`;

    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE)
      .withCopyContentToContainer([
        { content: holdSchemaUntilRequestFails, target: "/usr/local/bin/psql", mode: 0o755 },
      ])
      .start();

    const cosmosClient = new CosmosClient({
      endpoint: container.getEndpoint(),
      key: container.getKey(),
    });

    const createResponse = await cosmosClient.databases.create({ id: "testdb" });
    expect(createResponse.statusCode).toBe(201);
  });

  it("should be able to create a container and store and retrieve items", async () => {
    // createAndRead {
    const dbName = "testdb";
    const containerName = "testcontainer";

    await using container = await new AzureCosmosDbEmulatorContainer(IMAGE).withProtocol("http").start();

    const cosmosClient = new CosmosClient({
      endpoint: container.getEndpoint(),
      key: container.getKey(),
    });

    await cosmosClient.databases.createIfNotExists({ id: dbName });

    const dbClient = cosmosClient.database(dbName);
    await dbClient.containers.createIfNotExists({
      id: containerName,
      partitionKey: {
        kind: PartitionKeyKind.Hash,
        paths: ["/foo"],
      },
    });

    const containerClient = dbClient.container(containerName);
    const createResponse = await containerClient.items.create({ foo: "bar" });

    const readItem = await containerClient.item(createResponse.item.id, "bar").read();
    expect(readItem.resource.foo).toEqual("bar");
    // }
  });
});
