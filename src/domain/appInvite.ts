// App-generated invitations. Pure helpers (Node crypto only). An invitation token is an 8-character code followed by a random secret:
//   - the LINK carries the whole token (code + secret);
//   - the person can also type just the CODE ("Tengo un código").
// Only SHA-256 hashes are stored. The code alone is enough to redeem (it is single use, expires in 7 days and the endpoints are rate limited).
import { createHash, randomBytes, randomInt } from "node:crypto";

/** No 0/O/1/I/L: the code is read aloud and typed by hand. 31 symbols ^ 8 = ~39 bits. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 8;
export const SECRET_LENGTH = 32;
export const INVITE_TTL_DAYS = 7;
export const INVITE_TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;

export const newCode = (): string => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");
export const newSecret = (): string => randomBytes(24).toString("base64url").slice(0, SECRET_LENGTH);

/** Uppercase, spaces and dashes removed ("ab3d-k7mp" -> "AB3DK7MP"): what people type is forgiven. */
export const normalizeCode = (raw: string): string => raw.toUpperCase().replace(/[\s-]/g, "");
export const isCode = (v: string): boolean => new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(v);
export const isToken = (v: string): boolean => new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}[A-Za-z0-9_-]{${SECRET_LENGTH}}$`).test(v);

export interface NewAppInvite { code: string; token: string; codeHash: string; tokenHash: string }
export function mintAppInvite(): NewAppInvite {
  const code = newCode();
  const token = `${code}${newSecret()}`;
  return { code, token, codeHash: sha256(code), tokenHash: sha256(token) };
}
export const sha256 = (v: string): string => createHash("sha256").update(v).digest("hex");

/** What a person pasted or typed: a whole token (from the link) or just the code. Null when it is neither. */
export function parseInviteInput(raw: string): { kind: "token"; code: string; token: string } | { kind: "code"; code: string } | null {
  const v = raw.trim();
  if (isToken(v)) return { kind: "token", code: v.slice(0, CODE_LENGTH), token: v };
  const code = normalizeCode(v);
  return isCode(code) ? { kind: "code", code } : null;
}

export const appInviteLink = (baseUrl: string, token: string): string => `${baseUrl.replace(/\/+$/, "")}/invite/${token}`;
export const inviteExpiry = (now: number = Date.now()): string => new Date(now + INVITE_TTL_MS).toISOString();
/** Shown as "ABCD-EFGH". */
export const prettyCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;
