import { BRAND } from "@/config/brand";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="text-6xl font-semibold tracking-tighter">
        Same<span className="text-ocean">Here</span>
      </h1>
      <p className="text-ink-500">{BRAND.tagline}</p>
      <p className="font-mono text-xs uppercase tracking-widest text-ink-500">
        Under construction (devnet)
      </p>
    </main>
  );
}
