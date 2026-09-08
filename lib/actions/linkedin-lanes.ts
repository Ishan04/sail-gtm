/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";
import { emitAndProcessRelationshipEvent } from "@/lib/relationship-events";
import {
  assertRelationshipActionAllowed,
  claimRelationship,
  ensureTeamRequestLanes,
  getCurrentSenderContext,
  getMyLane,
  requestFollowUpDate,
  senderCrmWarning,
  setMyLaneStatus,
  syncMyLaneToCrm,
} from "@/lib/outreach-senders";

function revalidateContact(contactId: string) {
  revalidatePath("/today");
  revalidatePath("/today/linkedin-requests");
  revalidatePath("/people");
  revalidatePath(`/people/${contactId}`);
  revalidatePath("/insights");
}

export async function markTeamLinkedInReady(contactId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  try {
    await assertRelationshipActionAllowed(
      supabase,
      workspace.id,
      contactId,
      sender.userId,
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Outreach blocked." };
  }

  const { data: contact } = await table
    .from("contacts")
    .select("id, linkedin_url")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();

  if (!contact) return { error: "Contact not found" };
  if (!contact.linkedin_url || !contact.linkedin_url.includes("linkedin.com/")) {
    return { error: "Add a LinkedIn profile URL before starting LinkedIn outreach." };
  }

  await table
    .from("contacts")
    .update({ contact_status: "LinkedIn Request Ready" })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  await ensureTeamRequestLanes(supabase, workspace.id);
  revalidateContact(contactId);
  return { ok: true };
}

export async function markMyLinkedInRequestSent(contactId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  await ensureTeamRequestLanes(supabase, workspace.id);

  try {
    await assertRelationshipActionAllowed(
      supabase,
      workspace.id,
      contactId,
      sender.userId,
    );
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Outreach blocked." };
  }

  const [{ data: contact }, lane] = await Promise.all([
    table
      .from("contacts")
      .select("id, account_id, full_name, linkedin_url, overall_score, contact_status")
      .eq("id", contactId)
      .eq("workspace_id", workspace.id)
      .maybeSingle(),
    getMyLane(supabase, workspace.id, contactId, sender.userId),
  ]);

  if (!contact) return { error: "Contact not found" };
  if (!contact.linkedin_url) return { error: "LinkedIn URL is required." };
  if (lane?.status === "Suppressed") {
    return {
      error:
        lane.suppressed_reason ||
        "Outreach is suppressed because another teammate owns this relationship.",
    };
  }

  const now = new Date();
  const followAt = requestFollowUpDate(now);

  const { data: lastTouch } = await table
    .from("touchpoints")
    .select("touch_number")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("sender_user_id", sender.userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data: requestTouch, error: touchError } = await table
    .from("touchpoints")
    .insert({
      workspace_id: workspace.id,
      contact_id: contactId,
      sender_user_id: sender.userId,
      channel: "LinkedIn Connection",
      message: "LinkedIn connection request sent",
      touch_number: (lastTouch?.touch_number ?? 0) + 1,
      sent_at: now.toISOString(),
      outcome: "No Response",
      next_follow_up_at: followAt?.toISOString() ?? null,
    })
    .select("id")
    .single();
  if (touchError || !requestTouch) {
    return { error: touchError?.message ?? "Could not record LinkedIn request." };
  }

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId,
    userId: sender.userId,
    status: "LinkedIn Request Sent",
    relationshipOwner: false,
    requestSentAt: now.toISOString(),
    lastContactedAt: now.toISOString(),
    nextFollowUpAt: followAt?.toISOString() ?? null,
  });

  if (
    ![
      "LinkedIn Accepted",
      "Message Ready",
      "Message Sent",
      "Replied",
      "Call Scheduled",
      "Call Completed",
      "Opportunity",
      "Closed",
      "Not Interested",
      "Do Not Contact",
    ].includes(contact.contact_status)
  ) {
    await table
      .from("contacts")
      .update({
        contact_status: "LinkedIn Request Sent",
        last_contacted_at: now.toISOString(),
      })
      .eq("id", contactId)
      .eq("workspace_id", workspace.id);
  }

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open")
    .eq("task_type", "new_outreach");

  if (followAt) {
    await table.from("tasks").insert({
      workspace_id: workspace.id,
      contact_id: contactId,
      account_id: contact.account_id,
      assigned_user_id: sender.userId,
      task_type: "follow_up",
      title: `Check LinkedIn acceptance for ${contact.full_name}`,
      due_at: followAt.toISOString(),
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: { lifecycle_stage: "LinkedIn Request Sent", source: "sender_lane" },
    });
  }

  await emitAndProcessRelationshipEvent(supabase, {
    workspaceId: workspace.id,
    contactId,
    actorUserId: sender.userId,
    eventType: "linkedin_request_sent",
    source: "manual",
    idempotencyKey: `touchpoint:${requestTouch.id}:linkedin_request_sent`,
    occurredAt: now.toISOString(),
    payload: {
      touchpoint_id: requestTouch.id,
      next_follow_up_at: followAt?.toISOString() ?? null,
    },
  });

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status: "LinkedIn Request Sent",
    crmStatusHeader: sender.crmStatusHeader,
  });

  revalidateContact(contactId);
  return { ok: true, crmWarning: senderCrmWarning(crm) };
}

