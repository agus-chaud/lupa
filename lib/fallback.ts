import { lookFor, summaryLead, whyForKinds } from "./copy";
import { narrowHunk } from "./diff";
import { diagramFromDiff } from "./diagram";
import { pickMustRead, scoreHunk, type HunkScore } from "./heuristics";
import type {
  AnalysisMode,
  Level,
  ParsedDiff,
  QuizQuestion,
  Report,
  RiskKind,
  SourceInfo,
} from "./types";

const KIND_SET = new Set<RiskKind>([
  "seguridad",
  "datos",
  "plata",
  "efectos",
  "concurrencia",
  "logica",
]);

export function asKinds(values: unknown): RiskKind[] {
  if (!Array.isArray(values)) return [];
  return values.filter((value): value is RiskKind => KIND_SET.has(value as RiskKind));
}

function titleFrom(parsed: ParsedDiff, source: SourceInfo): string {
  if (source.label) return source.label;
  const first = parsed.files[0]?.path;
  return first ? `Cambio en ${first}` : "Cambio sin título";
}

function quizFrom(must: HunkScore[], level: Level): QuizQuestion[] {
  const questions: QuizQuestion[] = [];
  const top = must[0];
  if (top) {
    questions.push({
      question:
        level === "junior"
          ? `¿Por qué Lupa te pide leer ${top.hunk.file}?`
          : `¿Cuál es el riesgo principal en ${top.hunk.file}?`,
      choices: [
        top.reasons[0] || "Hay una señal de riesgo en ese hunk",
        "Porque el archivo es el más largo del diff",
        "Porque cambió el formato o un comentario",
      ],
      answer: 0,
      explain:
        top.reasons[0] ||
        "Ese hunk concentró las señales de riesgo del triaje.",
      conceptos: top.kinds.length ? [...top.kinds] : ["logica"],
    });
  }
  questions.push({
    question: "¿Qué porcentaje del diff conviene leer con atención?",
    choices: [
      "Cerca del 5-10%, el resto se ojea",
      "El 100%, si no no entendés nada",
      "Nada: si lo escribió un agente, se acepta",
    ],
    answer: 0,
    explain:
      "Lupa existe para que no leas todo ni aceptes a ciegas: el recorte es el punto.",
    conceptos: ["logica"],
  });
  if (must.length > 1) {
    questions.push({
      question: `Además de ${must[0].hunk.file}, ¿qué otro archivo quedó en lectura obligatoria?`,
      choices: [must[1].hunk.file, "Ninguno, solo hay un archivo", "El README"],
      answer: 0,
      explain: `${must[1].hunk.file} también tuvo señales de riesgo.`,
      conceptos: must[1].kinds.length ? [...must[1].kinds] : ["logica"],
    });
  }
  return questions.slice(0, 3);
}

export function heuristicReport(args: {
  parsed: ParsedDiff;
  source: SourceInfo;
  level: Level;
  symbols: string[];
  mode?: AnalysisMode;
  extraNotes?: string[];
}): Report {
  const scores = args.parsed.hunks.map(scoreHunk);
  const picked = pickMustRead(scores);
  const must = picked.must.map((item) => {
    const narrowed = narrowHunk(item.hunk, (piece) => scoreHunk(piece).score);
    const rescored = scoreHunk(narrowed);
    return {
      ...item,
      hunk: narrowed,
      kinds: rescored.kinds.length ? rescored.kinds : item.kinds,
      reasons: rescored.reasons.length ? rescored.reasons : item.reasons,
    };
  });
  const skim = picked.skim;
  const mustReadLines = must.reduce((sum, item) => sum + item.hunk.changedLines, 0);
  const total = args.parsed.totalChangedLines || 1;
  const title = titleFrom(args.parsed, args.source);
  const notes = [
    ...(args.extraNotes || []),
    args.mode === "muestra"
      ? "Informe de muestra."
      : "Triaje heurístico (rutas, palabras clave y tree-sitter). En el plugin, la explicación la escribe el agente de la sesión. Una clave de modelo es un respaldo, sobre todo para la demo web.",
  ];

  return {
    title,
    source: args.source,
    level: args.level,
    mode: args.mode || "heuristica",
    changeId: "",
    pedido: "",
    fuera: [],
    recorrido: [],
    summary: summaryLead(args.level, title, args.parsed.files.length, args.parsed.totalChangedLines),
    readBudget: {
      mustReadLines,
      totalChangedLines: args.parsed.totalChangedLines,
      percent: Math.round((mustReadLines / total) * 100),
    },
    mustRead: must.map((item) => ({
      hunkId: item.hunk.id,
      file: item.hunk.file,
      startLine: item.hunk.startLine,
      endLine: item.hunk.endLine,
      kinds: item.kinds.length ? item.kinds : (["logica"] as RiskKind[]),
      why: whyForKinds(args.level, item.kinds, item.reasons),
      lookFor: lookFor(args.level, item.kinds),
      preview: item.hunk.preview,
      conceptos: [],
      lineas: item.hunk.changedLines,
      huella: "",
    })),
    skim: skim.map((item) => ({
      file: item.hunk.file,
      hunkId: item.hunk.id,
      why: item.skimWhy,
    })),
    diagram: diagramFromDiff(args.parsed),
    quiz: quizFrom(must, args.level),
    files: args.parsed.files,
    symbols: args.symbols,
    notes,
  };
}
