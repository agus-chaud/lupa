import { fueraDeLoPedido } from "./alcance";
import { UMBRAL_DEFAULT, type Umbrales } from "./config-store";
import { parseUnifiedDiff } from "./diff";
import { changeIdDe, huellaDe } from "./huella";
import { perfilVacio, type Perfil } from "./perfil";
import { conceptosDeTexto } from "./perfil";
import { adaptarRecorrido, armarRecorrido } from "./recorrido";
import { medirCambio } from "./tamano";
import { forzarTrampas } from "./trampas";
import type { ParsedDiff, Report } from "./types";

export function enriquecerInforme(
  report: Report,
  diff: string,
  parsed = parseUnifiedDiff(diff),
  extra?: { pedido?: string; perfil?: Perfil; umbral?: Umbrales },
): Report {
  const byId = new Map(parsed.hunks.map((hunk) => [hunk.id, hunk]));
  const pedido = extra?.pedido ?? report.pedido ?? "";
  const perfil = extra?.perfil || perfilVacio(report.level);
  const base: Report = {
    ...report,
    pedido,
    fuera: report.fuera || [],
    recorrido: report.recorrido || [],
    changeId: report.changeId || changeIdDe(parsed.raw || diff),
    mustRead: report.mustRead.map((item) => {
      const hunk = byId.get(item.hunkId);
      const text = `${item.why}\n${item.lookFor}\n${item.preview}\n${hunk?.addedText || ""}\n${hunk?.deletedText || ""}`;
      return {
        ...item,
        conceptos: item.conceptos?.length ? item.conceptos : conceptosDeTexto(item.kinds, text),
        lineas: item.lineas || hunk?.changedLines || Math.max(1, item.endLine - item.startLine + 1),
        huella: item.huella || huellaDe(item.hunkId, hunk?.addedText || item.preview, hunk?.deletedText || ""),
      };
    }),
    quiz: report.quiz.map((question) => ({
      ...question,
      conceptos: question.conceptos?.length
        ? question.conceptos
        : conceptosDeTexto([], `${question.question}\n${question.explain}`),
    })),
  };
  const conTrampas = forzarTrampas(
    {
      ...base,
      mustRead: base.mustRead.map((item) => {
        const hunk = byId.get(item.hunkId);
        const text = `${item.why}\n${item.lookFor}\n${item.preview}\n${hunk?.addedText || ""}\n${hunk?.deletedText || ""}`;
        return {
          ...item,
          conceptos: item.conceptos?.length ? item.conceptos : conceptosDeTexto(item.kinds, text),
          lineas: item.lineas || hunk?.changedLines || Math.max(1, item.endLine - item.startLine + 1),
          huella: item.huella || huellaDe(item.hunkId, hunk?.addedText || item.preview, hunk?.deletedText || ""),
        };
      }),
    },
    parsed,
  );
  const filled: Report = {
    ...conTrampas,
    mustRead: conTrampas.mustRead.map((item) => {
      const hunk = byId.get(item.hunkId);
      return {
        ...item,
        conceptos: item.conceptos?.length ? item.conceptos : conceptosDeTexto(item.kinds, `${item.why}\n${item.preview}`),
        lineas: item.lineas || hunk?.changedLines || 1,
        huella: item.huella || huellaDe(item.hunkId, hunk?.addedText || item.preview, hunk?.deletedText || ""),
      };
    }),
    fuera: fueraDeLoPedido(parsed, pedido),
    recorrido: [],
    tamano: medirCambio(parsed, conTrampas, extra?.umbral || UMBRAL_DEFAULT),
  };
  filled.recorrido = adaptarRecorrido({ ...filled, recorrido: armarRecorrido(parsed, filled, perfil) }, perfil).recorrido;
  return filled;
}

export function diffVacio(): ParsedDiff {
  return { files: [], hunks: [], totalChangedLines: 0, raw: "" };
}
