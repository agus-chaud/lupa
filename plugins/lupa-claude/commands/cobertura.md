---
description: Muestra cuántas líneas críticas del informe de Lupa ya revisaste
---

Corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" cobertura` y mostrale el resultado al usuario.

Si pide instalar el chequeo de commit, corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" precommit --instalar`.
Si pide que el commit se bloquee, corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" config precommit bloquear`.
Si pide que solo avise, corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" config precommit avisar`.
Si pide apagarlo, corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" config precommit apagado`.
