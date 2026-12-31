import { UMBRAL_DEFAULT, type Umbrales } from "./config-store";
import { parseUnifiedDiff } from "./diff";
import { lenguajeSinReglas, scoreHunk } from "./heuristics";
import { medirCambio } from "./tamano";
import { detectarTrampas } from "./trampas";
import type { Report } from "./types";

// Mismo puntaje desde el que la heurística fuerza un hunk a lectura obligatoria.
export const PUNTAJE_CRITICO = 8;

// Si vale la pena gastar un turno del agente en explicar el cambio: solo con hunks críticos, trampas
// o un cambio grande. En los demás casos alcanza con el triaje heurístico.
export function necesitaAgente(diff: string, umbral: Umbrales = UMBRAL_DEFAULT): { pedir: boolean; motivo: string } {
  const parsed = parseUnifiedDiff(diff);
  if (!parsed.hunks.length) return { pedir: false, motivo: "sin hunks" };
  const criticos = parsed.hunks.filter((hunk) => scoreHunk(hunk).score >= PUNTAJE_CRITICO).length;
  if (criticos) return { pedir: true, motivo: `${criticos} hunk${criticos === 1 ? "" : "s"} crítico${criticos === 1 ? "" : "s"}` };
  const sinReglas = parsed.hunks.find((hunk) => lenguajeSinReglas(hunk.file));
  if (sinReglas) return { pedir: true, motivo: `sin reglas para ${sinReglas.file}` };
  const trampas = detectarTrampas(parsed).length;
  if (trampas) return { pedir: true, motivo: `${trampas} trampa${trampas === 1 ? "" : "s"}` };
  const tamano = medirCambio(parsed, { mustRead: [] } as unknown as Report, umbral);
  if (tamano.grande) return { pedir: true, motivo: "cambio grande" };
  return { pedir: false, motivo: tamano.texto };
}
