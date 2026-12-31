import { parseUnifiedDiff } from "./diff";
import { sanitizeMermaid } from "./diagram";
import { fetchGithubDiff, GithubError, parseGithubInput } from "./github";
import { pickMustRead, scoreHunk } from "./heuristics";
import { completeJson, detectLlm } from "./llm";
import { systemPrompt, userPrompt } from "./prompts";
import { enriquecerInforme } from "./enriquecer";
import { asKinds, heuristicReport } from "./fallback";
import { extractSymbols } from "./symbols";
import type {
  Level,
  MustReadItem,
  ParsedDiff,
  QuizQuestion,
  Report,
  SkimItem,
  SourceInfo,
} from "./types";
import { isLevel } from "./types";

export { GithubError };

function clampLevel(value: unknown): Level {
  return isLevel(value) ? value : "semi";
}

async function resolveInput(input: string, diff?: string): Promise<{
  parsed: ParsedDiff;
  source: SourceInfo;
}> {
  if (diff && diff.trim()) {
    return {
      parsed: parseUnifiedDiff(diff),
      source: { kind: "diff", label: "Diff pegado" },
    };
  }
  const text = (input || "").trim();
  if (!text) throw new GithubError("Pegá una URL de GitHub o un diff.");
  const target = parseGithubInput(text);
  if (target) {
    const fetched = await fetchGithubDiff(target);
    return {
      parsed: parseUnifiedDiff(fetched.diff),
      source: { kind: "github", label: fetched.label, url: fetched.pageUrl },
    };
  }
  if (text.includes("diff --git") || text.includes("@@")) {
    return {
      parsed: parseUnifiedDiff(text),
      source: { kind: "diff", label: "Diff pegado" },
    };
  }
  throw new GithubError(
    "No reconocí eso. Usá una URL pública de GitHub (repo, PR, commit o compare) o pegá un diff unificado.",
  );
}

