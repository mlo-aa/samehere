import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getSupabaseEnv } from "./env";

/** Supabase client bound to the signed-in user's cookies: every query runs under that user's RLS. */
export async function createSupabaseServer() {
  const env = getSupabaseEnv();
  if (!env) return null;
  // supabase-js reads the session (and the clock: Date.now()) as soon as a client exists. With Cache Components that must never happen while
  // Next prerenders (build, or a runtime prefetch where cookies() does resolve): `connection()` makes everything after it request-time only.
  await connection();
  const store = await cookies();
  return createServerClient(env.url, env.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}
