import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { scoreHunk } from "../lib/heuristics";
import { necesitaAgente, PUNTAJE_CRITICO } from "../lib/pedir";
import { perfilVacio } from "../lib/perfil";
import { detectarTrampas } from "../lib/trampas";

const cli = join(process.cwd(), "node_modules", ".bin", "tsx");
const lupa = join(process.cwd(), "cli", "lupa.ts");
const firma = ["-c", "user.email=noreply@example.com", "-c", "user.name=Review"];

function hunkDiff(file: string, deleted: string[], added: string[]): string {
  const oldCount = Math.max(deleted.length, 1);
  const newCount = Math.max(added.length, 1);
  return [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -1,${oldCount} +1,${newCount} @@`,
    ...deleted.map((line) => `-${line}`),
    ...added.map((line) => `+${line}`),
    "",
  ].join("\n");
}

function informeDe(diff: string) {
  const parsed = parseUnifiedDiff(diff);
  return {
    parsed,
    report: enriquecerInforme(
      heuristicReport({
        parsed,
        source: { kind: "local", label: "pipeline" },
        level: "semi",
        symbols: [],
      }),
      diff,
      parsed,
      { perfil: perfilVacio("semi") },
    ),
  };
}

function assertCritico(diff: string, file: string) {
  const { parsed, report } = informeDe(diff);
  const hunk = parsed.hunks.find((item) => item.file === file);
  assert.ok(hunk, `faltó el hunk de ${file}`);
  const score = scoreHunk(hunk);
  assert.ok(score.score >= PUNTAJE_CRITICO, `${file} score=${score.score} reasons=${score.reasons.join("; ")}`);
  assert.ok(report.mustRead.some((item) => item.file === file), `${file} no quedó en mustRead`);
  assert.equal(necesitaAgente(diff).pedir, true);
  assert.ok(detectarTrampas(parsed).some((item) => item.file === file), `${file} no disparó trampa silenciosa`);
}

function assertInocuo(diff: string, file: string) {
  const { parsed, report } = informeDe(diff);
  assert.equal(report.mustRead.some((item) => item.file === file), false, `${file} no debería ser crítico`);
  const hunk = parsed.hunks.find((item) => item.file === file);
  assert.ok(hunk);
  assert.ok(scoreHunk(hunk).score < 4, `${file} score=${scoreHunk(hunk).score}`);
}

const sparkOverwrite = (folder: string) =>
  hunkDiff(
    `${folder}/ventas_gold.py`,
    ['    gold.write.format("delta").mode("append").saveAsTable("gold.ventas_diarias")'],
    ['    gold.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable("gold.ventas_diarias")'],
  );

test("overwrite de Delta bajo pipelines/ es crítico, sin depender del nombre de carpeta", () => {
  const diff = sparkOverwrite("pipelines");
  assertCritico(diff, "pipelines/ventas_gold.py");
  const { report } = informeDe(diff);
  assert.equal(report.skim.some((item) => item.file === "pipelines/ventas_gold.py"), false);
  assert.equal(report.mustRead.some((item) => item.why.includes("Cambio chico, sin señales de riesgo.")), false);
});

test("overwrite de Delta bajo jobs/ es crítico por la escritura, no solo por el nombre jobs", () => {
  const diff = sparkOverwrite("jobs");
  assertCritico(diff, "jobs/ventas_gold.py");
  const score = scoreHunk(parseUnifiedDiff(diff).hunks[0]);
  assert.ok(score.reasons.some((reason) => /overwrite|esquema|sobrescrib/i.test(reason)));
});

test("mode('overwrite') y saveAsTable con overwrite quedan críticos", () => {
  assertCritico(
    hunkDiff("etl/carga.py", ["df.write.mode('append').saveAsTable('t')"], ["df.write.mode('overwrite').saveAsTable('t')"]),
    "etl/carga.py",
  );
});

test("insertInto con overwrite=True es crítico", () => {
  assertCritico(
    hunkDiff("etl/carga.py", ["df.write.insertInto('gold.ventas', overwrite=False)"], ["df.write.insertInto('gold.ventas', overwrite=True)"]),
    "etl/carga.py",
  );
});

test("replaceWhere de Delta es crítico", () => {
  assertCritico(
    hunkDiff(
      "pipelines/diario.py",
      ['df.write.format("delta").mode("append").save("/mnt/gold")'],
      ['df.write.format("delta").mode("overwrite").option("replaceWhere", "fecha = \'2024-01-01\'").save("/mnt/gold")'],
    ),
    "pipelines/diario.py",
  );
});

test("INSERT OVERWRITE y CREATE OR REPLACE TABLE son críticos", () => {
  assertCritico(hunkDiff("sql/load.sql", ["SELECT 1"], ["INSERT OVERWRITE TABLE gold.ventas SELECT * FROM silver.ventas"]), "sql/load.sql");
  assertCritico(hunkDiff("sql/rebuild.sql", ["SELECT 1"], ["CREATE OR REPLACE TABLE gold.ventas AS SELECT * FROM silver.ventas"]), "sql/rebuild.sql");
});

test("DROP, TRUNCATE, DELETE FROM y VACUUM son críticos", () => {
  assertCritico(hunkDiff("sql/cleanup.sql", ["-- limpieza"], ["DROP TABLE IF EXISTS staging.ventas_tmp"]), "sql/cleanup.sql");
  assertCritico(hunkDiff("sql/cleanup.sql", ["-- limpieza"], ["TRUNCATE TABLE gold.ventas"]), "sql/cleanup.sql");
  assertCritico(hunkDiff("sql/cleanup.sql", ["-- limpieza"], ["DELETE FROM gold.ventas WHERE fecha < '2020-01-01'"]), "sql/cleanup.sql");
  assertCritico(hunkDiff("sql/cleanup.sql", ["-- limpieza"], ["VACUUM gold.ventas"]), "sql/cleanup.sql");
});

test("dbutils.fs.rm es crítico", () => {
  assertCritico(hunkDiff("jobs/limpieza.py", ["print('ok')"], ['dbutils.fs.rm("/mnt/tmp/ventas", True)']), "jobs/limpieza.py");
});

test("cambios de materialización dbt son críticos", () => {
  assertCritico(
    hunkDiff(
      "models/ventas.sql",
      ["{{ config(materialized='incremental', incremental_strategy='append') }}"],
      ["{{ config(materialized='incremental', incremental_strategy='insert_overwrite') }}"],
    ),
    "models/ventas.sql",
  );
  assertCritico(
    hunkDiff("models/ventas.sql", ["{{ config(materialized='view') }}"], ["{{ config(materialized='table') }}"]),
    "models/ventas.sql",
  );
  assertCritico(
    hunkDiff(
      "models/ventas.sql",
      ["{{ config(materialized='incremental', unique_key='id') }}"],
      ["{{ config(materialized='incremental', unique_key='id_fecha') }}"],
    ),
    "models/ventas.sql",
  );
  assertCritico(
    hunkDiff(
      "models/ventas.sql",
      ["{{ config(materialized='incremental', on_schema_change='fail') }}"],
      ["{{ config(materialized='incremental', on_schema_change='sync_all_columns') }}"],
    ),
    "models/ventas.sql",
  );
  assertCritico(
    hunkDiff("dbt_project.yml", ["full_refresh: false"], ["full_refresh: true"]),
    "dbt_project.yml",
  );
});

test("sacar tests dbt unique, not_null o relationships es crítico", () => {
  const diff = hunkDiff(
    "models/schema.yml",
    ["      - unique", "      - not_null", "      - relationships:"],
    ["      - accepted_values:"],
  );
  assertCritico(diff, "models/schema.yml");
});

test("cambios de schedule, catchup, start_date y retries de Airflow son críticos", () => {
  assertCritico(hunkDiff("dags/ventas_dag.py", ["    catchup=False,"], ["    catchup=True,"]), "dags/ventas_dag.py");
  assertCritico(hunkDiff("dags/ventas_dag.py", ['    schedule_interval="@daily",'], ['    schedule_interval="@hourly",']), "dags/ventas_dag.py");
  assertCritico(hunkDiff("dags/ventas_dag.py", ['    schedule="@daily",'], ['    schedule="0 * * * *",']), "dags/ventas_dag.py");
  assertCritico(
    hunkDiff("dags/ventas_dag.py", ["    start_date=datetime(2024, 1, 1),"], ["    start_date=datetime(2020, 1, 1),"]),
    "dags/ventas_dag.py",
  );
  assertCritico(hunkDiff("dags/ventas_dag.py", ["    retries=1,"], ["    retries=5,"]), "dags/ventas_dag.py");
});

test("la palabra overwrite en un comentario o en docs no es crítica", () => {
  assertInocuo(
    hunkDiff("pipelines/ventas_gold.py", ["    total = 1"], ["    # no uses mode(\"overwrite\") en este job", "    total = 1"]),
    "pipelines/ventas_gold.py",
  );
  const docs = hunkDiff("docs/guia.md", ["# Guía"], ["Usá mode(\"overwrite\") solo cuando quieras reemplazar la tabla."]);
  const { report } = informeDe(docs);
  assert.equal(report.mustRead.length, 0);
});

test("un renombre local sigue sin ser crítico", () => {
  const diff = readFileSync(join(process.cwd(), "eval", "triaje", "rename-variable.diff"), "utf8");
  assertInocuo(diff, "src/formato.py");
});

test("el sample de cobro y un diff solo de docs conservan el triaje anterior", () => {
  const pago = readFileSync(join(process.cwd(), "samples", "pago.diff"), "utf8");
  const pagoInforme = informeDe(pago).report;
  assert.ok(pagoInforme.mustRead.some((item) => item.file === "src/auth.ts"));
  assert.ok(pagoInforme.mustRead.some((item) => item.file === "src/checkout.ts"));
  const docs = readFileSync(join(process.cwd(), "eval", "triaje", "docs-only.diff"), "utf8");
  assert.equal(informeDe(docs).report.mustRead.length, 0);
});

test("en bloquear, un overwrite bajo pipelines/ frena el commit hasta revisarlo", () => {
  const dir = mkdtempSync(join(tmpdir(), "lupa-pipe-"));
  const home = mkdtempSync(join(tmpdir(), "lupa-home-"));
  execFileSync("git", ["init", "-q"], { cwd: dir });
  mkdirSync(join(dir, "pipelines"), { recursive: true });
  writeFileSync(join(dir, "pipelines", "ventas_gold.py"), 'gold.write.format("delta").mode("append").saveAsTable("gold.ventas_diarias")\n');
  execFileSync("git", ["add", "pipelines/ventas_gold.py"], { cwd: dir });
  execFileSync("git", [...firma, "commit", "-q", "-m", "init"], { cwd: dir });
  writeFileSync(
    join(dir, "pipelines", "ventas_gold.py"),
    'gold.write.format("delta").mode("overwrite").option("overwriteSchema", "true").saveAsTable("gold.ventas_diarias")\n',
  );
  execFileSync("git", ["add", "pipelines/ventas_gold.py"], { cwd: dir });
  const env = { ...process.env, HOME: home, LUPA_NO_OPEN: "1", LUPA_PRECOMMIT: "bloquear" };
  const out = spawnSync(cli, [lupa, "precommit"], { cwd: dir, env, encoding: "utf8" });
  assert.equal(out.status, 1, out.stdout + out.stderr);
  assert.match(out.stdout, /Falta revisar/);
});
