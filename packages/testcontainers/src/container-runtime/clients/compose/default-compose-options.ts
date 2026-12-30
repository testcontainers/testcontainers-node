import { EOL } from "node:os";
import type { IDockerComposeOptions } from "docker-compose";
import { composeLog, isNotEmptyString } from "../../../common";
import type { ComposeOptions } from "./types";

export function defaultComposeOptions(
  environment: NodeJS.ProcessEnv,
  options: ComposeOptions
): Partial<IDockerComposeOptions> {
  const log = options.logger ?? composeLog;

  return {
    log: false,
    callback: log.enabled()
      ? (chunk) => {
          chunk
            .toString()
            .split(EOL)
            .filter(isNotEmptyString)
            .forEach((line) => {
              log.trace(line.trim());
            });
        }
      : undefined,
    cwd: options.filePath,
    config: options.definition === undefined ? options.files : undefined,
    configAsString: options.definition,
    composeOptions: options.composeOptions,
    commandOptions: options.commandOptions,
    env: {
      ...process.env,
      COMPOSE_PROJECT_NAME: options.projectName,
      ...{ ...environment, ...options.environment },
    },
    executable: options.executable,
  };
}
