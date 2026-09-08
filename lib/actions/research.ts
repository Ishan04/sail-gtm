"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";

export async function addResearchSignal(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const accountId = String(formData.get("account_id") ?? "");
  const contactId = String(formData.get("contact_id") ?? "") || null;
  const title = String(formData.get("title") ?? "").trim();
  const summary = String(formData.get("summary") ?? "").trim();
  const sourceUrl = String(formData.get("source_url") ?? "").trim() || null;
  const signalType = String(formData.get("signal_type") ?? "manual_research") || "manual_research";
  const rawStrength = Number.parseInt(String(formData.get("strength") ?? "75"), 10);
  const strength = Number.isFinite(rawStrength) ? Math.max(0, Math.min(100, rawStrength)) : 75;

  if (!accountId || !title) return { error: "Account and title are required." };

  const { data: account } = await supabase
    .from("accounts")
    .select("id")
    .eq("id", accountId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();
  if (!account) return { error: "Account not found." };

  if (contactId) {
    const { data: contact } = await supabase
      .from("contacts")
      .select("id")
      .eq("id", contactId)
      .eq("account_id", accountId)
      .eq("workspace_id", workspace.id)
      .maybeSingle();
    if (!contact) return { error: "Contact not found." };
  }

  const { error } = await supabase.from("research_signals").insert({
    workspace_id: workspace.id,
    account_id: accountId,
    contact_id: contactId,
    signal_type: signalType,
    title,
    summary: summary || null,
    source_url: sourceUrl,
    strength,
    metadata: { added_by: "user" },
  });

  if (error) return { error: error.message };
  revalidatePath(`/accounts/${accountId}`);
  if (contactId) revalidatePath(`/people/${contactId}`);
  return { ok: true };
}
