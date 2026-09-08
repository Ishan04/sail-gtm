import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCampaign } from "@/lib/actions/campaigns";
import { requireWorkspace } from "@/lib/workspace";

async function submitCreateCampaign(formData: FormData) {
  "use server";
  await createCampaign(formData);
}

export default async function CampaignsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const { data: campaigns } = await supabase.from("campaigns").select("*").eq("workspace_id", workspace.id).order("created_at", { ascending: false });
  const ids = (campaigns ?? []).map((campaign) => campaign.id);
  const { data: links } = ids.length ? await supabase.from("campaign_contacts").select("campaign_id, contact_id").in("campaign_id", ids) : { data: [] };
  const countMap = new Map<string, number>();
  for (const link of links ?? []) countMap.set(link.campaign_id, (countMap.get(link.campaign_id) ?? 0) + 1);

  return (
    <div className="space-y-7">
      <PageHeader eyebrow="Experiments" title="Campaigns" description="Group outbound around a persona, thesis, and messaging angle so you can learn what actually converts." />

      <details className="rounded-lg border bg-muted/20">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium"><span className="inline-flex items-center gap-2"><Plus className="size-4" /> Create campaign</span></summary>
        <form action={submitCreateCampaign} className="grid gap-4 border-t p-4 md:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="name">Name</Label><Input id="name" name="name" required /></div>
          <div className="space-y-1.5"><Label htmlFor="persona">Persona / audience</Label><Input id="persona" name="persona" placeholder="Optional — define the audience for this campaign" /></div>
          <div className="space-y-1.5"><Label htmlFor="thesis">Thesis</Label><Textarea id="thesis" name="thesis" /></div>
          <div className="space-y-1.5"><Label htmlFor="messaging_angle">Messaging angle</Label><Textarea id="messaging_angle" name="messaging_angle" /></div>
          <div className="md:col-span-2"><Button type="submit">Create campaign</Button></div>
        </form>
      </details>

      <div className="grid gap-4 lg:grid-cols-2">
        {(campaigns ?? []).map((campaign) => (
          <Link key={campaign.id} href={`/campaigns/${campaign.id}`} className="block">
            <Card className="h-full shadow-none transition-shadow hover:shadow-sm"><CardContent className="p-5"><div className="flex items-start justify-between gap-4"><div><h2 className="font-semibold">{campaign.name}</h2><p className="mt-1 text-sm text-muted-foreground">{campaign.persona ?? "Cross-persona"}</p></div><StatusBadge value={campaign.status} /></div><p className="mt-4 line-clamp-3 text-sm leading-6">{campaign.thesis ?? "No campaign thesis yet."}</p><div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground"><span>{countMap.get(campaign.id) ?? 0} prospects</span><span>{campaign.messaging_angle ?? "No messaging angle"}</span></div></CardContent></Card>
          </Link>
        ))}
        {(campaigns ?? []).length === 0 ? <Card className="shadow-none"><CardContent className="p-8 text-center text-sm text-muted-foreground">No campaigns yet.</CardContent></Card> : null}
      </div>
    </div>
  );
}
