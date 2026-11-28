import NewOrgForm from "./NewOrgForm";

export default function NewOrgPage() {
  return <NewOrgForm defaultMint={process.env.NEXT_PUBLIC_DEFAULT_ASSET_MINT ?? ""} />;
}
