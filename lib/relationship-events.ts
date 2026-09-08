/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import { nextFollowUp } from "@/lib/follow-up";
import {
  getRelationshipOwner,
  setMyLaneStatus,
} from "@/lib/outreach-senders";

export type RelationshipEventType =
  | "linkedin_request_sent"
  | "linkedin_request_accepted"
  | "message_sent"
  | "reply_recorded"
  | "meeting_scheduled"
  | "meeting_completed"
  | "linkedin_acceptance_wait_elapsed"
  | "message_followup_wait_elapsed";

export type RelationshipEventSource =
  | "manual"
  | "timer"
  | "system"
  | "gmail"
  | "calendar"
  | "linkedin_notification"
  | string;

type AnySupabase = any;

type EmitRelationshipEventInput = {
  workspaceId: string;
  contactId: string;
  actorUserId: string;
  eventType: RelationshipEventType;
  source?: RelationshipEventSource;
  idempotencyKey: string;
  occurredAt?: string;
  payload?: Record<string, unknown>;
};

type NextAction = {
  taskType: "follow_up" | "reply" | "meeting" | "post_call";
  title: string;
  dueAt: string | null;
  priority: number;
  metadata: Record<string, unknown>;
} | null;

function objectValue(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringValue(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function isoOrNull(value: unknown) {
  const raw = stringValue(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const STATE_RANK: Record<string, number> = {
  "LinkedIn Request Ready": 10,
  "LinkedIn Request Sent": 20,
  "LinkedIn Accepted": 30,
  "Message Ready": 35,
  "Message Sent": 40,
  Replied: 50,
  "Call Scheduled": 60,
  "Call Completed": 70,
  "Follow-up": 75,
  Opportunity: 80,
  Closed: 100,
  "Not Interested": 100,
  "Do Not Contact": 100,
  Suppressed: 100,
};

function canApplyStateTransition(stateBefore: string | null, stateAfter: string) {
  if (!stateBefore) return true;
  if (["Closed", "Not Interested", "Do Not Contact", "Suppressed"].includes(stateBefore)) {
    return stateBefore === stateAfter;
  }

  return (STATE_RANK[stateAfter] ?? 0) >= (STATE_RANK[stateBefore] ?? 0);
}

function eventStateAfter(
  eventType: RelationshipEventType,
  payload: Record<string, unknown>,
) {
  switch (eventType) {
    case "linkedin_request_sent":
      return "LinkedIn Request Sent";
    case "linkedin_request_accepted":
      return "LinkedIn Accepted";
    case "message_sent":
      return "Message Sent";
    case "reply_recorded": {
      const outcome = stringValue(payload.outcome);
      return outcome === "negative_reply" ? "Not Interested" : "Replied";
    }
    case "meeting_scheduled":
      return "Call Scheduled";
    case "meeting_completed":
      return "Call Completed";
    case "linkedin_acceptance_wait_elapsed":
    case "message_followup_wait_elapsed":
      return null;
  }
}

async function ensureOpenNextAction(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    contactId: string;
    accountId: string | null;
    actorUserId: string;
    action: Exclude<NextAction, null>;
    eventId: string;
    eventType: RelationshipEventType;
  },
) {
  const table = supabase as AnySupabase;

  const { data: existing } = await table
    .from("tasks")
    .select("id, metadata, title, due_at, task_type")
    .eq("workspace_id", input.workspaceId)
    .eq("contact_id", input.contactId)
    .eq("assigned_user_id", input.actorUserId)
    .eq("status", "open")
    .maybeSingle();

  const metadata = {
    ...objectValue(existing?.metadata),
    ...input.action.metadata,
    source: "relationship_event",
    relationship_event_id: input.eventId,
    relationship_event_type: input.eventType,
  };

  if (existing) {
    const { error } = await table
      .from("tasks")
      .update({
        task_type: input.action.taskType,
        title: input.action.title,
        due_at: input.action.dueAt,
        priority: input.action.priority,
        metadata,
      })
      .eq("id", existing.id)
      .eq("workspace_id", input.workspaceId)
      .eq("assigned_user_id", input.actorUserId);

    if (error) throw new Error(error.message);
    return existing.id;
  }

  const { data: inserted, error } = await table
    .from("tasks")
    .insert({
      workspace_id: input.workspaceId,
      contact_id: input.contactId,
      account_id: input.accountId,
      assigned_user_id: input.actorUserId,
      task_type: input.action.taskType,
      title: input.action.title,
      due_at: input.action.dueAt,
      priority: input.action.priority,
      status: "open",
      metadata,
    })
    .select("id")
    .single();

  if (error) throw new Error(error.message);
  return inserted.id;
}

async function nextActionForEvent(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    contactId: string;
    actorUserId: string;
    eventType: RelationshipEventType;
    occurredAt: string;
    payload: Record<string, unknown>;
  },
): Promise<{ action: NextAction; contact: any }> {
  const table = supabase as AnySupabase;
  const { data: contact, error } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("workspace_id", input.workspaceId)
    .eq("id", input.contactId)
    .maybeSingle();

  if (error || !contact) throw new Error(error?.message ?? "Contact not found.");

  const priority = contact.overall_score ?? 50;
  const eventDate = new Date(input.occurredAt);

  switch (input.eventType) {
    case "linkedin_request_sent": {
      const due =
        isoOrNull(input.payload.next_follow_up_at) ??
        nextFollowUp("linkedin_connection_sent", eventDate)?.toISOString() ??
        null;
      return {
        contact,
        action: {
          taskType: "follow_up",
          title: `Check LinkedIn acceptance for ${contact.full_name}`,
          dueAt: due,
          priority,
          metadata: {
            lifecycle_stage: "LinkedIn Request Sent",
            automation_wait_type: "linkedin_acceptance",
          },
        },
      };
    }

    case "linkedin_request_accepted":
      return {
        contact,
        action: {
          taskType: "follow_up",
          title: `Send LinkedIn message to ${contact.full_name}`,
          dueAt: input.occurredAt,
          priority,
          metadata: {
            lifecycle_stage: "LinkedIn Accepted",
            relationship_owner: true,
          },
        },
      };

    case "message_sent": {
      const due =
        isoOrNull(input.payload.next_follow_up_at) ??
        nextFollowUp("linkedin_dm_sent", eventDate)?.toISOString() ??
        null;
      return {
        contact,
        action: due
          ? {
              taskType: "follow_up",
              title: `Follow up with ${contact.full_name}`,
              dueAt: due,
              priority,
              metadata: {
                lifecycle_stage: "Message Sent",
                automation_wait_type: "message_followup",
              },
            }
          : null,
      };
    }

    case "reply_recorded": {
      const outcome = stringValue(input.payload.outcome);
      if (outcome === "negative_reply") return { contact, action: null };

      return {
        contact,
        action: {
          taskType: "reply",
          title:
            outcome === "neutral_reply"
              ? `Reply to ${contact.full_name}`
              : `Schedule call with ${contact.full_name}`,
          dueAt: input.occurredAt,
          priority,
          metadata: {
            lifecycle_stage: "Replied",
            response_outcome: outcome,
          },
        },
      };
    }

    case "meeting_scheduled": {
      const scheduledAt = isoOrNull(input.payload.scheduled_at);
      return {
        contact,
        action: scheduledAt
          ? {
              taskType: "meeting",
              title: `Call with ${contact.full_name}`,
              dueAt: scheduledAt,
              priority,
              metadata: {
                meeting_id: stringValue(input.payload.meeting_id),
                lifecycle_stage: "Call Scheduled",
              },
            }
          : null,
      };
    }

    case "meeting_completed": {
      const nextStep = stringValue(input.payload.next_step);
      return {
        contact,
        action: nextStep
          ? {
              taskType: "post_call",
              title: nextStep,
              dueAt: input.occurredAt,
              priority,
              metadata: {
                meeting_id: stringValue(input.payload.meeting_id),
                lifecycle_stage: "Call Completed",
              },
            }
          : null,
      };
    }

    case "linkedin_acceptance_wait_elapsed":
      return {
        contact,
        action: {
          taskType: "follow_up",
          title: `Check LinkedIn acceptance for ${contact.full_name}`,
          dueAt: input.occurredAt,
          priority,
          metadata: {
            lifecycle_stage: "LinkedIn Request Sent",
            automation_wait_type: "linkedin_acceptance",
            system_detected: true,
            detected_reason: "LinkedIn acceptance wait elapsed",
          },
        },
      };

    case "message_followup_wait_elapsed":
      return {
        contact,
        action: {
          taskType: "follow_up",
          title: `Follow up with ${contact.full_name}`,
          dueAt: input.occurredAt,
          priority,
          metadata: {
            lifecycle_stage: "Message Sent",
            automation_wait_type: "message_followup",
            system_detected: true,
            detected_reason: "Message follow-up window elapsed",
          },
        },
      };
  }
}

async function reconcileRelationshipState(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    contactId: string;
    actorUserId: string;
    eventType: RelationshipEventType;
    occurredAt: string;
    payload: Record<string, unknown>;
  },
) {
  const table = supabase as AnySupabase;
  const { data: lane } = await table
    .from("contact_outreach_states")
    .select("status, is_relationship_owner, next_follow_up_at, last_contacted_at")
    .eq("workspace_id", input.workspaceId)
    .eq("contact_id", input.contactId)
    .eq("sender_user_id", input.actorUserId)
    .maybeSingle();

  const stateBefore = lane?.status ?? null;
  const stateAfter = eventStateAfter(input.eventType, input.payload);

  if (!stateAfter) return { stateBefore, stateAfter: stateBefore };
  if (!canApplyStateTransition(stateBefore, stateAfter)) {
    return { stateBefore, stateAfter: stateBefore };
  }

  const owner = await getRelationshipOwner(
    supabase,
    input.workspaceId,
    input.contactId,
  );

  if (owner && owner !== input.actorUserId) {
    return { stateBefore, stateAfter: stateBefore };
  }

  const relationshipOwner = [
    "LinkedIn Accepted",
    "Message Sent",
    "Replied",
    "Call Scheduled",
    "Call Completed",
  ].includes(stateAfter);

  const nextFollowUpAt = isoOrNull(input.payload.next_follow_up_at);

  await setMyLaneStatus(supabase, {
    workspaceId: input.workspaceId,
    contactId: input.contactId,
    userId: input.actorUserId,
    status: stateAfter as any,
    relationshipOwner,
    requestSentAt:
      input.eventType === "linkedin_request_sent" ? input.occurredAt : undefined,
    acceptedAt:
      input.eventType === "linkedin_request_accepted" ? input.occurredAt : undefined,
    lastContactedAt:
      ["linkedin_request_sent", "message_sent"].includes(input.eventType)
        ? input.occurredAt
        : undefined,
    nextFollowUpAt:
      input.eventType === "linkedin_request_accepted" ||
      input.eventType === "reply_recorded" ||
      input.eventType === "meeting_completed"
        ? null
        : nextFollowUpAt ?? undefined,
  });

  const { error: contactError } = await table
    .from("contacts")
    .update({ contact_status: stateAfter })
    .eq("workspace_id", input.workspaceId)
    .eq("id", input.contactId);

  if (contactError) throw new Error(contactError.message);

  return { stateBefore, stateAfter };
}

export async function emitAndProcessRelationshipEvent(
  supabase: AnySupabase,
  input: EmitRelationshipEventInput,
) {
  const table = supabase as AnySupabase;
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const payload = input.payload ?? {};
  const ownerUserId = await getRelationshipOwner(
    supabase,
    input.workspaceId,
    input.contactId,
  );

  let event: any = null;
  const { data: inserted, error: insertError } = await table
    .from("relationship_events")
    .insert({
      workspace_id: input.workspaceId,
      contact_id: input.contactId,
      actor_user_id: input.actorUserId,
      owner_user_id: ownerUserId,
      event_type: input.eventType,
      source: input.source ?? "manual",
      idempotency_key: input.idempotencyKey,
      occurred_at: occurredAt,
      payload,
    })
    .select("*")
    .single();

  if (insertError) {
    if (insertError.code !== "23505") throw new Error(insertError.message);

    const { data: existing, error: existingError } = await table
      .from("relationship_events")
      .select("*")
      .eq("workspace_id", input.workspaceId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();

    if (existingError || !existing) {
      throw new Error(existingError?.message ?? "Could not load relationship event.");
    }

    if (existing.processed_at) {
      return { event: existing, duplicate: true };
    }

    event = existing;
  } else {
    event = inserted;
  }

  try {
    const { stateBefore, stateAfter } = await reconcileRelationshipState(
      supabase,
      {
        workspaceId: input.workspaceId,
        contactId: input.contactId,
        actorUserId: input.actorUserId,
        eventType: input.eventType,
        occurredAt,
        payload,
      },
    );

    const { action, contact } = await nextActionForEvent(supabase, {
      workspaceId: input.workspaceId,
      contactId: input.contactId,
      actorUserId: input.actorUserId,
      eventType: input.eventType,
      occurredAt,
      payload,
    });

    if (action) {
      await ensureOpenNextAction(supabase, {
        workspaceId: input.workspaceId,
        contactId: input.contactId,
        accountId: contact.account_id ?? null,
        actorUserId: input.actorUserId,
        action,
        eventId: event.id,
        eventType: input.eventType,
      });
    }

    const refreshedOwner = await getRelationshipOwner(
      supabase,
      input.workspaceId,
      input.contactId,
    );

    const { error: updateError } = await table
      .from("relationship_events")
      .update({
        owner_user_id: refreshedOwner,
        state_before: stateBefore,
        state_after: stateAfter,
        next_action_title: action?.title ?? null,
        next_action_due_at: action?.dueAt ?? null,
        processed_at: new Date().toISOString(),
        processing_error: null,
      })
      .eq("id", event.id)
      .eq("workspace_id", input.workspaceId)
      .eq("actor_user_id", input.actorUserId);

    if (updateError) throw new Error(updateError.message);

    return { event: { ...event, processed_at: new Date().toISOString() }, duplicate: false };
  } catch (error) {
    await table
      .from("relationship_events")
      .update({
        processing_error:
          error instanceof Error ? error.message.slice(0, 1000) : "Unknown processing error",
      })
      .eq("id", event.id)
      .eq("workspace_id", input.workspaceId)
      .eq("actor_user_id", input.actorUserId);

    throw error;
  }
}

export async function processDueRelationshipAutomations(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    actorUserId: string;
    now?: Date;
    limit?: number;
  },
) {
  const table = supabase as AnySupabase;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const limit = Math.max(1, Math.min(input.limit ?? 50, 100));

  const { data: lanes, error } = await table
    .from("contact_outreach_states")
    .select("contact_id, status, next_follow_up_at")
    .eq("workspace_id", input.workspaceId)
    .eq("sender_user_id", input.actorUserId)
    .in("status", ["LinkedIn Request Sent", "Message Sent"])
    .not("next_follow_up_at", "is", null)
    .lte("next_follow_up_at", nowIso)
    .order("next_follow_up_at", { ascending: true })
    .limit(limit);

  if (error) throw new Error(error.message);

  let emitted = 0;

  for (const lane of lanes ?? []) {
    const eventType: RelationshipEventType =
      lane.status === "LinkedIn Request Sent"
        ? "linkedin_acceptance_wait_elapsed"
        : "message_followup_wait_elapsed";

    const key = [
      "timer",
      eventType,
      lane.contact_id,
      input.actorUserId,
      lane.next_follow_up_at,
    ].join(":");

    const result = await emitAndProcessRelationshipEvent(supabase, {
      workspaceId: input.workspaceId,
      contactId: lane.contact_id,
      actorUserId: input.actorUserId,
      eventType,
      source: "timer",
      idempotencyKey: key,
      occurredAt: nowIso,
      payload: {
        timer_due_at: lane.next_follow_up_at,
      },
    });

    // Once an elapsed wait has been reconciled into an actionable open task,
    // clear the lane timer so the same expired wait is not re-detected on every
    // Today load. The open task remains the source of truth for the next action.
    const { error: clearTimerError } = await table
      .from("contact_outreach_states")
      .update({
        next_follow_up_at: null,
        updated_at: nowIso,
      })
      .eq("workspace_id", input.workspaceId)
      .eq("contact_id", lane.contact_id)
      .eq("sender_user_id", input.actorUserId)
      .eq("next_follow_up_at", lane.next_follow_up_at);

    if (clearTimerError) throw new Error(clearTimerError.message);

    if (!result.duplicate) emitted += 1;
  }

  return { emitted, processed: (lanes ?? []).length };
}
