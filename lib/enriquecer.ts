import { parseUnifiedDiff } from "./diff";
import { changeIdDe, huellaDe } from "./huella";
import { conceptosDeTexto } from "./perfil";
import type { ParsedDiff, Report } from "./types";

export function enriquecerInforme(report: Report, diff: string, parsed = parseUnifiedDiff(diff)): Report {
  const byId = new Map(parsed.hunks.map((hunk) => [hunk.id, hunk]));
  return {
    ...report,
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
}

export function diffVacio(): ParsedDiff {
  return { files: [], hunks: [], totalChangedLines: 0, raw: "" };
}
