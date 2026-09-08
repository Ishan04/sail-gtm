"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
import { requireWorkspace } from "@/lib/workspace";
import { createClient } from "@/lib/supabase/server";
import { getOpenAI, OPENAI_WEB_MODEL } from "@/lib/ai/schemas";
import { getSavedIcpText } from "@/lib/actions/icp";

const PublicUrlSchema = z.string().describe("Absolute public URL beginning with https:// or http://");

const AccountEnrichmentSchema = z.object({
  why_account: z.string(),
  why_now: z.string(),
  account_summary: z.string(),
  industry: z.string().nullable(),
  verified_facts: z.array(z.string()),
  source_backed_signals: z.array(
    z.object({
      title: z.string(),
      summary: z.string(),
      source_url: PublicUrlSchema,
      source_date: z.string().nullable(),
      strength: z.number().int().min(0).max(100),
    })
  ),
  pain_hypotheses: z.array(z.string()),
  recommended_positioning: z.object({
    primary: z.string(),
    secondary: z.string(),
    alternative: z.string(),
  }),
  contacts: z.array(
    z.object({
      contact_id: z.string(),
      why_person: z.string(),
      personalization_hook: z.string(),
      persona_label: z.string().nullable(),
    })
  ),
});

type EnrichmentResult = {
  accounts_researched: number;
  contacts_researched: number;
  skipped: number;
  errors: string[];
};

function isCrmImported(source: string | null | undefined) {
  return Boolean(source?.startsWith("google-sheet-crm"));
}

