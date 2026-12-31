import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fueraDeLoPedido } from "../lib/alcance";
import { leerConfig, guardarConfig } from "../lib/config-store";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { armarRecorrido } from "../lib/recorrido";
import { medirCambio, recorridoAutomatico } from "../lib/tamano";
import { detectarTrampas } from "../lib/trampas";
import { perfilVacio } from "../lib/perfil";

const pago = readFileSync(join(process.cwd(), "samples", "pago.diff"), "utf8");

function informe(pedido = "") {
  const parsed = parseUnifiedDiff(pago);
  return {
    parsed,
    report: enriquecerInforme(
      heuristicReport({
        parsed,
        source: { kind: "muestra", label: "pago" },
        level: "semi",
        symbols: [],
      }),
      pago,
      parsed,
      { pedido, perfil: perfilVacio("semi") },
    ),
  };
}

test("marca archivos fuera del pedido y los ata al hunk", () => {
  const { parsed } = informe();
  const fuera = fueraDeLoPedido(parsed, "Sumá el checkout con Stripe y el auth.");
  const files = fuera.map((item) => item.file);
  assert.ok(files.includes("src/styles.css"));
  assert.ok(files.includes("README.md"));
  assert.ok(files.includes("package.json"));
  assert.ok(fuera.every((item) => item.hunkId.includes("#")));
  assert.equal(files.includes("src/checkout.ts"), false);
  assert.equal(files.includes("src/auth.ts"), false);
});

test("las trampas silenciosas entran como líneas críticas", () => {
  const { parsed, report } = informe();
  const trampas = detectarTrampas(parsed);
  assert.ok(trampas.some((item) => item.file === "src/checkout.ts" && item.why.includes("lint")));
  assert.ok(trampas.some((item) => item.file === "src/checkout.test.ts" && item.why.includes("saltea")));
  assert.ok(trampas.some((item) => item.file === "package.json"));
  for (const trampa of trampas) {
    assert.ok(report.mustRead.some((item) => item.hunkId === trampa.hunkId));
  }
});

test("un cambio grande explica el motivo y el modo grandes abre el recorrido", () => {
  const { parsed, report } = informe();
  const tamano = medirCambio(parsed, report, { archivos: 4, lineas: 150, criticos: 3 });
  assert.equal(tamano.grande, true);
  assert.match(tamano.texto, /Cambio grande/);
  assert.ok(tamano.motivos.length >= 1);
  assert.equal(recorridoAutomatico("grandes", tamano.grande), true);
  assert.equal(recorridoAutomatico("a-pedido", true), false);
  assert.equal(recorridoAutomatico("siempre", false), true);
  const chico = medirCambio(parsed, { ...report, mustRead: report.mustRead.slice(0, 1) }, { archivos: 40, lineas: 900, criticos: 30 });
  assert.equal(chico.grande, false);
  assert.match(chico.texto, /Cambio chico/);
  assert.equal(recorridoAutomatico("grandes", chico.grande), false);
});

