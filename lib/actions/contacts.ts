"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";
import { crmWarning, syncContactToGoogleSheet } from "@/lib/google-sheet-crm";
import { CONTACT_STATUSES } from "@/types/domain";
import type { Database } from "@/types/database";

type ContactStatus = Database["public"]["Tables"]["contacts"]["Row"]["contact_status"];

export async function createContact(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const full_name = String(formData.get("full_name") ?? "").trim();
  const account_id = String(formData.get("account_id") ?? "");
  if (!full_name || !account_id) {
    return { error: "Name and account are required" };
  }

  const { data: account } = await supabase
    .from("accounts")
    .select("id, account_fit_score")
    .eq("id", account_id)
    .eq("workspace_id", workspace.id)
    .single();

  if (!account) return { error: "Account not found" };

  const persona = String(formData.get("persona") ?? "") || null;
  const parts = full_name.split(" ");
  const score = account.account_fit_score ?? null;

  const { data, error } = await supabase
    .from("contacts")
    .insert({
      workspace_id: workspace.id,
      account_id,
      full_name,
      first_name: parts[0] ?? null,
      last_name: parts.slice(1).join(" ") || null,
      title: String(formData.get("title") ?? "") || null,
      linkedin_url: String(formData.get("linkedin_url") ?? "") || null,
      email: String(formData.get("email") ?? "") || null,
      persona,
      persona_fit_score: null,
      signal_score: null,
      relationship_score: null,
      overall_score: score,
      contact_status: String(formData.get("linkedin_url") ?? "").trim() ? "LinkedIn Request Ready" : "Researching",
      source: "manual",
    })
    .select("id")
    .single();

  if (error) return { error: error.message };

  await supabase.from("tasks").insert({
    workspace_id: workspace.id,
    contact_id: data.id,
    account_id,
    task_type: String(formData.get("linkedin_url") ?? "").trim() ? "new_outreach" : "research",
    title: String(formData.get("linkedin_url") ?? "").trim() ? `Send LinkedIn request to ${full_name}` : `Research and add LinkedIn for ${full_name}`,
    due_at: new Date().toISOString(),
    priority: score ?? 50,
    status: "open",
  });

  const crm = await syncContactToGoogleSheet({ supabase, workspaceId: workspace.id, contactId: data.id });
  revalidatePath("/people");
  revalidatePath("/today");
  revalidatePath(`/accounts/${account_id}`);
  return { ok: true, id: data.id, crmWarning: crmWarning(crm) };
}

export async function updateContactStatus(contactId: string, status: ContactStatus) {
  const { supabase, workspace } = await requireWorkspace();
  if (!CONTACT_STATUSES.includes(status)) return { error: "Invalid status" };

  const { error } = await supabase
    .from("contacts")
    .update({ contact_status: status })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  const crm = await syncContactToGoogleSheet({ supabase, workspaceId: workspace.id, contactId });
  revalidatePath("/people");
  revalidatePath("/today");
  revalidatePath(`/people/${contactId}`);
  return { ok: true, crmWarning: crmWarning(crm) };
}

export async function bulkUpdateContactStatus(contactIds: string[], status: ContactStatus) {
  const { supabase, workspace } = await requireWorkspace();
  if (!CONTACT_STATUSES.includes(status)) return { error: "Invalid status" };
  if (contactIds.length === 0) return { error: "No contacts selected" };

  const { error } = await supabase
    .from("contacts")
    .update({ contact_status: status })
    .in("id", contactIds)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  const crmResults = await Promise.all(contactIds.map((contactId) => syncContactToGoogleSheet({ supabase, workspaceId: workspace.id, contactId })));
  const failed = crmResults.filter((result) => !result.ok);
  revalidatePath("/people");
  revalidatePath("/today");
  return { ok: true, crmWarning: failed.length ? `${failed.length} Google Sheet CRM sync${failed.length === 1 ? "" : "s"} failed.` : undefined };
}

export async function assignContactsToCampaign(contactIds: string[], campaignId: string) {
  const { supabase, workspace } = await requireWorkspace();
  if (contactIds.length === 0) return { error: "No contacts selected" };

  const { data: campaign } = await supabase
    .from("campaigns")
    .select("id")
    .eq("id", campaignId)
    .eq("workspace_id", workspace.id)
    .single();

  if (!campaign) return { error: "Campaign not found" };

  const { error } = await supabase.from("campaign_contacts").upsert(
    contactIds.map((contact_id) => ({
      campaign_id: campaignId,
      contact_id,
    })),
  );

  if (error) return { error: error.message };
  revalidatePath("/people");
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true };
}

export async function recastContactScore(contactId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const { data: contact } = await supabase
    .from("contacts")
    .select("overall_score")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();
  if (!contact) return { error: "Contact not found" };
  return { ok: true, overall: contact.overall_score };
}

export async function updateContactDetails(contactId: string, formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const linkedinUrl = String(formData.get("linkedin_url") ?? "").trim() || null;
  const email = String(formData.get("email") ?? "").trim() || null;
  const location = String(formData.get("location") ?? "").trim() || null;

  const { data: contact } = await supabase
    .from("contacts")
    .select("id, contact_status, full_name, account_id, overall_score")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();
  if (!contact) return { error: "Contact not found" };

  let nextStatus = contact.contact_status;
  if (linkedinUrl && ["Recommended", "Researching"].includes(contact.contact_status)) {
    nextStatus = "LinkedIn Request Ready";
  }

  const { error } = await supabase
    .from("contacts")
    .update({ linkedin_url: linkedinUrl, email, location, contact_status: nextStatus })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);
  if (error) return { error: error.message };

  if (linkedinUrl && nextStatus === "LinkedIn Request Ready") {
    await supabase.from("tasks").update({ status: "completed", completed_at: new Date().toISOString() })
      .eq("contact_id", contactId).eq("workspace_id", workspace.id).eq("status", "open").eq("task_type", "research");
    const { data: existingTask } = await supabase.from("tasks").select("id")
      .eq("contact_id", contactId).eq("workspace_id", workspace.id).eq("status", "open").eq("task_type", "new_outreach").limit(1).maybeSingle();
    if (!existingTask) {
      await supabase.from("tasks").insert({
        workspace_id: workspace.id,
        contact_id: contactId,
        account_id: contact.account_id,
        task_type: "new_outreach",
        title: `Send LinkedIn request to ${contact.full_name}`,
        due_at: new Date().toISOString(),
        priority: contact.overall_score ?? 50,
        status: "open",
      });
    }
  }

  const crm = await syncContactToGoogleSheet({ supabase, workspaceId: workspace.id, contactId });
  revalidatePath(`/people/${contactId}`);
  revalidatePath("/people");
  revalidatePath("/today");
  return { ok: true, crmWarning: crmWarning(crm) };
}