export function mergeLlm(
  base: Report,
  raw: unknown,
  parsed: ParsedDiff,
): Report {
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  const hunkById = new Map(parsed.hunks.map((hunk) => [hunk.id, hunk]));

  const mustRead: MustReadItem[] = [];
  if (Array.isArray(data.mustRead)) {
    for (const item of data.mustRead) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const hunkId = String(row.hunkId || "");
      const hunk = hunkById.get(hunkId);
      if (!hunk) continue;
      mustRead.push({
        hunkId,
        file: hunk.file,
        startLine: Number(row.startLine) || hunk.startLine,
        endLine: Number(row.endLine) || hunk.endLine,
        kinds: asKinds(row.kinds).length ? asKinds(row.kinds) : ["logica"],
        why: String(row.why || "").slice(0, 500),
        lookFor: String(row.lookFor || "").slice(0, 400),
        preview: hunk.preview,
        conceptos: [],
        lineas: hunk.changedLines,
        huella: "",
      });
    }
  }

  const scores = parsed.hunks.map(scoreHunk);
  const forced = pickMustRead(scores).must.filter((item) => item.score >= 8);
  for (const item of forced) {
    if (!mustRead.some((row) => row.hunkId === item.hunk.id)) {
      mustRead.push({
        hunkId: item.hunk.id,
        file: item.hunk.file,
        startLine: item.hunk.startLine,
        endLine: item.hunk.endLine,
        kinds: item.kinds.length ? item.kinds : ["logica"],
        why: item.reasons[0] || "Señal fuerte de riesgo.",
        lookFor: base.mustRead.find((row) => row.hunkId === item.hunk.id)?.lookFor || "Revisá este hunk.",
        preview: item.hunk.preview,
        conceptos: [],
        lineas: item.hunk.changedLines,
        huella: "",
      });
    }
  }

  const mustIds = new Set(mustRead.map((item) => item.hunkId));
  const skim: SkimItem[] = [];
  if (Array.isArray(data.skim)) {
    for (const item of data.skim) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const hunkId = String(row.hunkId || "");
      if (mustIds.has(hunkId)) continue;
      const hunk = hunkById.get(hunkId);
      skim.push({
        file: hunk?.file || String(row.file || ""),
        hunkId,
        why: String(row.why || "Se puede ojear.").slice(0, 240),
      });
    }
  }
  for (const hunk of parsed.hunks) {
    if (mustIds.has(hunk.id)) continue;
    if (skim.some((item) => item.hunkId === hunk.id)) continue;
    skim.push({
      file: hunk.file,
      hunkId: hunk.id,
      why: "El modelo no lo marcó para lectura.",
    });
  }

  const quiz: QuizQuestion[] = [];
  if (Array.isArray(data.quiz)) {
    for (const item of data.quiz.slice(0, 3)) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const choices = Array.isArray(row.choices)
        ? row.choices.map((choice) => String(choice)).slice(0, 4)
        : [];
      if (choices.length < 2) continue;
      const answer = Number(row.answer);
      quiz.push({
        question: String(row.question || "").slice(0, 240),
        choices,
        answer: Number.isInteger(answer) && answer >= 0 && answer < choices.length ? answer : 0,
        explain: String(row.explain || "").slice(0, 300),
        conceptos: [],
      });
    }
  }

  const diagramRaw =
    data.diagram && typeof data.diagram === "object"
      ? (data.diagram as Record<string, unknown>)
      : null;
  const mermaid = diagramRaw ? sanitizeMermaid(String(diagramRaw.mermaid || "")) : base.diagram.mermaid;
  const mustReadLines = mustRead.reduce((sum, item) => {
    const hunk = hunkById.get(item.hunkId);
    return sum + (hunk?.changedLines || 0);
  }, 0);
  const total = parsed.totalChangedLines || 1;

  return {
    ...base,
    mode: "llm",
    title: String(data.title || base.title).slice(0, 160),
    summary: String(data.summary || base.summary).slice(0, 2000),
    mustRead: mustRead.length ? mustRead : base.mustRead,
    skim,
    diagram: {
      kind: diagramRaw?.kind === "sequence" ? "sequence" : "flowchart",
      mermaid,
      caption: String(diagramRaw?.caption || base.diagram.caption).slice(0, 240),
    },
    quiz: quiz.length ? quiz : base.quiz,
    notes: [
      "Análisis con modelo.",
      ...(Array.isArray(data.notes) ? data.notes.map((note) => String(note).slice(0, 200)) : []),
    ],
    readBudget: {
      mustReadLines: mustRead.length ? mustReadLines : base.readBudget.mustReadLines,
      totalChangedLines: parsed.totalChangedLines,
      percent: Math.round(
        ((mustRead.length ? mustReadLines : base.readBudget.mustReadLines) / total) * 100,
      ),
    },
  };
}

export async function analyzeChange(args: {
  input?: string;
  diff?: string;
  level?: unknown;
  sourceOverride?: SourceInfo;
  usarModelo?: boolean;
  pedido?: string;
  umbral?: { archivos: number; lineas: number; criticos: number };
}): Promise<Report> {
  const level = clampLevel(args.level);
  const resolved = args.sourceOverride && args.diff
    ? { parsed: parseUnifiedDiff(args.diff), source: args.sourceOverride }
    : await resolveInput(args.input || "", args.diff);

  if (resolved.parsed.hunks.length === 0) {
    throw new GithubError("El diff no tiene hunks para analizar.", 422);
  }

  const symbols = await extractSymbols(resolved.parsed.hunks);
  const base = heuristicReport({
    parsed: resolved.parsed,
    source: resolved.source,
    level,
    symbols,
  });

  const enriched = enriquecerInforme(base, resolved.parsed.raw, resolved.parsed, {
    pedido: args.pedido || "",
    umbral: args.umbral,
  });
  if (args.usarModelo === false || !detectLlm()) return enriched;

  try {
    const scores = resolved.parsed.hunks.map(scoreHunk);
    const raw = await completeJson(
      systemPrompt(level),
      userPrompt({
        sourceLabel: resolved.source.label,
        parsed: resolved.parsed,
        scores,
        symbols,
      }),
    );
    return enriquecerInforme(mergeLlm(enriched, raw, resolved.parsed), resolved.parsed.raw, resolved.parsed, {
      pedido: args.pedido || "",
      umbral: args.umbral,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "falló el modelo";
    return {
      ...enriched,
      notes: [
        `El modelo no respondió (${message}). Te dejo el triaje heurístico.`,
        ...enriched.notes,
      ],
    };
  }
}
