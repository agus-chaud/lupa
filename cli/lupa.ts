#!/usr/bin/env node
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeChange, mergeLlm } from "../lib/analyze";
import { coberturaDe, marcarRevisado } from "../lib/cobertura";
import { guardarModoPrecommit, guardarRevisiones, leerModoPrecommit, leerRevisiones } from "../lib/cobertura-store";
import { guardarConfig, leerConfig, type ModoPrecommit, type ModoRecorrido } from "../lib/config-store";
import { guardarPedido, juntarPedidos, leerPedidosGuardados, pedidosDesdeTranscript } from "../lib/pedidos";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { abrirInformeLocal, servirInforme } from "../lib/informe-local";
import { readSavedLevel } from "../lib/level-store";
import { esGitCommit } from "../lib/git-commit";
import { excluirArtefactosLupa } from "../lib/artefactos";
import { collectLocalDiff, collectStagedDiff, collectTurnDiff, headActual } from "../lib/localdiff";
import { lineaHookPrecommit, sinLineasLupa } from "../lib/runner";
import { writeReport } from "../lib/open-report";
import { escribirPedido, informeAgentePath, leerInformeAgente, razonParaSeguir } from "../lib/pedido";
import { marcarConocidos } from "../lib/perfil";
import { guardarNivelEnPerfil, guardarPerfil, leerPerfil } from "../lib/perfil-store";
import { extractSymbols } from "../lib/symbols";
import { isLevel, type Level, type Report } from "../lib/types";

