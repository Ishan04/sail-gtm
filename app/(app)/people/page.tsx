import Link from "next/link";
import { Download, Plus, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { PeopleTable, type PeopleRow } from "@/components/people-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createContact } from "@/lib/actions/contacts";
import { importGoogleSheetCrm } from "@/lib/actions/crm-import";
import { googleSheetCrmEnabled } from "@/lib/google-sheet-crm";
import {
  MESSAGING_PERSONA_LABELS,
  MESSAGING_PERSONAS,
} from "@/lib/messaging/persona-templates";
import { requireWorkspace } from "@/lib/workspace";
import { CONTACT_STATUSES, type MessagingPersona } from "@/types/domain";

async function submitCreateContact(formData: FormData) {
  "use server";
  await createContact(formData);
}

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.trim() : "";
  const status = typeof params.status === "string" ? params.status : "";
  const persona = typeof params.persona === "string" ? params.persona : "";
  const { supabase, workspace } = await requireWorkspace();
  let query = supabase.from("contacts").select("*").eq("workspace_id", workspace.id);
  if (q) query = query.or(`full_name.ilike.%${q}%,title.ilike.%${q}%`);
  if (status) query = query.eq("contact_status", status as typeof CONTACT_STATUSES[number]);
  if (persona && MESSAGING_PERSONAS.includes(persona as MessagingPersona)) {
    query = query.eq("messaging_persona", persona as MessagingPersona);
  }
  const { data: contacts } = await query.order("overall_score", { ascending: false });

  const accountIds = [...new Set((contacts ?? []).map((contact) => contact.account_id))];
  const [{ data: accounts }, { data: campaigns }] = await Promise.all([
    accountIds.length ? supabase.from("accounts").select("id, company_name").in("id", accountIds).eq("workspace_id", workspace.id) : Promise.resolve({ data: [] }),
    supabase.from("campaigns").select("id, name").eq("workspace_id", workspace.id).order("name"),
  ]);
  const accountMap = new Map((accounts ?? []).map((account) => [account.id, account.company_name]));
  const rows: PeopleRow[] = (contacts ?? []).map((contact) => ({
    id: contact.id,
    full_name: contact.full_name,
    title: contact.title,
    persona: contact.messaging_persona
      ? MESSAGING_PERSONA_LABELS[contact.messaging_persona]
      : contact.persona,
    overall_score: contact.overall_score,
    personalization_hook:
      contact.personalization_signal_text ||
      contact.personalized_hook ||
      contact.personalization_hook,
    contact_status: contact.contact_status,
    last_contacted_at: contact.last_contacted_at,
    next_follow_up_at: contact.next_follow_up_at,
    account_name: accountMap.get(contact.account_id) ?? "Unknown account",
    account_id: contact.account_id,
  }));

  const { data: allAccounts } = await supabase.from("accounts").select("id, company_name").eq("workspace_id", workspace.id).order("company_name");

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Prospect universe"
        title="People"
        description="Add people you find yourself, import your existing Google Sheet CRM, or use AI discovery. Every prospect follows the same LinkedIn-first lifecycle."
        actions={
          <div className="flex flex-wrap gap-2">
            {googleSheetCrmEnabled() ? (
              <form action={importGoogleSheetCrm}>
                <Button type="submit" size="sm" variant="outline"><Download className="size-4" /> Import from CRM</Button>
              </form>
            ) : null}
            <Button asChild size="sm" variant="outline"><Link href="/discover"><Sparkles className="size-4" /> Discover with AI</Link></Button>
          </div>
        }
      />

      {typeof params.crm_imported === "string" ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          Google Sheet CRM imported: {params.crm_imported} new contacts, {typeof params.crm_updated === "string" ? params.crm_updated : "0"} updated, {typeof params.crm_accounts === "string" ? params.crm_accounts : "0"} new accounts.
          {typeof params.crm_skipped === "string" && params.crm_skipped !== "0" ? ` ${params.crm_skipped} rows were skipped.` : ""}
        </div>
      ) : null}
      {typeof params.crm_error === "string" ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          CRM import failed: {params.crm_error === "not_configured" ? "Google Sheet CRM is not configured." : params.crm_error}
        </div>
      ) : null}

      <details className="rounded-lg border bg-muted/20">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium"><span className="inline-flex items-center gap-2"><Plus className="size-4" /> Add prospect</span></summary>
        <form action={submitCreateContact} className="grid gap-4 border-t p-4 md:grid-cols-3">
          <div className="space-y-1.5"><Label htmlFor="full_name">Name</Label><Input id="full_name" name="full_name" required /></div>
          <div className="space-y-1.5"><Label htmlFor="account_id">Account</Label><select id="account_id" name="account_id" required className="h-9 w-full rounded-md border bg-background px-3 text-sm"><option value="">Select account</option>{(allAccounts ?? []).map((account) => <option value={account.id} key={account.id}>{account.company_name}</option>)}</select></div>
          <div className="space-y-1.5"><Label htmlFor="title">Title</Label><Input id="title" name="title" /></div>
          <div className="space-y-1.5"><Label htmlFor="persona">Persona / role label</Label><Input id="persona" name="persona" placeholder="Optional — use your own label" /></div>
          <div className="space-y-1.5"><Label htmlFor="linkedin_url">LinkedIn</Label><Input id="linkedin_url" name="linkedin_url" type="url" placeholder="https://www.linkedin.com/in/..." /></div>
          <div className="space-y-1.5"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" /></div>
          <div className="md:col-span-3"><Button type="submit">Add prospect</Button></div>
        </form>
      </details>

      <form className="flex flex-wrap items-center gap-3 rounded-lg border p-3" method="get">
        <div className="min-w-56 flex-1"><Input name="q" defaultValue={q} placeholder="Search name or title…" /></div>
        <select name="status" defaultValue={status} className="h-9 rounded-md border bg-background px-3 text-sm"><option value="">All statuses</option>{CONTACT_STATUSES.map((value) => <option key={value}>{value}</option>)}</select>
        <select name="persona" defaultValue={persona} className="h-9 max-w-56 rounded-md border bg-background px-3 text-sm"><option value="">All messaging personas</option>{MESSAGING_PERSONAS.map((value) => <option key={value} value={value}>{MESSAGING_PERSONA_LABELS[value]}</option>)}</select>
        <Button type="submit" size="sm" variant="outline">Filter</Button>
        {(q || status || persona) ? <Button asChild size="sm" variant="ghost"><Link href="/people">Clear</Link></Button> : null}
      </form>

      <PeopleTable rows={rows} campaigns={campaigns ?? []} />
    </div>
  );
}
