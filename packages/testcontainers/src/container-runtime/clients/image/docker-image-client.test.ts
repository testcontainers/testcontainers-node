import { Readable } from "node:stream";
import type Dockerode from "dockerode";
import { ImageName } from "../../image-name";
import { DockerImageClient } from "./docker-image-client";

describe("DockerImageClient", () => {
  describe("pull", () => {
    const imageName = ImageName.fromString("alpine:3.20");
    const options = { force: true, platform: undefined };
    const status = '{"status":"Pulling from library/alpine","id":"3.20"}\n';

    const createClient = (stream: Readable) => {
      const dockerode = { pull: vi.fn(async () => stream) } as unknown as Dockerode;
      return new DockerImageClient(dockerode, "https://index.docker.io/v1/");
    };

    it("should resolve when the pull stream reports no error", async () => {
      const client = createClient(Readable.from([status, '{"status":"Status: Downloaded newer image"}\n']));

      await expect(client.pull(imageName, options)).resolves.toBeUndefined();
    });

    it.each([
      ["errorDetail and error", '{"errorDetail":{"message":"toomanyrequests: rate limit"},"error":"other"}'],
      ["only error", '{"error":"toomanyrequests: rate limit"}'],
    ])("should reject with the daemon's message when the pull stream reports %s", async (_, line) => {
      const client = createClient(Readable.from([status, line]));

      await expect(client.pull(imageName, options)).rejects.toThrow("toomanyrequests: rate limit");
    });

    it("should reject when the pull stream closes before it ends", async () => {
      const client = createClient(
        new Readable({
          read() {
            this.destroy();
          },
        })
      );

      await expect(client.pull(imageName, options)).rejects.toMatchObject({ code: "ERR_STREAM_PREMATURE_CLOSE" });
    });
  });
});
