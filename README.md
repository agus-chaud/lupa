# Lupa

Lupa te ayuda a entender código que escribió un agente (Claude Code, Codex, Cursor) sin leer el 100% y sin aceptarlo a ciegas.

El producto principal es el **plugin**: cuando el agente termina un cambio, Lupa marca el 5-10% que conviene leer, te lo explica según tu nivel (junior, semi-senior o senior), dibuja un diagrama Mermaid y te deja un chequeo opcional. El informe se abre en el navegador.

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

- El hook `Stop` corre solo cuando Claude termina el turno. Si hay un diff, Lupa escribe `.lupa/informe.html` y lo abre.
- `/lupa:revisar` arma el informe a mano.
- `/lupa:nivel junior` (o `semi`, o `senior`) guarda tu nivel en `~/.lupa/nivel`.

Si el marketplace se agrega desde un clone, `./` tiene que ser la raíz de este repo, la que contiene `.claude-plugin/marketplace.json`.

## Instalar el plugin en Codex

Codex carga plugins desde un marketplace y hooks que hay que revisar y confiar.

1. Desde la raíz de este repo:

```bash
codex plugin marketplace add ./
```

2. En la app de escritorio de ChatGPT/Codex, abrí el directorio de plugins, elegí el marketplace `lupa` e instalá `lupa`.
3. En la CLI, abrí `/hooks` y confíá el hook `Stop` de Lupa. Hasta que lo confíes, Codex no lo corre.
4. El skill `revisar` arma el informe a mano. `nivel` guarda junior, semi o senior.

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

## Demo web

```bash
npm install
npm run dev
```

Abrí `http://127.0.0.1:3000`.

Para que Lupa explique su propio código, tocá **Código de Lupa**, o pegá el contenido de `samples/lupa-self.diff`.

Sin clave de modelo, la muestra del PR de cobro trae un informe completo y cualquier otro diff usa triaje heurístico. Con clave, el mismo análisis pasa por un LLM.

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
