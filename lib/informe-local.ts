import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { coberturaDe, marcarRevisado } from "./cobertura";
import { guardarRevisiones, leerRevisiones } from "./cobertura-store";
import { leerConfig } from "./config-store";
import { adaptarInforme, marcarConocidos, registrarQuiz } from "./perfil";
import { guardarPerfil, leerPerfil } from "./perfil-store";
import { renderReportHtml } from "./report-html";
import { recorridoAutomatico } from "./tamano";
import type { Report } from "./types";

function reportPath(cwd: string): string {
  return join(cwd, ".lupa", "informe.json");
}

export function leerInforme(cwd: string): Report | null {
  try {
    return JSON.parse(readFileSync(reportPath(cwd), "utf8")) as Report;
  } catch {
    return null;
  }
}

export function htmlActual(cwd: string): string {
  const report = leerInforme(cwd);
  if (!report) return "<p>No hay informe.</p>";
  const perfil = leerPerfil();
  const revisiones = leerRevisiones(cwd);
  const adapted = adaptarInforme(report, perfil);
  const cobertura = coberturaDe(report, revisiones);
  const config = leerConfig();
  return renderReportHtml(adapted, {
    cobertura: cobertura.texto,
    revisados: report.mustRead.filter((item) => revisiones.hunks[item.huella]).map((item) => item.hunkId),
    interactivo: true,
    recorridoAbierto: recorridoAutomatico(config.recorrido, Boolean(report.tamano?.grande)),
  });
}

export function servirInforme(cwd: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const host = req.headers.host || "";
      if (!host.startsWith("127.0.0.1") && !host.startsWith("localhost")) {
        res.writeHead(403);
        res.end("solo local");
        return;
      }
      if (req.method === "GET" && (req.url === "/" || req.url === "/informe")) {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
        res.end(htmlActual(cwd));
        return;
      }
      if (req.method === "POST" && req.url === "/accion") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        req.on("end", () => {
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
            const report = leerInforme(cwd);
            if (!report) throw new Error("sin informe");
            if (body.tipo === "revisado") {
              const item = report.mustRead.find((row) => row.hunkId === body.hunkId);
              if (!item) throw new Error("hunk desconocido");
              guardarRevisiones(cwd, marcarRevisado(leerRevisiones(cwd), item.huella, item.hunkId, report.changeId));
            } else if (body.tipo === "saber") {
              const item = report.mustRead.find((row) => row.hunkId === body.hunkId);
              if (!item) throw new Error("hunk desconocido");
              guardarPerfil(marcarConocidos(leerPerfil(), item.conceptos));
            } else if (body.tipo === "quiz") {
              const index = Number(body.index);
              const question = report.quiz[index];
              if (!question) throw new Error("pregunta desconocida");
              const acerto = Number(body.choice) === question.answer;
              guardarPerfil(registrarQuiz(leerPerfil(), question.conceptos || [], acerto));
            } else {
              throw new Error("acción desconocida");
            }
            res.writeHead(200, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: true, html: htmlActual(cwd) }));
          } catch (error) {
            res.writeHead(400, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : "error" }));
          }
        });
        return;
      }
      res.writeHead(404);
      res.end("no");
    });
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("no pude abrir el informe local"));
        return;
      }
      mkdirSync(join(cwd, ".lupa"), { recursive: true });
      writeFileSync(join(cwd, ".lupa", "puerto"), String(address.port) + "\n", "utf8");
      resolve(address.port);
    });
    server.on("error", reject);
  });
}

export async function abrirInformeLocal(cwd: string): Promise<string> {
  const portFile = join(cwd, ".lupa", "puerto");
  let port = 0;
  if (existsSync(portFile)) {
    const saved = Number(readFileSync(portFile, "utf8").trim());
    if (saved > 0) {
      try {
        const probe = await fetch(`http://127.0.0.1:${saved}/informe`, { signal: AbortSignal.timeout(400) });
        if (probe.ok) port = saved;
      } catch {
        port = 0;
      }
    }
  }
  if (!port) {
    const entry = process.argv[1];
    const child = spawn(process.execPath, [entry, "servir"], {
      cwd,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (!existsSync(portFile)) continue;
      const saved = Number(readFileSync(portFile, "utf8").trim());
      if (saved > 0) {
        port = saved;
        break;
      }
    }
  }
  const url = port ? `http://127.0.0.1:${port}/informe` : join(cwd, ".lupa", "informe.html");
  if (process.env.LUPA_NO_OPEN !== "1") {
    const platform = process.platform;
    const command = platform === "darwin" ? "open" : platform === "win32" ? "cmd" : "xdg-open";
    const args = platform === "win32" ? ["/c", "start", "", url] : [url];
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore" });
      child.unref();
    } catch {
      // el informe igual queda en disco
    }
  }
  return url;
}
