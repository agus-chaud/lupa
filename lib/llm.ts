export type LlmProvider = "openai" | "xai" | "anthropic" | "groq";

export interface LlmConfig {
  provider: LlmProvider;
  model: string;
}

export function detectLlm(): LlmConfig | null {
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: "openai",
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    };
  }
  if (process.env.XAI_API_KEY) {
    return { provider: "xai", model: process.env.XAI_MODEL || "grok-3-mini" };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-5",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      provider: "groq",
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
    };
  }
  return null;
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : trimmed;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("El modelo no devolvió JSON.");
  return JSON.parse(raw.slice(start, end + 1));
}

async function openaiCompat(
  url: string,
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
    signal: AbortSignal.timeout(55_000),
  });
  if (!response.ok) {
    throw new Error(`El proveedor del modelo respondió ${response.status}.`);
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("El modelo devolvió una respuesta vacía.");
  return content;
}

async function anthropic(
  apiKey: string,
  model: string,
  system: string,
  user: string,
): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      max_tokens: 4000,
      temperature: 0.2,
      system,
      messages: [{ role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(55_000),
  });
  if (!response.ok) {
    throw new Error(`Anthropic respondió ${response.status}.`);
  }
  const data = (await response.json()) as {
    content?: Array<{ type: string; text?: string }>;
  };
  const content = data.content?.find((part) => part.type === "text")?.text;
  if (!content) throw new Error("Anthropic devolvió una respuesta vacía.");
  return content;
}

export async function completeJson(
  system: string,
  user: string,
): Promise<unknown> {
  const config = detectLlm();
  if (!config) throw new Error("No hay clave de modelo.");

  let text = "";
  if (config.provider === "openai") {
    text = await openaiCompat(
      "https://api.openai.com/v1/chat/completions",
      process.env.OPENAI_API_KEY!,
      config.model,
      system,
      user,
    );
  } else if (config.provider === "xai") {
    text = await openaiCompat(
      "https://api.x.ai/v1/chat/completions",
      process.env.XAI_API_KEY!,
      config.model,
      system,
      user,
    );
  } else if (config.provider === "groq") {
    text = await openaiCompat(
      "https://api.groq.com/openai/v1/chat/completions",
      process.env.GROQ_API_KEY!,
      config.model,
      system,
      user,
    );
  } else {
    text = await anthropic(
      process.env.ANTHROPIC_API_KEY!,
      config.model,
      system,
      user,
    );
  }
  return extractJson(text);
}
