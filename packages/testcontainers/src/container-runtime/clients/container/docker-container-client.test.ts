import { once } from "node:events";
import { PassThrough, type Readable } from "node:stream";
import Dockerode from "dockerode";
import { DockerContainerClient } from "./docker-container-client";

function encodeDockerFrame(streamType: 1 | 2, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt8(streamType, 0);
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
}

describe("DockerContainerClient", { concurrent: false }, () => {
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

    it.each([
      { opts: undefined, expected: { stdout: true, stderr: true } },
      { opts: { stdout: true, stderr: true }, expected: { stdout: true, stderr: true } },
      { opts: { stdout: true, stderr: false }, expected: { stdout: true, stderr: false } },
      { opts: { stdout: false, stderr: true }, expected: { stdout: false, stderr: true } },
      { opts: { stdout: false }, expected: { stdout: false, stderr: true } },
      { opts: { stderr: false }, expected: { stdout: true, stderr: false } },
    ])("should forward stdout/stderr options $opts as $expected", async ({ opts, expected }) => {
      const actualLogStream = new PassThrough();
      const logs = vi.fn(async () => actualLogStream);
      const container = { id: "container-id", logs };
      const dockerode = { modem: { demuxStream: vi.fn() } } as unknown as Dockerode;
      const client = new DockerContainerClient(dockerode);

      const stream = await client.logs(container as unknown as Dockerode.Container, opts);
      await vi.waitFor(() => expect(logs).toHaveBeenCalledOnce());
      expect(logs).toHaveBeenCalledWith({
        follow: true,
        stdout: expected.stdout,
        stderr: expected.stderr,
        tail: -1,
        since: 0,
      });
      stream.destroy();
    });

    it("should reject when both stdout and stderr are false without calling Docker", async () => {
      const logs = vi.fn();
      const container = { id: "container-id", logs };
      const dockerode = { modem: { demuxStream: vi.fn() } } as unknown as Dockerode;
      const client = new DockerContainerClient(dockerode);

      await expect(
        client.logs(container as unknown as Dockerode.Container, { stdout: false, stderr: false })
      ).rejects.toThrow("At least one of stdout or stderr must be enabled");
      expect(logs).not.toHaveBeenCalled();
    });

    it.each([1, 3, 7, 8, 13, 1024])(
      "should emit all stdout and stderr frames on data without emitting err (chunk size %i)",
      async (chunkSize) => {
        const frames: Array<[1 | 2, string]> = [
          [1, "stdout-1\n"],
          [2, "stderr-1\n"],
          [1, ""],
          [2, "utf8-é-🚀\n"],
          [1, "stdout-final\n"],
        ];
        const framed = Buffer.concat(frames.map(([type, text]) => encodeDockerFrame(type, Buffer.from(text, "utf8"))));
        const expected = frames.map(([, text]) => text).join("");

        const actualLogStream = new PassThrough();
        const container = { id: "container-id", logs: vi.fn(async () => actualLogStream) };
        const client = new DockerContainerClient(new Dockerode());

        const stream = await client.logs(container as unknown as Dockerode.Container);
        let received = "";
        const errEvents: unknown[] = [];
        stream.on("data", (chunk) => {
          received += String(chunk);
        });
        stream.on("err", (chunk) => errEvents.push(chunk));

        const ended = once(stream, "end");
        await vi.waitFor(() => expect(container.logs).toHaveBeenCalledOnce());

        for (let i = 0; i < framed.length; i += chunkSize) {
          actualLogStream.write(framed.subarray(i, i + chunkSize));
        }
        actualLogStream.end();

        await ended;
        expect(received).toBe(expected);
        expect(errEvents).toEqual([]);
      }
    );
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
