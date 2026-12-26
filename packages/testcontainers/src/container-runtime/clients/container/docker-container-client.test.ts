import { once } from "node:events";
import { PassThrough, type Readable } from "node:stream";
import type Dockerode from "dockerode";
import { DockerContainerClient } from "./docker-container-client";

describe("DockerContainerClient", () => {
  describe("logs", () => {
    it("should destroy the Docker stream when the consumer closes the log stream", async () => {
      const actualLogStream = new PassThrough();
      const demuxStream = vi.fn();
      const container = {
        id: "container-id",
        logs: vi.fn(async () => actualLogStream),
      };
      const dockerode = {
        modem: { demuxStream },
      } as unknown as Dockerode;
      const client = new DockerContainerClient(dockerode);

      const stream = await client.logs(container as unknown as Dockerode.Container);
      await vi.waitFor(() => expect(demuxStream).toHaveBeenCalledOnce());
      stream.destroy();

      await vi.waitFor(() => expect(actualLogStream.destroyed).toBe(true));
    });
  });

  describe("exec", () => {
    it.each([false, true])(
      "should reject a stream closed without ending (already closed: %s)",
      async (alreadyClosed) => {
        const rawStream = new PassThrough();
        if (alreadyClosed) {
          const closed = once(rawStream, "close");
          rawStream.destroy();
          await closed;
        }

        const exec = {
          start: vi.fn(async () => rawStream),
          inspect: vi.fn(async () => ({ ExitCode: 1 })),
        };
        const container = { id: "container-id", exec: vi.fn(async () => exec) };
        const demuxStream = vi.fn();
        const dockerode = { modem: { demuxStream } } as unknown as Dockerode;
        const client = new DockerContainerClient(dockerode);

        const result = client.exec(container as unknown as Dockerode.Container, ["echo", "hi"]);
        const rejected = vi.fn();
        void result.catch(rejected);
        if (!alreadyClosed) {
          await vi.waitFor(() => expect(demuxStream).toHaveBeenCalledOnce());
          rawStream.destroy();
        }

        await vi.waitFor(() =>
          expect(rejected).toHaveBeenCalledWith(expect.objectContaining({ code: "ERR_STREAM_PREMATURE_CLOSE" }))
        );
        expect(exec.inspect).not.toHaveBeenCalled();
        expect(rawStream.readableEnded).toBe(false);
      }
    );

    it("should preserve a stream error when the Docker exec connection closes", async () => {
      const rawStream = new PassThrough();
      const streamError = new Error("exec connection failed");
      const exec = { start: vi.fn(async () => rawStream), inspect: vi.fn() };
      const container = { id: "container-id", exec: vi.fn(async () => exec) };
      const demuxStream = vi.fn();
      const dockerode = { modem: { demuxStream } } as unknown as Dockerode;
      const client = new DockerContainerClient(dockerode);

      const result = client.exec(container as unknown as Dockerode.Container, ["echo", "hi"]);
      const settled = result.then(
        (value) => ({ value }),
        (error: unknown) => ({ error })
      );
      await vi.waitFor(() => expect(demuxStream).toHaveBeenCalledOnce());
      rawStream.destroy(streamError);

      expect(await settled).toEqual({ error: streamError });
      expect(exec.inspect).not.toHaveBeenCalled();
    });

    it("should not truncate output when the demuxed streams flush after the raw stream ends", async () => {
      const payload = "the-final-line-that-must-not-be-truncated\n";

      const rawStream = new PassThrough();

      const exec = {
        start: vi.fn(async () => {
          process.nextTick(() => {
            rawStream.write(payload);
            rawStream.end();
          });
          return rawStream;
        }),
        inspect: vi.fn(async () => ({ ExitCode: 0 })),
      };

      const container = {
        id: "container-id",
        exec: vi.fn(async () => exec),
      };

      const dockerode = {
        modem: {
          demuxStream: (raw: Readable, stdout: PassThrough) => {
            stdout.cork();
            raw.on("data", (chunk) => stdout.write(chunk));
            setImmediate(() => stdout.uncork());
          },
        },
      } as unknown as Dockerode;

      const client = new DockerContainerClient(dockerode);

      const result = await client.exec(container as unknown as Dockerode.Container, ["echo", "hi"]);

      expect(exec.start).toHaveBeenCalledWith({ Detach: false, Tty: false });
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toBe(payload);
      expect(result.output).toBe(payload);
    });
  });
});
