import { NextResponse } from "next/server";
import { requireWorkspace } from "@/lib/workspace";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { processDueRelationshipAutomations } from "@/lib/relationship-events";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const { supabase, workspace } = await requireWorkspace();
    const sender = await getCurrentSenderContext(supabase, workspace.id);

    const result = await processDueRelationshipAutomations(supabase, {
      workspaceId: workspace.id,
      actorUserId: sender.userId,
      limit: 8,
    });

    return NextResponse.json(result, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("Due relationship automation processing failed", {
      error: error instanceof Error ? error.message : "unknown",
    });

    return NextResponse.json(
      { error: "Could not reconcile relationship timers." },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
