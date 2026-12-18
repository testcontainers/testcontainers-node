import { log } from "../common";

export class ImageName {
  public readonly string: string;

  private static readonly hexRE = /^[0-9a-f]{64}$/i;

  constructor(
    public readonly registry: string | undefined,
    public readonly image: string,
    public readonly tag: string,
    public readonly digest?: string
  ) {
    if (!this.digest && this.tag.startsWith("sha256:")) {
      // A digest-only reference (image@sha256:...) keeps the digest as its tag.
      this.digest = this.tag;
    }
    if (!this.registry && process.env.TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX) {
      const prefix = process.env.TESTCONTAINERS_HUB_IMAGE_NAME_PREFIX;

      // Parse the registry. If it's undefined - then the whole prefix is a registry.
      const parsedRegistry = ImageName.getRegistry(prefix);
      this.registry = parsedRegistry ?? prefix;

      // If the registry is defined, then the imagePrefix is the rest of the prefix.
      let imagePrefix = parsedRegistry ? prefix.substring(prefix.indexOf("/") + 1) : "";
      if (imagePrefix) {
        imagePrefix = imagePrefix.replace(/\/?$/, "/");
      }
      const originalImage = this.image;
      this.image = `${imagePrefix}${this.image}`;

      let message = `Applying changes to image ${originalImage} with tag ${tag}: added registry ${this.registry}`;
      if (this.image !== originalImage) {
        message += ` and changed image to ${this.image}`;
      }
      log.info(message);
    }
    this.string = this.buildString();
  }

  private buildString(): string {
    const tagAndDigest = this.digest ? `${this.tag}@${this.digest}` : this.tag;
    if (this.registry) {
      if (this.tag.startsWith("sha256:")) {
        return `${this.registry}/${this.image}@${this.tag}`;
      }
      return `${this.registry}/${this.image}:${tagAndDigest}`;
    }
    if (this.tag === "latest" && ImageName.hexRE.test(this.image)) {
      // 64 byte hex string. This refers to an image sha256 directly.
      // Do not put the tag as the docker does not accept it.
      // It will fail with:
      //
      //    invalid repository name (<image>), cannot specify 64-byte hexadecimal strings.
      //
      return this.image;
    }
    if (this.tag.startsWith("sha256:")) {
      return `${this.image}@${this.tag}`;
    }
    return `${this.image}:${tagAndDigest}`;
  }

  public equals(other: ImageName): boolean {
    return (
      this.registry === other.registry &&
      this.image === other.image &&
      this.tag === other.tag &&
      this.digest === other.digest
    );
  }

  public static fromString(string: string): ImageName {
    const registry = ImageName.getRegistry(string);
    const stringWithoutRegistry = registry ? string.split("/").slice(1).join("/") : string;

    const [imageAndTag, digest] = stringWithoutRegistry.split("@");

    if (imageAndTag.includes(":")) {
      const [image, tag] = imageAndTag.split(":");
      return new ImageName(registry, image, tag, digest);
    }
    if (digest) {
      return new ImageName(registry, imageAndTag, digest);
    }
    return new ImageName(registry, imageAndTag, "latest");
  }

  private static getRegistry(string: string): string | undefined {
    const parts = string.split("/");

    if (parts.length > 1 && ImageName.isRegistry(parts[0])) {
      return parts[0];
    }
    return undefined;
  }

  private static isRegistry(string: string): boolean {
    return string.includes(".") || string.includes(":") || string === "localhost";
  }
}
