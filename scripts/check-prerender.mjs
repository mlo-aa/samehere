// Fails when Next reports a time/random value read while prerendering ("unstable value ... while prerendering", blocking-prerender-*) in the
// BUILD log or while serving the routes that read the Supabase session. It starts a tiny fake Supabase (no network, no secrets), builds,
// starts the server and requests pages with a session cookie, both as a normal request and as a prefetch.
//   pnpm check:prerender
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";

const PORT = 3111, SB_PORT = 54999;
const BAD = /unstable value|blocking-prerender/i;
const fake = http.createServer((req, res) => {
  res.setHeader("content-type", "application/json");
  if (req.url?.startsWith("/auth/v1/user")) return res.end(JSON.stringify({ id: "11111111-1111-1111-1111-111111111111", aud: "authenticated", email: "t@example.test", email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" }));
  res.end(req.url?.startsWith("/rest/v1/rpc/") ? "false" : "[]");
}).listen(SB_PORT, "127.0.0.1");

const env = { ...process.env, NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${SB_PORT}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "svc" };
const session = { access_token: "x.y.z", refresh_token: "r", expires_at: 4102444800, expires_in: 3600, token_type: "bearer", user: { id: "11111111-1111-1111-1111-111111111111", email: "t@example.test", aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
const cookie = `sb-127-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;

let failed = false;
const build = spawnSync("npx", ["next", "build"], { env, encoding: "utf8", maxBuffer: 1 << 28 });
const buildLog = `${build.stdout}\n${build.stderr}`;
if (build.status !== 0) { console.error(buildLog.slice(-3000)); fake.close(); process.exit(1); }
if (BAD.test(buildLog)) { failed = true; console.error("BUILD LOG has a prerender time/random error:\n" + buildLog.split("\n").filter((l) => BAD.test(l)).join("\n")); }

const server = spawn("npx", ["next", "start", "-p", String(PORT)], { env });
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));
await new Promise((r) => setTimeout(r, 6000));
const prefetch = { RSC: "1", "Next-Router-Prefetch": "1", "Next-Router-State-Tree": encodeURIComponent('["",{}]') };
for (const path of ["/app", "/app/settings", "/orgs/new", "/_not-found", "/nope"]) {
  for (const headers of [{}, prefetch]) {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, { headers: { cookie, ...headers }, redirect: "manual" }).catch((e) => ({ status: String(e) }));
    console.log(`${path}${Object.keys(headers).length ? " (prefetch)" : ""} -> ${res.status}`);
  }
}
await new Promise((r) => setTimeout(r, 1500));
spawnSync("pkill", ["-f", "next-server"]); server.kill(); fake.close();
if (BAD.test(serverLog)) { failed = true; console.error("SERVER LOG has a prerender time/random error:\n" + serverLog.split("\n").filter((l) => BAD.test(l)).join("\n")); }
console.log(failed ? "FAILED" : "OK: no prerender time/random errors in the build log or while serving");
process.exit(failed ? 1 : 0);
