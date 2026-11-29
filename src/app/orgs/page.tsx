import { redirect } from "next/navigation";

// The old organization list lives on the dashboard now. /orgs itself never 404s.
export default function OrgsIndex() {
  redirect("/app");
}
