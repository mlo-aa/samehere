import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";
import { EXPENSE_CATEGORIES } from "@/domain/categories";
import { EVENT_LABEL } from "@/domain/overview";
import { STATUS_LABEL } from "@/lib/expenseUi";
import { COOKIE_MAX_AGE, LOCALE_COOKIE, negotiate, parseLocale, resolveLocale, translator } from "./index";
import { es } from "./es";

describe("locale choice", () => {
  it("parses only the supported languages", () => {
    expect(parseLocale("es")).toBe("es");
    expect(parseLocale("en")).toBe("en");
    for (const bad of ["fr", "ES", "", null, undefined]) expect(parseLocale(bad as never)).toBeNull();
  });
  it("negotiates the browser language by preference and falls back to English", () => {
    expect(negotiate("es-CR,es;q=0.9,en;q=0.8")).toBe("es");
    expect(negotiate("en-US,en;q=0.9,es;q=0.8")).toBe("en");
    expect(negotiate("fr-FR,fr;q=0.9,es;q=0.5")).toBe("es"); // the first language we speak, by q
    expect(negotiate("fr-FR,de;q=0.8")).toBe("en");
    expect(negotiate("es;q=0,en")).toBe("en"); // q=0 means "not acceptable"
    expect(negotiate(null)).toBe("en");
    expect(negotiate("")).toBe("en");
  });
  it("the cookie wins over the browser, and a junk cookie is ignored", () => {
    expect(resolveLocale("en", "es-CR")).toBe("en");
    expect(resolveLocale("es", "en-US")).toBe("es");
    expect(resolveLocale("xx", "es")).toBe("es");
    expect(resolveLocale(undefined, undefined)).toBe("en");
  });
  it("the cookie is named and kept for a year", () => {
    expect(LOCALE_COOKIE).toBe("samehere-lang");
    expect(COOKIE_MAX_AGE).toBe(31_536_000);
  });
});

describe("translator", () => {
  it("English returns the key; Spanish looks it up; placeholders are filled in both", () => {
    expect(translator("en")("Sign in")).toBe("Sign in");
    expect(translator("es")("Sign in")).toBe("Iniciar sesión");
    expect(translator("en")("Step {n} of {total}", { n: 2, total: 5 })).toBe("Step 2 of 5");
    expect(translator("es")("Step {n} of {total}", { n: 2, total: 5 })).toBe("Paso 2 de 5");
  });
  it("a missing entry falls back to the English text and a missing variable is left visible", () => {
    expect(translator("es")("A sentence nobody translated")).toBe("A sentence nobody translated");
    expect(translator("es")("Step {n} of {total}", { n: 1 })).toBe("Paso 1 de {total}");
  });
  it("the brand stays in lower case in both languages", () => {
    expect(translator("es")("Welcome to samehere")).toContain("samehere");
    for (const v of Object.values(es)) expect(v).not.toMatch(/SameHere|Samehere/);
  });
});

// ---------------------------------------------------------------- coverage: nothing ships half translated
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const sources = walk("src").filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.endsWith(path.join("i18n", "es.ts")));
const unescape = (s: string) => s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");

describe("Spanish coverage", () => {
  const literals = new Set<string>();
  for (const f of sources) {
    const text = fs.readFileSync(f, "utf8");
    for (const m of text.matchAll(/(?<![\w.])t\(\s*(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)')/g)) literals.add(unescape(m[1] ?? m[2]));
    for (const m of text.matchAll(/(?<![\w.])t\([^()\n]*?\?\?\s*"((?:[^"\\\n]|\\.)*)"/g)) literals.add(unescape(m[1]));
  }
  const keys = [...literals].filter((k) => /[A-Za-z]/.test(k));
  it("finds the translatable strings", () => expect(keys.length).toBeGreaterThan(300));
  it("every t(\"...\") literal in the app has a Spanish entry", () => expect(keys.filter((k) => !(k in es))).toEqual([]));

  it("messages the server sends to the screens have a Spanish entry too", () => {
    const files = sources.filter((f) => f.startsWith(path.join("src", "server") + path.sep) && !f.includes(`${path.sep}demo${path.sep}`) || f.startsWith(path.join("src", "app", "api")) || ["src/domain/receiptFile.ts", "src/ai/receiptReader.ts"].includes(f.split(path.sep).join("/")));
    const found = new Set<string>();
    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      for (const re of [/error:\s*"((?:[^"\\\n]|\\.)*)"/g, /reason:\s*"((?:[^"\\\n]|\\.)*)"/g, /HttpError\(\s*\d+\s*,\s*"((?:[^"\\\n]|\\.)*)"/g, /new \w*Error\(\s*"((?:[^"\\\n]|\\.)*)"/g, /new \w*Error\([^()"]*,\s*"((?:[^"\\\n]|\\.)*)"/g]) {
        for (const m of text.matchAll(re)) { const k = m[1].replace(/\\"/g, '"'); if (k.length >= 12 && k.includes(" ") && !k.includes("${")) found.add(k); }
      }
    }
    const internal = new Set(["Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY)", "length out of range", "contains links or markup", "No AI provider is configured", "provider failed", "transaction failed on-chain", "Units cannot be negative", "This proposal is not a plain payment: it calls another program", "Invalid login credentials", "User already registered", "email rate limit exceeded"]);
    expect([...found].filter((k) => !(k in es) && !internal.has(k))).toEqual([]);
  });

  it("categories, event labels, statuses and action results are translated", () => {
    const extra = [...EXPENSE_CATEGORIES, ...Object.values(EVENT_LABEL), ...Object.values(STATUS_LABEL), "Proposal created", "Approval sent", "Rejection sent", "Request declined", "Payment executed", "Payment verified", "Still checking the payment on-chain", BRAND.tagline];
    expect(extra.filter((k) => k !== "venue" && !(k in es))).toEqual([]);
    expect("venue" in es).toBe(true);
  });
  it("placeholders match in both languages", () => {
    const names = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    expect(Object.entries(es).filter(([k, v]) => names(k) !== names(v)).map(([k]) => k)).toEqual([]);
  });
  it("Spanish never leaves an entry empty or identical by accident (except proper nouns)", () => {
    const same = Object.entries(es).filter(([k, v]) => k === v).map(([k]) => k);
    expect(same.filter((k) => !["Solana devnet", "Stellar testnet", "Blockchain", "Multisig", "Passkeys", "Logo"].includes(k))).toEqual([]);
    expect(Object.values(es).every((v) => v.trim().length > 0)).toBe(true);
  });
});
