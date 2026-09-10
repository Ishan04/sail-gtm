/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { revalidatePath } from "next/cache";
import { nextFollowUp, type FollowUpEvent } from "@/lib/follow-up";
import { requireWorkspace } from "@/lib/workspace";
import { emitAndProcessRelationshipEvent } from "@/lib/relationship-events";
import {
  assertRelationshipActionAllowed,
  getCurrentSenderContext,
  senderCrmWarning,
  setMyLaneStatus,
  syncMyLaneToCrm,
} from "@/lib/outreach-senders";
import { markMyLinkedInAccepted } from "@/lib/actions/linkedin-lanes";
import type { Database } from "@/types/database";
import type { DraftChannel } from "@/types/domain";

type TouchChannel =
  Database["public"]["Tables"]["touchpoints"]["Row"]["channel"];
type ContactStatus =
  Database["public"]["Tables"]["contacts"]["Row"]["contact_status"];

function eventForChannel(
  channel: DraftChannel,
  lastChannel?: TouchChannel | null,
): FollowUpEvent {
  if (channel === "LinkedIn Connection") return "linkedin_connection_sent";
  if (channel === "LinkedIn DM") return "linkedin_dm_sent";
  if (channel === "Email") return "email_sent";
  if (lastChannel === "LinkedIn Connection") return "linkedin_connection_sent";
  if (lastChannel === "LinkedIn DM") return "linkedin_dm_sent";
  return "email_sent";
}

function touchChannel(
  channel: DraftChannel,
  lastChannel?: TouchChannel | null,
): TouchChannel {
  if (channel === "Follow-up") {
    return lastChannel &&
      lastChannel !== "Referral" &&
      lastChannel !== "Other"
      ? lastChannel
      : "Email";
  }
  return channel;
}

function statusAfterSend(
  channel: DraftChannel,
  current: ContactStatus,
): ContactStatus {
  if (
    ["Opportunity", "Closed", "Not Interested", "Do Not Contact"].includes(
      current,
    )
  ) {
    return current;
  }
  if (channel === "LinkedIn Connection") return "LinkedIn Request Sent";
  return "Message Sent";
}

function followUpTitle(channel: DraftChannel, name: string) {
  if (channel === "LinkedIn Connection") {
    return `Check LinkedIn acceptance for ${name}`;
  }
  return `Follow up with ${name}`;
}

export async function saveMessageDraft(input: {
  contactId: string;
  campaignId?: string | null;
  channel: DraftChannel;
  subject: string | null;
  message: string;
  personalization_used: string;
  value_prop_used: string;
  cta_used: string;
  model?: string;
}) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { data, error } = await table
    .from("message_drafts")
    .insert({
      workspace_id: workspace.id,
      contact_id: input.contactId,
      sender_user_id: sender.userId,
      campaign_id: input.campaignId ?? null,
      channel: input.channel,
      subject: input.subject,
      generated_message: input.message,
      personalization_used: input.personalization_used,
      value_prop_used: input.value_prop_used,
      cta_used: input.cta_used,
      model: input.model ?? null,
      prompt_version: "v2",
    })
    .select("id")
    .single();

  if (error) return { error: error.message };
  return { id: data.id };
}

export async function updateDraftMessage(
  draftId: string,
  editedMessage: string,
) {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { error } = await (supabase as any)
    .from("message_drafts")
    .update({ edited_message: editedMessage, message_manually_edited: true, approved_at: null })
    .eq("id", draftId)
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId);

  if (error) return { error: error.message };
  return { ok: true };
}

export async function resetDraftToTemplate(draftId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);
  const table = supabase as any;

  const { data: draft, error: readError } = await table
    .from("message_drafts")
    .select("generated_message")
    .eq("id", draftId)
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId)
    .maybeSingle();

  if (readError || !draft) {
    return { error: readError?.message ?? "Draft not found." };
  }

  const { error } = await table
    .from("message_drafts")
    .update({
      edited_message: null,
      message_manually_edited: false,
      approved_at: null,
    })
    .eq("id", draftId)
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId);

  if (error) return { error: error.message };

  revalidatePath("/people");
  return { ok: true, message: draft.generated_message as string };
}

