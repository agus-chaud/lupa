export type Level = "junior" | "semi" | "senior";

export type RiskKind =
  | "seguridad"
  | "datos"
  | "plata"
  | "efectos"
  | "concurrencia"
  | "logica";

export type AnalysisMode = "llm" | "heuristica" | "muestra" | "agente";

export interface SourceInfo {
  kind: "diff" | "github" | "muestra" | "local";
  label: string;
  url?: string;
}

export interface FileStat {
  path: string;
  additions: number;
  deletions: number;
}

export interface ParsedHunk {
  id: string;
  file: string;
  header: string;
  oldStart: number;
  newStart: number;
  startLine: number;
  endLine: number;
  additions: number;
  deletions: number;
  changedLines: number;
  addedText: string;
  deletedText: string;
  preview: string;
}

export interface ParsedDiff {
  files: FileStat[];
  hunks: ParsedHunk[];
  totalChangedLines: number;
  raw: string;
}

export interface MustReadItem {
  hunkId: string;
  file: string;
  startLine: number;
  endLine: number;
  kinds: RiskKind[];
  why: string;
  lookFor: string;
  preview: string;
  conceptos: string[];
  lineas: number;
  huella: string;
}

export interface SkimItem {
  file: string;
  hunkId: string;
  why: string;
}

export interface QuizQuestion {
  question: string;
  choices: string[];
  answer: number;
  explain: string;
  conceptos: string[];
}

export interface Diagram {
  kind: "flowchart" | "sequence";
  mermaid: string;
  caption: string;
}

export type MotivoFuera = "archivo" | "refactor" | "extra";

export interface FueraItem {
  hunkId: string;
  file: string;
  motivo: MotivoFuera;
  why: string;
}

export interface TourStep {
  title: string;
  file: string;
  line: number;
  description: string;
  fase: string;
  conceptos: string[];
}

export interface Report {
  title: string;
  source: SourceInfo;
  level: Level;
  mode: AnalysisMode;
  changeId: string;
  pedido: string;
  fuera: FueraItem[];
  recorrido: TourStep[];
  tamano?: {
    archivos: number;
    lineas: number;
    criticos: number;
    grande: boolean;
    motivos: string[];
    texto: string;
  };
  summary: string;
  readBudget: {
    mustReadLines: number;
    totalChangedLines: number;
    percent: number;
  };
  mustRead: MustReadItem[];
  // Huellas de todos los hunks que vio el informe, críticos o no. El pre-commit las usa para saber qué ya juzgó.
  vistas?: string[];
  skim: SkimItem[];
  diagram: Diagram;
  quiz: QuizQuestion[];
  files: FileStat[];
  symbols: string[];
  notes: string[];
}

export interface AnalyzeRequest {
  input?: string;
  diff?: string;
  sampleId?: string;
  level?: Level;
}

export const LEVELS: Level[] = ["junior", "semi", "senior"];

export const RISK_LABELS: Record<RiskKind, string> = {
  seguridad: "Seguridad y auth",
  datos: "Datos y persistencia",
  plata: "Plata y pagos",
  efectos: "Efectos externos",
  concurrencia: "Concurrencia",
  logica: "Lógica poco obvia",
};

export function isLevel(value: unknown): value is Level {
  return value === "junior" || value === "semi" || value === "senior";
}

export const CONCEPTO_LABELS: Record<string, string> = {
  seguridad: "seguridad y auth",
  datos: "datos y persistencia",
  plata: "plata y pagos",
  efectos: "efectos externos",
  concurrencia: "concurrencia",
  logica: "lógica poco obvia",
  jwt: "JWT",
  "auth-bypass": "atajos de autenticación",
  sql: "SQL armado a mano",
  "monto-cliente": "monto que manda el cliente",
  webhook: "webhooks",
  secretos: "secretos",
};
