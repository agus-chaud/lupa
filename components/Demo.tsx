"use client";

import { useEffect, useMemo, useState } from "react";
import type { Level, Report } from "@/lib/types";
import { RISK_LABELS } from "@/lib/types";

const LEVEL_KEY = "lupa.nivel";

export function Demo() {
  const [level, setLevel] = useState<Level>("semi");
  const [input, setInput] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Cargando…");
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [showQuiz, setShowQuiz] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(LEVEL_KEY);
    if (saved === "junior" || saved === "semi" || saved === "senior") setLevel(saved);
    fetch("/api/status")
      .then((response) => response.json())
      .then((data: { llm: boolean; provider: string | null }) => {
        setStatus(
          data.llm
            ? `Modelo listo (${data.provider}).`
            : "Sin clave de modelo: las muestras y el triaje heurístico igual andan.",
        );
      })
      .catch(() => setStatus("No pude leer el estado del servidor."));
  }, []);

  function choose(next: Level) {
    setLevel(next);
    window.localStorage.setItem(LEVEL_KEY, next);
  }

  async function analyze(body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setShowQuiz(false);
    setAnswers({});
    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, level }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No pude analizar eso.");
      setReport(data.report as Report);
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : "Falló el análisis.");
    } finally {
      setBusy(false);
    }
  }

  const budget = useMemo(() => {
    if (!report) return "";
    return `Leé ${report.readBudget.mustReadLines} de ${report.readBudget.totalChangedLines} líneas (${report.readBudget.percent}%).`;
  }, [report]);

  return (
    <main>
      <p className="muted">Demo para el celu · el producto de todos los días es el plugin</p>
      <h1>Lupa</h1>
      <p className="lead">
        Pegá un PR, un commit, un repo público de GitHub o un diff. Te marco qué leer y qué podés ojear.
      </p>
      <p className="muted">{status}</p>

      <section className="panel">
        <p>Tu nivel</p>
        <div className="row">
          {(["junior", "semi", "senior"] as Level[]).map((item) => (
            <button
              key={item}
              className={level === item ? "active" : ""}
              onClick={() => choose(item)}
              type="button"
            >
              {item === "semi" ? "semi-senior" : item}
            </button>
          ))}
        </div>
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="https://github.com/org/repo/pull/12  o un diff unificado"
        />
        <div className="row">
          <button
            className="primary"
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => analyze({ input })}
          >
            {busy ? "Analizando…" : "Analizá"}
          </button>
          <button type="button" disabled={busy} onClick={() => analyze({ sampleId: "pago" })}>
            Muestra: PR de cobro
          </button>
          <button type="button" disabled={busy} onClick={() => analyze({ sampleId: "lupa" })}>
            Código de Lupa
          </button>
        </div>
        {error ? <p className="error">{error}</p> : null}
      </section>

      {report ? (
        <section>
          <h2>{report.title}</h2>
          <p className="muted">
            {report.source.label} · {report.mode} · {budget}
          </p>
          <p>{report.summary}</p>

          <h2>Leé esto</h2>
          {report.mustRead.map((item) => (
            <article className="card risk" key={item.hunkId}>
              <p className="muted">{item.kinds.map((kind) => RISK_LABELS[kind]).join(" · ")}</p>
              <strong>
                {item.file} · L{item.startLine}–{item.endLine}
              </strong>
              <p>{item.why}</p>
              <p>
                <strong>Qué mirar:</strong> {item.lookFor}
              </p>
              <pre>{item.preview}</pre>
            </article>
          ))}

          <h2>Esto lo podés ojear</h2>
          <ul>
            {report.skim.map((item) => (
              <li key={item.hunkId}>
                <code>{item.file}</code> — {item.why}
              </li>
            ))}
          </ul>

          <h2>Diagrama del cambio</h2>
          <p className="muted">{report.diagram.caption}</p>
          <Mermaid source={report.diagram.mermaid} />

          <h2>Chequeo opcional</h2>
          <p className="muted">No hace falta para seguir.</p>
          {!showQuiz ? (
            <button type="button" onClick={() => setShowQuiz(true)}>
              Quiero 2 o 3 preguntas
            </button>
          ) : (
            <div className="panel">
              {report.quiz.map((question, index) => (
                <fieldset key={question.question}>
                  <legend>{question.question}</legend>
                  {question.choices.map((choice, choiceIndex) => (
                    <label className="choice" key={choice}>
                      <input
                        type="radio"
                        name={`q${index}`}
                        checked={answers[index] === choiceIndex}
                        onChange={() => setAnswers((prev) => ({ ...prev, [index]: choiceIndex }))}
                      />{" "}
                      {choice}
                    </label>
                  ))}
                  {answers[index] !== undefined ? (
                    <p className="muted">
                      {answers[index] === question.answer ? "Bien. " : "No. "}
                      {question.explain}
                    </p>
                  ) : null}
                </fieldset>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </main>
  );
}

function Mermaid({ source }: { source: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let cancelled = false;
    import("mermaid").then(async (mod) => {
      mod.default.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" });
      const id = "lupa-" + Math.random().toString(36).slice(2);
      const rendered = await mod.default.render(id, source);
      if (!cancelled) setSvg(rendered.svg);
    });
    return () => {
      cancelled = true;
    };
  }, [source]);
  return <div className="mermaid-box" dangerouslySetInnerHTML={{ __html: svg }} />;
}
