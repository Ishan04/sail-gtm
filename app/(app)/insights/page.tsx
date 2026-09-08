import { MetricCard } from "@/components/metric-card";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { breakdown, funnelFromTouchpoints, meetingRate, type BreakdownRow } from "@/lib/insights";
import { requireWorkspace } from "@/lib/workspace";
import type { Tables } from "@/types/database";

function BreakdownTable({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  return (
    <Card className="shadow-none">
      <CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Segment</TableHead><TableHead className="text-right">Contacted</TableHead><TableHead className="text-right">Meetings</TableHead><TableHead className="text-right">Meeting rate</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((row) => <TableRow key={row.key}><TableCell><div className="font-medium">{row.key}</div>{row.directional ? <div className="text-xs text-muted-foreground">Directional — low sample size.</div> : null}</TableCell><TableCell className="text-right tabular-nums">{row.sample}</TableCell><TableCell className="text-right tabular-nums">{row.meetings}</TableCell><TableCell className="text-right tabular-nums">{row.meeting_rate === null ? "—" : `${(row.meeting_rate * 100).toFixed(1)}%`}</TableCell></TableRow>)}{rows.length === 0 ? <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">Not enough activity yet.</TableCell></TableRow> : null}</TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}

function groupedByContact(
  touchpoints: Tables<"touchpoints">[],
  contacts: Tables<"contacts">[],
  keyForContact: (contact: Tables<"contacts">) => string | null,
) {
  const contactMap = new Map(contacts.map((contact) => [contact.id, contact]));
  const groups = new Map<string, { contacted: Set<string>; meetings: Set<string> }>();
  for (const touch of touchpoints) {
    const contact = contactMap.get(touch.contact_id);
    if (!contact) continue;
    const key = keyForContact(contact);
    if (!key) continue;
    const group = groups.get(key) ?? { contacted: new Set<string>(), meetings: new Set<string>() };
    if (touch.sent_at) group.contacted.add(contact.id);
    if (touch.outcome === "Meeting") group.meetings.add(contact.id);
    groups.set(key, group);
  }
  return breakdown([...groups.entries()].map(([key, value]) => ({ key, contacted: value.contacted.size, meetings: value.meetings.size })));
}

export default async function InsightsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const [{ data: contactRows }, { data: accountRows }, { data: touchRows }, { data: campaignData }, { data: meetingRows }] = await Promise.all([
    supabase.from("contacts").select("*").eq("workspace_id", workspace.id),
    supabase.from("accounts").select("*").eq("workspace_id", workspace.id),
    supabase.from("touchpoints").select("*").eq("workspace_id", workspace.id),
    supabase.from("campaigns").select("*").eq("workspace_id", workspace.id),
    supabase.from("meetings").select("*").eq("workspace_id", workspace.id),
  ]);
  const contacts = (contactRows ?? []) as Tables<"contacts">[];
  const accounts = (accountRows ?? []) as Tables<"accounts">[];
  const touchpoints = (touchRows ?? []) as Tables<"touchpoints">[];
  const campaigns = (campaignData ?? []) as Tables<"campaigns">[];
  const meetings = (meetingRows ?? []) as Tables<"meetings">[];
  const funnel = funnelFromTouchpoints(touchpoints);
  const callsScheduled = new Set(meetings.filter((meeting) => meeting.status !== "cancelled").map((meeting) => meeting.contact_id)).size;
  const callsCompleted = new Set(meetings.filter((meeting) => meeting.status === "completed").map((meeting) => meeting.contact_id)).size;
  const scheduledCount = Math.max(callsScheduled, funnel.meetings);
  const overallRate = meetingRate(scheduledCount, funnel.contacted);
  const accountMap = new Map(accounts.map((account) => [account.id, account]));

  const personaRows = groupedByContact(touchpoints, contacts, (contact) => contact.persona ?? "Unclassified");
  const tierRows = groupedByContact(touchpoints, contacts, (contact) => accountMap.get(contact.account_id)?.account_tier ?? "Unassigned");

  const channelGroups = new Map<string, { contacted: Set<string>; meetings: Set<string> }>();
  for (const touch of touchpoints) {
    const group = channelGroups.get(touch.channel) ?? { contacted: new Set<string>(), meetings: new Set<string>() };
    if (touch.sent_at) group.contacted.add(touch.contact_id);
    if (touch.outcome === "Meeting") group.meetings.add(touch.contact_id);
    channelGroups.set(touch.channel, group);
  }
  const channelRows = breakdown([...channelGroups.entries()].map(([key, value]) => ({ key, contacted: value.contacted.size, meetings: value.meetings.size })));

  const campaignIds = campaigns.map((campaign) => campaign.id);
  const { data: campaignLinks } = campaignIds.length ? await supabase.from("campaign_contacts").select("campaign_id, contact_id").in("campaign_id", campaignIds) : { data: [] };
  const touchByContact = new Map<string, Tables<"touchpoints">[]>();
  for (const touch of touchpoints) touchByContact.set(touch.contact_id, [...(touchByContact.get(touch.contact_id) ?? []), touch]);
  const campaignBreakdown = breakdown(campaigns.map((campaign) => {
    const ids = (campaignLinks ?? []).filter((link) => link.campaign_id === campaign.id).map((link) => link.contact_id);
    const contacted = new Set(ids.filter((id) => (touchByContact.get(id) ?? []).some((touch) => touch.sent_at))).size;
    const meetings = new Set(ids.filter((id) => (touchByContact.get(id) ?? []).some((touch) => touch.outcome === "Meeting"))).size;
    return { key: campaign.name, contacted, meetings };
  }));
  const angleRows = breakdown(campaigns.map((campaign) => {
    const ids = (campaignLinks ?? []).filter((link) => link.campaign_id === campaign.id).map((link) => link.contact_id);
    return {
      key: campaign.messaging_angle || "No messaging angle",
      contacted: new Set(ids.filter((id) => (touchByContact.get(id) ?? []).some((touch) => touch.sent_at))).size,
      meetings: new Set(ids.filter((id) => (touchByContact.get(id) ?? []).some((touch) => touch.outcome === "Meeting"))).size,
    };
  }));

  return (
    <div className="space-y-7">
      <PageHeader eyebrow="Learning loop" title="Insights" description="Measure meetings, not activity. Use these cuts to sharpen ICP, persona priority, channel, and message angle over time." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
        <MetricCard label="Contacted" value={funnel.contacted} />
        <MetricCard label="Accepted" value={funnel.accepted} />
        <MetricCard label="Replies" value={funnel.replies} />
        <MetricCard label="Positive replies" value={funnel.positive_replies} />
        <MetricCard label="Calls scheduled" value={scheduledCount} />
        <MetricCard label="Calls completed" value={callsCompleted} />
        <MetricCard label="Call rate" value={overallRate === null ? "—" : `${(overallRate * 100).toFixed(1)}%`} note={funnel.contacted < 20 ? "Directional — low sample size." : undefined} />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <BreakdownTable title="By persona" rows={personaRows} />
        <BreakdownTable title="By account tier" rows={tierRows} />
        <BreakdownTable title="By channel" rows={channelRows} />
        <BreakdownTable title="By campaign" rows={campaignBreakdown} />
        <div className="xl:col-span-2"><BreakdownTable title="By messaging angle" rows={angleRows} /></div>
      </div>
    </div>
  );
}
