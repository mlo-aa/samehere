import { redirect } from "next/navigation";

// The dashboard lives with the rest of the organization (/orgs/<id>/dashboard); this shorter address just forwards there.
export default async function Forward(props: PageProps<"/app/[org]/dashboard">) {
  const { org } = await props.params;
  redirect(`/orgs/${encodeURIComponent(org)}/dashboard`);
}
