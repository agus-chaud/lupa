import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.cwd();
const skip = new Set(["node_modules", ".git", ".next", ".lupa", ".tours", "package-lock.json"]);

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

const chunks = [];
for (const file of walk(root).sort()) {
  const rel = relative(root, file).replaceAll("\\", "/");
  if (rel === "samples/lupa-self.diff") continue;
  if (rel.includes("/dist/")) continue;
  if (/^plugins\/[^/]+\/samples\//.test(rel)) continue;
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  if (text.includes("\0")) continue;
  try {
    execFileSync("git", ["diff", "--no-index", "--", "/dev/null", rel], {
      cwd: root,
      encoding: "utf8",
    });
  } catch (error) {
    const stdout = error && typeof error === "object" && "stdout" in error ? error.stdout : "";
    if (typeof stdout === "string" && stdout.trim()) chunks.push(stdout);
  }
}

writeFileSync(join(root, "samples", "lupa-self.diff"), chunks.join("\n"));
console.log(`samples/lupa-self.diff: ${chunks.length} archivos`);
