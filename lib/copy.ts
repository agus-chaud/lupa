import type { Level, RiskKind } from "./types";

export function levelName(level: Level): string {
  if (level === "junior") return "junior";
  if (level === "semi") return "semi-senior";
  return "senior";
}

export function summaryLead(level: Level, title: string, files: number, lines: number): string {
  if (level === "junior") {
    return `Este cambio se llama «${title}». Tocó ${files} archivo${files === 1 ? "" : "s"} y ${lines} línea${lines === 1 ? "" : "s"}. No hace falta leerlo entero: abajo está el recorte que sí merece tu atención, con el motivo.`;
  }
  if (level === "semi") {
    return `${title}. ${files} archivos, ${lines} líneas cambiadas. El recorte de lectura prioriza auth, datos, plata, efectos externos, concurrencia y lógica poco obvia.`;
  }
  return `${title}. ${files} archivos / ${lines} líneas. Leé el recorte; el resto está marcado para ojear.`;
}

export function whyForKinds(level: Level, kinds: RiskKind[], reasons: string[]): string {
  const reason = reasons[0] || "hay una señal de riesgo";
  if (level === "junior") {
    if (kinds.includes("seguridad")) {
      return `Leelo porque ${reason}. Si esto está mal, alguien puede entrar o hacer algo que no debería.`;
    }
    if (kinds.includes("plata")) {
      return `Leelo porque ${reason}. Un error acá puede cobrar de más, de menos, o dos veces.`;
    }
    if (kinds.includes("datos")) {
      return `Leelo porque ${reason}. Si se escribe mal, se pisan o se pierden datos.`;
    }
    if (kinds.includes("efectos")) {
      return `Leelo porque ${reason}. Esto sale del programa: red, disco o un borrado.`;
    }
    if (kinds.includes("concurrencia")) {
      return `Leelo porque ${reason}. Dos cosas a la vez pueden pisarse.`;
    }
    return `Leelo porque ${reason}. No es código de relleno.`;
  }
  if (level === "senior") {
    return reasons.slice(0, 2).join("; ") || "Señal de riesgo en el hunk.";
  }
  return reasons.slice(0, 2).join(". ") || "Hay una señal de riesgo en este hunk.";
}

export function lookFor(level: Level, kinds: RiskKind[]): string {
  if (level === "junior") {
    if (kinds.includes("seguridad")) {
      return "Fijate quién puede llamar esto, qué se verifica antes, y si algún chequeo se saltea con un if.";
    }
    if (kinds.includes("plata")) {
      return "Fijate de dónde sale el monto, en qué moneda, y si se puede disparar el cobro dos veces.";
    }
    if (kinds.includes("datos")) {
      return "Fijate qué se guarda, con qué filtro, y si un error deja la base a medias.";
    }
    return "Leé el hunk completo y preguntate qué pasa si el dato de entrada viene vacío o mentiroso.";
  }
  if (level === "senior") {
    if (kinds.includes("seguridad")) return "Authz, bypass, secretos, confianza en el cliente.";
    if (kinds.includes("plata")) return "Idempotencia, moneda, redondeo, webhook.";
    if (kinds.includes("datos")) return "Transacción, filtro, migración irreversible.";
    if (kinds.includes("concurrencia")) return "Carrera, lock, reintento.";
    return "Invariantes y bordes.";
  }
  if (kinds.includes("seguridad")) return "Revisá el chequeo de identidad y cualquier atajo de debug.";
  if (kinds.includes("plata")) return "Revisá monto, moneda e idempotencia.";
  if (kinds.includes("datos")) return "Revisá el write y qué pasa si falla a mitad.";
  return "Revisá supuestos y caminos de error.";
}
