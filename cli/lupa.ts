#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { analyzeChange } from "../lib/analyze";
import { readSavedLevel, saveLevel } from "../lib/level-store";
import { collectLocalDiff } from "../lib/localdiff";
import { openReport, writeReport } from "../lib/open-report";
import { isLevel, type Level } from "../lib/types";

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
  lupa nivel junior|semi|senior
  lupa hook          # lee el JSON del hook por stdin
`);
  process.exit(1);
}

async function runReview(opts: {
  cwd: string;
  level: Level;
  diffFile?: string;
  open: boolean;
  quiet?: boolean;
}): Promise<{ path: string; skipped: boolean; reason?: string }> {
  let diff = "";
  let label = "diff local";
  if (opts.diffFile) {
    diff = readFileSync(resolve(opts.cwd, opts.diffFile), "utf8");
    label = opts.diffFile;
  } else {
    const local = collectLocalDiff(opts.cwd);
    diff = local.diff;
    label = local.label;
  }
  if (!diff.trim()) {
    return { path: "", skipped: true, reason: "No hay diff para revisar." };
  }

  const report = await analyzeChange({
    diff,
    level: opts.level,
    sourceOverride: { kind: "local", label },
  });
  const path = writeReport(opts.cwd, report);
  if (opts.open) openReport(path);
  if (!opts.quiet) {
    console.log(`Informe: ${path}`);
    console.log(report.summary);
  }
  return { path, skipped: false };
}

async function runHook(): Promise<void> {
  const raw = await readStdin();
  let payload: Record<string, unknown> = {};
  try {
    payload = raw.trim() ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    payload = {};
  }

  const event = String(payload.hook_event_name || "");
  const cwd = String(payload.cwd || process.cwd());
  const reply = (message: string) => {
    process.stdout.write(JSON.stringify({ continue: true, systemMessage: message }));
  };

  if (payload.stop_hook_active === true) {
    reply("Lupa: esta vuelta ya se revisó.");
    return;
  }

  try {
    const local = collectLocalDiff(cwd);
    if (!local.diff.trim()) {
      reply("Lupa: no hubo diff nuevo.");
      return;
    }
    const hash = createHash("sha256").update(local.diff).digest("hex");
    const stampPath = resolve(cwd, ".lupa", "ultimo-hash");
    try {
      const previous = readFileSync(stampPath, "utf8").trim();
      if (previous === hash && event === "Stop") {
        reply("Lupa: el diff no cambió desde el último informe.");
        return;
      }
    } catch {
      // primer informe
    }

    const result = await runReview({
      cwd,
      level: readSavedLevel(),
      open: process.env.LUPA_NO_OPEN !== "1",
      quiet: true,
    });
    if (!result.skipped) {
      const { mkdirSync, writeFileSync } = await import("node:fs");
      mkdirSync(resolve(cwd, ".lupa"), { recursive: true });
      writeFileSync(stampPath, hash + "\n", "utf8");
      reply(`Lupa abrió el informe: ${result.path}`);
      return;
    }
    reply(result.reason || "Lupa no armó informe.");
  } catch (error) {
    const message = error instanceof Error ? error.message : "error";
    process.stderr.write(`Lupa: ${message}\n`);
    reply(`Lupa no pudo armar el informe: ${message}`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || command === "-h" || command === "--help") usage();

  if (command === "nivel") {
    const level = args[1];
    if (!isLevel(level)) usage();
    saveLevel(level);
    console.log(`Nivel guardado: ${level}`);
    return;
  }

  if (command === "hook") {
    await runHook();
    return;
  }

  if (command === "revisar") {
    const levelArg = argValue(args, "--nivel");
    const level = isLevel(levelArg) ? levelArg : readSavedLevel();
    if (isLevel(levelArg)) saveLevel(levelArg);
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
