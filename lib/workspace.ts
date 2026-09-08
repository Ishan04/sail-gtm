import { redirect } from "next/navigation";
import { createClient, type ServerSupabaseClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database";

export type WorkspaceContext = {
  supabase: ServerSupabaseClient;
  user: { id: string; email?: string };
  workspace: Tables<"workspaces">;
};

export async function requireWorkspace(): Promise<WorkspaceContext> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  const { data: memberships, error: membershipError } = await supabase
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", user.id)
    .limit(1);

  if (membershipError) {
    throw new Error(membershipError.message);
  }

  if (memberships && memberships.length > 0) {
    const { data: workspace, error } = await supabase
      .from("workspaces")
      .select("*")
      .eq("id", memberships[0].workspace_id)
      .single();

    if (error || !workspace) {
      throw new Error(error?.message ?? "Workspace not found");
    }

    return {
      supabase,
      user: { id: user.id, email: user.email },
      workspace,
    };
  }

  const { data: workspace, error: createError } = await supabase
    .from("workspaces")
    .insert({
      name: "Founder workspace",
      created_by: user.id,
    })
    .select("*")
    .single();

  if (createError || !workspace) {
    throw new Error(createError?.message ?? "Unable to create workspace");
  }

  const { error: memberError } = await supabase.from("workspace_members").insert({
    workspace_id: workspace.id,
    user_id: user.id,
    role: "owner",
  });

  if (memberError) {
    throw new Error(memberError.message);
  }


  return {
    supabase,
    user: { id: user.id, email: user.email },
    workspace,
  };
}
