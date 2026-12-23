import { createHmac, timingSafeEqual } from "node:crypto";

// Le type est signé avec les données : un cookie émis pour un usage ne peut pas
// être présenté à la place d'un autre (ex. cookie OIDC comme session).
export type TokenType = "session" | "oidc" | "rejected_login";

interface TokenEnvelope<T> {
  typ: TokenType;
  /** Échéance, en secondes depuis l'epoch. */
  exp: number;
  data: T;
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error(
      "SESSION_SECRET manquant ou trop court (16 caractères minimum).",
    );
  }
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function nowInSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

export function encodeToken<T>(typ: TokenType, data: T, exp: number): string {
  const envelope: TokenEnvelope<T> = { typ, exp, data };
  const payload = Buffer.from(JSON.stringify(envelope), "utf8").toString(
    "base64url",
  );
  return `${payload}.${sign(payload)}`;
}

/** null si la signature, le type ou l'échéance ne sont pas valides. */
export function decodeToken<T>(
  typ: TokenType,
  token: string,
): { data: T; exp: number } | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const envelope = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<TokenEnvelope<T>>;
    if (envelope.typ !== typ || !envelope.data) return null;
    if (typeof envelope.exp !== "number" || envelope.exp <= nowInSeconds()) {
      return null;
    }
    return { data: envelope.data, exp: envelope.exp };
  } catch {
    return null;
  }
}
