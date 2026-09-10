"use server";

import { revalidatePath } from "next/cache";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { MESSAGING_PERSONAS } from "@/lib/messaging/persona-templates";
import { requireWorkspace } from "@/lib/workspace";
import type { MessagingPersona } from "@/types/domain";

export async function saveMyMessageTemplate(formData: FormData) {
  const persona = String(formData.get("persona") ?? "") as MessagingPersona;
  const bodyTemplate = String(formData.get("body_template") ?? "").trim();

  if (!MESSAGING_PERSONAS.includes(persona)) {
    return { error: "Choose a valid persona." };
  }

  if (
    bodyTemplate.length < 20 ||
    bodyTemplate.length > 5000 ||
    !bodyTemplate.includes("[First]") ||
    !bodyTemplate.includes("[PERSONALIZED HOOK]")
  ) {
    return {
      error:
        "Template must contain [First] and [PERSONALIZED HOOK] and be 20-5000 characters.",
    };
  }

  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);
  const table = supabase;

  const { data: existing } = await table
    .from("workspace_message_templates")
    .select("id, version, body_template")
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId)
    .eq("persona", persona)
    .maybeSingle();

  if (existing) {
    if (existing.body_template === bodyTemplate) return { ok: true };

    const { error } = await table
      .from("workspace_message_templates")
      .update({
        body_template: bodyTemplate,
        version: (existing.version ?? 1) + 1,
      })
      .eq("id", existing.id)
      .eq("workspace_id", workspace.id)
      .eq("sender_user_id", sender.userId);

    if (error) return { error: error.message };
  } else {
    const { error } = await table.from("workspace_message_templates").insert({
      workspace_id: workspace.id,
      sender_user_id: sender.userId,
      persona,
      version: 1,
      body_template: bodyTemplate,
    });

    if (error) return { error: error.message };
  }

  revalidatePath("/campaigns");
  revalidatePath("/people");
  return { ok: true };
}
