// Re-mounts on every navigation, so each page fades and rises in (CSS only; off with prefers-reduced-motion).
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-enter flex flex-1 flex-col">{children}</div>;
}
