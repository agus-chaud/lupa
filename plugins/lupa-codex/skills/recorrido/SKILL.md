---
name: recorrido
description: Muestra el recorrido de Lupa o cambia el modo grandes, siempre o a-pedido.
---

Si el usuario pidió un modo, guardalo con `"${PLUGIN_ROOT}/scripts/lupa.sh" config recorrido grandes|siempre|a-pedido`. Si `${PLUGIN_ROOT}` no está, usá `${CLAUDE_PLUGIN_ROOT}`.

Si pidió un umbral, usá `config umbral archivos|lineas|criticos N`.

Si solo quiere ver el recorrido, corré `lupa.sh recorrido` y mostrá la ruta. El archivo CodeTour está en `.tours/lupa.tour`.

El valor por defecto es `grandes`.
