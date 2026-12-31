import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { entradaLupa } from "./runner";

// El bundle de cada plugin lo define (scripts/bundle-plugins.mjs). Corriendo con tsx no existe.
declare const __LUPA_CLIENTE__: string | undefined;

export function clientePlugin(): string {
  return typeof __LUPA_CLIENTE__ === "string" ? __LUPA_CLIENTE__ : "";
}

export function rutaPluginPath(cliente: string): string {
  return join(homedir(), ".lupa", `ruta-${cliente}`);
}

// Los comandos de Codex y Cursor nombran el script con ${PLUGIN_ROOT} o ${CURSOR_PLUGIN_ROOT}, y no está
// documentado que el cliente reemplace esas variables en el markdown. Cada hook deja acá la ruta real
// de lupa.sh, y los comandos la usan si la variable viene vacía.
export function guardarRutaPlugin(): void {
  const cliente = clientePlugin();
  if (!cliente) return;
  try {
    const script = resolve(dirname(entradaLupa()), "..", "scripts", "lupa.sh");
    if (!existsSync(script)) return;
    const path = rutaPluginPath(cliente);
    if (existsSync(path) && readFileSync(path, "utf8").trim() === script) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, script + "\n", "utf8");
  } catch {
    // sin ~/.lupa escribible: los comandos siguen usando la variable del cliente
  }
}