export async function approveDraft(draftId: string) {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { error } = await (supabase as any)
    .from("message_drafts")
    .update({ approved_at: new Date().toISOString() })
    .eq("id", draftId)
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId);

  if (error) return { error: error.message };

  revalidatePath("/people");
  return { ok: true };
}

export async function markDraftSent(input: {
  contactId: string;
  draftId?: string | null;
  channel: DraftChannel;
  message: string;
}) {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);
  const now = new Date();

  const { data: contact } = await table
    .from("contacts")
    .select("id, account_id, contact_status, overall_score, full_name")
    .eq("id", input.contactId)
    .eq("workspace_id", workspace.id)
    .single();

  if (!contact) return { error: "Contact not found" };

  try {
    await assertRelationshipActionAllowed(supabase, workspace.id, contact.id, sender.userId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Duplicate outreach blocked." };
  }

  const { data: lastTouch } = await table
    .from("touchpoints")
    .select("channel, touch_number")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contact.id)
    .eq("sender_user_id", sender.userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const channel = touchChannel(input.channel, lastTouch?.channel);
  const followEvent = eventForChannel(input.channel, lastTouch?.channel);
  const followAt = nextFollowUp(followEvent, now);
  const newStatus = statusAfterSend(input.channel, contact.contact_status);

  const { data: sentTouch, error: touchError } = await table
    .from("touchpoints")
    .insert({
      workspace_id: workspace.id,
      contact_id: contact.id,
      sender_user_id: sender.userId,
      message_draft_id: input.draftId ?? null,
      channel,
      message: input.message,
      touch_number: (lastTouch?.touch_number ?? 0) + 1,
      sent_at: now.toISOString(),
      outcome: "No Response",
      next_follow_up_at: followAt?.toISOString() ?? null,
    })
    .select("id")
    .single();

  if (touchError || !sentTouch) {
    return { error: touchError?.message ?? "Could not record sent message." };
  }

  const { error: contactError } = await table
    .from("contacts")
    .update({
      contact_status: newStatus,
      last_contacted_at: now.toISOString(),
      next_follow_up_at: followAt?.toISOString() ?? null,
    })
    .eq("id", contact.id)
    .eq("workspace_id", workspace.id);

  if (contactError) return { error: contactError.message };

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId: contact.id,
    userId: sender.userId,
    status: newStatus as any,
    relationshipOwner: input.channel !== "LinkedIn Connection",
    lastContactedAt: now.toISOString(),
    nextFollowUpAt: followAt?.toISOString() ?? null,
    requestSentAt:
      input.channel === "LinkedIn Connection" ? now.toISOString() : undefined,
  });

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("contact_id", contact.id)
    .eq("workspace_id", workspace.id)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open")
    .in("task_type", ["new_outreach", "follow_up", "reply"]);

  if (followAt) {
    await table.from("tasks").insert({
      workspace_id: workspace.id,
      contact_id: contact.id,
      account_id: contact.account_id,
      assigned_user_id: sender.userId,
      task_type: "follow_up",
      title: followUpTitle(input.channel, contact.full_name),
      due_at: followAt.toISOString(),
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: { lifecycle_stage: newStatus },
    });
  }

  if (input.channel !== "LinkedIn Connection") {
    await emitAndProcessRelationshipEvent(supabase, {
      workspaceId: workspace.id,
      contactId: contact.id,
      actorUserId: sender.userId,
      eventType: "message_sent",
      source: "manual",
      idempotencyKey: `touchpoint:${sentTouch.id}:message_sent`,
      occurredAt: now.toISOString(),
      payload: {
        touchpoint_id: sentTouch.id,
        channel,
        next_follow_up_at: followAt?.toISOString() ?? null,
      },
    });
  }

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId: contact.id,
    status: newStatus,
    crmStatusHeader: sender.crmStatusHeader,
  });

  revalidatePath("/today");
  revalidatePath("/people");
  revalidatePath(`/people/${contact.id}`);
  revalidatePath("/insights");

  return {
    ok: true,
    nextFollowUpAt: followAt?.toISOString() ?? null,
    crmWarning: senderCrmWarning(crm),
  };
}

