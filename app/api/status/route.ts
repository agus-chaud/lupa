import { detectLlm } from "@/lib/llm";
import { getIdentity } from "@/cursor/identity.js";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await getIdentity(request);
  const llm = detectLlm();
  return Response.json(
    {
      ok: true,
      llm: Boolean(llm),
      provider: llm?.provider ?? null,
      signedIn: identity.verified,
      viewer: identity.verified ? identity.name || "sesión" : null,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}
