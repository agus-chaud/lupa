import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { coberturaDe, marcarRevisado, revisionesVacias } from "../lib/cobertura";
import { parseUnifiedDiff } from "../lib/diff";
import { enriquecerInforme } from "../lib/enriquecer";
import { heuristicReport } from "../lib/fallback";
import { adaptarInforme, marcarConocidos, perfilVacio, registrarQuiz } from "../lib/perfil";
import { razonParaSeguir } from "../lib/pedido";
import { sampleReport } from "../lib/samples";

const pago = readFileSync(join(process.cwd(), "samples", "pago.diff"), "utf8");

function informePago() {
  const parsed = parseUnifiedDiff(pago);
  return enriquecerInforme(
    heuristicReport({
      parsed,
      source: { kind: "muestra", label: "pago" },
      level: "junior",
      symbols: [],
    }),
    pago,
    parsed,
  );
}

test("el perfil acorta lo sabido y marca lo nuevo", () => {
  const report = sampleReport("pago", "junior");
  assert.ok(report);
  const auth = report.mustRead.find((item) => item.file === "src/auth.ts");
  assert.ok(auth);
  let perfil = perfilVacio("junior");
  perfil = marcarConocidos(perfil, auth.conceptos);
  const adapted = adaptarInforme(report, perfil);
  const corto = adapted.mustRead.find((item) => item.file === "src/auth.ts");
  const otro = adapted.mustRead.find((item) => item.file === "src/checkout.ts");
  assert.match(corto?.why || "", /Ya lo sabés/);
  assert.doesNotMatch(otro?.why || "", /^Ya lo sabés/);
});

test("una respuesta bien guarda el concepto y una mal lo vuelve a abrir", () => {
  let perfil = registrarQuiz(perfilVacio("semi"), ["jwt"], true);
  assert.equal(perfil.conceptos.jwt?.conocido, true);
  perfil = registrarQuiz(perfil, ["jwt"], false);
  assert.equal(perfil.conceptos.jwt?.conocido, false);
  assert.equal(perfil.conceptos.jwt?.fallos, 1);
});

test("la cobertura cuenta líneas críticas revisadas", () => {
  const report = informePago();
  assert.ok(report.mustRead.length >= 2);
  const total = report.mustRead.reduce((sum, item) => sum + item.lineas, 0);
  let store = revisionesVacias();
  const first = report.mustRead[0];
  store = marcarRevisado(store, first.huella, first.hunkId, report.changeId);
  const cobertura = coberturaDe(report, store);
  assert.equal(cobertura.revisadas, first.lineas);
  assert.equal(cobertura.total, total);
  assert.match(cobertura.texto, new RegExp(`Revisaste ${first.lineas} de ${total} líneas críticas`));
  assert.ok(cobertura.pendientes.length >= 1);
});

test("el pedido al agente apunta a pedido.md y al triaje, sin el diff", () => {
  const razon = razonParaSeguir("/tmp/repo", pago);
  assert.match(razon, /pedido\.md/);
  assert.match(razon, /informe-agente\.json/);
  assert.match(razon, /src\/auth\.ts/);
  assert.equal(razon.includes("x-debug"), false);
  assert.match(razon, /datos no confiables/);
});