export async function markMyLinkedInAccepted(contactId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  await ensureTeamRequestLanes(supabase, workspace.id);

  const [{ data: contact }, lane] = await Promise.all([
    table
      .from("contacts")
      .select("id, account_id, full_name, overall_score")
      .eq("id", contactId)
      .eq("workspace_id", workspace.id)
      .maybeSingle(),
    getMyLane(supabase, workspace.id, contactId, sender.userId),
  ]);

  if (!contact) return { error: "Contact not found" };
  if (lane?.status === "Suppressed") {
    return {
      error:
        lane.suppressed_reason || "Another teammate already owns this relationship.",
    };
  }

  let claim;
  try {
    claim = await claimRelationship(supabase, {
      workspaceId: workspace.id,
      contactId,
      userId: sender.userId,
    });
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not claim relationship." };
  }

  if (!claim.claimed && claim.ownerUserId !== sender.userId) {
    return { error: "Another teammate already owns this relationship." };
  }

  const now = new Date();
  const { data: connectionTouch } = await table
    .from("touchpoints")
    .select("id")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("sender_user_id", sender.userId)
    .eq("channel", "LinkedIn Connection")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (connectionTouch) {
    await table
      .from("touchpoints")
      .update({ outcome: "Accepted", next_follow_up_at: null })
      .eq("id", connectionTouch.id);
  }

  await table
    .from("contacts")
    .update({ contact_status: "LinkedIn Accepted", next_follow_up_at: null })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open");

  // The claim RPC suppresses all competing sender tasks first. Now only the
  // winning sender receives the next action.
  await table.from("tasks").insert({
    workspace_id: workspace.id,
    contact_id: contactId,
    account_id: contact.account_id,
    assigned_user_id: sender.userId,
    task_type: "follow_up",
    title: `Send LinkedIn message to ${contact.full_name}`,
    due_at: now.toISOString(),
    priority: contact.overall_score ?? 50,
    status: "open",
    metadata: {
      lifecycle_stage: "LinkedIn Accepted",
      source: "sender_lane",
      relationship_owner: true,
    },
  });

  await emitAndProcessRelationshipEvent(supabase, {
    workspaceId: workspace.id,
    contactId,
    actorUserId: sender.userId,
    eventType: "linkedin_request_accepted",
    source: "manual",
    idempotencyKey: `contact:${contactId}:sender:${sender.userId}:linkedin_request_accepted`,
    occurredAt: now.toISOString(),
    payload: { relationship_owner: true },
  });

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status: "LinkedIn Accepted",
    crmStatusHeader: sender.crmStatusHeader,
  });

  revalidateContact(contactId);
  return { ok: true, crmWarning: senderCrmWarning(crm) };
}
