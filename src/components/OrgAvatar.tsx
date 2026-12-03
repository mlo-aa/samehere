import { initialsOf } from "@/domain/orgProfile";

const SIZES = { sm: "h-8 w-8 text-xs", md: "h-10 w-10 text-sm", lg: "h-16 w-16 text-xl" } as const;

/**
 * The community's logo, or its initials on the brand color when there is none (or when it cannot be loaded). Decorative: the name is
 * always written next to it, so the image has an empty alt and screen readers do not hear it twice.
 */
export default function OrgAvatar({ name, src, size = "md", className = "" }: { name: string; src?: string | null; size?: keyof typeof SIZES; className?: string }) {
  const box = `${SIZES[size]} shrink-0 overflow-hidden rounded-xl ${className}`;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- a small public file already resized to 512 px by the server
    return <img src={src} alt="" width={64} height={64} loading="lazy" decoding="async" className={`${box} bg-white object-cover shadow-sm`} data-testid="org-logo" />;
  }
  return (
    <span aria-hidden="true" data-testid="org-initials" className={`${box} grid place-items-center font-semibold text-white shadow-sm`} style={{ background: "var(--color-ocean)" }}>
      {initialsOf(name)}
    </span>
  );
}
