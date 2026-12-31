import { clipDiff } from "./diff";

const ALLOWED_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "api.github.com",
  "codeload.github.com",
  "patch-diff.githubusercontent.com",
]);

const MAX_BYTES = 1_500_000;
const FETCH_MS = 15_000;

export interface GithubTarget {
  owner: string;
  repo: string;
  kind: "repo" | "pull" | "commit" | "compare";
  pull?: number;
  sha?: string;
  base?: string;
  head?: string;
  label: string;
  pageUrl: string;
  diffUrl: string;
}

export class GithubError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function cleanRepo(value: string): string {
  return value.replace(/\.git$/i, "");
}

export function parseGithubInput(raw: string): GithubTarget | null {
  const text = raw.trim();
  if (!text) return null;

  const shortPr = text.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)#(\d+)$/);
  if (shortPr) {
    return pullTarget(shortPr[1], cleanRepo(shortPr[2]), Number(shortPr[3]));
  }
  const shortSha = text.match(
    /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)@([0-9a-fA-F]{7,40})$/,
  );
  if (shortSha) {
    return commitTarget(shortSha[1], cleanRepo(shortSha[2]), shortSha[3]);
  }

  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (!ALLOWED_HOSTS.has(url.hostname)) return null;
  if (url.username || url.password) return null;

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const owner = parts[0];
  const repo = cleanRepo(parts[1]);
  if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
    return null;
  }

  if (parts[2] === "pull" && parts[3] && /^\d+$/.test(parts[3])) {
    return pullTarget(owner, repo, Number(parts[3]));
  }
  if (parts[2] === "commit" && parts[3] && /^[0-9a-fA-F]{7,40}$/.test(parts[3])) {
    return commitTarget(owner, repo, parts[3]);
  }
  if (parts[2] === "compare" && parts[3]) {
    const spec = decodeURIComponent(parts[3]).replace(/\.diff$/i, "");
    const split = spec.split("...");
    if (split.length === 2 && split[0] && split[1]) {
      return {
        owner,
        repo,
        kind: "compare",
        base: split[0],
        head: split[1],
        label: `${owner}/${repo} ${split[0]}...${split[1]}`,
        pageUrl: `https://github.com/${owner}/${repo}/compare/${split[0]}...${split[1]}`,
        diffUrl: `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(split[0])}...${encodeURIComponent(split[1])}.diff`,
      };
    }
  }
  if (parts.length === 2 || parts[2] === "tree" || parts[2] === "commits") {
    return {
      owner,
      repo,
      kind: "repo",
      label: `${owner}/${repo}`,
      pageUrl: `https://github.com/${owner}/${repo}`,
      diffUrl: "",
    };
  }
  return null;
}

function pullTarget(owner: string, repo: string, pull: number): GithubTarget {
  return {
    owner,
    repo,
    kind: "pull",
    pull,
    label: `${owner}/${repo}#${pull}`,
    pageUrl: `https://github.com/${owner}/${repo}/pull/${pull}`,
    diffUrl: `https://github.com/${owner}/${repo}/pull/${pull}.diff`,
  };
}

function commitTarget(owner: string, repo: string, sha: string): GithubTarget {
  return {
    owner,
    repo,
    kind: "commit",
    sha,
    label: `${owner}/${repo}@${sha.slice(0, 7)}`,
    pageUrl: `https://github.com/${owner}/${repo}/commit/${sha}`,
    diffUrl: `https://github.com/${owner}/${repo}/commit/${sha}.diff`,
  };
}

function assertAllowed(url: URL) {
  if (url.protocol !== "https:") {
    throw new GithubError("Solo se aceptan URLs https de GitHub.");
  }
  if (!ALLOWED_HOSTS.has(url.hostname)) {
    throw new GithubError("Esa URL no es de GitHub público.");
  }
}

async function githubFetch(url: string, accept: string): Promise<Response> {
  let current = new URL(url);
  assertAllowed(current);
  const headers: Record<string, string> = {
    Accept: accept,
    "User-Agent": "Lupa/0.1 (code comprehension)",
  };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;

  for (let hop = 0; hop < 5; hop++) {
    const response = await fetch(current, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_MS),
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) throw new GithubError("GitHub redirigió sin destino.", 502);
      current = new URL(location, current);
      assertAllowed(current);
      continue;
    }
    return response;
  }
  throw new GithubError("GitHub redirigió demasiadas veces.", 502);
}

async function readLimited(response: Response): Promise<string> {
  const length = Number(response.headers.get("content-length") || "0");
  if (length > MAX_BYTES) {
    throw new GithubError("El diff es demasiado grande para v1.", 413);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    throw new GithubError("El diff es demasiado grande para v1.", 413);
  }
  return buffer.toString("utf8");
}

async function latestCommitDiff(owner: string, repo: string): Promise<{
  diff: string;
  label: string;
  pageUrl: string;
}> {
  const meta = await githubFetch(
    `https://api.github.com/repos/${owner}/${repo}`,
    "application/vnd.github+json",
  );
  if (meta.status === 404) {
    throw new GithubError("No encontré ese repo público.", 404);
  }
  if (meta.status === 403) {
    throw new GithubError(
      "GitHub cortó el pedido por límite de uso. Probá de nuevo más tarde o cargá un token.",
      429,
    );
  }
  if (!meta.ok) {
    throw new GithubError("No pude leer el repo en GitHub.", 502);
  }
  const info = (await meta.json()) as { default_branch?: string; private?: boolean };
  if (info.private) {
    throw new GithubError("v1 solo lee repos públicos de GitHub.", 403);
  }
  const branch = info.default_branch || "main";
  const commits = await githubFetch(
    `https://api.github.com/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=1`,
    "application/vnd.github+json",
  );
  if (!commits.ok) {
    throw new GithubError("No pude leer el último commit del repo.", 502);
  }
  const list = (await commits.json()) as Array<{ sha: string }>;
  const sha = list[0]?.sha;
  if (!sha) throw new GithubError("El repo no tiene commits.", 404);
  const target = commitTarget(owner, repo, sha);
  const diff = await fetchDiffUrl(target.diffUrl);
  return {
    diff,
    label: `${owner}/${repo}@${sha.slice(0, 7)} (último commit)`,
    pageUrl: target.pageUrl,
  };
}

async function fetchDiffUrl(url: string): Promise<string> {
  const response = await githubFetch(url, "text/plain");
  if (response.status === 404) {
    throw new GithubError("No encontré ese PR, commit o rango.", 404);
  }
  if (response.status === 403) {
    throw new GithubError(
      "GitHub cortó el pedido por límite de uso. Probá de nuevo más tarde.",
      429,
    );
  }
  if (!response.ok) {
    throw new GithubError("GitHub no devolvió el diff.", 502);
  }
  const text = await readLimited(response);
  if (!text.trim()) throw new GithubError("GitHub devolvió un diff vacío.", 422);
  return clipDiff(text);
}

export async function fetchGithubDiff(target: GithubTarget): Promise<{
  diff: string;
  label: string;
  pageUrl: string;
}> {
  if (target.kind === "repo") {
    return latestCommitDiff(target.owner, target.repo);
  }
  const diff = await fetchDiffUrl(target.diffUrl);
  return { diff, label: target.label, pageUrl: target.pageUrl };
}
