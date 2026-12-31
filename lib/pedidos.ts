import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

const MAX_TRANSCRIPT = 512_000;

function textoDe(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      if (!part || typeof part !== "object") return "";
      const row = part as Record<string, unknown>;
      if (row.type === "text" && typeof row.text === "string") return row.text;
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

function esPedidoHumano(text: string): boolean {
  if (text.length < 8) return false;
  if (text.startsWith("<") || text.startsWith("Lupa necesita")) return false;
  if (text.includes("tool_result") || text.includes("function_call")) return false;
  return true;
}

function dentroDe(path: string, root: string): boolean {
  const base = resolve(root);
  return path === base || path.startsWith(base.endsWith(sep) ? base : base + sep);
}

export function transcriptPermitido(path: string, cwd: string): boolean {
  try {
    const real = realpathSync(path);
    return [cwd, homedir(), tmpdir()].some((root) => {
      try {
        return dentroDe(real, realpathSync(root));
      } catch {
        return dentroDe(real, root);
      }
    });
  } catch {
    return false;
  }
}

export function pedidosDesdeTranscript(path: string | null | undefined, cwd = process.cwd()): string[] {
  if (!path || !existsSync(path) || !transcriptPermitido(path, cwd)) return [];
  try {
    const size = statSync(path).size;
    if (!size || size > 20_000_000) return [];
    const raw = readFileSync(path, "utf8");
    const slice = raw.length > MAX_TRANSCRIPT ? raw.slice(raw.length - MAX_TRANSCRIPT) : raw;
    const found: string[] = [];
    for (const line of slice.split("\n")) {
      if (!line.trim()) continue;
      let entry: Record<string, unknown>;
      try {
        entry = JSON.parse(line) as Record<string, unknown>;
      } catch {
        continue;
      }
      const message = entry.message && typeof entry.message === "object" ? (entry.message as Record<string, unknown>) : entry;
      const role = String(message.role || entry.role || entry.type || "");
      if (role !== "user") continue;
      const text = textoDe(message.content ?? entry.content ?? entry.text);
      if (esPedidoHumano(text)) found.push(text.slice(0, 4000));
    }
    return found.slice(-6);
  } catch {
    return [];
  }
}

const MAX_FILAS = 300;

interface FilaPedido {
  text: string;
  cuando: string;
  sesion: string;
}

function pedidosPath(cwd: string): string {
  return join(cwd, ".lupa", "pedidos.jsonl");
}

function leerFilas(cwd: string): FilaPedido[] {
  const path = pedidosPath(cwd);
  if (!existsSync(path)) return [];
  const rows: FilaPedido[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as Partial<FilaPedido>;
      if (row.text && esPedidoHumano(row.text)) {
        rows.push({ text: row.text, cuando: String(row.cuando || ""), sesion: String(row.sesion || "") });
      }
    } catch {
      // línea rota
    }
  }
  return rows;
}

// Guarda el pedido de un turno, por sesión. `nuevoTurno` es el prompt que llega con UserPromptSubmit:
// se guarda salvo que sea igual al último de la sesión. Lo que viene del transcript se guarda solo si
// esa sesión todavía no lo tenía, así cada Stop no vuelve a sumar los mismos pedidos.
export function guardarPedido(cwd: string, prompt: string, sesion = "", nuevoTurno = true): void {
  const text = prompt.trim().slice(0, 4000);
  if (!esPedidoHumano(text)) return;
  const rows = leerFilas(cwd);
  const deSesion = rows.filter((row) => row.sesion === sesion);
  if (nuevoTurno ? deSesion.at(-1)?.text === text : deSesion.some((row) => row.text === text)) return;
  mkdirSync(join(cwd, ".lupa"), { recursive: true });
  const fila = JSON.stringify({ text, cuando: new Date().toISOString(), sesion }) + "\n";
  if (rows.length >= MAX_FILAS + 100) {
    const kept = rows.slice(-MAX_FILAS).map((row) => JSON.stringify(row) + "\n").join("");
    writeFileSync(pedidosPath(cwd), kept + fila, "utf8");
    return;
  }
  appendFileSync(pedidosPath(cwd), fila, "utf8");
}

// El pedido del turno actual: el último de la sesión, o el último guardado si no se sabe la sesión
// (por ejemplo, con lupa revisar a mano). Nunca mezcla pedidos de otras sesiones.
export function leerPedidosGuardados(cwd: string, sesion?: string): string[] {
  const rows = leerFilas(cwd);
  const pool = sesion ? rows.filter((row) => row.sesion === sesion) : rows;
  const last = pool.at(-1);
  return last ? [last.text] : [];
}

export function juntarPedidos(parts: string[]): string {
  const unique: string[] = [];
  for (const part of parts) {
    const text = part.trim();
    if (!text || unique.includes(text)) continue;
    unique.push(text);
  }
  return unique.join("\n\n").slice(0, 8000);
}
