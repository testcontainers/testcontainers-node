import { type ComposeDownOptions, type ComposeOptions, getContainerRuntimeClient } from "../container-runtime";
import { DownedDockerComposeEnvironment } from "./downed-docker-compose-environment";

export class StoppedDockerComposeEnvironment {
  constructor(private readonly options: ComposeOptions) {}

  public async down(options: ComposeDownOptions = {}): Promise<DownedDockerComposeEnvironment> {
    const client = await getContainerRuntimeClient();
    const resolvedOptions: Required<ComposeDownOptions> = { timeout: 0, removeVolumes: true, ...options };
    await client.compose.down(this.options, resolvedOptions);
    return new DownedDockerComposeEnvironment();
  }
}
