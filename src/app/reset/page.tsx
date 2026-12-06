import type { Metadata } from "next";
import ResetForm from "./ResetForm";

export const metadata: Metadata = { title: "New password", robots: { index: false, follow: false } };

export default function ResetPage() {
  return <ResetForm />;
}
