# Lupa

Lupa te ayuda a entender código que escribió un agente (Claude Code, Codex, Cursor) sin leer el 100% y sin aceptarlo a ciegas.

El producto principal es el **plugin**: cuando el agente termina un cambio, Lupa marca el 5-10% que conviene leer, le pide a la misma sesión que lo explique, dibuja un diagrama Mermaid y te deja un chequeo opcional. El nivel es el punto de partida; el perfil local acorta lo que ya sabés. El informe se abre en el navegador.

La web es solo una demo fina para probar desde el celular: pegás un repo, un PR o un diff y ves el mismo informe.

El núcleo de análisis vive en `lib/` y lo usan el CLI `lupa`, los plugins de Claude Code, Codex y Cursor, y la demo.

## Qué mira

- Seguridad y auth
- Datos y persistencia, incluidos pipelines: overwrite de Spark/Delta, DROP/TRUNCATE, cambios de dbt y de DAGs de Airflow
- Plata y pagos
- Efectos externos: red, archivos, borrados
- Concurrencia
- Lógica nueva o poco obvia

El resto queda marcado para ojear, con una línea de por qué.

## Instalar el plugin en Claude Code

Hace falta Node 20 o superior, y el comando `node` tiene que estar en el `PATH`. Si falta o es más viejo, `scripts/lupa.sh` corta con un mensaje claro. La licencia del proyecto está en [LICENSE](./LICENSE).

Desde la carpeta de este repo:

```bash
claude plugin marketplace add ./
claude plugin install lupa@lupa
```

O, para una sola sesión, sin instalar:

```bash
claude --plugin-dir ./plugins/lupa-claude
```

Después, en la sesión:

- El hook `Stop` corre solo cuando Claude termina el turno. Si hay un diff, Lupa no llama a ninguna API: le pide a **la misma sesión** que escriba el informe. Claude Code sigue el turno cuando el hook devuelve `decision: "block"` y un `reason`. Ese texto lleva el índice de hunks y la ruta de `.lupa/pedido.md`, que tiene el diff, el triaje y la plantilla. El agente escribe `.lupa/informe-agente.json` y Lupa lo renderiza.
- `/lupa:revisar` hace el mismo pedido a mano: preparar, dejar que la sesión escriba el JSON, renderizar.
- `/lupa:nivel junior` (o `semi`, o `senior`) guarda el nivel de partida en `~/.lupa/perfil.json`.
- `/lupa:cobertura` muestra cuántas líneas críticas revisaste.
- `/lupa:recorrido grandes|siempre|a-pedido` cambia cuándo se abre el recorrido. El valor por defecto es `grandes`.

Si el marketplace se agrega desde un clone, `./` tiene que ser la raíz de este repo, la que contiene `.claude-plugin/marketplace.json`.

## Instalar el plugin en Codex

Codex carga plugins desde un marketplace y hooks que hay que revisar y confiar.

1. Desde la raíz de este repo:

```bash
codex plugin marketplace add ./
```

2. En la app de escritorio de ChatGPT/Codex, abrí el directorio de plugins, elegí el marketplace `lupa` e instalá `lupa`.
3. En la CLI, abrí `/hooks` y confíá el hook `Stop` de Lupa. Hasta que lo confíes, Codex no lo corre.
4. El skill `revisar` arma el informe a mano. Codex, igual que Claude Code, sigue el turno si el hook `Stop` devuelve `{"decision":"block","reason":"..."}`. Lupa usa ese `reason` para pedirle a la sesión el JSON del informe. No hace falta API key.
5. El skill `nivel` guarda junior, semi o senior. El skill `cobertura` muestra la revisión. El skill `recorrido` cambia el modo del recorrido.

## Instalar en Cursor y Grok Build

Hace falta Node 20 o superior.

El plugin de Cursor y de la ventana de agentes de Grok Build vive en `plugins/lupa-cursor`. El `dist/` ya viene armado, así que no hace falta `npm install`. Copialo a la carpeta de plugins locales y recargá la ventana:

