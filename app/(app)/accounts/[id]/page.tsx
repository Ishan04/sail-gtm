import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Plus } from "lucide-react";
import { AddResearchSignal } from "@/components/add-research-signal";
import { AccountContactDiscovery } from "@/components/account-contact-discovery";
import { PageHeader } from "@/components/page-header";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createContact } from "@/lib/actions/contacts";
import { requireWorkspace } from "@/lib/workspace";

async function submitCreateContact(formData: FormData) {
  "use server";
  await createContact(formData);
}

export default async function AccountDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, workspace } = await requireWorkspace();
  const { data: account } = await supabase.from("accounts").select("*").eq("id", id).eq("workspace_id", workspace.id).maybeSingle();
  if (!account) notFound();

  const [{ data: contacts }, { data: signals }] = await Promise.all([
    supabase.from("contacts").select("*").eq("account_id", account.id).eq("workspace_id", workspace.id).order("overall_score", { ascending: false }),
    supabase.from("research_signals").select("*").eq("account_id", account.id).eq("workspace_id", workspace.id).order("strength", { ascending: false }),
  ]);

  const contactIds = (contacts ?? []).map((contact) => contact.id);
  const { data: touches } = contactIds.length
    ? await supabase.from("touchpoints").select("*").in("contact_id", contactIds).eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(12)
    : { data: [] };
  const contactById = new Map((contacts ?? []).map((contact) => [contact.id, contact]));
  const top = contacts?.[0];

  return (
    <div className="space-y-7">
      <Button asChild variant="ghost" size="sm"><Link href="/accounts"><ArrowLeft className="size-4" /> Accounts</Link></Button>
      <PageHeader
        eyebrow={account.account_tier ?? "Unassigned tier"}
        title={account.company_name}
        description={[account.industry, account.funding_stage, account.headquarters].filter(Boolean).join(" · ") || "Target account"}
        actions={<><ScoreBadge score={account.account_fit_score} showLabel /><StatusBadge value={account.account_status} /></>}
      />

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-5">
          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Why this account</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm leading-6">{account.research_summary ?? account.description ?? "No account research has been saved yet."}</p><div className="flex flex-wrap gap-3 text-xs text-muted-foreground"><span>{account.employee_count?.toLocaleString() ?? "—"} employees</span><span>{account.account_fit_score == null ? "No ICP score snapshot" : `ICP fit snapshot ${account.account_fit_score}/100`}</span></div>{account.website ? <a href={account.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline underline-offset-4">Website <ExternalLink className="size-3" /></a> : null}</CardContent></Card>

          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Signals</CardTitle></CardHeader><CardContent className="space-y-3">{(signals ?? []).length ? (signals ?? []).map((signal) => <div key={signal.id} className="rounded-md border p-3"><div className="flex items-start justify-between gap-3"><div><div className="text-sm font-medium">{signal.title}</div><p className="mt-1 text-sm text-muted-foreground">{signal.summary}</p>{signal.source_url ? <a href={signal.source_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs underline underline-offset-4">Source <ExternalLink className="size-3" /></a> : null}</div><ScoreBadge score={signal.strength} /></div><div className="mt-2 text-xs text-muted-foreground">{signal.signal_type}{signal.source_date ? ` · ${new Date(signal.source_date).toLocaleDateString()}` : ""}</div></div>) : <p className="text-sm text-muted-foreground">No research signals yet.</p>}<AddResearchSignal accountId={account.id} label="Add your own company research" /></CardContent></Card>

          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">People</CardTitle></CardHeader><CardContent><div className="overflow-hidden rounded-md border"><Table><TableHeader><TableRow><TableHead>Person</TableHead><TableHead>Persona</TableHead><TableHead>Score</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>{(contacts ?? []).map((contact) => <TableRow key={contact.id}><TableCell><Link href={`/people/${contact.id}`} className="font-medium hover:underline">{contact.full_name}</Link><div className="text-xs text-muted-foreground">{contact.title}</div></TableCell><TableCell>{contact.persona ?? "—"}</TableCell><TableCell><ScoreBadge score={contact.overall_score} /></TableCell><TableCell><StatusBadge value={contact.contact_status} /></TableCell></TableRow>)}{(contacts ?? []).length === 0 ? <TableRow><TableCell colSpan={4} className="h-24 text-center text-muted-foreground">No contacts yet.</TableCell></TableRow> : null}</TableBody></Table></div></CardContent></Card>
        </div>

        <div className="space-y-5">
          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Recommended strategy</CardTitle></CardHeader><CardContent>{top ? <div className="space-y-3 text-sm"><p>Start with <Link href={`/people/${top.id}`} className="font-medium underline underline-offset-4">{top.full_name}</Link> ({top.persona ?? top.title}).</p><p className="text-muted-foreground">{top.personalization_hook || "Use the strongest evidence tied to your current targeting strategy and keep the first note narrowly focused."}</p><p className="text-muted-foreground">If there is no response after two touches, try another stakeholder whose role matches the audience defined by your current ICP.</p></div> : <p className="text-sm text-muted-foreground">Add at least one contact to generate a recommended path into the account.</p>}</CardContent></Card>

          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Contact discovery</CardTitle></CardHeader><CardContent><AccountContactDiscovery account={{ id: account.id, company_name: account.company_name, website: account.website, linkedin_url: account.linkedin_url, industry: account.industry, employee_count: account.employee_count, funding_stage: account.funding_stage, fit_score: account.account_fit_score ?? 0, fit_label: (account.account_fit_score ?? 0) >= 82 ? "Strong Fit" : (account.account_fit_score ?? 0) >= 68 ? "Good Fit" : "Borderline Fit", why_fit: account.research_summary ?? account.description ?? `${account.company_name} is a target account.`, why_now: (signals ?? [])[0]?.summary ?? "No current signal saved yet.", criterion_scores: (signals ?? []).filter((signal) => signal.signal_type === "icp_fit_reason").map((signal) => ({ criterion: signal.title.replace("ICP criterion: ", ""), weight: typeof signal.metadata === "object" && signal.metadata && "weight" in signal.metadata ? Number(signal.metadata.weight) || 0 : 0, score: signal.strength ?? 0, status: typeof signal.metadata === "object" && signal.metadata && "match_status" in signal.metadata && ["match", "partial", "miss", "unknown"].includes(String(signal.metadata.match_status)) ? signal.metadata.match_status as "match" | "partial" | "miss" | "unknown" : "unknown", importance: typeof signal.metadata === "object" && signal.metadata && "importance" in signal.metadata && signal.metadata.importance === "must_have" ? "must_have" : "preference", rationale: signal.summary ?? signal.title, evidence_urls: typeof signal.metadata === "object" && signal.metadata && "evidence_urls" in signal.metadata && Array.isArray(signal.metadata.evidence_urls) ? signal.metadata.evidence_urls.filter((value): value is string => typeof value === "string") : signal.source_url ? [signal.source_url] : [] })), negative_factors: [], evidence_urls: (signals ?? []).flatMap((signal) => signal.source_url ? [signal.source_url] : []) }} /></CardContent></Card>

          <details className="rounded-xl border bg-card shadow-none"><summary className="cursor-pointer list-none p-5 text-sm font-semibold"><span className="inline-flex items-center gap-2"><Plus className="size-4" /> Add contact</span></summary><form action={submitCreateContact} className="space-y-3 border-t p-5"><input type="hidden" name="account_id" value={account.id} /><div className="space-y-1.5"><Label htmlFor="full_name">Name</Label><Input id="full_name" name="full_name" required /></div><div className="space-y-1.5"><Label htmlFor="title">Title</Label><Input id="title" name="title" /></div><div className="space-y-1.5"><Label htmlFor="persona">Persona / role label</Label><Input id="persona" name="persona" placeholder="Optional — use your own label" /></div><div className="space-y-1.5"><Label htmlFor="linkedin_url">LinkedIn</Label><Input id="linkedin_url" name="linkedin_url" type="url" placeholder="https://www.linkedin.com/in/..." /></div><div className="space-y-1.5"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" /></div><Button type="submit" size="sm">Add prospect</Button></form></details>

          <Card className="shadow-none"><CardHeader><CardTitle className="text-base">Recent activity</CardTitle></CardHeader><CardContent className="space-y-3">{(touches ?? []).map((touch) => { const contact = contactById.get(touch.contact_id); return <div key={touch.id} className="border-l pl-3 text-sm"><div className="font-medium">{contact?.full_name ?? "Prospect"} · {touch.channel}</div><div className="mt-0.5 text-muted-foreground">{touch.outcome ?? "Touch"}{touch.sent_at ? ` · ${new Date(touch.sent_at).toLocaleDateString()}` : ""}</div></div>; })}{(touches ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> : null}</CardContent></Card>
        </div>
      </div>
    </div>
  );
}
