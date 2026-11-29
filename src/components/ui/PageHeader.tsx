import type { ReactNode } from "react";

/** Title, one line of help that says what the screen is for, and the screen's main actions. */
export default function PageHeader({ title, help, actions, eyebrow }: { title: string; help: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between sm:gap-x-6">
      <div className="min-w-0 sm:flex-1">
        {eyebrow && <div className="label mb-1">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        <p className="page-help">{help}</p>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
