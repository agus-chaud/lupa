import type { Diagram, ParsedDiff } from "./types";

function nodeId(path: string, index: number): string {
  return `n${index}`;
}

function label(path: string): string {
  return path.replace(/"/g, "'").slice(0, 48);
}

export function sanitizeMermaid(source: string): string {
  let text = source
    .replace(/```mermaid/gi, "")
    .replace(/```/g, "")
    .replace(/^\s*click\b.*$/gim, "")
    .replace(/javascript:/gi, "")
    .trim();
  if (!text) return 'flowchart LR\n  vacio["Sin diagrama"]';
  if (!/^(flowchart|graph|sequenceDiagram)\b/.test(text)) {
    text = `flowchart LR\n${text}`;
  }
  return text.slice(0, 4000);
}

export function diagramFromDiff(parsed: ParsedDiff): Diagram {
  const files = parsed.files.slice(0, 12);
  if (files.length === 0) {
    return {
      kind: "flowchart",
      mermaid: 'flowchart LR\n  vacio["No hay archivos en el diff"]',
      caption: "No hubo archivos para dibujar.",
    };
  }

  const lines = ["flowchart LR"];
  files.forEach((file, index) => {
    lines.push(`  ${nodeId(file.path, index)}["${label(file.path)}"]`);
  });

  const imports: Array<[number, number]> = [];
  for (const hunk of parsed.hunks) {
    const from = files.findIndex((file) => file.path === hunk.file);
    if (from < 0) continue;
    const matches = hunk.addedText.matchAll(
      /(?:from\s+['"]([^'"]+)['"]|require\(['"]([^'"]+)['"]\)|import\s+['"]([^'"]+)['"])/g,
    );
    for (const match of matches) {
      const spec = match[1] || match[2] || match[3] || "";
      const base = spec.split("/").pop() || spec;
      const to = files.findIndex(
        (file, index) =>
          index !== from &&
          (file.path.endsWith(spec.replace(/^\.\//, "")) ||
            file.path.includes(base.replace(/\.[jt]sx?$/, ""))),
      );
      if (to >= 0) imports.push([from, to]);
    }
  }

  if (imports.length === 0) {
    for (let i = 0; i < files.length - 1; i++) {
      lines.push(`  ${nodeId(files[i].path, i)} --> ${nodeId(files[i + 1].path, i + 1)}`);
    }
  } else {
    const seen = new Set<string>();
    for (const [from, to] of imports) {
      const key = `${from}->${to}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(
        `  ${nodeId(files[from].path, from)} --> ${nodeId(files[to].path, to)}`,
      );
    }
  }

  return {
    kind: "flowchart",
    mermaid: sanitizeMermaid(lines.join("\n")),
    caption: "Mapa de los archivos tocados y cómo se importan entre sí.",
  };
}
