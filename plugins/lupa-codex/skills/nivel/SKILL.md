---
name: nivel
description: Guarda el nivel de explicación de Lupa. Usalo cuando el usuario diga que es junior, semi-senior o senior.
---

Antes de empezar: el script es `"${PLUGIN_ROOT}/scripts/lupa.sh"`. Si esa ruta no existe (porque la variable llegó vacía), usá la ruta que está en `~/.lupa/ruta-codex`, que Lupa deja ahí en el primer hook.

Guardá el nivel con:

```
"${PLUGIN_ROOT}/scripts/lupa.sh" nivel NIVEL
```

`NIVEL` tiene que ser `junior`, `semi` o `senior`. Confirmá el valor guardado.
