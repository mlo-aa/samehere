import type { ReactNode } from "react";

/** Title, one line of help that says what the screen is for, and the screen's main actions. */
export default function PageHeader({ title, help, actions, eyebrow }: { title: string; help: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1">
        {eyebrow && <div className="label mb-1">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        <p className="page-help">{help}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
