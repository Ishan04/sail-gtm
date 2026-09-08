/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";
import { getCurrentSenderContext } from "@/lib/outreach-senders";

export async function updateMySenderProfile(formData: FormData): Promise<void> {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const displayName = String(formData.get("display_name") ?? "").trim();
  const crmStatusHeader = String(formData.get("crm_status_header") ?? "").trim();

  if (!displayName || displayName.length > 120) {
    throw new Error("Enter a valid sender name.");
  }

  if (crmStatusHeader.length > 100) {
    throw new Error("CRM status column name is too long.");
  }

  const { error } = await (supabase as any)
    .from("workspace_sender_profiles")
    .update({
      display_name: displayName,
      crm_status_header: crmStatusHeader || null,
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspace.id)
    .eq("user_id", sender.userId);

  if (error) throw new Error(error.message);

  revalidatePath("/today");
  revalidatePath("/today/linkedin-requests");
  revalidatePath("/settings/outreach");
}
