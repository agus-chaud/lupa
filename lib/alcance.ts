import type { FueraItem, ParsedDiff, ParsedHunk } from "./types";

const STOP = new Set([
  "para", "como", "este", "esta", "esto", "desde", "sobre", "cuando", "donde", "tiene", "hacer", "hace",
  "with", "from", "that", "this", "have", "will", "your", "into", "only", "also", "then", "than",
  "lupa", "plugin", "archivo", "codigo", "cambio", "agente",
]);

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9_./-]+/)
    .map((part) => part.replace(/^[-./]+|[-./]+$/g, ""))
    .filter((part) => part.length >= 4 && !STOP.has(part));
}

function pathTokens(file: string): string[] {
  return file
    .toLowerCase()
    .split(/[/_.-]+/)
    .filter((part) => part.length >= 3 && !["src", "lib", "app", "test", "tests", "spec"].includes(part));
}

function pide(pedido: string, words: string[]): boolean {
  const hay = pedido.toLowerCase();
  return words.some((word) => hay.includes(word));
}

function esRefactor(hunk: ParsedHunk): boolean {
  if (hunk.additions === 0 || hunk.deletions === 0) return false;
  const added = hunk.addedText.replace(/\s+/g, " ").trim();
  const deleted = hunk.deletedText.replace(/\s+/g, " ").trim();
  if (!added || !deleted) return false;
  if (added === deleted) return true;
  const ratio = Math.min(added.length, deleted.length) / Math.max(added.length, deleted.length);
  return ratio > 0.72 && Math.abs(hunk.additions - hunk.deletions) <= 2;
}

export function fueraDeLoPedido(parsed: ParsedDiff, pedido: string): FueraItem[] {
  const ask = pedido.trim();
  if (!ask) return [];
  const askTokens = new Set(tokens(ask));
  const items: FueraItem[] = [];
  const pideRefactor = pide(ask, ["refactor", "renombr", "limpi", "format", "orden"]);
  const pideConfig = pide(ask, ["depend", "paquete", "package", "config", "ci", "workflow", "lint", "env", "variable"]);
  const pideTest = pide(ask, ["test", "prueba", "spec"]);

  for (const hunk of parsed.hunks) {
    const file = hunk.file;
    const fileBits = pathTokens(file);
    const related = fileBits.some((bit) => askTokens.has(bit) || ask.toLowerCase().includes(bit));
    const body = `${hunk.addedText}\n${hunk.deletedText}`.toLowerCase();
    const bodyHit = [...askTokens].some((token) => token.length >= 5 && body.includes(token));

    if (/package\.json$|requirements\.txt$|go\.mod$|Cargo\.toml$|Gemfile$/.test(file) && !pideConfig && !related) {
      items.push({
        hunkId: hunk.id,
        file,
        motivo: "extra",
        why: "Suma o cambia dependencias y el pedido no las menciona.",
      });
      continue;
    }
    if (/\.(test|spec)\.[jt]sx?$|(^|\/)(tests?|__tests__)\//i.test(file) && !pideTest && !related) {
      items.push({
        hunkId: hunk.id,
        file,
        motivo: "archivo",
        why: "Toca tests y el pedido no habla de pruebas ni de este archivo.",
      });
      continue;
    }
    const esDoc = /\.(md|css|scss|txt)$/i.test(file) || /(^|\/)readme(\.|$)/i.test(file);
    if (!related && (esDoc || !bodyHit)) {
      items.push({
        hunkId: hunk.id,
        file,
        motivo: "archivo",
        why: "Este archivo no aparece en lo que pediste.",
      });
      continue;
    }
    if (!pideRefactor && esRefactor(hunk) && !bodyHit) {
      items.push({
        hunkId: hunk.id,
        file,
        motivo: "refactor",
        why: "Parece un reacomodo de código que el pedido no pidió.",
      });
    }
  }
  return items.slice(0, 24);
}