test("los umbrales de líneas y críticos marcan un cambio grande, y el lockfile no suma", () => {
  const lock = `diff --git a/package-lock.json b/package-lock.json
--- a/package-lock.json
+++ b/package-lock.json
@@ -1,1 +1,200 @@
-{"lockfileVersion": 1}
${Array.from({ length: 199 }, (_, i) => `+{"n": ${i}}`).join("\n")}
`;
  const parsedLock = parseUnifiedDiff(lock);
  const lockSize = medirCambio(parsedLock, { mustRead: [] } as never, { archivos: 4, lineas: 150, criticos: 3 });
  assert.equal(lockSize.lineas, 0);
  assert.equal(lockSize.grande, false);

  const muchas = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,1 +1,160 @@
-old
${Array.from({ length: 159 }, (_, i) => `+line ${i}`).join("\n")}
`;
  const parsedLineas = parseUnifiedDiff(muchas);
  const porLineas = medirCambio(parsedLineas, { mustRead: [] } as never, { archivos: 4, lineas: 150, criticos: 3 });
  assert.equal(porLineas.grande, true);
  assert.match(porLineas.texto, /líneas/);

  const { parsed, report } = informe();
  const porCriticos = medirCambio(parsed, report, { archivos: 40, lineas: 900, criticos: 3 });
  assert.equal(porCriticos.grande, true);
  assert.match(porCriticos.texto, /críticos/);
});

test("el recorrido ordena entrada, validación y efectos", () => {
  const { parsed, report } = informe();
  const steps = armarRecorrido(parsed, report, perfilVacio("junior"));
  assert.ok(steps.length >= 2);
  const fases = steps.map((step) => step.fase);
  assert.ok(fases.indexOf("validacion") === -1 || fases.indexOf("efectos") === -1 || fases.indexOf("validacion") < fases.indexOf("efectos"));
  assert.equal(steps.find((step) => step.file === "src/auth.ts")?.fase, "validacion");
  assert.equal(steps.find((step) => step.file === "src/checkout.ts")?.fase, "efectos");
  const otra = enriquecerInforme(report, pago, parsed, { pedido: "", perfil: perfilVacio("semi") });
  const checkout = otra.mustRead.find((item) => item.file === "src/checkout.ts");
  assert.equal((checkout?.why.match(/silencio de lint/g) || []).length, 1);
  const tour = JSON.parse(
    JSON.stringify({
      title: "Lupa",
      steps: steps.map((step) => ({ file: step.file, line: step.line, description: step.description })),
    }),
  );
  assert.ok(tour.steps[0].file);
  assert.ok(tour.steps[0].line >= 1);
});

test("el recorrido por defecto es grandes y el precommit avisa", () => {
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  const prev = process.env.HOME;
  process.env.HOME = home;
  try {
    const config = leerConfig();
    assert.equal(config.recorrido, "grandes");
    assert.equal(config.precommit, "avisar");
    assert.equal(config.umbral.archivos, 4);
    guardarConfig({ recorrido: "siempre", umbral: { lineas: 80 } });
    const next = leerConfig();
    assert.equal(next.recorrido, "siempre");
    assert.equal(next.umbral.lineas, 80);
    assert.equal(next.umbral.archivos, 4);
  } finally {
    process.env.HOME = prev;
  }
});

test("el hook de Cursor pide el informe con followup_message y el precommit se instala solo", () => {
  const dir = mkdtempSync(join(tmpdir(), "lupa-cursor-"));
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "app.ts"), "export const n = 1;\n");
  execFileSync("git", ["add", "app.ts"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=noreply@cursor.com", "-c", "user.name=Cursor", "commit", "-q", "-m", "init"], { cwd: dir });
  const env = { ...process.env, HOME: home, LUPA_NO_OPEN: "1" };
  const cli = join(process.cwd(), "node_modules", ".bin", "tsx");
  const prompt = execFileSync(cli, ["cli/lupa.ts", "hook"], {
    cwd: process.cwd(),
    env,
    input: JSON.stringify({
      hook_event_name: "beforeSubmitPrompt",
      prompt: "Agregá auth con JWT",
      workspace_roots: [dir],
    }),
    encoding: "utf8",
  });
  assert.match(prompt, /"continue":true/);
  // El agente escribe después del prompt: lo que ya estaba sin trackear antes del turno no entra (M6).
  writeFileSync(join(dir, "auth.ts"), "export function requireUser() { return process.env.JWT_SECRET; }\n");
  const stop = execFileSync(cli, ["cli/lupa.ts", "hook"], {
    cwd: process.cwd(),
    env,
    input: JSON.stringify({
      hook_event_name: "stop",
      status: "completed",
      loop_count: 0,
      workspace_roots: [dir],
    }),
    encoding: "utf8",
  });
  assert.match(stop, /followup_message/);
  assert.match(stop, /pedido\.md/);
  assert.equal(stop.includes("\"decision\""), false);
  const hook = readFileSync(join(dir, ".git", "hooks", "pre-commit"), "utf8");
  assert.match(hook, /precommit/);
  mkdirSync(join(dir, ".lupa"), { recursive: true });
  const pedidos = readFileSync(join(dir, ".lupa", "pedidos.jsonl"), "utf8");
  assert.match(pedidos, /Agregá auth con JWT/);
});

test("Claude Stop pide el informe con decision block y UserPromptSubmit guarda el pedido", () => {
  const dir = mkdtempSync(join(tmpdir(), "lupa-claude-"));
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "app.ts"), "export const n = 1;\n");
  execFileSync("git", ["add", "app.ts"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=noreply@cursor.com", "-c", "user.name=Cursor", "commit", "-q", "-m", "init"], { cwd: dir });
  const env = { ...process.env, HOME: home, LUPA_NO_OPEN: "1" };
  const cli = join(process.cwd(), "node_modules", ".bin", "tsx");
  const prompt = execFileSync(cli, ["cli/lupa.ts", "hook"], {
    cwd: process.cwd(),
    env,
    input: JSON.stringify({
      hook_event_name: "UserPromptSubmit",
      prompt: "Agregá auth con JWT",
      cwd: dir,
    }),
    encoding: "utf8",
  });
  assert.equal(prompt.trim(), "{}");
  // El agente escribe después del prompt: lo que ya estaba sin trackear antes del turno no entra (M6).
  writeFileSync(join(dir, "auth.ts"), "export function requireUser() { return process.env.JWT_SECRET; }\n");
  const stop = execFileSync(cli, ["cli/lupa.ts", "hook"], {
    cwd: process.cwd(),
    env,
    input: JSON.stringify({
      hook_event_name: "Stop",
      cwd: dir,
    }),
    encoding: "utf8",
  });
  assert.match(stop, /"decision":"block"/);
  assert.match(stop, /pedido\.md/);
});

test("precommit apagado saca el hook y el modo bloquear queda guardado", () => {
  const dir = mkdtempSync(join(tmpdir(), "lupa-pre-"));
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  const env = { ...process.env, HOME: home };
  const cli = join(process.cwd(), "node_modules", ".bin", "tsx");
  const lupa = join(process.cwd(), "cli", "lupa.ts");
  execFileSync(cli, [lupa, "revisar", "--diff", join(process.cwd(), "samples/pago.diff")], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  assert.match(readFileSync(join(dir, ".git", "hooks", "pre-commit"), "utf8"), /precommit/);
  execFileSync(cli, [lupa, "config", "precommit", "bloquear"], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  execFileSync(cli, [lupa, "config", "recorrido", "a-pedido"], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  execFileSync(cli, [lupa, "config", "umbral", "lineas", "80"], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  const saved = JSON.parse(readFileSync(join(home, ".lupa", "config.json"), "utf8"));
  assert.equal(saved.precommit, "bloquear");
  assert.equal(saved.recorrido, "a-pedido");
  assert.equal(saved.umbral.lineas, 80);
  execFileSync(cli, [lupa, "config", "precommit", "apagado"], {
    cwd: dir,
    env,
    encoding: "utf8",
  });
  const hook = readFileSync(join(dir, ".git", "hooks", "pre-commit"), "utf8");
  assert.equal(hook.includes("lupa-precommit"), false);
});
