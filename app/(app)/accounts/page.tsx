import Link from "next/link";
import { Plus, Sparkles } from "lucide-react";
import { CsvImport } from "@/components/csv-import";
import { PageHeader } from "@/components/page-header";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createAccount } from "@/lib/actions/accounts";
import { requireWorkspace } from "@/lib/workspace";
import { ACCOUNT_STATUSES, ACCOUNT_TIERS } from "@/types/domain";

async function submitCreateAccount(formData: FormData) {
  "use server";
  await createAccount(formData);
}

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const tier = typeof params.tier === "string" ? params.tier : "";
  const status = typeof params.status === "string" ? params.status : "";
  const { supabase, workspace } = await requireWorkspace();

  let query = supabase.from("accounts").select("*").eq("workspace_id", workspace.id);
  if (q) query = query.ilike("company_name", `%${q}%`);
  if (tier) query = query.eq("account_tier", tier as "Tier 1" | "Tier 2" | "Tier 3");
  if (status) query = query.eq("account_status", status as typeof ACCOUNT_STATUSES[number]);
  const { data: accounts } = await query.order("account_fit_score", { ascending: false });

  const accountIds = (accounts ?? []).map((account) => account.id);
  const { data: contacts } = accountIds.length
    ? await supabase.from("contacts").select("id, account_id").in("account_id", accountIds).eq("workspace_id", workspace.id)
    : { data: [] };
  const contactCounts = new Map<string, number>();
  for (const contact of contacts ?? []) contactCounts.set(contact.account_id, (contactCounts.get(contact.account_id) ?? 0) + 1);

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Target market"
        title="Accounts"
        description="Manage target companies and compare saved fit scores generated from the ICP that was active when each account was discovered."
        actions={<div className="flex flex-wrap gap-2"><Button asChild size="sm" variant="outline"><Link href="/discover"><Sparkles className="size-4" /> Discover with AI</Link></Button><CsvImport /></div>}
      />

      <details className="rounded-lg border bg-muted/20">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium"><span className="inline-flex items-center gap-2"><Plus className="size-4" /> Add account</span></summary>
        <form action={submitCreateAccount} className="grid gap-4 border-t p-4 md:grid-cols-3">
          <div className="space-y-1.5"><Label htmlFor="company_name">Company</Label><Input id="company_name" name="company_name" required /></div>
          <div className="space-y-1.5"><Label htmlFor="website">Website</Label><Input id="website" name="website" placeholder="https://" /></div>
          <div className="space-y-1.5"><Label htmlFor="industry">Industry</Label><Input id="industry" name="industry" /></div>
          <div className="space-y-1.5"><Label htmlFor="employee_count">Employees</Label><Input id="employee_count" name="employee_count" inputMode="numeric" /></div>
          <div className="space-y-1.5"><Label htmlFor="funding_stage">Funding stage</Label><Input id="funding_stage" name="funding_stage" placeholder="Series B" /></div>
          <div className="space-y-1.5"><Label htmlFor="headquarters">Headquarters</Label><Input id="headquarters" name="headquarters" /></div>
          <div className="space-y-1.5"><Label htmlFor="account_tier">Tier</Label><select id="account_tier" name="account_tier" className="h-9 w-full rounded-md border bg-background px-3 text-sm"><option value="">Unassigned</option>{ACCOUNT_TIERS.map((value) => <option key={value}>{value}</option>)}</select></div>
          <div className="space-y-1.5"><Label htmlFor="account_status">Status</Label><select id="account_status" name="account_status" className="h-9 w-full rounded-md border bg-background px-3 text-sm">{ACCOUNT_STATUSES.map((value) => <option key={value}>{value}</option>)}</select></div>
          <div className="flex items-end"><Button type="submit">Create account</Button></div>
        </form>
      </details>

      <form className="flex flex-wrap items-end gap-3 rounded-lg border p-3" method="get">
        <div className="min-w-56 flex-1"><Label htmlFor="q" className="sr-only">Search</Label><Input id="q" name="q" defaultValue={q} placeholder="Search accounts…" /></div>
        <select name="tier" defaultValue={tier} className="h-9 rounded-md border bg-background px-3 text-sm"><option value="">All tiers</option>{ACCOUNT_TIERS.map((value) => <option key={value}>{value}</option>)}</select>
        <select name="status" defaultValue={status} className="h-9 rounded-md border bg-background px-3 text-sm"><option value="">All statuses</option>{ACCOUNT_STATUSES.map((value) => <option key={value}>{value}</option>)}</select>
        <Button type="submit" size="sm" variant="outline">Filter</Button>
        {(q || tier || status) ? <Button asChild size="sm" variant="ghost"><Link href="/accounts">Clear</Link></Button> : null}
      </form>

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader><TableRow><TableHead>Company</TableHead><TableHead>Tier</TableHead><TableHead>Score</TableHead><TableHead>Industry</TableHead><TableHead>Employees</TableHead><TableHead>Primary signal</TableHead><TableHead>Contacts</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {(accounts ?? []).map((account) => (
              <TableRow key={account.id}>
                <TableCell><Link href={`/accounts/${account.id}`} className="font-medium hover:underline">{account.company_name}</Link><div className="mt-0.5 text-xs text-muted-foreground">{account.funding_stage ?? "—"}</div></TableCell>
                <TableCell>{account.account_tier ?? "—"}</TableCell>
                <TableCell><ScoreBadge score={account.account_fit_score} /></TableCell>
                <TableCell>{account.industry ?? "—"}</TableCell>
                <TableCell className="tabular-nums">{account.employee_count?.toLocaleString() ?? "—"}</TableCell>
                <TableCell className="max-w-sm"><p className="line-clamp-2 text-sm text-muted-foreground">{account.research_summary ?? "No research yet."}</p></TableCell>
                <TableCell>{contactCounts.get(account.id) ?? 0}</TableCell>
                <TableCell><StatusBadge value={account.account_status} /></TableCell>
              </TableRow>
            ))}
            {(accounts ?? []).length === 0 ? <TableRow><TableCell colSpan={8} className="h-32 text-center text-muted-foreground">No accounts match these filters.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
