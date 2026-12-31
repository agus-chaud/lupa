import { riesgosPipeline } from "./pipelines";
import type { ParsedHunk, RiskKind } from "./types";

export interface HunkScore {
  hunk: ParsedHunk;
  score: number;
  kinds: RiskKind[];
  reasons: string[];
  skimWhy: string;
}

const FILE_RULES: Array<{ re: RegExp; kind: RiskKind; reason: string; weight: number }> = [
  { re: /(^|\/)(auth|login|session|oauth|jwt|passport|permission|rbac|acl|security)/i, kind: "seguridad", reason: "el archivo toca autenticación o permisos", weight: 8 },
  { re: /(secret|credential|password|token|crypto|cert)/i, kind: "seguridad", reason: "el nombre del archivo habla de secretos o cripto", weight: 7 },
  { re: /(migrat|schema|prisma|drizzle|sequelize|typeorm|sql|db\/|database|persist)/i, kind: "datos", reason: "el archivo toca persistencia o el esquema", weight: 7 },
  { re: /(pay|stripe|billing|invoice|checkout|wallet|price|payment|mercadopago)/i, kind: "plata", reason: "el archivo toca cobros o precios", weight: 8 },
  { re: /(webhook|queue|worker|cron|job)/i, kind: "efectos", reason: "el archivo dispara trabajo externo o en segundo plano", weight: 5 },
];

