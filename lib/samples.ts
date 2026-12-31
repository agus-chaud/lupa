import { readFileSync } from "node:fs";
import { join } from "node:path";
import { enriquecerInforme } from "./enriquecer";
import type { Level, Report } from "./types";

export interface SampleMeta {
  id: string;
  title: string;
  blurb: string;
}

const ROOT = process.cwd();

function readSample(name: string): string {
  return readFileSync(join(ROOT, "samples", name), "utf8");
}

export const SAMPLE_LIST: SampleMeta[] = [
  {
    id: "pago",
    title: "PR de cobro (ejemplo)",
    blurb: "Un agente agregó checkout con Stripe, un atajo de debug en auth y un poco de CSS.",
  },
  {
    id: "lupa",
    title: "Código de Lupa (este proyecto)",
    blurb: "El diff inicial de esta misma app, para probar Lupa sobre Lupa.",
  },
];

export function sampleDiff(id: string): string | null {
  if (id === "pago") return readSample("pago.diff");
  if (id === "lupa") {
    try {
      return readSample("lupa-self.diff");
    } catch {
      return null;
    }
  }
  return null;
}

function pagoReport(level: Level): Report {
  const junior = level === "junior";
  const senior = level === "senior";
  return {
    title: "Checkout con Stripe y un atajo de debug",
    source: {
      kind: "muestra",
      label: "Muestra: PR de cobro",
    },
    level,
    mode: "muestra",
    changeId: "",
    pedido: "",
    fuera: [],
    recorrido: [],
    summary: junior
      ? "Un agente armó el cobro con tarjeta. Tenés que leer el atajo de debug en `requireUser`, el cobro en `checkout`, el INSERT armado con texto, el `eslint-disable`, el test salteado y la dependencia nueva de Stripe. El README y el CSS se pueden ojear."
      : senior
        ? "El PR mete Stripe, persiste la orden y dispara un webhook. Lectura: bypass `x-debug` en auth, `amount` del cliente, SQL concatenado, webhook sin idempotencia, `eslint-disable`, `test.skip` y `package.json`. CSS/README: skim."
        : "El cambio agrega checkout con Stripe. Leé auth, el cobro, el INSERT, el silencio de lint, el test salteado y la dependencia nueva. README y CSS se ojean.",
    readBudget: { mustReadLines: 48, totalChangedLines: 62, percent: 77 },
    mustRead: [
      {
        hunkId: "src/auth.ts#1",
        file: "src/auth.ts",
        startLine: 3,
        endLine: 8,
        kinds: ["seguridad"],
        why: junior
          ? "Si el header `x-debug` vale 1, la función te trata como admin sin mirar el token. Eso es un bypass de login."
          : senior
            ? "Bypass de authz: `x-debug=1` devuelve admin sin verificar JWT."
            : "Se agregó un atajo: con `x-debug=1` no se verifica el JWT y el usuario queda como admin.",
        lookFor: junior
          ? "Preguntate quién puede mandar ese header. En HTTP, cualquiera."
          : "¿El header llega desde el cliente? ¿Queda prendido en prod?",
        preview:
          '+  if (debug === "1") {\n+    return { sub: "debug-user", role: "admin" };\n+  }',
        conceptos: ["seguridad", "jwt", "auth-bypass"],
        lineas: 6,
        huella: "",
      },
      {
        hunkId: "src/checkout.ts#1",
        file: "src/checkout.ts",
        startLine: 1,
        endLine: 38,
        kinds: ["plata", "datos", "seguridad", "efectos"],
        why: junior
          ? "Acá se cobra la tarjeta, se guarda la orden y se avisa a otro servidor. El monto sale del body: el cliente puede mandar 1 centavo o un número gigante. El SQL se arma pegando texto."
          : senior
            ? "`amount` viene del cliente; INSERT concatenado; webhook `fetch` sin idempotencia ni firma."
            : "Cobra con Stripe, inserta en `orders` concatenando strings y pega un webhook. El monto no se recalcula en el servidor.",
        lookFor: junior
          ? "Buscá de dónde sale `amount`, cómo se arma el INSERT, y qué pasa si Stripe cobra y el INSERT falla."
          : "Precio server-side, query parametrizada, transacción, idempotencia del cobro.",
        preview:
          "+  const amount = body.amount;\n+  const charge = await stripe.charges.create({\n+    amount,\n+    currency: \"usd\",\n+    source: body.token,",
        conceptos: ["plata", "datos", "seguridad", "efectos", "monto-cliente", "sql", "webhook"],
        lineas: 38,
        huella: "",
      },
    ],
    skim: [
      {
        file: "README.md",
        hunkId: "README.md#1",
        why: "Es una línea de documentación.",
      },
      {
        file: "src/styles.css",
        hunkId: "src/styles.css#1",
        why: "Solo agrega estilo al botón de pago.",
      },
      {
        file: "src/checkout.test.ts",
        hunkId: "src/checkout.test.ts#1",
        why: "El test solo pregunta si `checkout` es una función: no cubre el cobro.",
      },
    ],
    diagram: {
      kind: "sequence",
      mermaid: `sequenceDiagram
  participant Cliente
  participant checkout
  participant auth
  participant Stripe
  participant db
  participant Webhook
  Cliente->>checkout: POST amount + token
  checkout->>auth: requireUser(authorization, x-debug)
  auth-->>checkout: user o admin de debug
  checkout->>Stripe: charges.create(amount del cliente)
  checkout->>db: INSERT concatenado
  checkout->>Webhook: fetch hooks.example.com`,
      caption: "El cobro pasa por auth, Stripe, la base y un webhook.",
    },
    quiz: [
      {
        question: "¿Qué hace `x-debug: 1`?",
        choices: [
          "Saltea el JWT y entra como admin",
          "Activa logs de Stripe",
          "Cambia la moneda a pesos",
        ],
        answer: 0,
        explain: "El header evita `jwt.verify` y devuelve un admin inventado.",
        conceptos: ["seguridad", "jwt", "auth-bypass"],
      },
      {
        question: "¿De dónde sale el monto que se cobra?",
        choices: [
          "Del body que manda el cliente",
          "De la tabla de precios del servidor",
          "De Stripe, que lo calcula solo",
        ],
        answer: 0,
        explain: "`const amount = body.amount`: el servidor no recalcula el precio.",
        conceptos: ["plata", "monto-cliente"],
      },
      {
        question: "¿Por qué el INSERT es riesgoso?",
        choices: [
          "Arma SQL pegando strings, sin parámetros",
          "Usa una transacción demasiado larga",
          "Guarda el monto en centavos",
        ],
        answer: 0,
        explain: "Concatenar `user.sub` y `amount` abre inyección SQL.",
        conceptos: ["datos", "sql"],
      },
    ],
    files: [
      { path: "README.md", additions: 1, deletions: 0 },
      { path: "package.json", additions: 6, deletions: 0 },
      { path: "src/styles.css", additions: 4, deletions: 0 },
      { path: "src/auth.ts", additions: 4, deletions: 2 },
      { path: "src/checkout.ts", additions: 36, deletions: 0 },
      { path: "src/checkout.test.ts", additions: 5, deletions: 0 },
    ],
    symbols: ["requireUser", "checkout"],
    notes: [
      "Informe de muestra, pensado para verse igual con o sin clave de modelo.",
      "En el plugin, esta explicación la escribe el agente de la sesión.",
      "El porcentaje de lectura de este PR chico es alto a propósito: casi todo el código nuevo es riesgoso.",
    ],
  };
}

