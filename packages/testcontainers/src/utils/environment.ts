import type { Environment, EnvironmentInput } from "../types";

export function toEnvironment(environment: EnvironmentInput): Environment {
  return Object.fromEntries(
    Object.entries(environment)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, String(value)])
  );
}
