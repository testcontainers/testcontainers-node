import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import tarFs from "tar-fs";
import tar from "tar-stream";
import { TestcontainersError } from "../errors";
import type { ContentToCopy, DirectoryToCopy, FileToCopy } from "../types";

type ArchiveSources = {
  files?: FileToCopy[];
  directories?: DirectoryToCopy[];
  contents?: ContentToCopy[];
};

export function createArchive({ files = [], directories = [], contents = [] }: ArchiveSources): Readable {
  const pack = tar.pack();

  (async () => {
    for (const { source, target, mode } of files) {
      const name = toFileEntryName(target);
      const options = { entries: [path.basename(source)], dereference: true, ignore: () => true };
      await packFromFs(pack, path.dirname(source), options, () => name, mode);
    }
    for (const { content, target, mode } of contents) {
      const name = toFileEntryName(target);
      const data = typeof content === "string" || Buffer.isBuffer(content) ? content : await buffer(content);
      pack.entry({ name, mode }, data);
    }
    for (const { source, target, mode } of directories) {
      const options = { entries: await fs.promises.readdir(source) };
      await packFromFs(pack, source, options, (name) => path.posix.join(target, name), mode);
    }
    pack.finalize();
  })().catch((err) => pack.destroy(err));

  return Readable.from(pack);
}

function packFromFs(
  pack: tar.Pack,
  cwd: string,
  sourceOptions: Pick<tarFs.PackOptions, "entries" | "dereference" | "ignore">,
  toTarget: (name: string) => string,
  mode: number | undefined
): Promise<void> {
  return new Promise((resolve) => {
    const options: tarFs.PackOptions & { fs: object; umask: number } = {
      ...sourceOptions,
      fs: { ...fs, readlink: readRelativeLink },
      pack,
      strict: false,
      finalize: false,
      finish: () => resolve(),
      umask: 0,
      map: (header) => ({
        ...header,
        name: toEntryName(toTarget(header.name)),
        mode: mode ?? defaultMode(header),
        uid: 0,
        gid: 0,
        uname: "",
        gname: "",
      }),
    };
    tarFs.pack(cwd, options);
  });
}

// An absolute link points to a host path, which usually does not exist in the container
function readRelativeLink(link: string, callback: (err: Error | null, target?: string) => void): void {
  fs.readlink(link, (err, target) => {
    if (err) {
      return callback(err);
    }
    callback(null, path.isAbsolute(target) ? path.relative(path.dirname(link), target) || "." : target);
  });
}

// fs.stat on Windows does not report usable directory permissions
function defaultMode(header: tarFs.Headers): number {
  return process.platform === "win32" && header.type === "directory" ? 0o755 : header.mode;
}

function toFileEntryName(target: string): string {
  const name = toEntryName(target);
  if (name === "" || name.endsWith("/")) {
    throw new TestcontainersError(`Target "${target}" must be a file path`);
  }
  return name;
}

// Targets built with path functions on Windows use backslashes and can start with a drive letter
function toEntryName(target: string): string {
  return path.posix.join("/", target.replace(/\\/g, "/").replace(/^[a-z]:/i, "")).slice(1);
}
