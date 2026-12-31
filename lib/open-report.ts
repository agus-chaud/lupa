import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coberturaDe } from "./cobertura";
import { leerRevisiones } from "./cobertura-store";
import { adaptarInforme } from "./perfil";
import { leerPerfil } from "./perfil-store";
import { renderReportHtml } from "./report-html";
import type { Report } from "./types";

export function writeReport(cwd: string, report: Report): string {
  const dir = join(cwd, ".lupa");
  mkdirSync(dir, { recursive: true });
  const htmlPath = join(dir, "informe.html");
  const jsonPath = join(dir, "informe.json");
  const perfil = leerPerfil();
  const revisiones = leerRevisiones(cwd);
  const adapted = adaptarInforme(report, perfil);
  const cobertura = coberturaDe(report, revisiones);
  writeFileSync(
    htmlPath,
    renderReportHtml(adapted, {
      cobertura: cobertura.texto,
      revisados: report.mustRead.filter((item) => revisiones.hunks[item.huella]).map((item) => item.hunkId),
    }),
    "utf8",
  );
  writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
  return htmlPath;
}

export function openReport(htmlPath: string): void {
  if (process.env.LUPA_NO_OPEN === "1") return;
  const platform = process.platform;
  const command =
    platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
  const args = platform === "win32" ? ["/c", "start", "", htmlPath] : [htmlPath];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.unref();
  } catch {
    // el informe igual queda en disco
  }
}