export async function markContactOutcome(input: {
  contactId: string;
  outcome:
    | "accepted"
    | "positive_reply"
    | "neutral_reply"
    | "negative_reply";
  response?: string;
}) {
  if (input.outcome === "accepted") {
    return markMyLinkedInAccepted(input.contactId);
  }

  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);
  const now = new Date();

  const { data: contact } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("id", input.contactId)
    .eq("workspace_id", workspace.id)
    .single();

  if (!contact) return { error: "Contact not found" };

  try {
    await assertRelationshipActionAllowed(supabase, workspace.id, contact.id, sender.userId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Relationship action blocked." };
  }

  const { data: lastTouch } = await table
    .from("touchpoints")
    .select("id, channel")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contact.id)
    .eq("sender_user_id", sender.userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let status: ContactStatus = "Replied";
  let outcome:
    | "Positive Reply"
    | "Neutral Reply"
    | "Negative Reply" = "Positive Reply";
  let sentiment: "positive" | "neutral" | "negative" = "positive";
  let taskTitle = `Schedule call with ${contact.full_name}`;

  if (input.outcome === "neutral_reply") {
    outcome = "Neutral Reply";
    sentiment = "neutral";
    taskTitle = `Reply to ${contact.full_name}`;
  } else if (input.outcome === "negative_reply") {
    status = "Not Interested";
    outcome = "Negative Reply";
    sentiment = "negative";
  }

  if (lastTouch) {
    await table
      .from("touchpoints")
      .update({
        response: input.response ?? null,
        response_sentiment: sentiment,
        outcome,
        next_follow_up_at: null,
      })
      .eq("id", lastTouch.id);
  }

  await table
    .from("contacts")
    .update({ contact_status: status, next_follow_up_at: null })
    .eq("id", contact.id)
    .eq("workspace_id", workspace.id);

  await setMyLaneStatus(supabase, {
    workspaceId: workspace.id,
    contactId: contact.id,
    userId: sender.userId,
    status: status as any,
    relationshipOwner: status !== "Not Interested",
    lastContactedAt: now.toISOString(),
    nextFollowUpAt: null,
  });

  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now.toISOString() })
    .eq("contact_id", contact.id)
    .eq("workspace_id", workspace.id)
    .eq("assigned_user_id", sender.userId)
    .eq("status", "open");

  if (input.outcome !== "negative_reply") {
    await table.from("tasks").insert({
      workspace_id: workspace.id,
      contact_id: contact.id,
      account_id: contact.account_id,
      assigned_user_id: sender.userId,
      task_type: "reply",
      title: taskTitle,
      due_at: now.toISOString(),
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: { lifecycle_stage: status },
    });
  }

  await emitAndProcessRelationshipEvent(supabase, {
    workspaceId: workspace.id,
    contactId: contact.id,
    actorUserId: sender.userId,
    eventType: "reply_recorded",
    source: "manual",
    idempotencyKey: `touchpoint:${lastTouch?.id ?? contact.id}:reply:${input.outcome}`,
    occurredAt: now.toISOString(),
    payload: {
      outcome: input.outcome,
      touchpoint_id: lastTouch?.id ?? null,
    },
  });

  const crm = await syncMyLaneToCrm(supabase, {
    workspaceId: workspace.id,
    contactId: contact.id,
    status,
    crmStatusHeader: sender.crmStatusHeader,
    note: input.response?.trim() || null,
  });

  revalidatePath("/today");
  revalidatePath("/people");
  revalidatePath(`/people/${contact.id}`);
  revalidatePath("/insights");

  return { ok: true, crmWarning: senderCrmWarning(crm) };
}
