import { analyzeChange, GithubError } from "@/lib/analyze";
import { allowAnalyze } from "@/lib/limit";
import { sampleDiff, sampleReport } from "@/lib/samples";
import { isLevel } from "@/lib/types";
import { requireIdentity } from "@/cursor/identity.js";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 450_000;

export async function POST(request: Request) {
  const identity = await requireIdentity(request);
  if (identity instanceof Response) return identity;

  if (!allowAnalyze(identity.sub)) {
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

  try {
    if (body.sampleId === "pago") {
      const report = sampleReport("pago", level);
      return Response.json(
        { report },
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
    const report = await analyzeChange({ input, diff, level });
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
