---
description: Muestra o configura el recorrido de Lupa
argument-hint: "[grandes|siempre|a-pedido]"
---

Si el usuario pasó `grandes`, `siempre` o `a-pedido`, guardalo con:

```
"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" config recorrido $ARGUMENTS
```

Si no pasó un modo, corré `"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" recorrido` y mostrale la ruta de `.tours/lupa.tour`.

El modo por defecto es `grandes`: el recorrido se abre solo si el cambio toca 4 o más archivos, suma 150 o más líneas, o tiene 3 o más hunks críticos. Los umbrales se cambian con `config umbral archivos|lineas|criticos`.
