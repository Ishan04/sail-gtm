"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";
import { syncContactToGoogleSheet } from "@/lib/google-sheet-crm";

function refresh() {
  revalidatePath("/today");
  revalidatePath("/today/linkedin-acceptances");
  revalidatePath("/people");
  revalidatePath("/insights");
}

export async function confirmAcceptanceEvent(formData: FormData) {
  const eventId = String(formData.get("event_id") ?? "");
  const contactId = String(formData.get("contact_id") ?? "");
  if (!eventId || !contactId) return;

  const { supabase, workspace } = await requireWorkspace();

  const { data: event } = await supabase
    .from("linkedin_acceptance_events")
    .select("id, status")
    .eq("workspace_id", workspace.id)
    .eq("id", eventId)
    .maybeSingle();

  if (!event || event.status !== "needs_review") return;

  const { data: contact } = await supabase
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("workspace_id", workspace.id)
    .eq("id", contactId)
    .maybeSingle();

  if (!contact) return;

  const now = new Date().toISOString();

  await supabase
    .from("contacts")
    .update({ contact_status: "LinkedIn Accepted", next_follow_up_at: null })
    .eq("workspace_id", workspace.id)
    .eq("id", contact.id);

  await supabase
    .from("tasks")
    .update({ status: "completed", completed_at: now })
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contact.id)
    .eq("status", "open");

  await supabase.from("tasks").insert({
    workspace_id: workspace.id,
    contact_id: contact.id,
    account_id: contact.account_id,
    task_type: "follow_up",
    title: `Send LinkedIn message to ${contact.full_name}`,
    due_at: now,
    priority: contact.overall_score ?? 50,
    status: "open",
    metadata: { source: "linkedin_acceptance_review" },
  });

  await supabase
    .from("linkedin_acceptance_events")
    .update({
      status: "manually_matched",
      matched_contact_id: contact.id,
      match_confidence: 1,
      processed_at: now,
    })
    .eq("workspace_id", workspace.id)
    .eq("id", eventId);

  await syncContactToGoogleSheet({
    supabase: supabase as any,
    workspaceId: workspace.id,
    contactId: contact.id,
    note: "LinkedIn acceptance confirmed from forwarded notification email.",
  });

  refresh();
}

export async function dismissAcceptanceEvent(formData: FormData) {
  const eventId = String(formData.get("event_id") ?? "");
  if (!eventId) return;

  const { supabase, workspace } = await requireWorkspace();

  await supabase
    .from("linkedin_acceptance_events")
    .update({
      status: "dismissed",
      processed_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspace.id)
    .eq("id", eventId)
    .eq("status", "needs_review");

  refresh();
}
