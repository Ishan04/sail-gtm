/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { googleSheetCrmEnabled, googleSheetCrmUrl } from "@/lib/google-sheet-crm";
import { getCurrentSenderContext, syncMyLaneToCrm } from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";

export async function syncContactCrm(contactId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { data: lane } = await (supabase as any)
    .from("contact_outreach_states")
    .select("status")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("sender_user_id", sender.userId)
    .maybeSingle();

  const { data: contact } = await (supabase as any)
    .from("contacts")
    .select("contact_status")
    .eq("workspace_id", workspace.id)
    .eq("id", contactId)
    .maybeSingle();

  const result = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status: lane?.status && lane.status !== "Suppressed" ? lane.status : contact?.contact_status ?? "Researching",
    crmStatusHeader: sender.crmStatusHeader,
  });

  revalidatePath(`/people/${contactId}`);
  return result;
}

export async function getCrmSyncConfig() {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  return {
    enabled: googleSheetCrmEnabled(),
    sheetUrl: googleSheetCrmUrl(),
    sheetName: process.env.GOOGLE_SHEET_CRM_TAB ?? "GTM list",
    statusHeader: sender.crmStatusHeader ?? "Not configured",
  };
}
