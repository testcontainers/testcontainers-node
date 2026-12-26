import { ContainerNotFoundError } from "../../../errors";

export function parseComposeContainerName(projectName: string, containerName: string): string {
  if (containerName.startsWith(`/${projectName}-`)) {
    return containerName.substring(`/${projectName}-`.length);
  }
  if (containerName.startsWith("/")) {
    return containerName.substring(1);
  }
  throw new ContainerNotFoundError(
    `Unable to resolve container name for container name: "${containerName}", project name: "${projectName}"`,
    { containerName }
  );
}
