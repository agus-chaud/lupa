#!/usr/bin/env node
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeChange, mergeLlm } from "../lib/analyze";
import { coberturaDe, marcarRevisado } from "../lib/cobertura";
import { guardarModoPrecommit, guardarRevisiones, leerModoPrecommit, leerRevisiones } from "../lib/cobertura-store";
import { abrirAutomatico, guardarConfig, leerConfig, type ModoAbrir, type ModoPrecommit, type ModoRecorrido } from "../lib/config-store";
import { guardarPedido, juntarPedidos, leerPedidosGuardados, pedidosDesdeTranscript } from "../lib/pedidos";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { abrirInformeLocal, servirInforme } from "../lib/informe-local";
import { readSavedLevel } from "../lib/level-store";
import { esGitCommit } from "../lib/git-commit";
import { excluirArtefactosLupa } from "../lib/artefactos";
import { collectLocalDiff, collectStagedDiff, collectTurnDiff, fotoNoTrackeados, headActual, leerFotoNoTrackeados } from "../lib/localdiff";
import { necesitaAgente } from "../lib/pedir";
import { guardarRutaPlugin } from "../lib/ruta-plugin";
import { hooksDelRepo, lineaHookPrecommit, sinLineasLupa } from "../lib/runner";
import { itemsPrecommit } from "../lib/precommit";
import { writeReport } from "../lib/open-report";
import { escribirPedido, informeAgentePath, leerInformeAgente, razonParaSeguir } from "../lib/pedido";
import { marcarConocidos } from "../lib/perfil";
import { guardarNivelEnPerfil, guardarPerfil, leerPerfil } from "../lib/perfil-store";
import { extractSymbols } from "../lib/symbols";
import { isLevel, type Level, type MustReadItem, type Report } from "../lib/types";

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
  lupa config abrir nunca|grandes|siempre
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

