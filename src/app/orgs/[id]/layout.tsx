import OrgFade from "./OrgFade";
import OrgNav from "./OrgNav";

// Tabs shared by every screen of an organization. Presentation only: no data is read here.
export default async function OrgLayout({ children, params }: LayoutProps<"/orgs/[id]">) {
  const { id } = await params;
  return (
    <>
      <OrgNav orgId={id} />
      <OrgFade>{children}</OrgFade>
    </>
  );
}
