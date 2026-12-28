export function composeContainerReference(name: string, replica?: number): string {
  return replica === undefined ? name : `${name}[${replica}]`;
}
