---
name: cobertura
description: Muestra cuántas líneas críticas ya revisaste y configura el pre-commit
---

Antes de empezar: el script es `"${CURSOR_PLUGIN_ROOT}/scripts/lupa.sh"`. Si esa ruta no existe (porque la variable llegó vacía), usá la ruta que está en `~/.lupa/ruta-cursor`, que Lupa deja ahí en el primer hook.

Corré `"${CURSOR_PLUGIN_ROOT}/scripts/lupa.sh" cobertura`.

El aviso de pre-commit se instala solo en el primer uso y por defecto avisa. Para bloquear: `config precommit bloquear`. Para apagarlo: `config precommit apagado`. Para que solo avise: `config precommit avisar`.
