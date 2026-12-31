import { fileURLToPath } from "node:url";
import type { ParsedHunk } from "./types";

const EXT_LANG: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "tsx",
  py: "python",
  go: "go",
  java: "java",
  rs: "rust",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cs: "csharp",
  rb: "ruby",
  sh: "bash",
  bash: "bash",
  json: "json",
  html: "html",
  css: "css",
};

const DEF_TYPES = new Set([
  "function_declaration",
  "function_definition",
  "method_definition",
  "method_declaration",
  "class_declaration",
  "class_definition",
  "function_item",
  "impl_item",
  "interface_declaration",
  "type_alias_declaration",
  "lexical_declaration",
]);

type ParserMod = typeof import("web-tree-sitter");

let initPromise: Promise<ParserMod | null> | null = null;
const languages = new Map<string, unknown>();

async function loadParser(): Promise<ParserMod | null> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const mod = await import("web-tree-sitter");
        await mod.Parser.init();
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return initPromise;
}

async function languageFor(ext: string): Promise<unknown | null> {
  const lang = EXT_LANG[ext];
  if (!lang) return null;
  if (languages.has(lang)) return languages.get(lang) ?? null;
  const mod = await loadParser();
  if (!mod) return null;
  try {
    const wasms = await import("@2h2d/tree-sitter-wasms");
    const wasmPath = fileURLToPath(wasms.wasmURL(lang as never));
    const loaded = await mod.Language.load(wasmPath);
    languages.set(lang, loaded);
    return loaded;
  } catch {
    languages.set(lang, null);
    return null;
  }
}

function walk(
  node: { type: string; childCount: number; child: (i: number) => unknown; startPosition: { row: number }; endPosition: { row: number }; childForFieldName?: (name: string) => { text: string } | null; text: string },
  symbols: string[],
) {
  if (DEF_TYPES.has(node.type)) {
    const named = node.childForFieldName?.("name")?.text;
    if (named && /^[A-Za-z_][\w]*$/.test(named) && !symbols.includes(named)) {
      symbols.push(named);
    }
  }
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i) as typeof node | null;
    if (child) walk(child, symbols);
  }
}

export async function extractSymbols(hunks: ParsedHunk[]): Promise<string[]> {
  const symbols: string[] = [];
  const byFile = new Map<string, string[]>();
  for (const hunk of hunks) {
    const ext = hunk.file.split(".").pop()?.toLowerCase() || "";
    if (!EXT_LANG[ext]) continue;
    const list = byFile.get(hunk.file) ?? [];
    list.push(hunk.addedText || hunk.deletedText);
    byFile.set(hunk.file, list);
  }

  for (const [file, chunks] of byFile) {
    const ext = file.split(".").pop()?.toLowerCase() || "";
    const language = await languageFor(ext);
    const source = chunks.join("\n\n");
    if (!language || !source.trim()) {
      fallbackNames(source, symbols);
      continue;
    }
    try {
      const mod = await loadParser();
      if (!mod) {
        fallbackNames(source, symbols);
        continue;
      }
      const parser = new mod.Parser();
      parser.setLanguage(language as never);
      const tree = parser.parse(source);
      if (tree) walk(tree.rootNode as never, symbols);
      tree?.delete();
      parser.delete();
    } catch {
      fallbackNames(source, symbols);
    }
  }
  return symbols.slice(0, 40);
}

function fallbackNames(source: string, symbols: string[]) {
  const re =
    /\b(?:function|class|def|fn|func)\s+([A-Za-z_][\w]*)|\b(?:const|let|var)\s+([A-Za-z_][\w]*)\s*=\s*(?:async\s*)?\(/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(source))) {
    const name = match[1] || match[2];
    if (name && !symbols.includes(name)) symbols.push(name);
  }
}
