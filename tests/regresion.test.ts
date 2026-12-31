import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { esArtefactoLupa, sinArtefactosLupa } from "../lib/artefactos";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { esGitCommit } from "../lib/git-commit";
import { collectLocalDiff } from "../lib/localdiff";
import { pedidosDesdeTranscript } from "../lib/pedidos";
import { detectarTrampas } from "../lib/trampas";
import { perfilVacio } from "../lib/perfil";

const cli = join(process.cwd(), "node_modules", ".bin", "tsx");
const lupa = join(process.cwd(), "cli", "lupa.ts");

function repoTemp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  writeFileSync(join(dir, "app.ts"), "export const n = 1;\n");
  execFileSync("git", ["add", "app.ts"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=noreply@example.com", "-c", "user.name=Review", "commit", "-q", "-m", "init"], { cwd: dir });
  return dir;
}

function hook(dir: string, home: string, payload: unknown): string {
  return execFileSync(cli, [lupa, "hook"], {
    cwd: process.cwd(),
    env: { ...process.env, HOME: home, LUPA_NO_OPEN: "1" },
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
}

test("el precommit de la CLI corre, no se duplica y en avisar no frena el commit", () => {
  const dir = repoTemp("lupa-pre-");
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  const env = { ...process.env, HOME: home, LUPA_NO_OPEN: "1" };
  execFileSync(cli, [lupa, "revisar", "--diff", join(process.cwd(), "samples/pago.diff")], { cwd: dir, env, encoding: "utf8" });
  execFileSync(cli, [lupa, "revisar", "--diff", join(process.cwd(), "samples/pago.diff")], { cwd: dir, env, encoding: "utf8" });
  const hookText = readFileSync(join(dir, ".git", "hooks", "pre-commit"), "utf8");
  assert.equal(hookText.split("# lupa-precommit").length - 1, 1);
  assert.match(hookText, /tsx/);
  writeFileSync(join(dir, "auth.ts"), "export function requireUser() { return process.env.JWT_SECRET; }\n");
  execFileSync("git", ["add", "auth.ts"], { cwd: dir });
  const out = execFileSync(join(dir, ".git", "hooks", "pre-commit"), { cwd: dir, env, encoding: "utf8" });
  assert.match(out, /Lupa:/);
});

test("Grok Build con run_terminal_command y toolInput ve el git commit", () => {
  const dir = repoTemp("lupa-grok-");
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  writeFileSync(join(dir, "auth.ts"), "export function requireUser() { return process.env.JWT_SECRET; }\n");
  execFileSync("git", ["add", "auth.ts"], { cwd: dir });
  const env = { ...process.env, HOME: home };
  execFileSync(cli, [lupa, "config", "precommit", "bloquear"], { cwd: dir, env, encoding: "utf8" });
  const reply = hook(dir, home, {
    hookEventName: "pre_tool_use",
    hook_event_name: "PreToolUse",
    toolName: "run_terminal_command",
    toolInput: { command: "git commit -m x" },
    cwd: dir,
    workspaceRoot: dir,
  });
  assert.match(reply, /"permissionDecision":"deny"/);
  assert.match(reply, /"decision":"deny"/);
});

test("Claude y Codex niegan el commit en modo bloquear", () => {
  const dir = repoTemp("lupa-deny-");
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  writeFileSync(join(dir, "auth.ts"), "export function requireUser() { return process.env.JWT_SECRET; }\n");
  execFileSync("git", ["add", "auth.ts"], { cwd: dir });
  const env = { ...process.env, HOME: home };
  execFileSync(cli, [lupa, "config", "precommit", "bloquear"], { cwd: dir, env, encoding: "utf8" });
  const reply = hook(dir, home, {
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_input: { command: "git -c user.name=x commit -m x" },
    cwd: dir,
  });
  assert.match(reply, /"permissionDecision":"deny"/);
});

test("el diff local ignora .tours y .lupa", () => {
  const dir = repoTemp("lupa-art-");
  writeFileSync(join(dir, "auth.ts"), "export const token = process.env.JWT_SECRET;\n");
  mkdirSync(join(dir, ".tours"), { recursive: true });
  mkdirSync(join(dir, ".lupa"), { recursive: true });
  writeFileSync(join(dir, ".tours", "lupa.tour"), "{}\n");
  writeFileSync(join(dir, ".lupa", "pedido.md"), "interno\n");
  const local = collectLocalDiff(dir);
  assert.match(local.diff, /auth\.ts/);
  assert.equal(local.diff.includes(".tours/lupa.tour"), false);
  assert.equal(local.diff.includes(".lupa/pedido.md"), false);
  assert.equal(esArtefactoLupa(".tours/lupa.tour"), true);
  assert.equal(sinArtefactosLupa("diff --git a/.tours/lupa.tour b/.tours/lupa.tour\n+{}\n").includes("lupa.tour"), false);
});

test("las trampas no marcan README, samples ni tsbuildinfo", () => {
  const diff = `diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -1,1 +1,2 @@
 # App
+Menciona eslint-disable y test.skip en la prosa.
diff --git a/samples/pago.diff b/samples/pago.diff
--- a/samples/pago.diff
+++ b/samples/pago.diff
@@ -1,1 +1,2 @@
 demo
+// eslint-disable-next-line
diff --git a/tsconfig.tsbuildinfo b/tsconfig.tsbuildinfo
--- a/tsconfig.tsbuildinfo
+++ b/tsconfig.tsbuildinfo
@@ -1,1 +1,2 @@
 {}
+{"x":1}
diff --git a/src/checkout.ts b/src/checkout.ts
--- a/src/checkout.ts
+++ b/src/checkout.ts
@@ -1,1 +1,2 @@
 export const n = 1;
+// eslint-disable-next-line
`;
  const trampas = detectarTrampas(parseUnifiedDiff(diff));
  assert.equal(trampas.some((item) => item.file === "README.md"), false);
  assert.equal(trampas.some((item) => item.file === "samples/pago.diff"), false);
  assert.equal(trampas.some((item) => item.file === "tsconfig.tsbuildinfo"), false);
  assert.equal(trampas.some((item) => item.file === "src/checkout.ts"), true);
});

test("un diff grande no manda a leer mucho más del 10%", () => {
  const files = Array.from({ length: 8 }, (_, i) => {
    const body = Array.from({ length: 80 }, (_, n) => `+export const v${i}_${n} = ${n};`).join("\n");
    return `diff --git a/src/f${i}.ts b/src/f${i}.ts
--- a/src/f${i}.ts
+++ b/src/f${i}.ts
@@ -1,1 +1,81 @@
 export const base = 1;
${body}
`;
  }).join("\n");
  const risky = `diff --git a/src/auth.ts b/src/auth.ts
--- a/src/auth.ts
+++ b/src/auth.ts
@@ -1,1 +1,3 @@
 export const ok = true;
+export function requireUser() { return process.env.JWT_SECRET; }
+// eslint-disable-next-line
`;
  const diff = `${files}\n${risky}`;
  const parsed = parseUnifiedDiff(diff);
  const report = enriquecerInforme(
    heuristicReport({ parsed, source: { kind: "local", label: "grande" }, level: "semi", symbols: [] }),
    diff,
    parsed,
    { perfil: perfilVacio("semi") },
  );
  assert.ok(parsed.totalChangedLines >= 400);
  assert.ok(report.readBudget.percent <= 15, `porcentaje ${report.readBudget.percent}`);
  assert.ok(report.mustRead.some((item) => item.file === "src/auth.ts"));
});

test("un stdin ilegible no bloquea el turno", () => {
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  const reply = execFileSync(cli, [lupa, "hook"], {
    cwd: process.cwd(),
    env: { ...process.env, HOME: home, LUPA_NO_OPEN: "1" },
    input: "not-json",
    encoding: "utf8",
  });
  assert.equal(reply.includes("decision"), false);
  assert.match(reply, /"continue":true/);
});

test("detecta git commit aunque haya opciones globales", () => {
  assert.equal(esGitCommit("git commit -m x"), true);
  assert.equal(esGitCommit("git -c user.name=x commit -m x"), true);
  assert.equal(esGitCommit("git status"), false);
  assert.equal(esGitCommit("echo git commit"), false);
});

test("un transcript fuera del cwd, home o tmp no se lee", () => {
  assert.deepEqual(pedidosDesdeTranscript("/etc/passwd", process.cwd()), []);
});

test("un diff inexistente dice que no lo encontró", () => {
  const dir = repoTemp("lupa-miss-");
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  assert.throws(
    () =>
      execFileSync(cli, [lupa, "revisar", "--diff", "no-esta.diff"], {
        cwd: dir,
        env: { ...process.env, HOME: home },
        encoding: "utf8",
      }),
    (error: unknown) => {
      const err = error as { stderr?: string; message?: string };
      return /No encontré el diff/.test(String(err.stderr || err.message || ""));
    },
  );
});
