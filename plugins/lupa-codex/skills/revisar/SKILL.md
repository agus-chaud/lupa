---
name: revisar
description: Arma el informe de Lupa sobre el diff actual y lo abre. Usalo cuando el usuario pida revisar, entender o triar el último cambio.
---

Corré este comando en la raíz del repo y mostrale al usuario la ruta del informe. No reescribas el análisis.

```
"${PLUGIN_ROOT}/scripts/lupa.sh" revisar --open
```

Si `${PLUGIN_ROOT}` no está definido, usá `${CLAUDE_PLUGIN_ROOT}`. Si el usuario pidió un nivel, agregá `--nivel junior`, `--nivel semi` o `--nivel senior`.
