import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isLevel, type Level } from "./types";

function storePath(): string {
  return join(homedir(), ".lupa", "nivel");
}

export function readSavedLevel(): Level {
  const fromEnv = process.env.LUPA_NIVEL;
  if (isLevel(fromEnv)) return fromEnv;
  try {
    const value = readFileSync(storePath(), "utf8").trim();
    if (isLevel(value)) return value;
  } catch {
    // todavía no eligió nivel
  }
  return "semi";
}

export function saveLevel(level: Level): void {
  mkdirSync(join(homedir(), ".lupa"), { recursive: true });
  writeFileSync(storePath(), level + "\n", "utf8");
}