async function processAccountGroup(args: {
  workspaceId: string;
  icp: string;
  account: any;
  contacts: any[];
}) {
  const { workspaceId, icp, account, contacts } = args;
  const supabase = await createClient();
  const openai = getOpenAI();

  const response = await openai.responses.parse({
    model: OPENAI_WEB_MODEL,
    tools: [{ type: "web_search_preview" }],
    input: [
      {
        role: "system",
        content: `
You are enriching an existing CRM account and its contacts for a configurable outbound platform.

The CURRENT saved ICP below is the only definition of relevance:

<ICP>
${icp}
</ICP>

Research the COMPANY once using the public web, then use that same company evidence to evaluate every listed contact.

Rules:
- Never invent facts.
- Do not assume any permanent industry, persona, stage, or GTM model beyond the ICP.
- Use recent, source-backed evidence where possible.
- "Why now" should be about current company/account signals, not generic role descriptions.
- "Why person" should explain why that person's actual role is relevant under the current ICP.
- Persona labels must be inferred from the current ICP and the person's real title, not from a hardcoded title list.
- Pain points are hypotheses, not facts.
- If evidence is weak, say so.
- Return exactly one contact output for every input contact_id.
        `.trim(),
      },
      {
        role: "user",
        content: JSON.stringify({
          account: {
            company_name: account.company_name,
            website: account.website,
            linkedin_url: account.linkedin_url,
            industry: account.industry,
            funding_stage: account.funding_stage,
            existing_description: account.description,
            existing_research_summary: account.research_summary,
          },
          contacts: contacts.map((contact) => ({
            contact_id: contact.id,
            full_name: contact.full_name,
            title: contact.title,
            linkedin_url: contact.linkedin_url,
            existing_persona: contact.persona,
          })),
        }),
      },
    ],
    text: {
      format: zodTextFormat(AccountEnrichmentSchema, "crm_account_enrichment"),
    },
  });

  const parsed = response.output_parsed;
  if (!parsed) throw new Error(`No structured research returned for ${account.company_name}.`);

  await supabase
    .from("accounts")
    .update({
      research_summary: parsed.why_account,
      description: account.description || parsed.account_summary,
      industry: account.industry || parsed.industry,
      updated_at: new Date().toISOString(),
    })
    .eq("id", account.id)
    .eq("workspace_id", workspaceId);

  // Store account-level research once rather than duplicating one web search per person.
  await supabase
    .from("research_signals")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("account_id", account.id)
    .is("contact_id", null)
    .eq("signal_type", "crm_account_enrichment");

  const accountSignals: any[] = [
    {
      workspace_id: workspaceId,
      account_id: account.id,
      contact_id: null,
      signal_type: "crm_account_enrichment",
      title: "Why this account",
      summary: parsed.why_account,
      strength: 75,
      metadata: {
        kind: "why_account",
        icp_snapshot: icp,
        verified_facts: parsed.verified_facts,
        pain_hypotheses: parsed.pain_hypotheses,
        recommended_positioning: parsed.recommended_positioning,
      },
    },
    {
      workspace_id: workspaceId,
      account_id: account.id,
      contact_id: null,
      signal_type: "crm_account_enrichment",
      title: "Why now",
      summary: parsed.why_now,
      strength: 80,
      metadata: { kind: "why_now", icp_snapshot: icp },
    },
  ];

  for (const signal of parsed.source_backed_signals) {
    accountSignals.push({
      workspace_id: workspaceId,
      account_id: account.id,
      contact_id: null,
      signal_type: "crm_account_enrichment",
      title: signal.title,
      summary: signal.summary,
      strength: signal.strength,
      metadata: {
        kind: "source_backed_signal",
        source_url: signal.source_url,
        source_date: signal.source_date,
        icp_snapshot: icp,
      },
    });
  }

  await supabase.from("research_signals").insert(accountSignals);

  const contactById = new Map(contacts.map((contact) => [contact.id, contact]));

  for (const person of parsed.contacts) {
    if (!contactById.has(person.contact_id)) continue;

    await supabase
      .from("contacts")
      .update({
        personalization_hook: person.personalization_hook || parsed.why_now,
        persona: person.persona_label || contactById.get(person.contact_id)?.persona || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", person.contact_id)
      .eq("workspace_id", workspaceId);

    await supabase
      .from("research_signals")
      .delete()
      .eq("workspace_id", workspaceId)
      .eq("contact_id", person.contact_id)
      .eq("signal_type", "crm_contact_enrichment");

    await supabase.from("research_signals").insert({
      workspace_id: workspaceId,
      account_id: account.id,
      contact_id: person.contact_id,
      signal_type: "crm_contact_enrichment",
      title: "Why this person",
      summary: person.why_person,
      strength: 75,
      metadata: {
        kind: "why_person",
        icp_snapshot: icp,
      },
    });
  }

  return {
    accountCount: 1,
    contactCount: parsed.contacts.length,
  };
}

export async function enrichCrmImportsAction(maxAccounts = 5): Promise<EnrichmentResult> {
  const { workspace } = await requireWorkspace();
  const supabase = await createClient();
  const icp = await getSavedIcpText(workspace.id);

  if (!icp?.trim()) {
    throw new Error("Save an ICP before researching CRM imports.");
  }

  const result: EnrichmentResult = {
    accounts_researched: 0,
    contacts_researched: 0,
    skipped: 0,
    errors: [],
  };

  const { data: contacts, error } = await supabase
    .from("contacts")
    .select(`
      id, full_name, title, linkedin_url, persona, source, personalization_hook,
      account:accounts(
        id, company_name, website, linkedin_url, industry, employee_count,
        funding_stage, description, research_summary, source
      )
    `)
    .eq("workspace_id", workspace.id)
    .order("created_at", { ascending: true })
    .limit(1000);

  if (error) throw error;

  const groups = new Map<string, { account: any; contacts: any[] }>();

  for (const contact of (contacts ?? []) as any[]) {
    if (!isCrmImported(contact.source)) continue;
    const account = Array.isArray(contact.account) ? contact.account[0] : contact.account;
    if (!account) continue;

    const missing =
      !account.research_summary ||
      !account.description ||
      !contact.personalization_hook ||
      !contact.persona;

    if (!missing) continue;

    const current = groups.get(account.id) ?? { account, contacts: [] };
    current.contacts.push(contact);
    groups.set(account.id, current);
  }

  const selectedGroups = [...groups.values()].slice(0, Math.max(1, Math.min(maxAccounts, 8)));

  if (selectedGroups.length === 0) {
    return result;
  }

  // Limit concurrency to 3 live web searches at once.
  for (let i = 0; i < selectedGroups.length; i += 3) {
    const chunk = selectedGroups.slice(i, i + 3);
    const settled = await Promise.allSettled(
      chunk.map((group) =>
        processAccountGroup({
          workspaceId: workspace.id,
          icp,
          account: group.account,
          contacts: group.contacts,
        })
      )
    );

    settled.forEach((item, index) => {
      if (item.status === "fulfilled") {
        result.accounts_researched += item.value.accountCount;
        result.contacts_researched += item.value.contactCount;
      } else {
        result.errors.push(
          `${chunk[index].account.company_name}: ${
            item.reason instanceof Error ? item.reason.message : "Unknown error"
          }`
        );
      }
    });
  }

  revalidatePath("/people");
  revalidatePath("/accounts");
  revalidatePath("/today");

  return result;
}
