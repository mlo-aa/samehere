import { Suspense } from "react";
import { getT } from "@/i18n/server";
import CodeEntry from "./CodeEntry";

export const metadata = { title: "I have a code", robots: { index: false, follow: false } };

export default function InviteCodePage() {
  return <Suspense fallback={null}><Content /></Suspense>;
}

async function Content() {
  const t = await getT();
  return (
    <div className="page page-narrow">
      <div className="card card-pad flex flex-col gap-4 shadow-[var(--shadow-lift)]">
        <div>
          <div className="label">{t("Invitation")}</div>
          <h1 className="mt-2 text-[clamp(1.7rem,5vw,2.3rem)]">{t("I have a code")}</h1>
          <p className="hint mt-2">{t("Type the 8-character code the admin gave you, or paste the whole link.")}</p>
        </div>
        <CodeEntry />
      </div>
    </div>
  );
}
