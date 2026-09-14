"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { DiscoveryAccountSchema, DiscoveryPersonSchema } from "@/lib/ai/schemas";
import { combineAccountAndPersonFit } from "@/lib/icp-scoring";
import { requireWorkspace } from "@/lib/workspace";
import { crmWarning, syncContactToGoogleSheet } from "@/lib/google-sheet-crm";
import type { DiscoveryAccount, DiscoveryPerson } from "@/types/domain";

function accountKey(account: DiscoveryAccount) {
  return account.website ?? account.company_name;
}

function normalizeLinkedIn(url: string) {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

async function ensureRecommendedAccount(input: {
  supabase: Awaited<ReturnType<typeof requireWorkspace>>["supabase"];
  workspaceId: string;
  account: DiscoveryAccount;
}) {
  const { supabase, workspaceId } = input;
  const accountInput = DiscoveryAccountSchema.parse(input.account);

  let existingId: string | null = null;
  if (accountInput.website) {
    const { data } = await supabase
      .from("accounts")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("website", accountInput.website)
      .limit(1)
      .maybeSingle();
    existingId = data?.id ?? null;
  }

  if (!existingId) {
    const { data } = await supabase
      .from("accounts")
      .select("id")
      .eq("workspace_id", workspaceId)
      .ilike("company_name", accountInput.company_name)
      .limit(1)
      .maybeSingle();
    existingId = data?.id ?? null;
  }

  // Existing records are deliberately not rescored when the ICP changes.
  if (existingId) return { id: existingId, existed: true } as const;

  const { data: created, error } = await supabase
    .from("accounts")
    .insert({
      workspace_id: workspaceId,
      company_name: accountInput.company_name,
      website: accountInput.website,
      linkedin_url: accountInput.linkedin_url,
      industry: accountInput.industry,
      employee_count: accountInput.employee_count,
      funding_stage: accountInput.funding_stage,
      account_fit_score: accountInput.fit_score,
      account_tier: accountInput.fit_score >= 85 ? "Tier 1" : accountInput.fit_score >= 70 ? "Tier 2" : "Tier 3",
      account_status: "Target",
      research_summary: `${accountInput.why_fit} ${accountInput.why_now}`.trim(),
      source: "ai_recommendation",
    })
    .select("id")
    .single();

  if (error || !created) throw new Error(error?.message ?? "Could not save account");

  const signalRows = [
    ...accountInput.criterion_scores.map((criterion) => ({
      workspace_id: workspaceId,
      account_id: created.id,
      signal_type: "icp_fit_reason",
      title: `ICP criterion: ${criterion.criterion}`,
      summary: criterion.rationale,
      strength: criterion.score,
      metadata: {
        generated_by: "ai_discovery",
        factor_type: "icp_requirement",
        criterion: criterion.criterion,
        importance: criterion.importance,
        match_status: criterion.status,
        weight: criterion.weight,
        score: criterion.score,
        evidence_urls: criterion.evidence_urls,
      },
    })),
    ...accountInput.evidence_urls.slice(0, 8).map((url, index) => ({
      workspace_id: workspaceId,
      account_id: created.id,
      signal_type: "discovery_evidence",
      title: index === 0 ? "Discovery evidence" : `Discovery evidence ${index + 1}`,
      summary: index === 0 ? accountInput.why_now : accountInput.why_fit,
      source_url: url,
      strength: Math.max(0, Math.min(100, accountInput.fit_score - index * 3)),
      metadata: { generated_by: "ai_discovery" },
    })),
  ];

  if (signalRows.length) await supabase.from("research_signals").insert(signalRows);

  return { id: created.id, existed: false } as const;
}

async function ensureRecommendedProspect(input: {
  supabase: Awaited<ReturnType<typeof requireWorkspace>>["supabase"];
  workspaceId: string;
  account: DiscoveryAccount;
  person: DiscoveryPerson;
}) {
  const { supabase, workspaceId } = input;
  const accountInput = DiscoveryAccountSchema.parse(input.account);
  const personInput = DiscoveryPersonSchema.parse(input.person);

  if (!personInput.linkedin_url.includes("linkedin.com/in/")) {
    throw new Error("A verified direct LinkedIn profile is required for recommended contacts.");
  }

  const account = await ensureRecommendedAccount({ supabase, workspaceId, account: accountInput });
  const accountId = account.id;
  const normalizedLinkedIn = normalizeLinkedIn(personInput.linkedin_url);

  const { data: existingContacts } = await supabase
    .from("contacts")
    .select(
      "id, linkedin_url, messaging_persona_source, messaging_persona, personalized_hook",
    )
    .eq("workspace_id", workspaceId)
    .not("linkedin_url", "is", null)
    .limit(1000);

  const existingContact = (existingContacts ?? []).find(
    (contact) =>
      contact.linkedin_url &&
      normalizeLinkedIn(contact.linkedin_url) === normalizedLinkedIn,
  );

  if (existingContact) {
    const manualPersona = existingContact.messaging_persona_source === "manual";

    await supabase
      .from("contacts")
      .update({
        ...(manualPersona
          ? {}
          : {
              messaging_persona: personInput.messaging_persona,
              messaging_persona_source: "ai" as const,
            }),
        personalization_signal_type: personInput.signal_type,
        personalization_signal_text: personInput.signal_text,
        personalization_signal_source: personInput.signal_source,
        personalization_signal_source_date: personInput.signal_source_date,
        personalized_hook: personInput.personalized_hook,
        personalization_confidence: personInput.personalization_confidence,
        personalization_updated_at: new Date().toISOString(),
        personalization_hook:
          personInput.personalized_hook || existingContact.personalized_hook,
      })
      .eq("workspace_id", workspaceId)
      .eq("id", existingContact.id);

    return {
      id: existingContact.id,
      accountId,
      existed: true,
      crmWarning: undefined,
    } as const;
  }

  const parts = personInput.full_name.split(/\s+/);
  const overallScore = combineAccountAndPersonFit(accountInput.fit_score, personInput.fit_score) ?? personInput.fit_score;
  const { data: contact, error: contactError } = await supabase
    .from("contacts")
    .insert({
      workspace_id: workspaceId,
      account_id: accountId,
      full_name: personInput.full_name,
      first_name: parts[0] ?? null,
      last_name: parts.slice(1).join(" ") || null,
      title: personInput.title,
      linkedin_url: personInput.linkedin_url,
      persona: personInput.persona,
      messaging_persona: personInput.messaging_persona,
      messaging_persona_source: "ai",
      personalization_signal_type: personInput.signal_type,
      personalization_signal_text: personInput.signal_text,
      personalization_signal_source: personInput.signal_source,
      personalization_signal_source_date: personInput.signal_source_date,
      personalized_hook: personInput.personalized_hook,
      personalization_confidence: personInput.personalization_confidence,
      personalization_updated_at: new Date().toISOString(),
      persona_fit_score: personInput.fit_score,
      signal_score: null,
      relationship_score: null,
      overall_score: overallScore,
      personalization_hook: personInput.personalized_hook || personInput.why_person,
      contact_status: "LinkedIn Request Ready",
      source: "ai_recommendation",
    })
    .select("id")
    .single();

  if (contactError || !contact) throw new Error(contactError?.message ?? "Could not save prospect");

  await supabase.from("research_signals").insert({
    workspace_id: workspaceId,
    account_id: accountId,
    contact_id: contact.id,
    signal_type: "icp_contact_fit",
    title: "Why this contact matches the current ICP",
    summary: personInput.why_person,
    source_url: personInput.linkedin_url,
    strength: personInput.fit_score,
    metadata: {
      generated_by: "ai_discovery",
      factor_type: "icp_person_match",
      fit_label: personInput.fit_label,
      matched_icp_criteria: personInput.matched_icp_criteria,
      negative_factors: personInput.negative_factors,
      persona_label: personInput.persona,
      messaging_persona: personInput.messaging_persona,
      personalization_confidence: personInput.personalization_confidence,
    },
  });

  if (personInput.signal_text && personInput.signal_source) {
    await supabase.from("research_signals").insert({
      workspace_id: workspaceId,
      account_id: accountId,
      contact_id: contact.id,
      signal_type: "persona_personalization_signal",
      title: `Why now · ${personInput.signal_type || "role-relevant signal"}`,
      summary: personInput.signal_text,
      source_url: personInput.signal_source,
      source_date: personInput.signal_source_date,
      strength:
        personInput.personalization_confidence === "HIGH"
          ? 90
          : personInput.personalization_confidence === "MEDIUM"
            ? 75
            : 40,
      metadata: {
        generated_by: "ai_discovery",
        factor_type: "personalization_signal",
        messaging_persona: personInput.messaging_persona,
        personalized_hook: personInput.personalized_hook,
        confidence: personInput.personalization_confidence,
      },
    });
  }

  const { error: taskError } = await supabase.from("tasks").insert({
    workspace_id: workspaceId,
    contact_id: contact.id,
    account_id: accountId,
    task_type: "new_outreach",
    title: `Send LinkedIn request to ${personInput.full_name}`,
    due_at: new Date().toISOString(),
    priority: overallScore,
    status: "open",
    metadata: { lifecycle_stage: "LinkedIn Request Ready" },
  });

  if (taskError) throw new Error(taskError.message);

  const crm = await syncContactToGoogleSheet({ supabase, workspaceId, contactId: contact.id });
  return { id: contact.id, accountId, existed: false, crmWarning: crmWarning(crm) } as const;
}

export async function saveRecommendedAccount(account: DiscoveryAccount) {
  try {
    const { supabase, workspace } = await requireWorkspace();
    const result = await ensureRecommendedAccount({ supabase, workspaceId: workspace.id, account });
    revalidatePath("/discover");
    revalidatePath("/accounts");
    return { ok: true, ...result };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "Could not save account" };
  }
}

