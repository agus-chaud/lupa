import type { Umbrales } from "./config-store";
import type { ParsedDiff, ParsedHunk, Report } from "./types";

export interface TamanoCambio {
  archivos: number;
  lineas: number;
  criticos: number;
  grande: boolean;
  motivos: string[];
  texto: string;
}

function ignorar(file: string): boolean {
  return /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Cargo\.lock)$/.test(file)
    || /(^|\/)(dist|build|coverage|out|\.next)\//.test(file)
    || /\.min\.(js|css)$/.test(file)
    || /\.map$/.test(file)
    || /\.d\.ts$/.test(file);
}

function cantidad(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

function renamePuro(hunk: ParsedHunk): boolean {
  if (!hunk.additions || !hunk.deletions) return false;
  const norm = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean).sort().join("\n");
  return norm(hunk.addedText) === norm(hunk.deletedText);
}

export function medirCambio(parsed: ParsedDiff, report: Report, umbral: Umbrales): TamanoCambio {
  const utiles = parsed.hunks.filter((hunk) => !ignorar(hunk.file) && !renamePuro(hunk));
  const archivos = new Set(utiles.map((hunk) => hunk.file)).size;
  const lineas = utiles.reduce((sum, hunk) => sum + hunk.changedLines, 0);
  const criticos = report.mustRead.length;
  const motivos: string[] = [];
  if (archivos >= umbral.archivos) motivos.push(`toca ${cantidad(archivos, "archivo", "archivos")} (umbral ${umbral.archivos})`);
  if (lineas >= umbral.lineas) motivos.push(`suma ${cantidad(lineas, "línea", "líneas")}, sin lockfiles, generados ni renombres puros (umbral ${umbral.lineas})`);
  if (criticos >= umbral.criticos) motivos.push(`tiene ${cantidad(criticos, "hunk crítico", "hunks críticos")}, incluidas las trampas (umbral ${umbral.criticos})`);
  const grande = motivos.length > 0;
  const texto = grande
    ? `Cambio grande: ${motivos.join("; ")}.`
    : `Cambio chico: ${cantidad(archivos, "archivo", "archivos")}, ${cantidad(lineas, "línea", "líneas")} y ${cantidad(criticos, "hunk crítico", "hunks críticos")}. No llega a los umbrales.`;
  return { archivos, lineas, criticos, grande, motivos, texto };
}

export function recorridoAutomatico(modo: "grandes" | "siempre" | "a-pedido", grande: boolean): boolean {
  if (modo === "siempre") return true;
  if (modo === "a-pedido") return false;
  return grande;
}
