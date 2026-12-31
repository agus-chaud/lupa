---
name: recorrido
description: Muestra o configura el recorrido de Lupa
---

Antes de empezar: el script es `"${CURSOR_PLUGIN_ROOT}/scripts/lupa.sh"`. Si esa ruta no existe (porque la variable llegó vacía), usá la ruta que está en `~/.lupa/ruta-cursor`, que Lupa deja ahí en el primer hook.

Si pediste `grandes`, `siempre` o `a-pedido`, guardalo con `"${CURSOR_PLUGIN_ROOT}/scripts/lupa.sh" config recorrido MODO`.

Si pediste un umbral, usá `config umbral archivos|lineas|criticos N`.

Si no, corré `"${CURSOR_PLUGIN_ROOT}/scripts/lupa.sh" recorrido` y mostrá `.tours/lupa.tour`.

El valor por defecto es `grandes`.