```bash
mkdir -p ~/.cursor/plugins/local
cp -R plugins/lupa-cursor ~/.cursor/plugins/local/lupa
```

Después, en Cursor o en Grok Build: Developer: Reload Window. Los comandos `revisar`, `recorrido`, `nivel` y `cobertura` aparecen en el plugin. Si el cliente no reemplaza `${CURSOR_PLUGIN_ROOT}` dentro de un comando, el comando usa la ruta que el primer hook deja en `~/.lupa/ruta-cursor`. Lo mismo hace Codex con `~/.lupa/ruta-codex`.

Si preferís hooks de proyecto, sin instalar el plugin:

```bash
mkdir -p .cursor
cp plugins/lupa-cursor/hooks/hooks.json .cursor/hooks.json
```

Cambiá `${CURSOR_PLUGIN_ROOT}` por la ruta absoluta de `plugins/lupa-cursor`.

- `beforeSubmitPrompt` guarda el pedido y responde `{"continue": true}`. Si no, Cursor no manda el prompt.
- `stop` pide el informe solo con `followup_message`. No hace falta API key.
- `beforeShellExecution` avisa si un `git commit` deja líneas críticas sin revisar, también cuando el comando trae opciones como `git -c ... commit`. En modo `bloquear`, niega el comando.
- En Claude Code, Codex y la terminal de Grok Build, el modo `bloquear` niega el commit con el esquema de cada cliente.

En la terminal de Grok Build, generá el hook con la ruta absoluta del script. Desde este repo, pasale la carpeta de tu proyecto:

```bash
npm run hook-grok -- /ruta/a/tu/proyecto
```

