---
description: Arma el informe de Lupa sobre el diff actual y lo abre
argument-hint: "[junior|semi|senior]"
---

Corré este comando en la raíz del repo y mostrale al usuario la ruta del informe. No reescribas el análisis: el informe ya está en el HTML.

```
"${CLAUDE_PLUGIN_ROOT}/scripts/lupa.sh" revisar --open $ARGUMENTS
```

Si el usuario pasó un nivel (`junior`, `semi` o `senior`), agregalo como `--nivel`. Si no hay diff, decilo en una línea.
