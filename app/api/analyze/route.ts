import { analyzeChange, GithubError } from "@/lib/analyze";
import { aceptarIdentidad, claveLimite } from "@/lib/demo-acceso";
import { allowAnalyze } from "@/lib/limit";
import { sampleDiff, sampleReport } from "@/lib/samples";
import { isLevel } from "@/lib/types";
import { requireIdentity } from "@/cursor/identity.js";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 450_000;

function enteroUmbral(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;
  if (!aceptarIdentidad(identity)) {
    return Response.json(
      { error: "Esta demo necesita la puerta de identidad de Cursor. Para abrirla sin login, el dueño tiene que definir LUPA_DEMO_SIN_LOGIN=1." },
      { status: 401, headers: { "cache-control": "private, no-store" } },
    );
  }

  if (!allowAnalyze(claveLimite(identity, request)) || (identity.simulated && !allowAnalyze("simulado:total", 200))) {
    return Response.json(
      { error: "Demasiados análisis seguidos. Esperá un rato y probá de nuevo." },
      { status: 429, headers: { "cache-control": "private, no-store" } },
    );
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) {
    return Response.json(
      { error: "El pedido es demasiado grande." },
      { status: 413, headers: { "cache-control": "private, no-store" } },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return Response.json(
      { error: "El pedido no es JSON." },
      { status: 400, headers: { "cache-control": "private, no-store" } },
    );
  }

  const level = isLevel(body.level) ? body.level : "semi";
  const pedido = typeof body.pedido === "string" ? body.pedido.slice(0, 4000) : "";
  const umbralRaw = body.umbral && typeof body.umbral === "object" ? (body.umbral as Record<string, unknown>) : null;
  const umbral = umbralRaw
    ? {
        archivos: enteroUmbral(umbralRaw.archivos, 4),
        lineas: enteroUmbral(umbralRaw.lineas, 150),
        criticos: enteroUmbral(umbralRaw.criticos, 3),
      }
    : undefined;

  try {
    if (body.sampleId === "pago") {
      const report = sampleReport("pago", level);
      const diff = sampleDiff("pago") || "";
      const { enriquecerInforme } = await import("@/lib/enriquecer");
      return Response.json(
        { report: report ? enriquecerInforme(report, diff, undefined, { pedido: pedido || "Sumá el checkout con Stripe y el auth.", umbral }) : report },
        { headers: { "cache-control": "private, no-store" } },
      );
    }

    if (body.sampleId === "lupa") {
      const diff = sampleDiff("lupa");
      if (!diff) {
        const report = sampleReport("lupa", level);
        return Response.json(
          { report },
          { headers: { "cache-control": "private, no-store" } },
        );
      }
      const report = await analyzeChange({
        diff,
        level,
        pedido,
        umbral,
        sourceOverride: {
          kind: "muestra",
          label: "Código de Lupa (diff inicial de este proyecto)",
        },
      });
      return Response.json(
        { report },
        { headers: { "cache-control": "private, no-store" } },
      );
    }

    const input = typeof body.input === "string" ? body.input : "";
    const diff = typeof body.diff === "string" ? body.diff : undefined;
    const report = await analyzeChange({ input, diff, level, pedido, umbral });
    return Response.json(
      { report },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    const status = error instanceof GithubError ? error.status : 500;
    const message =
      error instanceof Error ? error.message : "No pude analizar ese cambio.";
    return Response.json(
      { error: message },
      { status, headers: { "cache-control": "private, no-store" } },
    );
  }
}
