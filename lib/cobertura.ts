import type { Report } from "./types";

export interface RevisionStore {
  version: 1;
  hunks: Record<string, { hunkId: string; changeId: string; cuando: string }>;
}

export function revisionesVacias(): RevisionStore {
  return { version: 1, hunks: {} };
}

export function normalizarRevisiones(raw: unknown): RevisionStore {
  const store = revisionesVacias();
  if (!raw || typeof raw !== "object") return store;
  const hunks = (raw as { hunks?: unknown }).hunks;
  if (!hunks || typeof hunks !== "object") return store;
  for (const [huella, value] of Object.entries(hunks as Record<string, unknown>)) {
    if (!/^[a-f0-9]{8,64}$/.test(huella) || !value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    store.hunks[huella] = {
      hunkId: String(row.hunkId || "").slice(0, 200),
      changeId: String(row.changeId || "").slice(0, 64),
      cuando: String(row.cuando || ""),
    };
  }
  return store;
}

export function marcarRevisado(store: RevisionStore, huella: string, hunkId: string, changeId: string): RevisionStore {
  const next = normalizarRevisiones(store);
  next.hunks[huella] = { hunkId, changeId, cuando: new Date().toISOString() };
  return next;
}

export function coberturaDe(report: Report, store: RevisionStore): {
  revisadas: number;
  total: number;
  pendientes: string[];
  texto: string;
} {
  const total = report.mustRead.reduce((sum, item) => sum + (item.lineas || 0), 0);
  let revisadas = 0;
  const pendientes: string[] = [];
  for (const item of report.mustRead) {
    if (store.hunks[item.huella]) revisadas += item.lineas || 0;
    else pendientes.push(item.hunkId);
  }
  const texto =
    total === 0
      ? "No hay líneas críticas para revisar."
      : `Revisaste ${revisadas} de ${total} líneas críticas.`;
  return { revisadas, total, pendientes, texto };
}
