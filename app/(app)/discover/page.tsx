import { DiscoveryWorkbench } from "@/components/discovery-workbench";
import { PageHeader } from "@/components/page-header";
import { requireWorkspace } from "@/lib/workspace";

export default async function DiscoverPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data: icp } = await supabase
    .from("icp_profiles")
    .select("description")
    .eq("workspace_id", workspace.id)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Target discovery"
        title="Discover"
        description="Define your ICP, discover new accounts against that exact definition, choose the companies you want, find verified LinkedIn contacts, and add selected people directly to People + the Google Sheet CRM + your outbound queue."
      />
      <DiscoveryWorkbench initialIcp={icp?.description ?? ""} />
    </div>
  );
}
