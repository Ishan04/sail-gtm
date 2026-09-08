import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { MetricCard } from "@/components/metric-card";
import { PageHeader } from "@/components/page-header";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { funnelFromTouchpoints, meetingRate, sampleNote } from "@/lib/insights";
import { requireWorkspace } from "@/lib/workspace";
import type { Tables } from "@/types/database";

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, workspace } = await requireWorkspace();
  const { data: campaign } = await supabase.from("campaigns").select("*").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!campaign) notFound();

  const { data: links } = await supabase.from("campaign_contacts").select("contact_id").eq("campaign_id", campaign.id);
  const contactIds = (links ?? []).map((link) => link.contact_id);
  const { data: contacts } = contactIds.length ? await supabase.from("contacts").select("*").in("id", contactIds).eq("workspace_id", workspace.id).order("overall_score", { ascending: false }) : { data: [] };
  const accountIds = [...new Set((contacts ?? []).map((contact) => contact.account_id))];
  const [{ data: accounts }, { data: touchpoints }] = await Promise.all([
    accountIds.length ? supabase.from("accounts").select("id, company_name, account_tier").in("id", accountIds).eq("workspace_id", workspace.id) : Promise.resolve({ data: [] }),
    contactIds.length ? supabase.from("touchpoints").select("*").in("contact_id", contactIds).eq("workspace_id", workspace.id) : Promise.resolve({ data: [] as Tables<"touchpoints">[] }),
  ]);
  const accountMap = new Map((accounts ?? []).map((account) => [account.id, account]));
  const funnel = funnelFromTouchpoints((touchpoints ?? []) as Tables<"touchpoints">[]);
  const rate = meetingRate(funnel.meetings, funnel.contacted);

  return (
    <div className="space-y-7">
      <Button asChild variant="ghost" size="sm"><Link href="/campaigns"><ArrowLeft className="size-4" /> Campaigns</Link></Button>
      <PageHeader eyebrow={campaign.persona ?? "Campaign"} title={campaign.name} description={campaign.thesis ?? "No campaign thesis yet."} actions={<StatusBadge value={campaign.status} />} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <MetricCard label="Contacted" value={funnel.contacted} />
        <MetricCard label="Accepted" value={funnel.accepted} />
        <MetricCard label="Replies" value={funnel.replies} />
        <MetricCard label="Meetings" value={funnel.meetings} />
        <MetricCard label="Meeting rate" value={rate === null ? "—" : `${(rate * 100).toFixed(1)}%`} note={sampleNote(funnel.contacted) ?? undefined} />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Prospects</CardTitle></CardHeader><CardContent><div className="overflow-hidden rounded-md border"><Table><TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Company</TableHead><TableHead>Score</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>{(contacts ?? []).map((contact) => { const account = accountMap.get(contact.account_id); return <TableRow key={contact.id}><TableCell><Link href={`/people/${contact.id}`} className="font-medium hover:underline">{contact.full_name}</Link><div className="text-xs text-muted-foreground">{contact.title}</div></TableCell><TableCell>{account?.company_name ?? "—"}<div className="text-xs text-muted-foreground">{account?.account_tier ?? ""}</div></TableCell><TableCell><ScoreBadge score={contact.overall_score} /></TableCell><TableCell><StatusBadge value={contact.contact_status} /></TableCell></TableRow>; })}{(contacts ?? []).length === 0 ? <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">No prospects assigned yet. Select prospects on the People page and add them to this campaign.</TableCell></TableRow> : null}</TableBody></Table></div></CardContent></Card>

        <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Messaging hypothesis</CardTitle></CardHeader><CardContent className="space-y-4 text-sm"><div><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Angle</div><p className="mt-1 leading-6">{campaign.messaging_angle ?? "No angle defined yet."}</p></div><div><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Interpretation</div><p className="mt-1 leading-6 text-muted-foreground">Treat the current conversion data as directional until the sample is large enough. The product intentionally avoids claiming statistical significance on small cohorts.</p></div></CardContent></Card>
      </div>
    </div>
  );
}
