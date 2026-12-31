import { createHash } from "node:crypto";

export function huellaDe(hunkId: string, added: string, deleted: string): string {
  return createHash("sha256").update(`${hunkId}\n${added}\n${deleted}`).digest("hex").slice(0, 16);
}

export function changeIdDe(diff: string): string {
  return createHash("sha256").update(diff).digest("hex").slice(0, 16);
}
