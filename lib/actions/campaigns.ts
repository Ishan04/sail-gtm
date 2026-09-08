"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";

export async function createCampaign(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Name is required" };

  const { error } = await supabase.from("campaigns").insert({
    workspace_id: workspace.id,
    name,
    persona: String(formData.get("persona") ?? "") || null,
    thesis: String(formData.get("thesis") ?? "") || null,
    messaging_angle: String(formData.get("messaging_angle") ?? "") || null,
    status: "draft",
  });

  if (error) return { error: error.message };
  revalidatePath("/campaigns");
  return { ok: true };
}

export async function updateCampaignStatus(
  campaignId: string,
  status: "draft" | "active" | "paused" | "completed",
) {
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase
    .from("campaigns")
    .update({ status })
    .eq("id", campaignId)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  revalidatePath("/campaigns");
  revalidatePath(`/campaigns/${campaignId}`);
  return { ok: true };
}
