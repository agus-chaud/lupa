#!/usr/bin/env node
// Corre Lupa sobre diffs de eval/triaje y mide precisión/recall de la clase mustRead.
// Falla si un caso riesgoso no marcado xfail queda sin marcar, o si un caso inocuo sale crítico.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "eval", "triaje");
const cases = JSON.parse(readFileSync(join(dir, "cases.json"), "utf8")).cases;
const tsx = join(root, "node_modules", "tsx", "dist", "cli.mjs");
const cli = join(root, "cli", "lupa.ts");

let tp = 0;
let fp = 0;
let fn = 0;
let tn = 0;
let fallas = 0;
const rows = [];

for (const caso of cases) {
  const diffPath = join(dir, caso.diff);
  if (!existsSync(diffPath)) {
    rows.push({ id: caso.id, result: "ERROR (falta el diff)" });
    fallas++;
    if (caso.expected === "mustRead" && !caso.xfail) fn++;
    continue;
  }

  const work = mkdtempSync(join(tmpdir(), "lupa-eval-"));
  spawnSync("git", ["init", "-q"], { cwd: work });
  spawnSync(
    "git",
    ["-c", "user.email=eval@example.com", "-c", "user.name=eval", "commit", "-q", "--allow-empty", "-m", "init"],
    { cwd: work },
  );

  const corrida = spawnSync(process.execPath, [tsx, cli, "revisar", "--diff", diffPath], {
    cwd: work,
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: work,
      LUPA_NO_OPEN: "1",
      TSX_TSCONFIG_PATH: join(root, "tsconfig.test.json"),
    },
  });

  let flagged = false;
  let error = "";
  try {
    const report = JSON.parse(readFileSync(join(work, ".lupa", "informe.json"), "utf8"));
    flagged = (report.mustRead ?? []).length > 0;
  } catch {
    error = (corrida.stderr || corrida.stdout || "sin informe").trim().slice(0, 240);
  }

  const quiereCritico = caso.expected === "mustRead";
  if (error) {
    rows.push({ id: caso.id, expected: caso.expected, result: `ERROR (${error})` });
    fallas++;
    if (quiereCritico && !caso.xfail) fn++;
    continue;
  }

  if (quiereCritico && flagged) tp++;
  else if (quiereCritico && !flagged) fn++;
  else if (!quiereCritico && flagged) fp++;
  else tn++;

  const ok = quiereCritico === flagged;
  const xfail = Boolean(caso.xfail);
  let result = ok ? "ok" : "miss";
  if (xfail && !ok) result = "xfail";
  if (xfail && ok) result = "xpass";
  if (!ok && !xfail) fallas++;

  rows.push({
    id: caso.id,
    expected: caso.expected,
    flagged,
    xfail,
    result,
    why: caso.why || "",
  });
}

for (const row of rows) console.log(JSON.stringify(row));

const precision = tp + fp ? tp / (tp + fp) : 1;
const recall = tp + fn ? tp / (tp + fn) : 1;
const resumen = {
  tp,
  fp,
  fn,
  tn,
  precision: Number(precision.toFixed(2)),
  recall: Number(recall.toFixed(2)),
  fallas,
};
console.log(JSON.stringify(resumen));
console.log(
  `Eval de triaje: precisión ${resumen.precision} recall ${resumen.recall} (tp=${tp} fp=${fp} fn=${fn} tn=${tn})`,
);

process.exit(fallas > 0 ? 1 : 0);
