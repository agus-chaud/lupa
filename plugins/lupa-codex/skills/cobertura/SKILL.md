---
name: cobertura
description: Muestra cuántas líneas críticas del informe de Lupa ya se revisaron, e instala o configura el chequeo de pre-commit.
---

Corré `"${PLUGIN_ROOT}/scripts/lupa.sh" cobertura` y mostrá el resultado. Si `${PLUGIN_ROOT}` no está, usá `${CLAUDE_PLUGIN_ROOT}`.

- Instalar el chequeo: `lupa.sh precommit --instalar`
- Que solo avise: `lupa.sh config precommit avisar`
- Que bloquee el commit: `lupa.sh config precommit bloquear`
- Que se apague: `lupa.sh config precommit apagado`