function argValue(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  return args[index + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function usage(): never {
  console.error(`Lupa — leé el 5-10% del cambio, no el 100%.

Uso:
  lupa revisar [--nivel junior|semi|senior] [--diff archivo] [--open]
  lupa preparar [--diff archivo]
  lupa renderizar [--open]
  lupa nivel junior|semi|senior
  lupa perfil
  lupa saber <concepto>
  lupa marcar <hunkId>
  lupa cobertura
  lupa precommit [--instalar]
  lupa config precommit avisar|bloquear|apagado
  lupa config recorrido grandes|siempre|a-pedido
  lupa config umbral archivos|lineas|criticos <n>
  lupa recorrido
  lupa hook
  lupa servir
`);
  process.exit(1);
}

function usarClave(): boolean {
  return process.env.LUPA_USAR_CLAVE === "1";
}

async function baseReport(cwd: string, level: Level, diff: string, label: string): Promise<Report> {
  return analyzeChange({
    diff,
    level,
    sourceOverride: { kind: "local", label },
    usarModelo: usarClave(),
    pedido: juntarPedidos(leerPedidosGuardados(cwd)),
    umbral: leerConfig().umbral,
  });
}

async function runReview(opts: {
  cwd: string;
  level: Level;
  diffFile?: string;
  open: boolean;
  quiet?: boolean;
}): Promise<{ path: string; skipped: boolean; reason?: string; report?: Report }> {
  let diff = "";
  let label = "diff local";
  if (opts.diffFile) {
    const path = resolve(opts.cwd, opts.diffFile);
    if (!existsSync(path)) throw new Error(`No encontré el diff ${opts.diffFile}.`);
    diff = readFileSync(path, "utf8");
    label = opts.diffFile;
  } else {
    const local = collectLocalDiff(opts.cwd);
    diff = local.diff;
    label = local.label;
  }
  if (!diff.trim()) {
    return { path: "", skipped: true, reason: "No hay diff para revisar." };
  }

  const report = await baseReport(opts.cwd, opts.level, diff, label);
  const path = writeReport(opts.cwd, report);
  if (opts.open) await abrirInformeLocal(opts.cwd);
  if (!opts.quiet) {
    console.log(`Informe: ${path}`);
    console.log(coberturaDe(report, leerRevisiones(opts.cwd)).texto);
    console.log(report.summary);
  }
  return { path, skipped: false, report };
}

async function preparar(cwd: string, diffFile?: string, dado?: { diff: string; label: string }): Promise<string> {
  const local = dado
    ? dado
    : diffFile
    ? (() => {
        const path = resolve(cwd, diffFile);
        if (!existsSync(path)) throw new Error(`No encontré el diff ${diffFile}.`);
        return { diff: readFileSync(path, "utf8"), label: diffFile };
      })()
    : collectLocalDiff(cwd);
  if (!local.diff.trim()) throw new Error("No hay diff para revisar.");
  const perfil = leerPerfil();
  const pedidoOriginal = juntarPedidos(leerPedidosGuardados(cwd));
  // El JSON del cambio anterior no puede explicar este: se borra antes de pedir uno nuevo.
  rmSync(informeAgentePath(cwd), { force: true });
  const path = await escribirPedido({
    cwd,
    diff: local.diff,
    label: local.label,
    level: perfil.nivel || readSavedLevel(),
    perfil,
    pedidoOriginal,
  });
  writeFileSync(resolve(cwd, ".lupa", "diff-actual.diff"), local.diff, "utf8");
  return path;
}

async function renderizar(cwd: string, open: boolean, mode: "agente" | "heuristica" = "agente"): Promise<Report> {
  const diffPath = resolve(cwd, ".lupa", "diff-actual.diff");
  const diff = existsSync(diffPath) ? readFileSync(diffPath, "utf8") : collectLocalDiff(cwd).diff;
  if (!diff.trim()) throw new Error("No hay diff para renderizar.");
  const perfil = leerPerfil();
  const parsed = parseUnifiedDiff(diff);
  const symbols = await extractSymbols(parsed.hunks);
  const base = enriquecerInforme(
    heuristicReport({
      parsed,
      source: { kind: "local", label: "diff local" },
      level: perfil.nivel,
      symbols,
    }),
    diff,
    parsed,
    { pedido: juntarPedidos(leerPedidosGuardados(cwd)), perfil, umbral: leerConfig().umbral },
  );
  const raw = mode === "agente" ? leerInformeAgente(cwd) : null;
  let report = base;
  if (raw) {
    report = enriquecerInforme(mergeLlm(base, raw, parsed), diff, parsed, {
      pedido: juntarPedidos(leerPedidosGuardados(cwd)),
      perfil,
      umbral: leerConfig().umbral,
    });
    report = { ...report, mode: "agente", notes: ["Explicación del agente de esta sesión.", ...report.notes] };
  } else if (usarClave()) {
    report = await baseReport(cwd, perfil.nivel, diff, "diff local");
  } else if (mode === "agente") {
    report = {
      ...base,
      notes: ["El agente no dejó un JSON válido. Te dejo el triaje heurístico.", ...base.notes],
    };
  }
  writeReport(cwd, report);
  if (open) await abrirInformeLocal(cwd);
  return report;
}

function replyHook(payload: Record<string, unknown>): void {
  process.stdout.write(JSON.stringify(payload));
}

function nombreEvento(payload: Record<string, unknown>): string {
  const raw = String(payload.hook_event_name || payload.hookEventName || "");
  return raw.replace(/[^a-zA-Z]/g, "").toLowerCase();
}

function esStopCursor(payload: Record<string, unknown>): boolean {
  return payload.hook_event_name === "stop";
}

// La terminal de Grok Build manda solo campos camelCase y su Stop no puede seguir el turno:
// la doc dice que la salida de los eventos que no son PreToolUse ni UserPromptSubmit se ignora.
function stopNoSigue(payload: Record<string, unknown>): boolean {
  return typeof payload.hookEventName === "string" && payload.hook_event_name === undefined;
}

function headTurnoPath(cwd: string): string {
  return resolve(cwd, ".lupa", "head-turno");
}

function leerTexto(path: string): string {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return "";
  }
}

function herramientaShell(tool: string): boolean {
  const name = tool.toLowerCase();
  return name === "bash" || name === "shell" || name === "run_terminal_command";
}

function inputHerramienta(payload: Record<string, unknown>): Record<string, unknown> {
  const raw = payload.tool_input ?? payload.toolInput;
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
}

function respuestaStop(payload: Record<string, unknown>, reason: string | null): Record<string, unknown> {
  if (esStopCursor(payload)) return reason ? { followup_message: reason } : {};
  if (!reason) return {};
  return { decision: "block", reason };
}

async function runHook(): Promise<void> {
  const raw = await readStdin();
  let payload: Record<string, unknown> = {};
  try {
    payload = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    process.stderr.write("Lupa: el hook recibió un JSON ilegible. No bloqueo el turno.\n");
    replyHook({ continue: true });
    return;
  }
  if (!raw.trim() || !nombreEvento(payload)) {
    process.stderr.write("Lupa: el hook no trajo un evento reconocible. No bloqueo el turno.\n");
    replyHook({ continue: true });
    return;
  }

  const event = nombreEvento(payload);
  const roots = Array.isArray(payload.workspace_roots) ? payload.workspace_roots : [];
  const cwd = String(
    payload.cwd ||
      roots[0] ||
      payload.workspaceRoot ||
      process.env.CURSOR_PROJECT_DIR ||
      process.env.GROK_WORKSPACE_ROOT ||
      process.cwd(),
  );
  asegurarPrecommit(cwd);
  excluirArtefactosLupa(cwd);

  if (event === "beforesubmitprompt" || event === "userpromptsubmit") {
    guardarPedido(cwd, String(payload.prompt || ""));
    const head = headActual(cwd);
    if (head) {
      mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
      writeFileSync(headTurnoPath(cwd), head + "\n", "utf8");
    }
    replyHook(event === "beforesubmitprompt" ? { continue: true } : {});
    return;
  }

  if (event === "pretooluse" || event === "beforeshellexecution") {
    const tool = String(payload.tool_name || payload.toolName || "");
    const input = inputHerramienta(payload);
    const command = String(payload.command || input.command || "");
    if ((herramientaShell(tool) || event === "beforeshellexecution") && esGitCommit(command)) {
      const result = chequearPrecommit(cwd);
      if (result.pendiente) {
        if (event === "beforeshellexecution") {
          replyHook({
            permission: result.bloquear ? "deny" : "allow",
            user_message: result.mensaje,
          });
        } else if (result.bloquear) {
          replyHook({
            hookSpecificOutput: {
              hookEventName: "PreToolUse",
              permissionDecision: "deny",
              permissionDecisionReason: result.mensaje,
            },
            decision: "deny",
            reason: result.mensaje,
            systemMessage: result.mensaje,
          });
        } else {
          replyHook({ systemMessage: result.mensaje });
        }
        return;
      }
    }
    replyHook(event === "beforeshellexecution" ? { permission: "allow" } : {});
    return;
  }

  try {
    const transcript =
      typeof payload.transcript_path === "string"
        ? payload.transcript_path
        : typeof payload.transcriptPath === "string"
          ? payload.transcriptPath
          : null;
    for (const text of pedidosDesdeTranscript(transcript, cwd)) guardarPedido(cwd, text);
    if (payload.status === "aborted" || payload.status === "error") {
      replyHook({});
      return;
    }
    const local = collectTurnDiff(cwd, leerTexto(headTurnoPath(cwd)));
    const continued = payload.stop_hook_active === true || payload.stopHookActive === true || Number(payload.loop_count || 0) > 0;
    if (!local.diff.trim()) {
      replyHook(esStopCursor(payload) || event === "stop" ? {} : { continue: true, systemMessage: "Lupa: no hubo diff nuevo." });
      return;
    }
    const hash = createHash("sha256").update(local.diff).digest("hex");
    const stampPath = resolve(cwd, ".lupa", "ultimo-hash");
    const pendingPath = resolve(cwd, ".lupa", "pedido-hash");
    const yaPedido = leerTexto(pendingPath) === hash;
    const sinSeguir = stopNoSigue(payload);

    if (!continued && leerTexto(stampPath) === hash && event === "stop") {
      replyHook({});
      return;
    }

    // Se renderiza si el cliente avisa que es la vuelta del pedido, si este mismo diff ya se pidió una vez
    // (no depende de un campo del cliente) o si el cliente no puede seguir el turno.
    if (continued || yaPedido || sinSeguir) {
      if (!continued && !yaPedido) await preparar(cwd, undefined, local);
      const prepared = existsSync(resolve(cwd, ".lupa", "diff-actual.diff"))
        ? readFileSync(resolve(cwd, ".lupa", "diff-actual.diff"), "utf8")
        : local.diff;
      const report = await renderizar(cwd, process.env.LUPA_NO_OPEN !== "1", sinSeguir && !yaPedido && !continued ? "heuristica" : "agente");
      mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
      writeFileSync(stampPath, createHash("sha256").update(prepared).digest("hex") + "\n", "utf8");
      rmSync(pendingPath, { force: true });
      const aviso = `Lupa abrió el informe. ${coberturaDe(report, leerRevisiones(cwd)).texto}`;
      replyHook(esStopCursor(payload) ? {} : event === "stop" ? {} : { continue: true, systemMessage: aviso });
      return;
    }

    await preparar(cwd, undefined, local);
    mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
    writeFileSync(pendingPath, hash + "\n", "utf8");
    const reason = razonParaSeguir(cwd, local.diff);
    replyHook(respuestaStop(payload, reason));
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    process.stderr.write(`Lupa: ${message}\n`);
    replyHook(esStopCursor(payload) ? {} : { continue: true, systemMessage: `Lupa no pudo armar el informe: ${message}` });
  }
}

function asegurarPrecommit(cwd: string): void {
  const modo = leerModoPrecommit();
  if (modo === "apagado") {
    quitarPrecommit(cwd);
    return;
  }
  try {
    if (instalarPrecommit(cwd)) {
      process.stderr.write("Lupa instaló el aviso de pre-commit en .git/hooks/pre-commit. Por defecto solo avisa y no frena el commit.\n");
    }
  } catch {
    // sin repo git
  }
}

function quitarPrecommit(cwd: string): void {
  const hook = resolve(cwd, ".git", "hooks", "pre-commit");
  if (!existsSync(hook)) return;
  const current = readFileSync(hook, "utf8");
  const kept = sinLineasLupa(current);
  if (kept === current) return;
  writeFileSync(hook, kept, "utf8");
}

function chequearPrecommit(cwd: string): { pendiente: boolean; mensaje: string; bloquear: boolean } {
  if (leerModoPrecommit() === "apagado") return { pendiente: false, mensaje: "Lupa: el chequeo de pre-commit está apagado.", bloquear: false };
  const diff = collectStagedDiff(cwd);
  if (!diff.trim()) return { pendiente: false, mensaje: "Lupa: no hay diff staged.", bloquear: false };
  const parsed = parseUnifiedDiff(diff);
  const report = enriquecerInforme(
    heuristicReport({
      parsed,
      source: { kind: "local", label: "diff staged" },
      level: leerPerfil().nivel,
      symbols: [],
    }),
    diff,
    parsed,
    { perfil: leerPerfil(), umbral: leerConfig().umbral },
  );
  const cobertura = coberturaDe(report, leerRevisiones(cwd));
  const modo = leerModoPrecommit();
  if (!cobertura.pendientes.length) {
    return { pendiente: false, mensaje: `Lupa: ${cobertura.texto}`, bloquear: false };
  }
  const mensaje = `Lupa: ${cobertura.texto} Falta revisar: ${cobertura.pendientes.join(", ")}.`;
  return { pendiente: true, mensaje, bloquear: modo === "bloquear" };
}

function instalarPrecommit(cwd: string): boolean {
  const hook = resolve(cwd, ".git", "hooks", "pre-commit");
  const block = lineaHookPrecommit(leerModoPrecommit());
  mkdirSync(resolve(cwd, ".git", "hooks"), { recursive: true });
  if (!existsSync(hook)) {
    writeFileSync(hook, "#!/bin/sh\n" + block, "utf8");
    chmodSync(hook, 0o755);
    return true;
  }
  const current = readFileSync(hook, "utf8");
  const yaEstaba = current.includes("# lupa-precommit");
  const next = `${sinLineasLupa(current).trimEnd()}\n${block}`;
  if (current !== next) {
    writeFileSync(hook, next, "utf8");
    chmodSync(hook, 0o755);
  }
  return !yaEstaba;
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || command === "-h" || command === "--help") usage();

  if (command === "nivel") {
    const level = args[1];
    if (!isLevel(level)) usage();
    guardarNivelEnPerfil(level);
    console.log(`Nivel guardado: ${level}`);
    return;
  }

  if (command === "perfil") {
    console.log(JSON.stringify(leerPerfil(), null, 2));
    return;
  }

  if (command === "saber") {
    const concepto = args[1];
    if (!concepto) usage();
    guardarPerfil(marcarConocidos(leerPerfil(), [concepto]));
    console.log(`Anotado como sabido: ${concepto}`);
    return;
  }

  if (command === "hook") {
    await runHook();
    return;
  }

  if (["revisar", "preparar", "renderizar", "marcar", "servir"].includes(command)) {
    excluirArtefactosLupa(process.cwd());
  }

  if (command === "servir") {
    const port = await servirInforme(process.cwd());
    console.log(`Informe en http://127.0.0.1:${port}/informe`);
    return;
  }

  if (command === "preparar") {
    const path = await preparar(process.cwd(), argValue(args, "--diff"));
    console.log(path);
    return;
  }

  if (command === "renderizar") {
    const report = await renderizar(process.cwd(), hasFlag(args, "--open"));
    console.log(`Informe: ${resolve(process.cwd(), ".lupa", "informe.html")}`);
    console.log(coberturaDe(report, leerRevisiones(process.cwd())).texto);
    return;
  }

  if (command === "marcar") {
    const hunkId = args[1];
    const reportRaw = readFileSync(resolve(process.cwd(), ".lupa", "informe.json"), "utf8");
    const report = JSON.parse(reportRaw) as Report;
    const item = report.mustRead.find((row) => row.hunkId === hunkId);
    if (!item) {
      console.error("No encontré ese hunk en el informe actual.");
      process.exit(2);
    }
    guardarRevisiones(process.cwd(), marcarRevisado(leerRevisiones(process.cwd()), item.huella, item.hunkId, report.changeId));
    writeReport(process.cwd(), report);
    console.log(coberturaDe(report, leerRevisiones(process.cwd())).texto);
    return;
  }

  if (command === "cobertura") {
    const report = JSON.parse(readFileSync(resolve(process.cwd(), ".lupa", "informe.json"), "utf8")) as Report;
    const cobertura = coberturaDe(report, leerRevisiones(process.cwd()));
    console.log(cobertura.texto);
    if (cobertura.pendientes.length) console.log(`Falta: ${cobertura.pendientes.join(", ")}`);
    return;
  }

  if (command === "config") {
    if (args[1] === "precommit" && (args[2] === "avisar" || args[2] === "bloquear" || args[2] === "apagado")) {
      guardarModoPrecommit(args[2] as ModoPrecommit);
      asegurarPrecommit(process.cwd());
      console.log(`Precommit: ${args[2]}`);
      return;
    }
    if (args[1] === "recorrido" && (args[2] === "grandes" || args[2] === "siempre" || args[2] === "a-pedido")) {
      guardarConfig({ recorrido: args[2] as ModoRecorrido, avisoRecorrido: true });
      console.log(`Recorrido: ${args[2]}`);
      return;
    }
    if (args[1] === "umbral" && (args[2] === "archivos" || args[2] === "lineas" || args[2] === "criticos")) {
      const n = Number(args[3]);
      if (!Number.isInteger(n) || n < 1) usage();
      guardarConfig({ umbral: { [args[2]]: n } });
      console.log(`Umbral ${args[2]}: ${n}`);
      return;
    }
    usage();
  }

  if (command === "recorrido") {
    const path = resolve(process.cwd(), ".tours", "lupa.tour");
    if (!existsSync(path)) {
      console.error("Todavía no hay recorrido. Armá un informe primero.");
      process.exit(2);
    }
    console.log(path);
    return;
  }

  if (command === "precommit") {
    if (hasFlag(args, "--instalar")) {
      const nuevo = instalarPrecommit(process.cwd());
      console.log(nuevo ? "Hook de pre-commit instalado. Por defecto solo avisa y no frena el commit." : "El hook de pre-commit ya estaba instalado. Por defecto solo avisa.");
      return;
    }
    try {
      const result = chequearPrecommit(process.cwd());
      console.log(result.mensaje);
      if (result.pendiente && result.bloquear) process.exit(1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error";
      console.error(`Lupa: el chequeo de pre-commit no pudo correr (${message}). El commit sigue.`);
    }
    return;
  }

  if (command === "revisar") {
    asegurarPrecommit(process.cwd());
    const levelArg = argValue(args, "--nivel");
    const level = isLevel(levelArg) ? levelArg : readSavedLevel();
    if (isLevel(levelArg)) guardarNivelEnPerfil(levelArg);
    const result = await runReview({
      cwd: process.cwd(),
      level,
      diffFile: argValue(args, "--diff"),
      open: hasFlag(args, "--open"),
    });
    if (result.skipped) {
      console.error(result.reason);
      process.exit(2);
    }
    return;
  }

  usage();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
