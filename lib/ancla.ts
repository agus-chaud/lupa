export function anclaHunk(hunkId: string): string {
  return `hunk-${hunkId.replace(/[^a-zA-Z0-9]+/g, "-")}`;
}
