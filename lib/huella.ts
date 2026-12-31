import { createHash } from "node:crypto";

// El archivo de un id de hunk ("src/a.ts#3" o "src/a.ts#3.2" si es una ventana de un hunk grande).
export function archivoDeHunk(hunkId: string): string {
  return hunkId.replace(/#\d+(?:\.\d+)?$/, "");
}

function normalizar(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
}

// La huella depende del archivo y del contenido, no del número de hunk: el mismo cambio tiene la misma huella
// en el working tree y en lo staged, aunque haya más o menos hunks alrededor.
export function huellaDe(hunkId: string, added: string, deleted: string): string {
  return createHash("sha256")
    .update(`${archivoDeHunk(hunkId)}\n${normalizar(added)}\n--\n${normalizar(deleted)}`)
    .digest("hex")
    .slice(0, 16);
}

export function changeIdDe(diff: string): string {
  return createHash("sha256").update(diff).digest("hex").slice(0, 16);
}
