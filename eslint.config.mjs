import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const CHAIN_PKGS = ["@solana/*", "@sqds/*", "@stellar/*"];
const chainMessage = (allowed) =>
  `Chain SDKs are only allowed inside src/chain/${allowed}/. Go through the port in src/chain/port.ts (CLAUDE.md section 4).`;
// Dynamic import() and require() are not covered by no-restricted-imports, so they are blocked by syntax.
const chainSyntax = (re) => [
  { selector: `ImportExpression[source.value=/${re}/]`, message: "Chain SDKs cannot be imported dynamically outside their adapter folder." },
  { selector: `CallExpression[callee.name='require'][arguments.0.value=/${re}/]`, message: "Chain SDKs cannot be required outside their adapter folder." },
];
// esquery regexes cannot contain "/", so the separator is written as \u002f.
const ALL = "^@(solana|sqds|stellar)\\u002f";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Hard rule (CLAUDE.md section 4): only src/chain/<name>/** may import its chain SDK.
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: CHAIN_PKGS, message: chainMessage("<name>") }] }],
      "no-restricted-syntax": ["error", ...chainSyntax(ALL)],
    },
  },
  {
    files: ["src/chain/solana/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@stellar/*"], message: chainMessage("stellar") }] }],
      "no-restricted-syntax": ["error", ...chainSyntax("^@stellar\\u002f")],
    },
  },
  {
    files: ["src/chain/stellar/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [{ group: ["@solana/*", "@sqds/*"], message: chainMessage("solana") }] }],
      "no-restricted-syntax": ["error", ...chainSyntax("^@(solana|sqds)\\u002f")],
    },
  },
  // AI suggests, never acts (CLAUDE.md rule 6): src/ai cannot import chain, server or database code.
  {
    files: ["src/ai/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [
        { group: CHAIN_PKGS, message: chainMessage("<name>") },
        { group: ["@/chain/*", "@/server/*", "@/lib/supabase/*", "@/app/*", "**/chain/*", "**/server/*"], message: "AI code only suggests. It cannot import code that creates proposals, approves, signs or moves money (CLAUDE.md rule 6)." },
      ] }],
      "no-restricted-syntax": ["error", ...chainSyntax(ALL)],
    },
  },
  // Exempt: standalone devnet scripts (not part of the app bundle). Documented in docs/progress.md (C1).
  {
    files: ["scripts/**"],
    rules: { "no-restricted-imports": "off", "no-restricted-syntax": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