export async function saveRecommendedAccountsBulk(accounts: DiscoveryAccount[]) {
  try {
    const parsed = accounts.map((account) => DiscoveryAccountSchema.parse(account));
    const { supabase, workspace } = await requireWorkspace();
    const results: Array<{ key: string; id: string; existed: boolean }> = [];

    for (const account of parsed) {
      const result = await ensureRecommendedAccount({ supabase, workspaceId: workspace.id, account });
      results.push({ key: accountKey(account), id: result.id, existed: result.existed });
    }

    revalidatePath("/discover");
    revalidatePath("/accounts");
    return { ok: true, results };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "Could not save selected accounts" };
  }
}

export async function saveRecommendedProspect(input: { account: DiscoveryAccount; person: DiscoveryPerson }) {
  try {
    const { supabase, workspace } = await requireWorkspace();
    const result = await ensureRecommendedProspect({
      supabase,
      workspaceId: workspace.id,
      account: input.account,
      person: input.person,
    });
    revalidatePath("/discover");
    revalidatePath("/accounts");
    revalidatePath("/people");
    revalidatePath("/today");
    return { ok: true, ...result };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "Could not save prospect" };
  }
}

export async function saveRecommendedProspectsBulk(items: Array<{ account: DiscoveryAccount; person: DiscoveryPerson }>) {
  try {
    const parsed = items.map((item) => ({
      account: DiscoveryAccountSchema.parse(item.account),
      person: DiscoveryPersonSchema.parse(item.person),
    }));
    const { supabase, workspace } = await requireWorkspace();
    const results: Array<{ linkedin_url: string; id?: string; existed?: boolean; crmWarning?: string; error?: string }> = [];

    for (const item of parsed) {
      try {
        const result = await ensureRecommendedProspect({
          supabase,
          workspaceId: workspace.id,
          account: item.account,
          person: item.person,
        });
        results.push({
          linkedin_url: item.person.linkedin_url,
          id: result.id,
          existed: result.existed,
          crmWarning: result.crmWarning,
        });
      } catch (error) {
        unstable_rethrow(error);
        results.push({
          linkedin_url: item.person.linkedin_url,
          error: error instanceof Error ? error.message : "Could not save prospect",
        });
      }
    }

    revalidatePath("/discover");
    revalidatePath("/accounts");
    revalidatePath("/people");
    revalidatePath("/today");

    const added = results.filter((result) => result.id && !result.existed).length;
    const existing = results.filter((result) => result.id && result.existed).length;
    const failed = results.filter((result) => result.error).length;
    const crmWarnings = results.filter((result) => result.crmWarning).length;

    return { ok: true, results, added, existing, failed, crmWarnings };
  } catch (error) {
    unstable_rethrow(error);
    return { error: error instanceof Error ? error.message : "Could not save selected prospects" };
  }
}
