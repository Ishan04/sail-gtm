"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";

export async function saveIcp(description: string) {
  const text = description.trim();
  if (!text) return { error: "ICP cannot be empty." };

  const { supabase, workspace } = await requireWorkspace();
  const { data: active } = await supabase
    .from("icp_profiles")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (active) {
    const { error } = await supabase
      .from("icp_profiles")
      .update({ description: text, target_personas: [], filters: {} })
      .eq("id", active.id)
      .eq("workspace_id", workspace.id);
    if (error) return { error: error.message };
    await supabase
      .from("icp_profiles")
      .update({ is_active: false })
      .eq("workspace_id", workspace.id)
      .eq("is_active", true)
      .neq("id", active.id);
  } else {
    const { error } = await supabase.from("icp_profiles").insert({
      workspace_id: workspace.id,
      name: "Primary ICP",
      description: text,
      target_personas: [],
      filters: {},
      is_active: true,
    });
    if (error) return { error: error.message };
  }

  revalidatePath("/discover");
  return { ok: true, description: text };
}

export async function getSavedIcpText(workspaceId?: string) {
  const { supabase, workspace } = await requireWorkspace();

  if (workspaceId && workspace.id !== workspaceId) {
    throw new Error("Workspace mismatch.");
  }

  const { data, error } = await supabase
    .from("icp_profiles")
    .select("description")
    .eq("workspace_id", workspace.id)
    .eq("is_active", true)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data?.description?.trim() ?? "";
}