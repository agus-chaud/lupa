function tokens(command: string): string[] {
  const out: string[] = [];
  const re = /"([^"\\]|\\.)*"|'([^'\\]|\\.)*'|\S+/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(command))) {
    out.push(match[0].replace(/^['"]|['"]$/g, ""));
  }
  return out;
}

function esGit(token: string): boolean {
  const base = token.split(/[/\\]/).pop() || token;
  return base === "git" || base === "git.exe";
}

function segmentoEsCommit(segment: string): boolean {
  const parts = tokens(segment);
  let i = 0;
  while (i < parts.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(parts[i])) i += 1;
  if (i >= parts.length || !esGit(parts[i])) return false;
  let j = i + 1;
  while (j < parts.length) {
    const token = parts[j];
    if (token === "-c" || token === "-C" || token === "--git-dir" || token === "--work-tree" || token === "--namespace" || token === "--config-env") {
      j += 2;
      continue;
    }
    if (token.startsWith("-")) {
      j += 1;
      continue;
    }
    return token === "commit";
  }
  return false;
}

export function esGitCommit(command: string): boolean {
  return command.split(/&&|\|\||;|\n|\|/).some((segment) => segmentoEsCommit(segment));
}
