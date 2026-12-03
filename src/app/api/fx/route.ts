import { NextResponse } from "next/server";
import { getFxQuote } from "@/server/fxRates";

// Public exchange rate for the spending form: ?from=CRC -> how many USDC one unit is worth, with its source and date.
export async function GET(request: Request) {
  const from = (new URL(request.url).searchParams.get("from") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(from)) return NextResponse.json({ error: "Use a currency code like CRC" }, { status: 400 });
  const quote = await getFxQuote(from);
  if (!quote) return NextResponse.json({ error: "No exchange rate available right now" }, { status: 503 });
  return NextResponse.json(quote, { headers: { "cache-control": "public, max-age=1800" } });
}
