import type { Logger } from "../../../common";

export type ComposeOptions = {
  filePath: string;
  files: string | string[];
  projectName: string;
  commandOptions?: string[];
  composeOptions?: string[];
  environment?: NodeJS.ProcessEnv;
  logger?: Logger;
  executable?: ComposeExecutableOptions;
};

type ComposeExecutableOptions =
  | {
      executablePath: string;
      options?: string[] | (string | string[])[];
      standalone?: never;
    }
  | {
      executablePath?: string;
      options?: never;
      standalone: true;
    };

export type ComposeDownOptions = {
  /** Shutdown timeout in milliseconds. Defaults to 0, which leaves the timeout to Compose. */
  timeout?: number;
  /** Remove the environment's volumes. Defaults to true. */
  removeVolumes?: boolean;
};
