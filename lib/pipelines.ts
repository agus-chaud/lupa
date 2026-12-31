import type { ParsedHunk, RiskKind } from "./types";

export interface RiesgoPipeline {
  kind: RiskKind;
  reason: string;
  weight: number;
}

const PESO_CRITICO = 9;

function sinComentarios(text: string): string {
  return text
    .split("\n")
    .map((line) => sacarComentario(line))
    .join("\n");
}

function sacarComentario(line: string): string {
  let out = "";
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (quote) {
      out += ch;
      if (ch === "\\" && next) {
        out += next;
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      out += ch;
      continue;
    }
    if (ch === "#") break;
    if (ch === "-" && next === "-") break;
    if (ch === "/" && next === "/") break;
    out += ch;
  }
  return out;
}

function codigoDe(hunk: ParsedHunk): { added: string; deleted: string; both: string } {
  const added = sinComentarios(hunk.addedText);
  const deleted = sinComentarios(hunk.deletedText);
  return { added, deleted, both: `${added}\n${deleted}` };
}

function esDbt(file: string, text: string): boolean {
  return /\.(sql|ya?ml)$/i.test(file)
    || /(^|\/)(models|macros|snapshots|seeds|dbt_project\.ya?ml)/i.test(file)
    || /\{\{\s*config\s*\(/.test(text);
}

function esAirflow(file: string, text: string): boolean {
  return /(^|\/)dags\//i.test(file)
    || /\b(DAG\s*\(|airflow|schedule_interval|PythonOperator|BashOperator)\b/.test(text);
}

function push(found: RiesgoPipeline[], kind: RiskKind, reason: string) {
  if (!found.some((item) => item.reason === reason)) {
    found.push({ kind, reason, weight: PESO_CRITICO });
  }
}

export function riesgosPipeline(hunk: ParsedHunk): RiesgoPipeline[] {
  const { added, deleted, both } = codigoDe(hunk);
  if (!both.trim()) return [];
  const found: RiesgoPipeline[] = [];

  if (/\.mode\(\s*['"]overwrite['"]\s*\)|\bsaveMode\(\s*['"]overwrite['"]|\bmode\s*=\s*['"]overwrite['"]/i.test(both)) {
    push(found, "datos", "sobrescribe una tabla o datos existentes");
  }
  if (/\bsaveAsTable\s*\(/.test(both) && /\boverwrite\b/i.test(both)) {
    push(found, "datos", "sobrescribe una tabla o datos existentes");
  }
  if (/\binsertInto\s*\([^)]*overwrite\s*=\s*True\b/.test(both)) {
    push(found, "datos", "sobrescribe una tabla o datos existentes");
  }
  if (/\boverwriteSchema\b/.test(both)) {
    push(found, "datos", "reemplaza el esquema de la tabla");
  }
  if (/\breplaceWhere\b/.test(both)) {
    push(found, "datos", "reemplaza filas existentes con replaceWhere");
  }

  if (/\bINSERT\s+OVERWRITE\b/i.test(both)) {
    push(found, "datos", "INSERT OVERWRITE pisa datos existentes");
  }
  if (/\bCREATE\s+OR\s+REPLACE\s+(TABLE|VIEW)\b/i.test(both)) {
    push(found, "datos", "CREATE OR REPLACE reemplaza la tabla o la vista");
  }
  if (/\bDROP\s+(TABLE|VIEW|SCHEMA|DATABASE|FUNCTION|INDEX)\b/i.test(both)) {
    push(found, "datos", "borra una tabla u otro objeto de datos");
  }
  if (/\bTRUNCATE\s+(TABLE\s+)?[\w.`"]+/i.test(both)) {
    push(found, "datos", "vacía una tabla");
  }
  if (/\bDELETE\s+FROM\b/i.test(both)) {
    push(found, "datos", "borra filas persistidas");
  }
  if (/\bVACUUM\b/i.test(both)) {
    push(found, "datos", "VACUUM puede borrar archivos de datos");
  }
  if (/\bdbutils\.fs\.rm\s*\(/.test(both)) {
    push(found, "efectos", "borra archivos o carpetas");
  }

  if (esDbt(hunk.file, both)) {
    if (/\b(materialized|incremental_strategy|unique_key|on_schema_change|full_refresh)\b/.test(both)) {
      push(found, "datos", "cambia cómo dbt materializa o reemplaza el modelo");
    }
    if (/\b(unique|not_null|relationships)\b/.test(deleted) && !/\b(unique|not_null|relationships)\b/.test(added)) {
      push(found, "datos", "saca un test dbt unique, not_null o relationships");
    }
  }

  if (esAirflow(hunk.file, both) && /\b(schedule_interval|schedule|catchup|start_date|retries)\s*=/.test(both)) {
    push(found, "efectos", "cambia cuándo o cómo corre un DAG");
  }

  return found;
}