También podés correrlo desde tu proyecto con `npm --prefix /ruta/a/lupa run hook-grok`. Eso escribe `.grok/hooks/lupa.json` en tu proyecto, con la ruta absoluta de `plugins/lupa-cursor/scripts/lupa.sh`. El archivo de ejemplo en `plugins/lupa-cursor/grok/lupa.json` trae un marcador y no sirve copiado tal cual: Grok resuelve las rutas relativas respecto del JSON, no respecto de la raíz del repo. Después confiá la carpeta con `/hooks-trust`. La terminal también lee `.cursor/hooks.json`, así que en un mismo proyecto usá uno solo de los dos: con los dos, Lupa correría dos veces en cada evento. El soporte de la terminal es experimental: según su [doc de hooks](https://docs.grok.com/build/features/hooks), solo `PreToolUse` y `UserPromptSubmit` pueden frenar algo, así que el `Stop` no puede seguir el turno. Ahí Lupa renderiza en el momento el triaje heurístico, sin la explicación del agente. Para la explicación, usá el comando `revisar`.

Si preferís no instalar el plugin, podés apuntar un hook de usuario. En `~/.codex/hooks.json`:

```json
{
  "hooks": {
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "/ruta/a/este/repo/plugins/lupa-codex/scripts/lupa.sh hook",
            "timeout": 90
          }
        ]
      }
    ]
  }
}
```

Después confíá ese hook con `/hooks`.

## CLI

```bash
npm install
npx tsx cli/lupa.ts nivel semi
npx tsx cli/lupa.ts revisar --diff samples/pago.diff --open
```

`revisar` sin `--diff` toma los cambios locales del repo: primero lo no commiteado, si no los commits de la rama, si no el último commit.

En la terminal, sin una sesión de agente, `revisar` deja el triaje heurístico. Si exportás `LUPA_USAR_CLAVE=1` y hay una clave, usa el modelo como respaldo.

```bash
npx tsx cli/lupa.ts preparar
# la sesión escribe .lupa/informe-agente.json
npx tsx cli/lupa.ts renderizar --open
npx tsx cli/lupa.ts marcar "src/auth.ts#1"
npx tsx cli/lupa.ts cobertura
npx tsx cli/lupa.ts precommit --instalar
npx tsx cli/lupa.ts config precommit bloquear
npx tsx cli/lupa.ts config recorrido grandes
npx tsx cli/lupa.ts config abrir grandes
npx tsx cli/lupa.ts config umbral lineas 150
npx tsx cli/lupa.ts recorrido
```

El perfil vive en `~/.lupa/perfil.json`. El botón **Esto ya lo sé** y las respuestas del chequeo marcan conceptos. La próxima explicación acorta lo que ya sabés y se explaya en lo nuevo. El nivel sigue siendo el punto de partida.

Cada hunk crítico se puede marcar como revisado. Lupa guarda eso por huella del hunk en `.lupa/revisiones.json` y muestra algo como `Revisaste 4 de 6 líneas críticas`. El informe del plugin se abre en `http://127.0.0.1` para que esos botones escriban en disco.

El chequeo de pre-commit se instala solo en el primer hook o en el primer `revisar`. Lupa deja una sola línea marcada con `# lupa-precommit` y, la primera vez, avisa por stderr qué instaló. Por defecto avisa y no bloquea: si el chequeo falla, el commit sigue. Si desinstalás o movés el plugin, la línea no encuentra el script y el commit sigue igual. `lupa config precommit bloquear` hace fallar el commit cuando quedan líneas críticas. `lupa config precommit apagado` saca solo la línea de Lupa. `avisar` lo vuelve a dejar en aviso.

Lupa instala el hook solo dentro de un repo git, en la carpeta de hooks del repo, aunque el agente trabaje en una subcarpeta o en un worktree. Si el repo usa `core.hooksPath` (por ejemplo, con husky), git no lee `.git/hooks`: Lupa no escribe nada y avisa una vez. Para sumarlo, agregá `lupa precommit` a tu hook de pre-commit.

El pre-commit cuenta lo que ya juzgó el último informe, el del agente si lo hubo. La heurística solo decide sobre lo que el informe nunca vio. Una revisión se guarda por archivo y contenido, así que sigue valiendo con staging parcial. Todo hunk que pida el pre-commit se puede marcar con `lupa marcar`, aunque no esté en el informe.

El informe del plugin se abre en `http://127.0.0.1` con un token local. El diff que mira Lupa no incluye `.lupa/` ni `.tours/`. Lupa agrega `.lupa/` y `.tours/lupa.tour` a `.git/info/exclude` en el primer uso, así un `git add -A` no sube tus prompts ni los informes. No toca tu `.gitignore`.

En los hooks, Lupa mira solo lo que cambió en el turno: el working tree, o los commits que hizo el agente desde que mandaste el prompt. De los archivos no trackeados, entran solo los que se crearon o cambiaron durante el turno. Nunca pide un informe de commits viejos.

Lupa le pide el informe al agente solo si el cambio tiene hunks críticos, trampas, archivos en un lenguaje sin reglas o es grande. Un cambio chico sin nada de eso se queda con el triaje heurístico, sin turno extra. En Claude Code deja una línea en el chat. El informe se abre en el navegador solo en cambios grandes. Cambialo con `lupa config abrir nunca|grandes|siempre`.

El pedido que le manda Lupa al agente lleva la ruta de `.lupa/pedido.md` y el índice de hunks, no el diff. En Codex ese texto llega como si fuera un prompt tuyo, y un archivo del diff podría traer instrucciones. `lupa revisar` a mano sí cae a los commits desde `main` o al último commit si el árbol está limpio.

El informe marca **Fuera de lo pedido** cuando el cambio toca archivos, refactors o extras que el pedido original no menciona. En el plugin, Lupa lee ese pedido del hook de prompt o del transcript, y compara solo contra el pedido del turno actual de esa sesión. En la demo, lo pegás en el campo opcional.

Las trampas silenciosas siempre cuentan como líneas críticas: tests borrados o salteados, aserciones más flojas, `eslint-disable`, `@ts-ignore`, `noqa` y parientes, dependencias nuevas, y cambios de config, CI o variables de entorno. Los nombres de esos silencios son los de ESLint, TypeScript, Ruff/flake8, golangci-lint y Biome. No empaquetamos esos linters: el diff no trae el proyecto entero.

El recorrido queda en `.tours/lupa.tour`, formato CodeTour, y también como pasos en el informe. El modo por defecto es `grandes`: se abre solo si el cambio toca 4 o más archivos, suma 150 o más líneas (sin lockfiles, generados ni renombres puros), o tiene 3 o más hunks críticos, trampas incluidas. El informe dice por qué contó como grande. `siempre` lo abre en cada cambio. `a-pedido` no lo abre solo. El primer informe menciona el ajuste.

## Demo web

```bash
npm install
npm run dev
```

Abrí `http://127.0.0.1:3000`.

Para que Lupa explique su propio código, tocá **Código de Lupa**, o pegá el contenido de `samples/lupa-self.diff`.

La muestra **PR de cobro** usa el pedido `Sumá el checkout con Stripe y el auth.` si no pegaste otro. Ahí vas a ver **Fuera de lo pedido**, las trampas del test salteado, el `eslint-disable` y Stripe, y el motivo por el que el cambio cuenta como grande. El recorrido arranca en `grandes`. El primer informe menciona el ajuste.

Sin clave de modelo, la muestra del PR de cobro trae un informe completo y cualquier otro diff usa triaje heurístico. La clave es un respaldo de la demo, no un requisito del plugin. Con clave, el mismo análisis pasa por un LLM.

En la demo, el perfil queda en `localStorage` (`lupa.perfil`), las revisiones en `lupa.revisiones`, y el modo y los umbrales del recorrido en `lupa.recorrido` y `lupa.umbral`.

Variables que lee el servidor, nunca el navegador:

- `OPENAI_API_KEY`
- `XAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GROQ_API_KEY`
- `GITHUB_TOKEN` (opcional, para el límite de uso de GitHub)

La demo solo baja diffs de GitHub público.

Dónde se puede hostear: la demo usa la puerta de identidad de Cursor, así que está pensada para publicarse como app de Cursor. En `npm run dev` entra un usuario simulado. En un servidor propio (Docker, Fly, `next start`) ese usuario simulado no entra salvo que definas `LUPA_DEMO_SIN_LOGIN=1`: ahí la demo queda abierta a cualquiera, con un límite de 20 análisis cada 10 minutos por IP y 200 en total, en memoria. En Vercel sin la puerta de Cursor, todo pedido da 401.

## Desarrollo

```bash
npm test
npm run bundle
npm run build
npm run hook-grok
```

`npm run bundle` empaqueta el CLI dentro de `plugins/lupa-claude/dist`, `plugins/lupa-codex/dist` y `plugins/lupa-cursor/dist`.

## Gentle-AI

El repo trae la config de [Gentle-AI](https://github.com/Gentleman-Programming/gentle-ai) en el workspace, para que Cursor, Claude Code y Codex sigan Organic Driven Development con test-first por defecto.

Archivos:
- `.cursor/rules/gentle-ai.mdc`, `.cursor/agents/` y `.cursor/skills/`
- `.claude/CLAUDE.md`, `.claude/settings.json`, `.claude/agents/`, `.claude/skills/` y `.claude/output-styles/`
- `.codex/AGENTS.md` y `.codex/skills/`

No incluye estado de tu máquina (`~/.gentle-ai`, memoria de Engram ni claves).

Para instalar el CLI y refrescar esos archivos:

```bash
curl -fsSL https://raw.githubusercontent.com/Gentleman-Programming/gentle-ai/main/scripts/install.sh | bash
gentle-ai install \
  --agent cursor,claude-code,codex \
  --component skills,persona \
  --skill go-testing,skill-creator,skill-improver,skill-registry,chained-pr,cognitive-doc-design,work-unit-commits \
  --preset custom \
  --scope workspace
```

`--scope workspace` escribe en este repo. Sin ese flag, Gentle-AI configura tu home.

## Licencias

El código de Lupa está bajo la licencia MIT. Ver [LICENSE](./LICENSE).

Las piezas de terceros están en [THIRD_PARTY.md](./THIRD_PARTY.md).

## Licencia

Lupa es software de código abierto bajo la licencia MIT. Ver [LICENSE](./LICENSE).
