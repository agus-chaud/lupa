// La demo corre detrás de la puerta de identidad de Cursor. Fuera de Cursor o Vercel, cursor/identity.js
// (generado, no se edita) deja entrar a todos como un usuario simulado. Eso sirve en `next dev`, pero un
// servidor propio quedaría abierto y gastando las claves del dueño. Este módulo decide si se acepta.

export interface IdentidadDemo {
  sub: string;
  simulated?: boolean;
}

// En producción, el usuario simulado entra solo si el dueño lo habilita a propósito.
export function aceptarIdentidad(identity: IdentidadDemo, env: Record<string, string | undefined> = process.env): boolean {
  if (!identity.simulated) return true;
  if (env.NODE_ENV !== "production") return true;
  return env.LUPA_DEMO_SIN_LOGIN === "1";
}

function ipDe(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return (first || request.headers.get("x-real-ip") || "sin-ip").slice(0, 64);
}

// Con usuario simulado todos comparten el mismo sub: el límite va por IP.
export function claveLimite(identity: IdentidadDemo, request: Request): string {
  return identity.simulated ? `simulado:${ipDe(request)}` : identity.sub;
}
