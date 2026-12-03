// Public FX rate with a one-hour cache (the source updates once a day). A failure is never cached and never blocks a request.
import "server-only";
import { quoteFromErApi, type FxQuote } from "@/domain/fx";
import { TtlCache } from "./ttlCache";

const cache = new TtlCache<unknown>(60 * 60 * 1000, Date.now, 1);

export async function getFxQuote(from: string, fetcher: typeof fetch = fetch): Promise<FxQuote | null> {
  let payload = cache.get("usd");
  if (payload === undefined) {
    try {
      const res = await fetcher("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(6000) });
      if (!res.ok) return null;
      payload = await res.json();
    } catch {
      return null;
    }
    if ((payload as { result?: string } | null)?.result !== "success") return null;
    cache.set("usd", payload);
  }
  return quoteFromErApi(payload, from);
}
