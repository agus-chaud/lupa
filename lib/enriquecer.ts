import { fueraDeLoPedido } from "./alcance";
import { UMBRAL_DEFAULT, type Umbrales } from "./config-store";
import { parseUnifiedDiff } from "./diff";
import { changeIdDe, huellaDe } from "./huella";
import { perfilVacio, type Perfil } from "./perfil";
import { conceptosDeTexto } from "./perfil";
import { adaptarRecorrido, armarRecorrido } from "./recorrido";
import { medirCambio } from "./tamano";
import { detectarTrampas, forzarTrampas } from "./trampas";
import { scoreHunk } from "./heuristics";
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
  const ajustado = acercarPresupuesto(filled, parsed);
  ajustado.vistas = parsed.hunks.map((hunk) => huellaDe(hunk.id, hunk.addedText, hunk.deletedText));
  ajustado.recorrido = adaptarRecorrido({ ...ajustado, recorrido: armarRecorrido(parsed, ajustado, perfil) }, perfil).recorrido;
  return ajustado;
}

function acercarPresupuesto(report: Report, parsed: ParsedDiff): Report {
  const total = parsed.totalChangedLines || 0;
  if (total < 400) return report;
  const target = Math.max(1, Math.round(total * 0.1));
  const trampas = new Set(detectarTrampas(parsed).map((item) => item.hunkId));
  const score = new Map(parsed.hunks.map((hunk) => [hunk.id, scoreHunk(hunk).score]));
  const ranked = [...report.mustRead].sort((a, b) => {
    const trap = Number(trampas.has(b.hunkId)) - Number(trampas.has(a.hunkId));
    if (trap) return trap;
    return (score.get(b.hunkId) || 0) - (score.get(a.hunkId) || 0);
  });
  const kept: typeof report.mustRead = [];
  let lines = 0;
  for (const item of ranked) {
    const cost = item.lineas || 1;
    const esTrampa = trampas.has(item.hunkId);
    if (!esTrampa && kept.length > 0 && lines + Math.min(cost, 40) > target && lines >= Math.round(total * 0.05)) continue;
    kept.push(item);
    lines += cost;
  }
  if (kept.length === report.mustRead.length) return report;
  const keptIds = new Set(kept.map((item) => item.hunkId));
  const skim = [
    ...report.skim,
    ...report.mustRead
      .filter((item) => !keptIds.has(item.hunkId))
      .map((item) => ({ file: item.file, hunkId: item.hunkId, why: "Quedó fuera del recorte de lectura de este diff grande." })),
  ];
  const mustReadLines = kept.reduce((sum, item) => sum + (item.lineas || 0), 0);
  return {
    ...report,
    mustRead: kept,
    skim,
    readBudget: {
      mustReadLines,
      totalChangedLines: parsed.totalChangedLines,
      percent: Math.round((mustReadLines / (parsed.totalChangedLines || 1)) * 100),
    },
  };
}

export function diffVacio(): ParsedDiff {
  return { files: [], hunks: [], totalChangedLines: 0, raw: "" };
}
