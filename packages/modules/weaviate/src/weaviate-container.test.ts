import weaviate from "@weaviate/node";
import { getImage } from "../../../testcontainers/src/utils/test-helper";
import { WeaviateContainer } from "./weaviate-container";

const IMAGE = getImage(__dirname);

describe("WeaviateContainer", { timeout: 100_000 }, () => {
  it("should expose ports", async () => {
    // connectWeaviate {
    await using container = await new WeaviateContainer(IMAGE).start();

    expect(container.getHttpHostAddress()).toBeDefined();
    expect(container.getGrpcHostAddress()).toBeDefined();
    // }
  });

  it("should connect to Weaviate", async () => {
    // connectWeaviateWithClient {
    await using container = await new WeaviateContainer(IMAGE).start();

    const client = await weaviate.connectToLocal({
      host: container.getHost(),
      port: container.getMappedPort(8080),
      grpcPort: container.getMappedPort(50051),
    });

    const res = await client.getMeta();
    expect(res.version).toBeDefined();

    await client.close();
    // }
  });

  it("should connect to Weaviate with modules", async () => {
    // connectWeaviateWithModules {
    const enableModules = [
      "backup-filesystem",
      "text2vec-openai",
      "text2vec-cohere",
      "text2vec-huggingface",
      "generative-openai",
    ];
    const environment = {
      ENABLE_MODULES: enableModules.join(","),
      BACKUP_FILESYSTEM_PATH: "/tmp/backups",
    };

    await using container = await new WeaviateContainer(IMAGE).withEnvironment(environment).start();

    const client = await weaviate.connectToLocal({
      host: container.getHost(),
      port: container.getMappedPort(8080),
      grpcPort: container.getMappedPort(50051),
    });

    const res = await client.getMeta();
    expect(res.version).toBeDefined();
    expect(res.modules).toBeDefined();
    enableModules.forEach((module) => {
      expect(res.modules?.[module]).toBeDefined();
    });

    await client.close();
    // }
  });
});
