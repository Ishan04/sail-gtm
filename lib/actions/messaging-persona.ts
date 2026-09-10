"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { MESSAGING_PERSONAS } from "@/lib/messaging/persona-templates";
import { requireWorkspace } from "@/lib/workspace";
import type { MessagingPersona } from "@/types/domain";

export async function setMessagingPersona(
  contactId: string,
  persona: MessagingPersona,
) {
  if (!MESSAGING_PERSONAS.includes(persona)) {
    return { error: "Invalid messaging persona." };
  }

  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { error } = await supabase
    .from("contacts")
    .update({
      messaging_persona: persona,
      messaging_persona_source: "manual",
      messaging_persona_overridden_by: sender.userId,
      messaging_persona_overridden_at: new Date().toISOString(),
      personalization_signal_type: null,
      personalization_signal_text: null,
      personalization_signal_source: null,
      personalization_signal_source_date: null,
      personalized_hook: null,
      personalization_confidence: null,
      personalization_updated_at: null,
    })
    .eq("workspace_id", workspace.id)
    .eq("id", contactId);

  if (error) return { error: error.message };

  revalidatePath(`/people/${contactId}`);
  revalidatePath("/people");
  revalidatePath("/today");
  return { ok: true };
}
