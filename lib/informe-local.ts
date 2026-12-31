import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { argvLupa } from "./runner";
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

export function htmlActual(cwd: string, token = ""): string {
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
    token,
  });
}

function hostLocal(host: string, port: number): boolean {
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

function origenLocal(origin: string | undefined, port: number): boolean {
  if (!origin) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function tokenDe(req: { url?: string; headers: { cookie?: string; "x-lupa-token"?: string | string[] } }, esperado: string): boolean {
  const header = req.headers["x-lupa-token"];
  const headerToken = Array.isArray(header) ? header[0] : header;
  if (headerToken && headerToken === esperado) return true;
  const cookie = req.headers.cookie || "";
  if (cookie.split(";").some((part) => part.trim() === `lupa_token=${esperado}`)) return true;
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    return url.searchParams.get("token") === esperado;
  } catch {
    return false;
  }
}

function leerOCrearToken(cwd: string): string {
  const path = join(cwd, ".lupa", "token");
  try {
    const saved = readFileSync(path, "utf8").trim();
    if (/^[a-f0-9]{32,}$/.test(saved)) return saved;
  } catch {
    // todavía no hay token
  }
  const token = randomBytes(24).toString("hex");
  mkdirSync(join(cwd, ".lupa"), { recursive: true });
  writeFileSync(path, token + "\n", "utf8");
  return token;
}

export function servirInforme(cwd: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const token = leerOCrearToken(cwd);
    const server = createServer((req, res) => {
      const address = server.address();
      const port = address && typeof address !== "string" ? address.port : 0;
      const host = req.headers.host || "";
      if (!port || !hostLocal(host, port)) {
        res.writeHead(403);
        res.end("solo local");
        return;
      }
      const pathOnly = (req.url || "").split("?")[0];
      if (req.method === "GET" && (pathOnly === "/" || pathOnly === "/informe")) {
        if (!tokenDe(req, token)) {
          res.writeHead(403);
          res.end("falta el token del informe");
          return;
        }
        res.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "set-cookie": `lupa_token=${token}; HttpOnly; SameSite=Strict; Path=/`,
        });
        res.end(htmlActual(cwd, token));
        return;
      }
      if (req.method === "POST" && pathOnly === "/accion") {
        if (!tokenDe(req, token) || !origenLocal(req.headers.origin, port)) {
          res.writeHead(403, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "pedido local rechazado" }));
          return;
        }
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
            res.end(JSON.stringify({ ok: true, html: htmlActual(cwd, token) }));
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
        const token = existsSync(join(cwd, ".lupa", "token")) ? readFileSync(join(cwd, ".lupa", "token"), "utf8").trim() : "";
        const probe = await fetch(`http://127.0.0.1:${saved}/informe?token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(400) });
        if (probe.ok) port = saved;
      } catch {
        port = 0;
      }
    }
  }
  if (!port) {
    const child = spawn(process.execPath, argvLupa(["servir"]), {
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
  const token = existsSync(join(cwd, ".lupa", "token")) ? readFileSync(join(cwd, ".lupa", "token"), "utf8").trim() : "";
  const url = port ? `http://127.0.0.1:${port}/informe?token=${encodeURIComponent(token)}` : join(cwd, ".lupa", "informe.html");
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
