import parseDiff from "parse-diff";
import type { FileStat, ParsedDiff, ParsedHunk } from "./types";

const MAX_DIFF_CHARS = 400_000;
const MAX_HUNKS = 250;

export function clipDiff(raw: string): string {
  const text = raw.replace(/\r\n/g, "\n");
  if (text.length <= MAX_DIFF_CHARS) return text;
  return text.slice(0, MAX_DIFF_CHARS) + "\n... [diff recortado por tamaño]\n";
}

function filePath(file: parseDiff.File): string {
  return file.to && file.to !== "/dev/null" ? file.to : file.from || "desconocido";
}

function hunkPreview(hunk: parseDiff.Chunk): string {
  const lines = hunk.changes
    .filter((change) => change.type === "add" || change.type === "del")
    .slice(0, 18)
    .map((change) => change.content);
  return lines.join("\n");
}

export function parseUnifiedDiff(rawInput: string): ParsedDiff {
  const raw = clipDiff(rawInput.trim());
  if (!raw) {
    return { files: [], hunks: [], totalChangedLines: 0, raw: "" };
  }

  const parsed = parseDiff(raw);
  const files: FileStat[] = [];
  const hunks: ParsedHunk[] = [];

  for (const file of parsed) {
    const path = filePath(file);
    files.push({
      path,
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0,
    });

    file.chunks.forEach((chunk, index) => {
      if (hunks.length >= MAX_HUNKS) return;
      const added: string[] = [];
      const deleted: string[] = [];
      let startLine = chunk.newStart || chunk.oldStart || 1;
      let endLine = startLine;
      let sawNew = false;

      for (const change of chunk.changes) {
        if (change.type === "add") {
          added.push(change.content.replace(/^\+/, ""));
          if (!sawNew) {
            startLine = change.ln ?? startLine;
            sawNew = true;
          }
          endLine = change.ln ?? endLine;
        } else if (change.type === "del") {
          deleted.push(change.content.replace(/^-/, ""));
          if (!sawNew) {
            startLine = change.ln ?? startLine;
          }
          endLine = Math.max(endLine, change.ln ?? endLine);
        } else if (change.type === "normal") {
          endLine = Math.max(endLine, change.ln2 ?? change.ln1 ?? endLine);
        }
      }

      const additions = added.length;
      const deletions = deleted.length;
      hunks.push({
        id: `${path}#${index + 1}`,
        file: path,
        header: chunk.content,
        oldStart: chunk.oldStart,
        newStart: chunk.newStart,
        startLine,
        endLine: Math.max(startLine, endLine),
        additions,
        deletions,
        changedLines: additions + deletions,
        addedText: added.join("\n"),
        deletedText: deleted.join("\n"),
        preview: hunkPreview(chunk),
      });
    });
  }

  const totalChangedLines = hunks.reduce((sum, hunk) => sum + hunk.changedLines, 0);
  return { files, hunks, totalChangedLines, raw };
}

export function narrowHunk(hunk: ParsedHunk, scoreWindow: (piece: ParsedHunk) => number): ParsedHunk {
  if (hunk.changedLines <= 55) return hunk;
  const windows = splitLargeHunks([hunk]);
  return windows.sort((a, b) => scoreWindow(b) - scoreWindow(a) || a.startLine - b.startLine)[0] || hunk;
}

function splitLargeHunks(hunks: ParsedHunk[]): ParsedHunk[] {
  const window = 40;
  const out: ParsedHunk[] = [];
  for (const hunk of hunks) {
    if (hunk.changedLines <= 55) {
      out.push(hunk);
      continue;
    }
    const added = hunk.addedText ? hunk.addedText.split("\n") : [];
    const deleted = hunk.deletedText ? hunk.deletedText.split("\n") : [];
    const lines = [
      ...deleted.map((text) => ({ kind: "del" as const, text })),
      ...added.map((text) => ({ kind: "add" as const, text })),
    ];
    for (let offset = 0, part = 1; offset < lines.length; offset += window, part++) {
      const slice = lines.slice(offset, offset + window);
      const addedSlice = slice.filter((line) => line.kind === "add").map((line) => line.text);
      const deletedSlice = slice.filter((line) => line.kind === "del").map((line) => line.text);
      const startLine = hunk.startLine + offset;
      out.push({
        ...hunk,
        id: `${hunk.id}.${part}`,
        startLine,
        endLine: startLine + slice.length - 1,
        additions: addedSlice.length,
        deletions: deletedSlice.length,
        changedLines: slice.length,
        addedText: addedSlice.join("\n"),
        deletedText: deletedSlice.join("\n"),
        preview: slice
          .slice(0, 18)
          .map((line) => `${line.kind === "add" ? "+" : "-"}${line.text}`)
          .join("\n"),
      });
    }
  }
  return out;
}

export function looksLikeDiff(text: string): boolean {
  const sample = text.slice(0, 4000);
  return (
    /^diff --git /m.test(sample) ||
    /^@@ -\d+/m.test(sample) ||
    /^--- [ab]\//m.test(sample) ||
    /^\+\+\+ [ab]\//m.test(sample)
  );
}
