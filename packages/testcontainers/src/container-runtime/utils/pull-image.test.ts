import { Readable } from "node:stream";
import type Dockerode from "dockerode";
import { ImageName } from "../image-name";
import { pullImage } from "./pull-image";

describe("pullImage", () => {
  it("should reject with the daemon's message when the pull stream reports an error", async () => {
    const stream = Readable.from([
      '{"status":"Pulling from library/alpine","id":"3.20"}\n',
      '{"errorDetail":{"message":"toomanyrequests: rate limit"},"error":"toomanyrequests: rate limit"}\n',
    ]);
    const dockerode = { pull: vi.fn(async () => stream) } as unknown as Dockerode;

    await expect(
      pullImage(dockerode, "https://index.docker.io/v1/", {
        imageName: ImageName.fromString("alpine:3.20"),
        force: true,
      })
    ).rejects.toThrow("toomanyrequests: rate limit");
  });
});