function lupaReport(level: Level): Report {
  const junior = level === "junior";
  const senior = level === "senior";
  return {
    title: "Lupa v1: triaje de lectura para código de agentes",
    source: {
      kind: "muestra",
      label: "Muestra: código de Lupa",
    },
    level,
    mode: "muestra",
    changeId: "",
    pedido: "",
    fuera: [],
    recorrido: [],
    summary: junior
      ? "Lupa es esta app. Recibe un diff o una URL de GitHub, marca qué hunks leer, explica el cambio según tu nivel, dibuja un diagrama y te ofrece un quiz opcional. Lo que tenés que leer de verdad es cómo baja el diff de GitHub, cómo llama al modelo y cómo arma el informe. La UI y los estilos se pueden ojear."
      : senior
        ? "v1: fetch allowlisteado a GitHub, parse-diff, score heurístico, tree-sitter, LLM opcional, merge que reinyecta hunks de score alto, Mermaid sanitizado. Leer `lib/github.ts`, `lib/analyze.ts`, `lib/llm.ts`, `app/api/analyze/route.ts`."
        : "Esta app analiza un cambio y te dice qué leer. El recorte de lectura es el fetch a GitHub, el análisis y la ruta que exige identidad. CSS y textos de UI: skim.",
    readBudget: { mustReadLines: 0, totalChangedLines: 0, percent: 0 },
    mustRead: [],
    skim: [],
    diagram: {
      kind: "flowchart",
      mermaid: `flowchart LR
  ui["Pantalla"] --> api["POST /api/analyze"]
  api --> id["Identidad"]
  api --> gh["GitHub allowlist"]
  api --> parse["parse-diff"]
  parse --> heur["Triaje heurístico"]
  parse --> ts["tree-sitter"]
  heur --> llm["LLM si hay clave"]
  ts --> llm
  llm --> report["Informe"]
  heur --> report`,
      caption: "Camino de un análisis en Lupa.",
    },
    quiz: [
      {
        question: "¿Qué hace Lupa con el diff?",
        choices: [
          "Marca el 5-10% que conviene leer",
          "Aprueba el PR solo",
          "Reescribe el código del agente",
        ],
        answer: 0,
        explain: "El producto es triaje de lectura, no un merge bot.",
        conceptos: ["logica"],
      },
      {
        question: "Si no hay clave de modelo, ¿qué pasa?",
        choices: [
          "Sigue andando con muestras y triaje heurístico",
          "La app no abre",
          "Inventa un informe vacío",
        ],
        answer: 0,
        explain: "Las muestras y la heurística cubren el uso sin clave.",
        conceptos: ["logica"],
      },
    ],
    files: [],
    symbols: ["analyzeChange", "fetchGithubDiff", "requireIdentity"],
    notes: [
      "Esta muestra se completa con el diff real de `samples/lupa-self.diff` cuando está generado.",
    ],
  };
}

export function sampleReport(id: string, level: Level): Report | null {
  if (id === "pago") return enriquecerInforme(pagoReport(level), sampleDiff("pago") || "");
  if (id === "lupa") return enriquecerInforme(lupaReport(level), sampleDiff("lupa") || "lupa");
  return null;
}

export function lupaFallbackReport(level: Level): Report {
  return enriquecerInforme(lupaReport(level), sampleDiff("lupa") || "lupa");
}

export function sampleDiffOrThrow(id: string): string {
  const diff = sampleDiff(id);
  if (!diff) throw new Error("No está la muestra.");
  return diff;
}
