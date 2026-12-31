import { CONCEPTO_LABELS, isLevel, type Level, type MustReadItem, type Report, type RiskKind } from "./types";

export interface ConceptoEstado {
  conocido: boolean;
  aciertos: number;
  fallos: number;
}

export interface Perfil {
  version: 1;
  nivel: Level;
  conceptos: Record<string, ConceptoEstado>;
}

export function perfilVacio(nivel: Level = "semi"): Perfil {
  return { version: 1, nivel, conceptos: {} };
}

export function normalizarPerfil(raw: unknown, nivel: Level = "semi"): Perfil {
  const base = perfilVacio(nivel);
  if (!raw || typeof raw !== "object") return base;
  const data = raw as Record<string, unknown>;
  if (isLevel(data.nivel)) base.nivel = data.nivel;
  if (!data.conceptos || typeof data.conceptos !== "object") return base;
  for (const [key, value] of Object.entries(data.conceptos as Record<string, unknown>)) {
    if (!/^[a-z0-9-]{1,40}$/.test(key) || !value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    base.conceptos[key] = {
      conocido: row.conocido === true,
      aciertos: Math.max(0, Number(row.aciertos) || 0),
      fallos: Math.max(0, Number(row.fallos) || 0),
    };
  }
  return base;
}

export function conceptosDeTexto(kinds: RiskKind[], text: string): string[] {
  const found = new Set<string>(kinds);
  const hay = text.toLowerCase();
  if (/\bjwt\b|jsonwebtoken/.test(hay)) found.add("jwt");
  if (/x-debug|bypass|requireuser|requireidentity/.test(hay)) found.add("auth-bypass");
  if (/insert into|select .+ from|sql/.test(hay)) found.add("sql");
  if (/body\.amount|amount/.test(hay) && kinds.includes("plata")) found.add("monto-cliente");
  if (/webhook|hooks\.example/.test(hay)) found.add("webhook");
  if (/process\.env|secret|api[_-]?key/.test(hay)) found.add("secretos");
  return [...found];
}

function label(id: string): string {
  return CONCEPTO_LABELS[id] || id;
}

export function conceptosConocidos(perfil: Perfil): string[] {
  return Object.entries(perfil.conceptos)
    .filter(([, estado]) => estado.conocido)
    .map(([id]) => id);
}

export function marcarConocidos(perfil: Perfil, conceptos: string[]): Perfil {
  const next = normalizarPerfil(perfil, perfil.nivel);
  for (const id of conceptos) {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) continue;
    const prev = next.conceptos[id] || { conocido: false, aciertos: 0, fallos: 0 };
    next.conceptos[id] = { ...prev, conocido: true, aciertos: prev.aciertos + 1 };
  }
  return next;
}

export function registrarQuiz(perfil: Perfil, conceptos: string[], acerto: boolean): Perfil {
  const next = normalizarPerfil(perfil, perfil.nivel);
  for (const id of conceptos) {
    if (!/^[a-z0-9-]{1,40}$/.test(id)) continue;
    const prev = next.conceptos[id] || { conocido: false, aciertos: 0, fallos: 0 };
    if (acerto) {
      next.conceptos[id] = { conocido: true, aciertos: prev.aciertos + 1, fallos: prev.fallos };
    } else {
      next.conceptos[id] = { conocido: false, aciertos: prev.aciertos, fallos: prev.fallos + 1 };
    }
  }
  return next;
}

function adaptarItem(item: MustReadItem, perfil: Perfil): MustReadItem {
  const conceptos = item.conceptos?.length ? item.conceptos : item.kinds;
  const conocidos = conceptos.filter((id) => perfil.conceptos[id]?.conocido);
  const nuevos = conceptos.filter((id) => !perfil.conceptos[id]?.conocido);
  if (conocidos.length === 0) {
    if (perfil.nivel === "junior" && nuevos.length) {
      return {
        ...item,
        conceptos,
        why: `${item.why} Todavía no marcaste estos conceptos como sabidos: ${nuevos.map(label).join(", ")}.`,
      };
    }
    return { ...item, conceptos };
  }
  if (nuevos.length === 0) {
    return {
      ...item,
      conceptos,
      why: `Ya lo sabés (${conocidos.map(label).join(", ")}). Igual revisá el hunk: el riesgo puede estar en el detalle.`,
      lookFor: item.lookFor,
    };
  }
  return {
    ...item,
    conceptos,
    why: `Nuevo para vos: ${nuevos.map(label).join(", ")}. ${item.why} Ya conocés ${conocidos.map(label).join(", ")}, así que no lo repito.`,
  };
}

export function adaptarInforme(report: Report, perfil: Perfil): Report {
  return {
    ...report,
    mustRead: report.mustRead.map((item) => adaptarItem(item, perfil)),
  };
}

export function resumenPerfil(perfil: Perfil): string {
  const known = conceptosConocidos(perfil);
  if (!known.length) return "Todavía no marcaste conceptos como sabidos. El nivel sigue siendo el punto de partida.";
  return `Ya sabés: ${known.map(label).join(", ")}.`;
}
