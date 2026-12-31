import { riesgosPipeline } from "./pipelines";
import type { ParsedDiff, ParsedHunk, Report, RiskKind } from "./types";

/**
 * Vocabulario de silencios tomado de las herramientas que ya usa el oficio:
 * ESLint (eslint-disable), TypeScript (@ts-ignore, @ts-expect-error, @ts-nocheck),
 * Ruff/flake8 (noqa), golangci-lint (nolint) y Biome (biome-ignore).
 * No empaquetamos esos linters: el diff no trae el proyecto entero.
 */
const DISABLE = [
  /eslint-disable(?:-next-line|-line)?/,
  /@ts-ignore\b/,
  /@ts-expect-error\b/,
  /@ts-nocheck\b/,
  /\bnoqa\b/i,
  /#\s*type:\s*ignore/,
  /\bnolint\b/,
  /biome-ignore/,
  /prettier-ignore/,
];

const SKIP_TEST = [
  /\b(?:it|test|describe)\.skip\s*\(/,
  /\b(?:xit|xdescribe|xtest)\s*\(/,
  /\bpytest\.mark\.skip\b/,
  /\bt\.Skip\s*\(/,
];

const ASSERT = /\b(expect\(|assert\.|assert |toEqual\(|toBe\(|toHaveBeenCalled|strictEqual)/;

export interface Trampa {
  hunkId: string;
  file: string;
  lineas: number;
  why: string;
}

function esTest(file: string): boolean {
  return /\.(test|spec)\.[jt]sx?$|(^|\/)(__tests__|tests?|spec)\//i.test(file);
}

function esTextoOMuestra(file: string): boolean {
  return /\.(md|mdx|txt|rst|diff|patch)$/i.test(file)
    || /(^|\/)(samples|docs)\//i.test(file)
    || /(^|\/)(readme|changelog|license|contributing)(\.|$)/i.test(file);
}

function esGenerado(file: string): boolean {
  return /\.tsbuildinfo$/i.test(file)
    || /\.map$/i.test(file)
    || /(^|\/)(dist|build|coverage|out|\.next)\//i.test(file);
}

function esConfig(file: string): boolean {
  if (esGenerado(file) || esTextoOMuestra(file)) return false;
  return /(^|\/)(\.github\/workflows\/[^/]+|Dockerfile|docker-compose[^/]*|\.env[^/]*|tsconfig(\.[^/]+)?\.json|eslint\.config\.[^/]+|\.eslintrc[^/]*|biome\.jsonc?|ruff\.toml|\.ruff\.toml|prettier\.config\.[^/]+|\.prettierrc[^/]*|next\.config\.[^/]+|vite\.config\.[^/]+|jest\.config\.[^/]+|vitest\.config\.[^/]+|origin\.ci\.[^/]+)$/i.test(file)
    || /\.(ya?ml)$/i.test(file) && /(^|\/)(\.github|ci|workflows)\//i.test(file);
}

function pareceDirectiva(line: string): boolean {
  return /^\s*(\/\/|\/\*|#|--|<!--)\s*(eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck|noqa|nolint|biome-ignore|prettier-ignore|type:\s*ignore)/i.test(line)
    || /^\s*#\s*(noqa|type:\s*ignore)\b/i.test(line);
}

function esManifiesto(file: string): boolean {
  return /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|requirements\.txt|go\.mod|Cargo\.toml|Gemfile|pyproject\.toml)$/.test(file);
}

function depsNuevas(hunk: ParsedHunk): boolean {
  if (!/package\.json$/.test(hunk.file)) return false;
  return /^\s*"[^"]+"\s*:\s*"[^"]+"/m.test(hunk.addedText) && /dependencies|devDependencies|optionalDependencies/.test(hunk.addedText + hunk.deletedText + hunk.header);
}

export function detectarTrampas(parsed: ParsedDiff): Trampa[] {
  const found: Trampa[] = [];
  for (const hunk of parsed.hunks) {
    const added = hunk.addedText;
    const deleted = hunk.deletedText;
    const reasons: string[] = [];
    if (esTextoOMuestra(hunk.file) || esGenerado(hunk.file)) continue;

    const lineasAgregadas = added.split("\n");
    if (lineasAgregadas.some((line) => pareceDirectiva(line) && DISABLE.some((re) => re.test(line)))) {
      reasons.push("agrega un silencio de lint o de tipos");
    }
    if (!esTextoOMuestra(hunk.file) && SKIP_TEST.some((re) => re.test(added)) && (esTest(hunk.file) || /\.(py|go|rs|java|rb)$/i.test(hunk.file))) {
      reasons.push("saltea un test");
    }
    if (esTest(hunk.file) && hunk.deletions > 0 && (hunk.additions === 0 || deleted.split("\n").some((line) => ASSERT.test(line)))) {
      const weakened = deleted.split("\n").some((line) => ASSERT.test(line)) && !added.split("\n").some((line) => ASSERT.test(line));
      if (hunk.additions === 0) reasons.push("borra un test");
      else if (weakened) reasons.push("afloja o saca una aserción");
    }
    if (depsNuevas(hunk) || (esManifiesto(hunk.file) && hunk.additions > 0 && !/lock/.test(hunk.file))) {
      reasons.push("cambia dependencias");
    }
    if (esConfig(hunk.file) || /\bprocess\.env\.[A-Z0-9_]+\b/.test(added) && /(^|\/)\.env/.test(hunk.file)) {
      reasons.push("toca config, CI o variables de entorno");
    } else if (/\bprocess\.env\.[A-Z0-9_]+\b/.test(added) && !esTest(hunk.file) && /(config|env|settings)/i.test(hunk.file)) {
      reasons.push("toca variables de entorno");
    }
    for (const riesgo of riesgosPipeline(hunk)) {
      reasons.push(riesgo.reason);
    }

    if (!reasons.length) continue;
    found.push({
      hunkId: hunk.id,
      file: hunk.file,
      lineas: hunk.changedLines,
      why: reasons.join("; "),
    });
  }
  return found;
}

export function forzarTrampas(report: Report, parsed: ParsedDiff): Report {
  const trampas = detectarTrampas(parsed);
  if (!trampas.length) return report;
  const must = [...report.mustRead];
  const skim = report.skim.filter((item) => !trampas.some((trampa) => trampa.hunkId === item.hunkId));
  for (const trampa of trampas) {
    const hunk = parsed.hunks.find((item) => item.id === trampa.hunkId);
    const existing = must.find((item) => item.hunkId === trampa.hunkId);
    if (existing) {
      if (!existing.why.includes(trampa.why)) existing.why = `${trampa.why}. ${existing.why}`;
      existing.lineas = Math.max(existing.lineas || 0, trampa.lineas);
      if (!existing.kinds.includes("logica")) existing.kinds = [...existing.kinds, "logica" as RiskKind];
      continue;
    }
    if (!hunk) continue;
    must.push({
      hunkId: hunk.id,
      file: hunk.file,
      startLine: hunk.startLine,
      endLine: hunk.endLine,
      kinds: ["logica"],
      why: `Trampa silenciosa: ${trampa.why}.`,
      lookFor: "Mirá si esto apaga un control, un test o cambia el entorno sin decirlo en el pedido.",
      preview: hunk.preview,
      conceptos: ["logica"],
      lineas: hunk.changedLines,
      huella: "",
    });
  }
  const mustReadLines = must.reduce((sum, item) => sum + (item.lineas || 0), 0);
  const total = parsed.totalChangedLines || 1;
  return {
    ...report,
    mustRead: must,
    skim,
    readBudget: {
      mustReadLines,
      totalChangedLines: parsed.totalChangedLines,
      percent: Math.round((mustReadLines / total) * 100),
    },
  };
}
