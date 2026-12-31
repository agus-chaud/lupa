export type Identity =
  | {
      verified: true;
      sub: string;
      email: string;
      name: string;
      kind: "person" | "key";
      simulated?: boolean;
      token: string;
    }
  | { verified: false; reason: string };

export function getIdentity(request: Request): Promise<Identity>;
export function requireIdentity(
  request: Request,
): Promise<Extract<Identity, { verified: true }> | Response>;
