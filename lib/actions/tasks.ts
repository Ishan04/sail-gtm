"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";

export async function completeTask(taskId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase
    .from("tasks")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  revalidatePath("/today");
  return { ok: true };
}

export async function dismissTask(taskId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase
    .from("tasks")
    .update({ status: "dismissed", completed_at: new Date().toISOString() })
    .eq("id", taskId)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  revalidatePath("/today");
  return { ok: true };
}
