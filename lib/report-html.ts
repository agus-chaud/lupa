import { anclaHunk } from "./ancla";
import type { Report } from "./types";
import { RISK_LABELS } from "./types";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function renderReportHtml(
  report: Report,
  extra?: {
    cobertura?: string;
    revisados?: string[];
    interactivo?: boolean;
    recorridoAbierto?: boolean;
    avisoRecorrido?: string;
    token?: string;
  },
): string {
  const revisados = new Set(extra?.revisados || []);
  const must = report.mustRead
    .map((item) => {
      const kinds = item.kinds.map((kind) => RISK_LABELS[kind]).join(" · ");
      const checked = revisados.has(item.hunkId);
      return `<article class="card risk" id="${escapeHtml(anclaHunk(item.hunkId))}" data-hunk="${escapeHtml(item.hunkId)}">
        <p class="kicker">${escapeHtml(kinds)}</p>
        <h3>${escapeHtml(item.file)} <span>L${item.startLine}–${item.endLine}</span></h3>
        <p>${escapeHtml(item.why)}</p>
        <p class="look"><strong>Qué mirar:</strong> ${escapeHtml(item.lookFor)}</p>
        <pre>${escapeHtml(item.preview)}</pre>
        <p class="acciones">
          <button type="button" data-accion="revisado" data-hunk="${escapeHtml(item.hunkId)}">${checked ? "Revisado" : "Marcar como revisado"}</button>
          <button type="button" data-accion="saber" data-hunk="${escapeHtml(item.hunkId)}">Esto ya lo sé</button>
        </p>
      </article>`;
    })
    .join("\n");

  const skim = report.skim
    .map(
      (item) =>
        `<li id="${escapeHtml(anclaHunk(item.hunkId))}"><code>${escapeHtml(item.file)}</code> — ${escapeHtml(item.why)}</li>`,
    )
    .join("\n");

  const quiz = report.quiz
    .map((question, index) => {
      const choices = question.choices
        .map(
          (choice, choiceIndex) =>
            `<label><input type="radio" name="q${index}" value="${choiceIndex}"> ${escapeHtml(choice)}</label>`,
        )
        .join("");
      return `<fieldset data-answer="${question.answer}" data-explain="${escapeHtml(question.explain)}" data-index="${index}">
        <legend>${escapeHtml(question.question)}</legend>
        ${choices}
        <p class="explain" hidden></p>
      </fieldset>`;
    })
    .join("\n");

  const cobertura = extra?.cobertura || "";
  const fuera = (report.fuera || [])
    .map(
      (item) =>
        `<li><a href="#${escapeHtml(anclaHunk(item.hunkId))}"><code>${escapeHtml(item.file)}</code></a> — ${escapeHtml(item.why)} <span class="meta">${escapeHtml(item.hunkId)}</span></li>`,
    )
    .join("\n");
  const pasos = (report.recorrido || [])
    .map(
      (step, index) =>
        `<li><strong>${index + 1}. ${escapeHtml(step.title)}</strong><p>${escapeHtml(step.description)}</p><p class="meta">${escapeHtml(step.file)}:${step.line}</p></li>`,
    )
    .join("\n");
  const tamano = report.tamano?.texto || "";
  const tourBlock = extra?.recorridoAbierto
    ? `<ol>${pasos || "<li>No hay pasos para este cambio.</li>"}</ol>`
    : `<p class="meta">El recorrido no se abrió solo. Pedilo cuando quieras.</p><details><summary>Ver recorrido</summary><ol>${pasos || "<li>No hay pasos.</li>"}</ol></details>`;

  return `<!doctype html>
<html lang="es-AR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Lupa · ${escapeHtml(report.title)}</title>
  <style>
    :root { color-scheme: light; --ink:#1c1915; --paper:#f6f1e7; --card:#fffdf8; --accent:#b8501e; --line:#e4d8c4; }
    * { box-sizing: border-box; }
    body { margin:0; font: 16px/1.45 "Segoe UI", sans-serif; background: var(--paper); color: var(--ink); }
    main { max-width: 820px; margin: 0 auto; padding: 24px 16px 64px; }
    h1 { font-size: 1.8rem; margin: 0 0 8px; }
    h2 { margin-top: 32px; }
    .meta, .kicker { color: #6b5e4e; font-size: 0.92rem; }
    .card { background: var(--card); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; margin: 12px 0; }
    .risk { border-left: 4px solid var(--accent); }
    pre { overflow:auto; background:#1c1915; color:#f6f1e7; padding:12px; border-radius:10px; font-size: 13px; }
    .mermaid { background: white; border-radius: 12px; padding: 12px; overflow:auto; }
    label { display:block; margin: 6px 0; }
    button { background: var(--accent); color: white; border: 0; border-radius: 999px; padding: 10px 16px; font: inherit; margin: 4px 6px 0 0; }
    .notes { color:#6b5e4e; }
    .cobertura { font-weight: 650; }
  </style>
</head>
<body>
  <main>
    <p class="kicker">Lupa · nivel ${escapeHtml(report.level)} · ${escapeHtml(report.mode)}</p>
    <h1>${escapeHtml(report.title)}</h1>
    <p class="meta">${escapeHtml(report.source.label)} · leer ${report.readBudget.mustReadLines} de ${report.readBudget.totalChangedLines} líneas (${report.readBudget.percent}%)</p>
    <p class="cobertura" id="cobertura">${escapeHtml(cobertura)}</p>
    <p class="meta">${escapeHtml(tamano)}</p>
    ${extra?.avisoRecorrido ? `<p class="meta">${escapeHtml(extra.avisoRecorrido)}</p>` : ""}
    <p>${escapeHtml(report.summary)}</p>

    <h2>Fuera de lo pedido</h2>
    ${report.pedido ? `<p class="meta">Pedido: ${escapeHtml(report.pedido)}</p>` : `<p class="meta">No vi el pedido original, así que no marqué nada como fuera de alcance.</p>`}
    <ul>${fuera || "<li>Nada quedó fuera de lo pedido.</li>"}</ul>

    <h2>Recorrido</h2>
    <p class="meta">También queda en <code>.tours/lupa.tour</code> para la extensión CodeTour.</p>
    ${tourBlock}

    <h2>Leé esto</h2>
    ${must || "<p>No hubo hunks de riesgo. Igual ojeá el diff.</p>"}

    <h2>Esto lo podés ojear</h2>
    <ul>${skim || "<li>Nada para ojear.</li>"}</ul>

    <h2>Diagrama del cambio</h2>
    <p class="meta">${escapeHtml(report.diagram.caption)}</p>
    <pre class="mermaid">${escapeHtml(report.diagram.mermaid)}</pre>

    <h2>Chequeo opcional</h2>
    <p class="meta">No hace falta para seguir. Si respondés, Lupa aprende qué conceptos ya sabés.</p>
    <form id="quiz">${quiz || "<p>No hay preguntas para este cambio.</p>"}
      ${report.quiz.length ? '<button type="submit">Ver respuestas</button>' : ""}
    </form>

    <h2>Notas</h2>
    <ul class="notes">${report.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>
  </main>
  <script type="module">
    import mermaid from "https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs";
    mermaid.initialize({ startOnLoad: true, securityLevel: "strict", theme: "neutral" });
    async function mandar(body, recargar) {
      if (location.protocol === "file:") return;
      const token = ${JSON.stringify(extra?.token || "")};
      const response = await fetch("/accion", { method: "POST", headers: { "content-type": "application/json", "x-lupa-token": token }, body: JSON.stringify({ ...body, token }) });
      if (!response.ok) return;
      if (recargar) location.reload();
    }
    document.body.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-accion]");
      if (!button) return;
      mandar({ tipo: button.dataset.accion, hunkId: button.dataset.hunk }, true);
    });
    const form = document.getElementById("quiz");
    form?.addEventListener("submit", (event) => {
      event.preventDefault();
      for (const field of form.querySelectorAll("fieldset")) {
        const chosen = field.querySelector("input:checked");
        const explain = field.querySelector(".explain");
        if (!explain) continue;
        const ok = chosen && Number(chosen.value) === Number(field.dataset.answer);
        explain.hidden = false;
        explain.textContent = (ok ? "Bien. " : "No. ") + (field.dataset.explain || "");
        if (chosen) mandar({ tipo: "quiz", index: Number(field.dataset.index), choice: Number(chosen.value) }, false);
      }
    });
  </script>
  <script type="application/json" id="lupa-report">${escapeJson(report)}</script>
</body>
</html>`;
}
