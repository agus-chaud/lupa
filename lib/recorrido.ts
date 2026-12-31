import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { conceptosConocidos, type Perfil } from "./perfil";
import type { ParsedDiff, Report, TourStep } from "./types";

const FASES: Array<{ fase: string; re: RegExp }> = [
  { fase: "entrada", re: /(^|\/)(app\/api|pages\/api|routes?|server|main|index|cli|hooks?)\b|route\.ts$|page\.tsx$/i },
  { fase: "validacion", re: /auth|login|session|valid|schema|guard|permission|jwt/i },
  { fase: "persistencia", re: /db|sql|prisma|drizzle|repo|store|migrat|model/i },
  { fase: "efectos", re: /stripe|webhook|fetch|mail|queue|worker|fs|env/i },
];

function faseDe(file: string, text: string): string {
  if (/\.(test|spec)\./.test(file)) return "prueba";
  for (const item of FASES) {
    if (item.re.test(file)) return item.fase;
  }
  const body = text.replace(/https?:\/\/\S+/g, " ");
  let fase = "logica";
  for (const item of FASES) {
    if (item.re.test(body)) fase = item.fase;
  }
  return fase;
}

const ORDEN = ["entrada", "validacion", "persistencia", "efectos", "logica", "prueba"];

function explicar(fase: string, file: string, perfil: Perfil, conceptos: string[]): string {
  const known = conceptos.filter((id) => perfil.conceptos[id]?.conocido);
  const fresh = conceptos.filter((id) => !perfil.conceptos[id]?.conocido);
  const base: Record<string, string> = {
    entrada: `Acá entra el cambio: \`${file}\`.`,
    validacion: `Acá se valida o se autoriza, en \`${file}\`.`,
    persistencia: `Acá se lee o se guarda, en \`${file}\`.`,
    efectos: `Acá el cambio sale hacia afuera, en \`${file}\`.`,
    logica: `Acá está la lógica de \`${file}\`.`,
    prueba: `Acá está la prueba de \`${file}\`.`,
  };
  let text = base[fase] || base.logica;
  if (perfil.nivel === "junior" && fresh.length) {
    text += ` Todavía no marcaste ${fresh.join(", ")}. Mirá qué pasa si el dato viene mal.`;
  } else if (known.length && !fresh.length) {
    text = `Ya conocés esto en \`${file}\`. Pasá rápido, salvo que el detalle te cierre mal.`;
  } else if (perfil.nivel === "senior") {
    text = `${fase}: \`${file}\`. Invariantes y bordes.`;
  }
  return text;
}

export function armarRecorrido(parsed: ParsedDiff, report: Report, perfil: Perfil): TourStep[] {
  const files = new Map<string, { line: number; text: string }>();
  for (const hunk of parsed.hunks) {
    const prev = files.get(hunk.file);
    if (!prev || hunk.startLine < prev.line) {
      files.set(hunk.file, { line: hunk.startLine || 1, text: `${hunk.addedText}\n${hunk.deletedText}` });
    }
  }
  const steps: TourStep[] = [];
  for (const [file, info] of files) {
    if (/(^|\/)(readme|license)/i.test(file) || /\.(css|md|lock)$/i.test(file)) continue;
    const fase = faseDe(file, info.text);
    const item = report.mustRead.find((row) => row.file === file);
    const conceptos = item?.conceptos?.length ? item.conceptos : item?.kinds || [];
    steps.push({
      title: `${fase}: ${file}`,
      file,
      line: info.line,
      description: explicar(fase, file, perfil, conceptos),
      fase,
      conceptos,
    });
  }
  steps.sort((a, b) => ORDEN.indexOf(a.fase) - ORDEN.indexOf(b.fase) || a.file.localeCompare(b.file));
  return steps.slice(0, 12);
}

export function tourCodeTour(report: Report): string {
  return JSON.stringify(
    {
      $schema: "https://aka.ms/codetour-schema",
      title: `Lupa · ${report.title}`.slice(0, 80),
      description: "Recorrido del cambio, en el orden en que conviene leerlo.",
      isPrimary: false,
      steps: report.recorrido.map((step) => ({
        file: step.file,
        line: step.line,
        title: step.title,
        description: step.description,
      })),
    },
    null,
    2,
  ) + "\n";
}

export function escribirTour(cwd: string, report: Report): string {
  const dir = join(cwd, ".tours");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "lupa.tour");
  writeFileSync(path, tourCodeTour(report), "utf8");
  return path;
}

export function adaptarRecorrido(report: Report, perfil: Perfil): Report {
  const known = new Set(conceptosConocidos(perfil));
  return {
    ...report,
    recorrido: report.recorrido.map((step) => {
      if (step.conceptos.length && step.conceptos.every((id) => known.has(id))) {
        return { ...step, description: `Ya lo sabés. ${step.file}, línea ${step.line}.` };
      }
      return step;
    }),
  };
}
