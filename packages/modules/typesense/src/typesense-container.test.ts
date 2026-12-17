import { Client } from "typesense";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { TypesenseContainer } from "./typesense-container";

const IMAGE = getImage(__dirname);

describe("TypesenseContainer", { timeout: 180_000 }, () => {
  it("should index and search a document", async () => {
    // typesenseIndexAndSearch {
    await using container = await new TypesenseContainer(IMAGE).start();

    const client = new Client({
      nodes: [{ url: container.getUrl() }],
      apiKey: container.getApiKey(),
    });

    await client.collections().create({
      name: "books",
      fields: [{ name: "title", type: "string" }],
    });
    await client.collections("books").documents().create({ id: "1", title: "The Hobbit" });

    const result = await client.collections("books").documents().search({ q: "hobbit", query_by: "title" });
    expect(result.found).toBe(1);
    // }
  });

  it("should use a custom API key and reject others", async () => {
    // typesenseWithApiKey {
    await using container = await new TypesenseContainer(IMAGE).withApiKey("my-secret-key").start();

    const client = new Client({ nodes: [{ url: container.getUrl() }], apiKey: "my-secret-key" });
    // }

    expect(container.getApiKey()).toBe("my-secret-key");
    await expect(client.collections().retrieve()).resolves.toEqual([]);

    const wrongKeyClient = new Client({ nodes: [{ url: container.getUrl() }], apiKey: "wrong-key" });
    await expect(wrongKeyClient.collections().retrieve()).rejects.toThrow(/401/);
  });

  it("should reject an empty API key", () => {
    expect(() => new TypesenseContainer(IMAGE).withApiKey("")).toThrow("Typesense API key must not be empty");
  });
});
