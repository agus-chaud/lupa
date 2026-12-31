"use client";

import { useEffect, useMemo, useState } from "react";
import { coberturaDe, marcarRevisado, normalizarRevisiones, revisionesVacias, type RevisionStore } from "@/lib/cobertura";
import { adaptarInforme, marcarConocidos, normalizarPerfil, perfilVacio, registrarQuiz, resumenPerfil, type Perfil } from "@/lib/perfil";
import { anclaHunk } from "@/lib/ancla";
import type { Level, Report } from "@/lib/types";
import { RISK_LABELS } from "@/lib/types";

const LEVEL_KEY = "lupa.nivel";
const PERFIL_KEY = "lupa.perfil";
const REV_KEY = "lupa.revisiones";
const RECORRIDO_KEY = "lupa.recorrido";
const UMBRAL_KEY = "lupa.umbral";
const AVISO_KEY = "lupa.aviso-recorrido";

type ModoRecorrido = "grandes" | "siempre" | "a-pedido";

export function Demo() {
  const [level, setLevel] = useState<Level>("semi");
  const [perfil, setPerfil] = useState<Perfil>(perfilVacio());
  const [revisiones, setRevisiones] = useState<RevisionStore>(revisionesVacias());
  const [input, setInput] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Cargando…");
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [showQuiz, setShowQuiz] = useState(false);
  const [pedido, setPedido] = useState("");
  const [recorrido, setRecorrido] = useState<ModoRecorrido>("grandes");
  const [umbral, setUmbral] = useState({ archivos: 4, lineas: 150, criticos: 3 });
  const [aviso, setAviso] = useState("");
  const [verRecorrido, setVerRecorrido] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem(LEVEL_KEY);
    const nextLevel = saved === "junior" || saved === "semi" || saved === "senior" ? saved : "semi";
    setLevel(nextLevel);
    try {
      setPerfil(normalizarPerfil(JSON.parse(window.localStorage.getItem(PERFIL_KEY) || "null"), nextLevel));
    } catch {
      setPerfil(perfilVacio(nextLevel));
    }
    try {
      setRevisiones(normalizarRevisiones(JSON.parse(window.localStorage.getItem(REV_KEY) || "null")));
    } catch {
      setRevisiones(revisionesVacias());
    }
    const modo = window.localStorage.getItem(RECORRIDO_KEY);
    if (modo === "grandes" || modo === "siempre" || modo === "a-pedido") setRecorrido(modo);
    try {
      const savedUmbral = JSON.parse(window.localStorage.getItem(UMBRAL_KEY) || "null");
      if (savedUmbral && typeof savedUmbral === "object") {
        setUmbral({
          archivos: Number(savedUmbral.archivos) || 4,
          lineas: Number(savedUmbral.lineas) || 150,
          criticos: Number(savedUmbral.criticos) || 3,
        });
      }
    } catch {
      // umbral por defecto
    }
    fetch("/api/status")
      .then((response) => response.json())
      .then((data: { llm: boolean; provider: string | null }) => {
        setStatus(
          data.llm
            ? `Modelo de respaldo listo (${data.provider}).`
            : "Sin clave de modelo: las muestras y el triaje heurístico igual andan. En el plugin, la explicación la escribe el agente de la sesión.",
        );
      })
      .catch(() => setStatus("No pude leer el estado del servidor."));
  }, []);

  function persistPerfil(next: Perfil) {
    setPerfil(next);
    window.localStorage.setItem(PERFIL_KEY, JSON.stringify(next));
  }

  function persistRevisiones(next: RevisionStore) {
    setRevisiones(next);
    window.localStorage.setItem(REV_KEY, JSON.stringify(next));
  }

  function choose(next: Level) {
    setLevel(next);
    window.localStorage.setItem(LEVEL_KEY, next);
    persistPerfil({ ...perfil, nivel: next });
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
        body: JSON.stringify({
          ...body,
          level,
          pedido: typeof body.pedido === "string" ? body.pedido : pedido,
          umbral,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "No pude analizar eso.");
      const next = data.report as Report;
      setReport(next);
      const auto = recorrido === "siempre" || (recorrido === "grandes" && Boolean(next.tamano?.grande));
      setVerRecorrido(auto);
      if (!window.localStorage.getItem(AVISO_KEY)) {
        window.localStorage.setItem(AVISO_KEY, "1");
        setAviso(`El recorrido está en modo ${recorrido}. En grandes se abre solo si el cambio es grande. Podés cambiarlo acá.`);
      }
    } catch (err) {
      setReport(null);
      setError(err instanceof Error ? err.message : "Falló el análisis.");
    } finally {
      setBusy(false);
    }
  }

  const visible = useMemo(() => (report ? adaptarInforme(report, perfil) : null), [report, perfil]);
  const cobertura = useMemo(() => (report ? coberturaDe(report, revisiones) : null), [report, revisiones]);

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
      <p className="muted">{resumenPerfil(perfil)}</p>

      <section className="panel">
        <p>Tu nivel de partida</p>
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
        <textarea
          value={pedido}
          onChange={(event) => setPedido(event.target.value)}
          placeholder="Opcional: qué le pediste al agente"
        />
        <p>Recorrido</p>
        <div className="row">
          {(["grandes", "siempre", "a-pedido"] as ModoRecorrido[]).map((item) => (
            <button
              key={item}
              type="button"
              className={recorrido === item ? "active" : ""}
              onClick={() => {
                setRecorrido(item);
                window.localStorage.setItem(RECORRIDO_KEY, item);
                if (report) {
                  setVerRecorrido(item === "siempre" || (item === "grandes" && Boolean(report.tamano?.grande)));
                }
              }}
            >
              {item}
            </button>
          ))}
        </div>
        <p className="muted">
          Umbrales de un cambio grande: {umbral.archivos} archivos, {umbral.lineas} líneas, {umbral.criticos} hunks críticos.
        </p>
        <div className="row">
          {(["archivos", "lineas", "criticos"] as const).map((key) => (
            <label key={key}>
              {key}{" "}
              <input
                type="number"
                min={1}
                value={umbral[key]}
                onChange={(event) => {
                  const next = { ...umbral, [key]: Math.max(1, Number(event.target.value) || 1) };
                  setUmbral(next);
                  window.localStorage.setItem(UMBRAL_KEY, JSON.stringify(next));
                }}
              />
            </label>
          ))}
        </div>
        <div className="row">
          <button
            className="primary"
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => analyze({ input })}
          >
            {busy ? "Analizando…" : "Analizá"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (!pedido.trim()) setPedido("Sumá el checkout con Stripe y el auth.");
              analyze({ sampleId: "pago", pedido: pedido.trim() || "Sumá el checkout con Stripe y el auth." });
            }}
          >
            Muestra: PR de cobro
          </button>
          <button type="button" disabled={busy} onClick={() => analyze({ sampleId: "lupa" })}>
            Código de Lupa
          </button>
        </div>
        {error ? <p className="error">{error}</p> : null}
      </section>

      {visible && report && cobertura ? (
        <section>
          <h2>{visible.title}</h2>
          <p className="muted">
            {visible.source.label} · {visible.mode} · {budget}
          </p>
          <p className="cobertura">{cobertura.texto}</p>
          {visible.tamano ? <p className="muted">{visible.tamano.texto}</p> : null}
          {aviso ? <p className="muted">{aviso}</p> : null}
          <p>{visible.summary}</p>

          <h2>Fuera de lo pedido</h2>
          {visible.pedido ? <p className="muted">Pedido: {visible.pedido}</p> : <p className="muted">No hay pedido original, así que no marqué nada fuera de alcance.</p>}
          <ul>
            {(visible.fuera || []).length ? (
              visible.fuera.map((item) => (
                <li key={item.hunkId}>
                  <a href={`#${anclaHunk(item.hunkId)}`}>
                    <code>{item.file}</code>
                  </a>{" "}
                  — {item.why}
                </li>
              ))
            ) : (
              <li>Nada quedó fuera de lo pedido.</li>
            )}
          </ul>

          <h2>Recorrido</h2>
          {!verRecorrido ? (
            <button type="button" onClick={() => setVerRecorrido(true)}>
              Ver recorrido
            </button>
          ) : (
            <ol>
              {(visible.recorrido || []).map((step) => (
                <li key={`${step.file}:${step.line}`}>
                  <strong>{step.title}</strong>
                  <p>{step.description}</p>
                  <p className="muted">
                    {step.file}:{step.line}
                  </p>
                </li>
              ))}
            </ol>
          )}

          <h2>Leé esto</h2>
          {visible.mustRead.map((item) => {
            const reviewed = Boolean(revisiones.hunks[item.huella]);
            return (
              <article className="card risk" id={anclaHunk(item.hunkId)} key={item.hunkId}>
                <p className="muted">{item.kinds.map((kind) => RISK_LABELS[kind]).join(" · ")}</p>
                <strong>
                  {item.file} · L{item.startLine}–{item.endLine}
                </strong>
                <p>{item.why}</p>
                <p>
                  <strong>Qué mirar:</strong> {item.lookFor}
                </p>
                <pre>{item.preview}</pre>
                <div className="row">
                  <button
                    type="button"
                    onClick={() =>
                      persistRevisiones(marcarRevisado(revisiones, item.huella, item.hunkId, report.changeId))
                    }
                  >
                    {reviewed ? "Revisado" : "Marcar como revisado"}
                  </button>
                  <button type="button" onClick={() => persistPerfil(marcarConocidos(perfil, item.conceptos))}>
                    Esto ya lo sé
                  </button>
                </div>
              </article>
            );
          })}

          <h2>Esto lo podés ojear</h2>
          <ul>
            {visible.skim.map((item) => (
              <li key={item.hunkId} id={anclaHunk(item.hunkId)}>
                <code>{item.file}</code> — {item.why}
              </li>
            ))}
          </ul>

          <h2>Diagrama del cambio</h2>
          <p className="muted">{visible.diagram.caption}</p>
          <Mermaid source={visible.diagram.mermaid} />

          <h2>Chequeo opcional</h2>
          <p className="muted">No hace falta para seguir. Si respondés, Lupa anota qué conceptos ya sabés.</p>
          {!showQuiz ? (
            <button type="button" onClick={() => setShowQuiz(true)}>
              Quiero 2 o 3 preguntas
            </button>
          ) : (
            <div className="panel">
              {visible.quiz.map((question, index) => (
                <fieldset key={question.question}>
                  <legend>{question.question}</legend>
                  {question.choices.map((choice, choiceIndex) => (
                    <label className="choice" key={choice}>
                      <input
                        type="radio"
                        name={`q${index}`}
                        checked={answers[index] === choiceIndex}
                        onChange={() => {
                          setAnswers((prev) => ({ ...prev, [index]: choiceIndex }));
                          persistPerfil(registrarQuiz(perfil, question.conceptos || [], choiceIndex === question.answer));
                        }}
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
