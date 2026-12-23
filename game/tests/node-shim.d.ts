// The few Node built-ins the tests use (the project has no @types/node: nothing else runs in Node).
declare module "node:fs" {
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
}
