/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/workspace";
import { emitAndProcessRelationshipEvent } from "@/lib/relationship-events";
import type { ContactStatus } from "@/types/domain";
import {
  markMyLinkedInAccepted,
  markMyLinkedInRequestSent,
  markTeamLinkedInReady,
} from "@/lib/actions/linkedin-lanes";
import {
  assertRelationshipActionAllowed,
  getCurrentSenderContext,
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

export async function markLinkedInReady(contactId: string) {
  return markTeamLinkedInReady(contactId);
}

export async function markLinkedInRequestSent(contactId: string) {
  return markMyLinkedInRequestSent(contactId);
}

export async function markLinkedInAccepted(contactId: string) {
  return markMyLinkedInAccepted(contactId);
}

export async function scheduleCall(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const contactId = String(formData.get("contact_id") ?? "");
  const scheduledValue = String(formData.get("scheduled_at") ?? "");
  const meetingUrl = String(formData.get("meeting_url") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;

  if (!contactId || !scheduledValue) {
    return { error: "Contact and call time are required." };
  }

  const scheduledAt = new Date(scheduledValue);
  if (Number.isNaN(scheduledAt.getTime())) {
    return { error: "Enter a valid call date and time." };
  }

  try {
    await assertRelationshipActionAllowed(supabase, workspace.id, contactId, sender.userId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Relationship action blocked." };
  }

  const { data: contact } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();

  if (!contact) return { error: "Contact not found" };

  const { data: meeting, error } = await table
    .from("meetings")
    .insert({
      workspace_id: workspace.id,
      contact_id: contactId,
      account_id: contact.account_id,
      owner_user_id: sender.userId,
      scheduled_at: scheduledAt.toISOString(),
      meeting_url: meetingUrl,
      notes,
      status: "scheduled",
    })
    .select("id")
    .single();

  if (error || !meeting) {
    return { error: error?.message ?? "Could not schedule call" };
  }

  await table
    .from("contacts")
    .update({
      contact_status: "Call Scheduled",
      next_follow_up_at: scheduledAt.toISOString(),
    })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId,
    userId: sender.userId,
    status: "Call Scheduled",
    relationshipOwner: true,
    nextFollowUpAt: scheduledAt.toISOString(),
  });

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("contact_id", contactId)
    .eq("workspace_id", workspace.id)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open");

  await table.from("tasks").insert({
    workspace_id: workspace.id,
    contact_id: contactId,
    account_id: contact.account_id,
    assigned_user_id: sender.userId,
    task_type: "meeting",
    title: `Call with ${contact.full_name}`,
    due_at: scheduledAt.toISOString(),
    priority: contact.overall_score ?? 50,
    status: "open",
    metadata: { meeting_id: meeting.id },
  });

  const { data: lastTouch } = await table
    .from("touchpoints")
    .select("id")
    .eq("contact_id", contactId)
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (lastTouch) {
    await table
      .from("touchpoints")
      .update({ outcome: "Meeting" })
      .eq("id", lastTouch.id);
  }

  await emitAndProcessRelationshipEvent(supabase, {
    workspaceId: workspace.id,
    contactId,
    actorUserId: sender.userId,
    eventType: "meeting_scheduled",
    source: "manual",
    idempotencyKey: `meeting:${meeting.id}:scheduled`,
    occurredAt: new Date().toISOString(),
    payload: {
      meeting_id: meeting.id,
      scheduled_at: scheduledAt.toISOString(),
    },
  });

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status: "Call Scheduled",
    crmStatusHeader: sender.crmStatusHeader,
  });

  revalidateContact(contactId);
  return {
    ok: true,
    meetingId: meeting.id,
    crmWarning: senderCrmWarning(crm),
  };
}

export async function completeCall(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const contactId = String(formData.get("contact_id") ?? "");
  const meetingId = String(formData.get("meeting_id") ?? "");
  const notes = String(formData.get("notes") ?? "").trim() || null;
  const nextStep = String(formData.get("next_step") ?? "").trim() || null;

  if (!contactId || !meetingId) return { error: "Meeting is required." };

  try {
    await assertRelationshipActionAllowed(supabase, workspace.id, contactId, sender.userId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Relationship action blocked." };
  }

  const { data: contact } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();

  if (!contact) return { error: "Contact not found" };

  const now = new Date();

  const { error } = await table
    .from("meetings")
    .update({
      status: "completed",
      notes,
      next_step: nextStep,
      completed_at: now.toISOString(),
    })
    .eq("id", meetingId)
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contactId)
    .eq("owner_user_id", sender.userId);

  if (error) return { error: error.message };

  await table
    .from("contacts")
    .update({ contact_status: "Call Completed", next_follow_up_at: null })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId,
    userId: sender.userId,
    status: "Call Completed",
    relationshipOwner: true,
    nextFollowUpAt: null,
  });

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("contact_id", contactId)
    .eq("workspace_id", workspace.id)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open")
    .eq("task_type", "meeting");

  if (nextStep) {
    await table.from("tasks").insert({
      workspace_id: workspace.id,
      contact_id: contactId,
      account_id: contact.account_id,
      assigned_user_id: sender.userId,
      task_type: "post_call",
      title: nextStep,
      due_at: now.toISOString(),
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: { meeting_id: meetingId },
    });
  }

  const crmNote = [notes, nextStep ? `Next step: ${nextStep}` : null]
    .filter(Boolean)
    .join(" | ");

  await emitAndProcessRelationshipEvent(supabase, {
    workspaceId: workspace.id,
    contactId,
    actorUserId: sender.userId,
    eventType: "meeting_completed",
    source: "manual",
    idempotencyKey: `meeting:${meetingId}:completed`,
    occurredAt: now.toISOString(),
    payload: {
      meeting_id: meetingId,
      next_step: nextStep,
    },
  });

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status: "Call Completed",
    crmStatusHeader: sender.crmStatusHeader,
    note: crmNote || null,
  });

  revalidateContact(contactId);
  return { ok: true, crmWarning: senderCrmWarning(crm) };
}

export async function setPostCallStatus(
  contactId: string,
  status: ContactStatus,
  nextStep?: string,
) {
  if (
    !["Follow-up", "Opportunity", "Closed", "Not Interested"].includes(status)
  ) {
    return { error: "Invalid post-call status" };
  }

  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  try {
    await assertRelationshipActionAllowed(supabase, workspace.id, contactId, sender.userId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Relationship action blocked." };
  }

  const { data: contact } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("id", contactId)
    .eq("workspace_id", workspace.id)
    .maybeSingle();

  if (!contact) return { error: "Contact not found" };

  const now = new Date();

  await table
    .from("contacts")
    .update({ contact_status: status })
    .eq("id", contactId)
    .eq("workspace_id", workspace.id);

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId,
    userId: sender.userId,
    status: status as any,
    relationshipOwner: !["Not Interested"].includes(status),
  });

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("contact_id", contactId)
    .eq("workspace_id", workspace.id)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open")
    .eq("task_type", "post_call");

  if (status === "Follow-up") {
    await table.from("tasks").insert({
      workspace_id: workspace.id,
      contact_id: contactId,
      account_id: contact.account_id,
      assigned_user_id: sender.userId,
      task_type: "follow_up",
      title:
        nextStep?.trim() ||
        `Follow up with ${contact.full_name} after call`,
      due_at: now.toISOString(),
      priority: contact.overall_score ?? 50,
      status: "open",
    });
  }

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId,
    status,
    crmStatusHeader: sender.crmStatusHeader,
    note: nextStep?.trim() || null,
  });

  revalidateContact(contactId);
  return { ok: true, crmWarning: senderCrmWarning(crm) };
}
