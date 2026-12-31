import type { Umbrales } from "./config-store";
import { parseUnifiedDiff } from "./diff";
import { enriquecerInforme } from "./enriquecer";
import { heuristicReport } from "./fallback";
import { huellaDe } from "./huella";
import type { Perfil } from "./perfil";
import type { Level, MustReadItem, Report } from "./types";

// Qué líneas críticas tiene que haber revisado el commit. Lo que el último informe ya vio lo decide ese informe
// (el del agente, si lo hubo); la heurística solo juzga contenido que el informe nunca vio. Así el pre-commit
// no inventa otra lista, y todo lo que pide se puede marcar con `lupa marcar`.
export function itemsPrecommit(
  diff: string,
  informe: Report | null,
  opts: { nivel: Level; perfil: Perfil; umbral: Umbrales },
): MustReadItem[] {
  if (!diff.trim()) return [];
  const parsed = parseUnifiedDiff(diff);
  const staged = enriquecerInforme(
    heuristicReport({
      parsed,
      source: { kind: "local", label: "diff staged" },
      level: opts.nivel,
      symbols: [],
    }),
    diff,
    parsed,
    { perfil: opts.perfil, umbral: opts.umbral },
  );
  if (!informe) return staged.mustRead;

  const byId = new Map(parsed.hunks.map((hunk) => [hunk.id, hunk]));
  const enLoStaged = new Set([
    ...parsed.hunks.map((hunk) => huellaDe(hunk.id, hunk.addedText, hunk.deletedText)),
    ...staged.mustRead.map((item) => item.huella),
  ]);
  const vistas = new Set(informe.vistas || []);
  const delInforme = new Set(informe.mustRead.map((item) => item.huella));
  const items: MustReadItem[] = informe.mustRead.filter((item) => item.huella && enLoStaged.has(item.huella));
  for (const item of staged.mustRead) {
    if (delInforme.has(item.huella)) continue;
    const hunk = byId.get(item.hunkId);
    const huellaHunk = hunk ? huellaDe(hunk.id, hunk.addedText, hunk.deletedText) : item.huella;
    if (vistas.has(huellaHunk) || vistas.has(item.huella)) continue;
    items.push(item);
  }
  return items;
}
