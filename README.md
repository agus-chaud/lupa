# Lupa

Lupa te ayuda a entender código que escribió un agente (Claude Code, Codex, Cursor) sin leer el 100% y sin aceptarlo a ciegas.

El producto principal es el **plugin**: cuando el agente termina un cambio, Lupa marca el 5-10% que conviene leer, le pide a la misma sesión que lo explique, dibuja un diagrama Mermaid y te deja un chequeo opcional. El nivel es el punto de partida; el perfil local acorta lo que ya sabés. El informe se abre en el navegador.

La web es solo una demo fina para probar desde el celular: pegás un repo, un PR o un diff y ves el mismo informe.

El núcleo de análisis vive en `lib/` y lo usan el CLI `lupa`, los dos plugins y la demo.

## Qué mira

- Seguridad y auth
- Datos y persistencia
- Plata y pagos
- Efectos externos: red, archivos, borrados
- Concurrencia
- Lógica nueva o poco obvia

El resto queda marcado para ojear, con una línea de por qué.

## Instalar el plugin en Claude Code

Hace falta Node 20 o superior.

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

- El hook `Stop` corre solo cuando Claude termina el turno. Si hay un diff, Lupa no llama a ninguna API: le pide a **la misma sesión** que escriba el informe. Claude Code sigue el turno cuando el hook devuelve `decision: "block"` y un `reason`. Ese texto, más `.lupa/pedido.md`, lleva el diff, el triaje y la plantilla. El agente escribe `.lupa/informe-agente.json` y Lupa lo renderiza.
- `/lupa:revisar` hace el mismo pedido a mano: preparar, dejar que la sesión escriba el JSON, renderizar.
- `/lupa:nivel junior` (o `semi`, o `senior`) guarda el nivel de partida en `~/.lupa/perfil.json`.
- `/lupa:cobertura` muestra cuántas líneas críticas revisaste.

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
5. El skill `nivel` guarda junior, semi o senior. El skill `cobertura` muestra la revisión y puede instalar el chequeo de commit.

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
```

El perfil vive en `~/.lupa/perfil.json`. El botón **Esto ya lo sé** y las respuestas del chequeo marcan conceptos. La próxima explicación acorta lo que ya sabés y se explaya en lo nuevo. El nivel sigue siendo el punto de partida.

Cada hunk crítico se puede marcar como revisado. Lupa guarda eso por huella del hunk en `.lupa/revisiones.json` y muestra algo como `Revisaste 4 de 6 líneas críticas`. El informe del plugin se abre en `http://127.0.0.1` para que esos botones escriban en disco.

El chequeo de pre-commit es opcional. Por defecto solo avisa si quedan líneas críticas sin revisar. `config precommit bloquear` hace que el commit falle. El hook `PreToolUse` avisa si el agente corre `git commit` con líneas pendientes; no bloquea, porque Claude Code y Codex no usan el mismo JSON para denegar.

## Demo web

```bash
npm install
npm run dev
```

Abrí `http://127.0.0.1:3000`.

Para que Lupa explique su propio código, tocá **Código de Lupa**, o pegá el contenido de `samples/lupa-self.diff`.

Sin clave de modelo, la muestra del PR de cobro trae un informe completo y cualquier otro diff usa triaje heurístico. La clave es un respaldo de la demo, no un requisito del plugin. Con clave, el mismo análisis pasa por un LLM.

En la demo, el perfil queda en `localStorage` (`lupa.perfil`) y las revisiones en `lupa.revisiones`.

Variables que lee el servidor, nunca el navegador:

- `OPENAI_API_KEY`
- `XAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GROQ_API_KEY`
- `GITHUB_TOKEN` (opcional, para el límite de uso de GitHub)

La demo solo baja diffs de GitHub público.

## Desarrollo

```bash
npm test
npm run bundle
npm run build
```

`npm run bundle` empaqueta el CLI dentro de `plugins/lupa-claude/dist` y `plugins/lupa-codex/dist`.

## Licencias

Ver [THIRD_PARTY.md](./THIRD_PARTY.md).