async function baseReport(cwd: string, level: Level, diff: string, label: string, sesion?: string): Promise<Report> {
  return analyzeChange({
    diff,
    level,
    sourceOverride: { kind: "local", label },
    usarModelo: usarClave(),
    pedido: juntarPedidos(leerPedidosGuardados(cwd, sesion)),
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

async function preparar(cwd: string, diffFile?: string, dado?: { diff: string; label: string }, sesion?: string): Promise<string> {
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
  const pedidoOriginal = juntarPedidos(leerPedidosGuardados(cwd, sesion));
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

async function renderizar(
  cwd: string,
  open: boolean | "auto",
  mode: "agente" | "heuristica" = "agente",
  sesion?: string,
): Promise<Report> {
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
    { pedido: juntarPedidos(leerPedidosGuardados(cwd, sesion)), perfil, umbral: leerConfig().umbral },
  );
  const raw = mode === "agente" ? leerInformeAgente(cwd) : null;
  let report = base;
  if (raw) {
    report = enriquecerInforme(mergeLlm(base, raw, parsed), diff, parsed, {
      pedido: juntarPedidos(leerPedidosGuardados(cwd, sesion)),
      perfil,
      umbral: leerConfig().umbral,
    });
    report = { ...report, mode: "agente", notes: ["Explicación del agente de esta sesión.", ...report.notes] };
  } else if (usarClave()) {
    report = await baseReport(cwd, perfil.nivel, diff, "diff local", sesion);
  } else if (mode === "agente") {
    report = {
      ...base,
      notes: ["El agente no dejó un JSON válido. Te dejo el triaje heurístico.", ...base.notes],
    };
  }
  writeReport(cwd, report);
  // "auto" es lo que usan los hooks: abre según lupa config abrir (por defecto, solo en cambios grandes).
  const abrir = open === "auto" ? process.env.LUPA_NO_OPEN !== "1" && abrirAutomatico(leerConfig().abrir, Boolean(report.tamano?.grande)) : open;
  if (abrir) await abrirInformeLocal(cwd);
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
function esTerminalGrok(payload: Record<string, unknown>): boolean {
  return typeof payload.hookEventName === "string" && payload.hook_event_name === undefined;
}

function stopNoSigue(payload: Record<string, unknown>): boolean {
  return esTerminalGrok(payload);
}

function sesionDe(payload: Record<string, unknown>): string {
  return String(payload.session_id || payload.sessionId || payload.conversation_id || "").slice(0, 200);
}

function esClaudeCode(payload: Record<string, unknown>): boolean {
  return typeof payload.permission_mode === "string" && typeof payload.hook_event_name === "string";
}

function fotoTurnoPath(cwd: string): string {
  return resolve(cwd, ".lupa", "no-trackeados-turno");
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

// Cada cliente tiene su forma documentada de negar un PreToolUse, y se manda solo esa.
// La terminal de Grok Build (campos camelCase) usa decision "deny" y reason. Claude Code y Codex (snake_case)
// usan hookSpecificOutput: en Claude Code, decision y reason arriba de todo están deprecados en PreToolUse
// y "deny" nunca fue un valor válido. Un payload que trae los dos estilos recibe las dos formas.
function negarPreToolUse(payload: Record<string, unknown>, mensaje: string): Record<string, unknown> {
  const camel = typeof payload.hookEventName === "string";
  const snake = typeof payload.hook_event_name === "string";
  const out: Record<string, unknown> = {};
  if (snake || !camel) {
    out.hookSpecificOutput = {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: mensaje,
    };
    out.systemMessage = mensaje;
  }
  if (camel) {
    out.decision = "deny";
    out.reason = mensaje;
  }
  return out;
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
  const sesion = sesionDe(payload);
  asegurarPrecommit(cwd);
  excluirArtefactosLupa(cwd);
  guardarRutaPlugin();

  if (event === "beforesubmitprompt" || event === "userpromptsubmit") {
    guardarPedido(cwd, String(payload.prompt || ""), sesion);
    const head = headActual(cwd);
    mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
    if (head) writeFileSync(headTurnoPath(cwd), head + "\n", "utf8");
    writeFileSync(fotoTurnoPath(cwd), fotoNoTrackeados(cwd) + "\n", "utf8");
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
          replyHook(negarPreToolUse(payload, result.mensaje));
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
    for (const text of pedidosDesdeTranscript(transcript, cwd)) guardarPedido(cwd, text, sesion, false);
    if (payload.status === "aborted" || payload.status === "error") {
      replyHook({});
      return;
    }
    const foto = existsSync(fotoTurnoPath(cwd)) ? leerFotoNoTrackeados(leerTexto(fotoTurnoPath(cwd))) : undefined;
    const local = collectTurnDiff(cwd, leerTexto(headTurnoPath(cwd)), foto);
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
      if (!continued && !yaPedido) await preparar(cwd, undefined, local, sesion);
      const prepared = existsSync(resolve(cwd, ".lupa", "diff-actual.diff"))
        ? readFileSync(resolve(cwd, ".lupa", "diff-actual.diff"), "utf8")
        : local.diff;
      const report = await renderizar(cwd, "auto", sinSeguir && !yaPedido && !continued ? "heuristica" : "agente", sesion);
      mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
      writeFileSync(stampPath, createHash("sha256").update(prepared).digest("hex") + "\n", "utf8");
      rmSync(pendingPath, { force: true });
      const aviso = `Lupa abrió el informe. ${coberturaDe(report, leerRevisiones(cwd)).texto}`;
      replyHook(esStopCursor(payload) ? {} : event === "stop" ? {} : { continue: true, systemMessage: aviso });
      return;
    }

    // Un cambio chico sin nada crítico no le cuesta un turno al agente: se queda con el triaje heurístico.
    const necesita = necesitaAgente(local.diff, leerConfig().umbral);
    if (!necesita.pedir) {
      await preparar(cwd, undefined, local, sesion);
      const report = await renderizar(cwd, "auto", "heuristica", sesion);
      writeFileSync(stampPath, hash + "\n", "utf8");
      const linea = `Lupa: cambio chico sin líneas críticas, no hizo falta pedir el informe. ${coberturaDe(report, leerRevisiones(cwd)).texto}`;
      replyHook(esClaudeCode(payload) ? { systemMessage: linea } : {});
      return;
    }

    await preparar(cwd, undefined, local, sesion);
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
    const result = instalarPrecommit(cwd);
    if (result === "instalado") {
      process.stderr.write("Lupa instaló el aviso de pre-commit en el hook de git del repo. Por defecto solo avisa y no frena el commit.\n");
    } else if (result === "hooksPath") {
      avisarHooksPath(cwd);
    }
  } catch {
    // sin permiso para escribir el hook: Lupa sigue igual
  }
}

// Con core.hooksPath (husky y parecidos) Lupa no escribe el hook: lo dice una sola vez por repo.
function avisarHooksPath(cwd: string): void {
  const hooks = hooksDelRepo(cwd);
  if (!hooks?.hooksPath) return;
  const marca = resolve(cwd, ".lupa", "aviso-hooks-path");
  if (existsSync(marca)) return;
  try {
    mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
    writeFileSync(marca, hooks.hooksPath + "\n", "utf8");
  } catch {
    // sin .lupa escribible
  }
  process.stderr.write(
    `Lupa no instaló el aviso de pre-commit: este repo usa core.hooksPath (${hooks.hooksPath}). Para sumarlo, agregá \`lupa precommit\` a tu hook de pre-commit.\n`,
  );
}

function quitarPrecommit(cwd: string): void {
  const hooks = hooksDelRepo(cwd);
  if (!hooks) return;
  const hook = resolve(hooks.dir, "pre-commit");
  if (!existsSync(hook)) return;
  const current = readFileSync(hook, "utf8");
  const kept = sinLineasLupa(current);
  if (kept === current) return;
  writeFileSync(hook, kept, "utf8");
}

function informeGuardado(cwd: string): Report | null {
  try {
    return JSON.parse(readFileSync(resolve(cwd, ".lupa", "informe.json"), "utf8")) as Report;
  } catch {
    return null;
  }
}

function itemsStaged(cwd: string): MustReadItem[] {
  const perfil = leerPerfil();
  return itemsPrecommit(collectStagedDiff(cwd), informeGuardado(cwd), {
    nivel: perfil.nivel,
    perfil,
    umbral: leerConfig().umbral,
  });
}

function chequearPrecommit(cwd: string): { pendiente: boolean; mensaje: string; bloquear: boolean } {
  if (leerModoPrecommit() === "apagado") return { pendiente: false, mensaje: "Lupa: el chequeo de pre-commit está apagado.", bloquear: false };
  const diff = collectStagedDiff(cwd);
  if (!diff.trim()) return { pendiente: false, mensaje: "Lupa: no hay diff staged.", bloquear: false };
  const items = itemsStaged(cwd);
  const cobertura = coberturaDe({ mustRead: items } as Report, leerRevisiones(cwd));
  const modo = leerModoPrecommit();
  if (!cobertura.pendientes.length) {
    return { pendiente: false, mensaje: `Lupa: ${cobertura.texto}`, bloquear: false };
  }
  const mensaje = `Lupa: ${cobertura.texto} Falta revisar: ${cobertura.pendientes.join(", ")}. Marcalos con lupa marcar <hunk>.`;
  return { pendiente: true, mensaje, bloquear: modo === "bloquear" };
}

function instalarPrecommit(cwd: string): "instalado" | "ya-estaba" | "sin-repo" | "hooksPath" {
  const hooks = hooksDelRepo(cwd);
  if (!hooks) return "sin-repo";
  if (hooks.hooksPath) return "hooksPath";
  const hook = resolve(hooks.dir, "pre-commit");
  const block = lineaHookPrecommit(leerModoPrecommit());
  mkdirSync(hooks.dir, { recursive: true });
  if (!existsSync(hook)) {
    writeFileSync(hook, "#!/bin/sh\n" + block, "utf8");
    chmodSync(hook, 0o755);
    return "instalado";
  }
  const current = readFileSync(hook, "utf8");
  const yaEstaba = current.includes("# lupa-precommit");
  const next = `${sinLineasLupa(current).trimEnd()}\n${block}`;
  if (current !== next) {
    writeFileSync(hook, next, "utf8");
    chmodSync(hook, 0o755);
  }
  return yaEstaba ? "ya-estaba" : "instalado";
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
    if (!hunkId) usage();
    const report = informeGuardado(process.cwd());
    // Primero en el informe; si no está, en lo que pide el pre-commit sobre lo staged, para que nunca quede trabado.
    const item =
      report?.mustRead.find((row) => row.hunkId === hunkId) ||
      itemsStaged(process.cwd()).find((row) => row.hunkId === hunkId);
    if (!item) {
      console.error("No encontré ese hunk ni en el informe actual ni en lo staged.");
      process.exit(2);
    }
    guardarRevisiones(process.cwd(), marcarRevisado(leerRevisiones(process.cwd()), item.huella, item.hunkId, report?.changeId || ""));
    if (report) {
      writeReport(process.cwd(), report);
      console.log(coberturaDe(report, leerRevisiones(process.cwd())).texto);
    } else {
      console.log(`Marcado: ${item.hunkId}`);
    }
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
    if (args[1] === "abrir" && (args[2] === "nunca" || args[2] === "grandes" || args[2] === "siempre")) {
      guardarConfig({ abrir: args[2] as ModoAbrir });
      console.log(`Abrir el informe: ${args[2]}`);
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
      const result = instalarPrecommit(process.cwd());
      if (result === "sin-repo") {
        console.error("Esta carpeta no está dentro de un repo git. No instalé nada.");
        process.exit(2);
      }
      if (result === "hooksPath") {
        const hooks = hooksDelRepo(process.cwd());
        console.error(`Este repo usa core.hooksPath (${hooks?.hooksPath}), así que git no lee .git/hooks. No instalé nada: agregá \`lupa precommit\` a tu hook de pre-commit.`);
        process.exit(2);
      }
      console.log(result === "instalado" ? "Hook de pre-commit instalado. Por defecto solo avisa y no frena el commit." : "El hook de pre-commit ya estaba instalado. Por defecto solo avisa.");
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