const LINE_RULES: Array<{ re: RegExp; kind: RiskKind; reason: string; weight: number }> = [
  { re: /\b(jwt|oauth|passport|bcrypt|argon2|scrypt|jsonwebtoken|requireIdentity|getIdentity)\b/i, kind: "seguridad", reason: "usa primitivas de auth o hashing", weight: 6 },
  { re: /\b(jwt\.verify|verifyToken|csrf|setCookie|authorization|Bearer)\b/, kind: "seguridad", reason: "toca sesión, cookies o autorización", weight: 5 },
  { re: /\b(eval|Function\(|child_process|execSync|spawn\(|vm\.run)/, kind: "seguridad", reason: "ejecuta código o procesos", weight: 8 },
  { re: /dangerouslySetInnerHTML|innerHTML\s*=|document\.write/, kind: "seguridad", reason: "inyecta HTML en el navegador", weight: 7 },
  { re: /\bprocess\.env\.[A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)\b|\b(API_KEY|PRIVATE_KEY|JWT_SECRET)\b/, kind: "seguridad", reason: "lee secretos o variables de entorno", weight: 4 },
  { re: /\b(SELECT|INSERT INTO|DELETE FROM|DROP TABLE|ALTER TABLE|prisma\.|knex\(|mongoose)\b|\bsql`|\bUPDATE\s+\w+\s+SET\b/, kind: "datos", reason: "lee o escribe datos persistidos", weight: 6 },
  { re: /\b(transaction\(|BEGIN;|ROLLBACK|migrate\()/, kind: "datos", reason: "abre una transacción o migración", weight: 5 },
  { re: /\b(stripe|paypal|mercadopago|charge|refund|invoice|amount|currency|precio)\b/i, kind: "plata", reason: "mueve plata o arma un cobro", weight: 7 },
  { re: /\b(fetch\(|axios\.|http\.request|https\.request|got\(|undici)/, kind: "efectos", reason: "hace una llamada de red", weight: 5 },
  { re: /\b(writeFile|unlink|rmSync|rm\(|createWriteStream|fs\.promises|rimraf)/, kind: "efectos", reason: "escribe o borra archivos", weight: 6 },
  { re: /\b(sendMail|smtp|twilio|slack|webhook)/i, kind: "efectos", reason: "manda un efecto hacia afuera", weight: 5 },
  { re: /\b(Promise\.all|mutex|lock|semaphore|Atomics|SharedArrayBuffer|worker_threads|race)\b/i, kind: "concurrencia", reason: "coordina trabajo en paralelo", weight: 5 },
  { re: /\b(setInterval|setTimeout|queueMicrotask)\b/, kind: "concurrencia", reason: "agenda trabajo asíncrono", weight: 3 },
  // Python, Go, Ruby, Java y shell: lo mismo que arriba, con los nombres de cada lenguaje.
  { re: /\b(subprocess\.|os\.system|os\.popen|os\.exec\w*|exec\.Command|ProcessBuilder|Runtime\.getRuntime|Kernel\.(system|exec)|IO\.popen)|\bshell\s*=\s*True\b|(^|[^.\w])exec\(/m, kind: "seguridad", reason: "ejecuta código o procesos", weight: 8 },
  { re: /\b(pickle\.loads?|yaml\.load\(|marshal\.loads|ObjectInputStream|Marshal\.load)/, kind: "seguridad", reason: "deserializa datos que pueden venir de afuera", weight: 7 },
  { re: /\b(DEBUG\s*=\s*True|ALLOWED_HOSTS|CORS_ALLOW_ALL\w*|CORS_ORIGIN_ALLOW_ALL|csrf_exempt|InsecureSkipVerify|verify\s*=\s*False)\b/, kind: "seguridad", reason: "baja una protección o abre la configuración", weight: 7 },
  { re: /\b(is_admin|is_superuser|is_staff|has_perm\w*|login_required|permission_classes|get_current_user|current_user|check_password|make_password|hashlib|hmac|before_action|authorize!)\b/, kind: "seguridad", reason: "toca permisos o identidad", weight: 6 },
  { re: /\b(cursor\.execute|executemany|\.objects\.(raw|filter|create|update|delete|get)|db\.(session|execute|query|Exec|Query)|session\.(add|commit|execute|query)|ActiveRecord|find_by_sql|jdbcTemplate|PreparedStatement)\b/, kind: "datos", reason: "lee o escribe datos persistidos", weight: 6 },
  { re: /\b(requests\.(get|post|put|patch|delete|request)|httpx\.|urllib\.request|urlopen\(|aiohttp\.|http\.(Get|Post|NewRequest)|Net::HTTP|HttpClient|RestTemplate)|(^|[\s;|&])(curl|wget)\s/m, kind: "efectos", reason: "hace una llamada de red", weight: 5 },
  { re: /\b(os\.(remove|unlink|rmdir|removedirs|Remove|RemoveAll)|shutil\.(rmtree|move)|\.unlink\(|\.write_text\(|\.write_bytes\(|FileUtils\.rm\w*|File\.delete|Files\.(delete|write)|ioutil\.WriteFile|os\.WriteFile)|\brm\s+-[a-z]*[rf]/m, kind: "efectos", reason: "escribe o borra archivos", weight: 6 },
];

// SQL en mayúsculas, o en minúsculas con la forma completa de la sentencia, para no confundirlo con prosa.
const SQL = String.raw`(?:\b(?:SELECT|INSERT|UPDATE|DELETE)\b|\bselect\b[^"'\`\n]*\bfrom\b|\binsert\s+into\b|\bdelete\s+from\b|\bupdate\s+\w+\s+set\b)`;
// f-string de Python, string concatenado o formateado, o template de JS sin el tag sql`` que parametriza.
const SQL_PEGADO = new RegExp(
  [
    String.raw`\bf(["'])(?:(?!\1)[^\n])*${SQL}(?:(?!\1)[^\n])*\{`,
    String.raw`(["'])(?:(?!\2)[^\n])*${SQL}(?:(?!\2)[^\n])*\2\s*(?:\+|%|\.format\()`,
    String.raw`(?<!sql)\`[^\`]*${SQL}[^\`]*\$\{`,
  ].join("|"),
);

// Reglas que miran el texto con strings, porque lo riesgoso está adentro del string.
const RAW_RULES: Array<{ re: RegExp; kind: RiskKind; reason: string; weight: number }> = [
  { re: SQL_PEGADO, kind: "seguridad", reason: "arma SQL pegando valores: posible inyección", weight: 8 },
  { re: /\b(os\.environ|os\.getenv|ENV\[|System\.getenv|os\.Getenv)\b[^\n]*(KEY|SECRET|TOKEN|PASSWORD)/, kind: "seguridad", reason: "lee secretos o variables de entorno", weight: 4 },
  { re: /\bopen\([^)\n]*,\s*["'][wax]b?\+?["']/, kind: "efectos", reason: "escribe o borra archivos", weight: 6 },
];

// Lenguajes con reglas de línea. Fuera de estos, Lupa no puede decir que un cambio es inocuo.
const CON_REGLAS = /\.(m?[jt]sx?|c[jt]s|py|pyi|go|rb|java|kt|php|sh|bash|zsh|sql|vue|svelte|html?)$/i;
const NO_ES_CODIGO = /\.(json|jsonc|ya?ml|toml|ini|cfg|conf|env|lock|xml|csv|tsv|txt|md|mdx|rst|css|scss|sass|less|svg|png|jpe?g|gif|webp|ico|woff2?|snap|map|tour|diff|patch)$|(^|\/)[^/.]+$/i;

export function lenguajeSinReglas(file: string): boolean {
  return !CON_REGLAS.test(file) && !NO_ES_CODIGO.test(file);
}

const SKIM_FILE: Array<{ re: RegExp; why: string }> = [
  { re: /(^|\/)(readme|changelog|license|contributing)(\.|$)/i, why: "Es documentación: no cambia el comportamiento." },
  { re: /\.(md|mdx|txt|rst)$/i, why: "Es texto o docs, no lógica." },
  { re: /\.(css|scss|sass|less)$/i, why: "Es estilo visual." },
  { re: /\.(png|jpg|jpeg|gif|svg|webp|ico|woff2?)$/i, why: "Es un asset estático." },
  { re: /(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock)$/i, why: "Es un lockfile generado." },
  { re: /\.(test|spec)\.[jt]sx?$/i, why: "Es un test: conviene mirarlo si falló, no para entender el cambio de producto." },
  { re: /(^|\/)(__tests__|tests?|spec)\//i, why: "Está en una carpeta de tests." },
  { re: /\.snap$/i, why: "Es un snapshot generado." },
  { re: /(^|\/)dist\//i, why: "Es salida de build." },
  { re: /\.d\.ts$/i, why: "Son solo tipos." },
  { re: /(^|\/)samples\//i, why: "Es material de muestra, no el código que corre." },
  { re: /(^|\/)(package-lock\.json)$/i, why: "Es un lockfile generado." },
];

function codeOnly(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/.*$/gm, "$1")
    .replace(/\/(?:\\.|[^/\\\n])+\/[gimsuy]*/g, " ")
    .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, " ");
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function scoreHunk(hunk: ParsedHunk): HunkScore {
  const kinds: RiskKind[] = [];
  const reasons: string[] = [];
  let score = 0;
  const skim = SKIM_FILE.find((rule) => rule.re.test(hunk.file));
  const rawText = `${hunk.addedText}\n${hunk.deletedText}`;
  const haystack = `${codeOnly(rawText)}\n${rawText.match(/INSERT INTO|DELETE FROM|DROP TABLE|\bSELECT\b[^;"'`\n]{0,300}?\bFROM\b|\bUPDATE\s+\w+\s+SET\b/gi)?.join("\n") || ""}`;

  if (!skim) {
    for (const rule of FILE_RULES) {
      if (rule.re.test(hunk.file)) {
        score += rule.weight;
        kinds.push(rule.kind);
        reasons.push(rule.reason);
      }
    }
  }
  if (!skim || /\.(test|spec)\.[jt]sx?$/i.test(hunk.file) || /(^|\/)(__tests__|tests?|spec)\//i.test(hunk.file)) {
    for (const rule of LINE_RULES) {
      if (rule.re.test(haystack)) {
        score += rule.weight;
        kinds.push(rule.kind);
        reasons.push(rule.reason);
      }
    }
    for (const rule of RAW_RULES) {
      if (rule.re.test(rawText)) {
        score += rule.weight;
        kinds.push(rule.kind);
        reasons.push(rule.reason);
      }
    }
    for (const riesgo of riesgosPipeline(hunk)) {
      score += riesgo.weight;
      kinds.push(riesgo.kind);
      reasons.push(riesgo.reason);
    }
  }

  const deletedGuard = hunk.deletedText.match(
    /\b(auth|authorize|permission|verify|isAdmin|requireUser|csrf)\b/i,
  );
  if (deletedGuard) {
    score += 8;
    kinds.push("seguridad");
    reasons.push("se borró un control de acceso o una verificación");
  }

  const novel =
    (hunk.addedText.match(/\b(if|switch|catch|throw)\b/g) || []).length >= 8 ||
    /<<|>>/.test(hunk.addedText);
  if (novel && score < 4) {
    score += 4;
    kinds.push("logica");
    reasons.push("hay ramificaciones o lógica que no se lee de un vistazo");
  }

  if (hunk.changedLines >= 40) score += 2;
  if (hunk.file.endsWith(".sql")) {
    score += 6;
    kinds.push("datos");
    reasons.push("es SQL");
  }

  if (skim && score < 6) {
    score = Math.min(score, 1);
  }

  return {
    hunk,
    score,
    kinds: unique(kinds),
    reasons: unique(reasons),
    skimWhy: skim && score < 6 ? skim.why : skimReason(hunk, score),
  };
}

function skimReason(hunk: ParsedHunk, score: number): string {
  if (score >= 4) return "Quedó fuera del recorte de lectura, pero no es inocuo: ojealo si te sobra tiempo.";
  if (lenguajeSinReglas(hunk.file)) {
    return "Lupa no tiene reglas para este lenguaje: no lo des por seguro sin mirar el informe del agente.";
  }
  if (/^\s*(\/\/|#|\/\*)/.test(hunk.addedText) && hunk.additions <= 4) {
    return "Casi todo es comentario.";
  }
  if (hunk.additions + hunk.deletions <= 3) {
    return "Cambio chico, sin señales de riesgo.";
  }
  if (/\.(tsx|jsx|vue|html)$/i.test(hunk.file) && !/fetch\(|onSubmit|password/i.test(hunk.addedText)) {
    return "Parece UI de presentación, sin auth ni persistencia.";
  }
  return "No toca auth, datos, plata, red ni lógica rara.";
}

export function pickMustRead(scores: HunkScore[]): {
  must: HunkScore[];
  skim: HunkScore[];
} {
  const total = scores.reduce((sum, item) => sum + item.hunk.changedLines, 0) || 1;
  const target = Math.max(1, Math.round(total * 0.08));
  const ranked = [...scores].sort((a, b) => b.score - a.score || b.hunk.changedLines - a.hunk.changedLines);
  const must: HunkScore[] = [];
  let lines = 0;

  for (const item of ranked) {
    if (item.score < 4) continue;
    const cost = Math.min(item.hunk.changedLines, 40);
    const nextLines = lines + cost;
    const overBudget = must.length >= 1 && nextLines > Math.max(target * 2, target + 40);
    if (overBudget && item.score < 10) continue;
    must.push(item);
    lines = nextLines;
    if (lines >= target && must.length >= 1 && item.score < 8) break;
    if (must.length >= 8) break;
  }

  if (must.length === 0 && ranked[0] && ranked[0].score > 0) {
    must.push(ranked[0]);
  }

  const mustIds = new Set(must.map((item) => item.hunk.id));
  const skim = scores.filter((item) => !mustIds.has(item.hunk.id));
  return { must, skim };
}
