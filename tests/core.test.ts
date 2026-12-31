import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { parseUnifiedDiff } from "../lib/diff";
import { parseGithubInput } from "../lib/github";
import { pickMustRead, scoreHunk } from "../lib/heuristics";
import { heuristicReport } from "../lib/fallback";
import { sanitizeMermaid } from "../lib/diagram";

const pago = readFileSync(join(process.cwd(), "samples", "pago.diff"), "utf8");

test("parsea el diff de la muestra de cobro", () => {
  const parsed = parseUnifiedDiff(pago);
  assert.equal(parsed.files.length, 5);
  assert.ok(parsed.hunks.length >= 5);
  assert.ok(parsed.totalChangedLines > 20);
});

test("el triaje marca auth y checkout, y deja CSS para ojear", () => {
  const parsed = parseUnifiedDiff(pago);
  const scores = parsed.hunks.map(scoreHunk);
  const { must, skim } = pickMustRead(scores);
  const mustFiles = must.map((item) => item.hunk.file);
  assert.ok(mustFiles.includes("src/auth.ts"));
  assert.ok(mustFiles.includes("src/checkout.ts"));
  assert.ok(skim.some((item) => item.hunk.file === "src/styles.css"));
  assert.ok(skim.some((item) => item.hunk.file === "README.md"));
  assert.ok(skim.some((item) => item.hunk.file === "src/checkout.test.ts"));
});

test("el informe heurístico cambia con el nivel", () => {
  const parsed = parseUnifiedDiff(pago);
  const junior = heuristicReport({
    parsed,
    source: { kind: "muestra", label: "pago" },
    level: "junior",
    symbols: [],
  });
  const senior = heuristicReport({
    parsed,
    source: { kind: "muestra", label: "pago" },
    level: "senior",
    symbols: [],
  });
  assert.notEqual(junior.summary, senior.summary);
  assert.ok(junior.mustRead.length >= 1);
  assert.ok(junior.quiz.length >= 2);
  assert.match(junior.diagram.mermaid, /flowchart|sequenceDiagram/);
});

test("reconoce URLs públicas de GitHub y rechaza otros hosts", () => {
  const pr = parseGithubInput("https://github.com/octocat/Hello-World/pull/1");
  assert.equal(pr?.kind, "pull");
  assert.equal(pr?.pull, 1);
  const short = parseGithubInput("octocat/Hello-World#2");
  assert.equal(short?.pull, 2);
  assert.equal(parseGithubInput("https://evil.example/github.com/a/b"), null);
  assert.equal(parseGithubInput("https://github.com.evil.example/a/b"), null);
});

test("el sanitizador de Mermaid saca clicks y cercas", () => {
  const clean = sanitizeMermaid("```mermaid\nflowchart LR\n  a[\"A\"]\n  click a href\n```");
  assert.equal(clean.includes("click"), false);
  assert.equal(clean.includes("```"), false);
});
