/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import { nextFollowUp } from "@/lib/follow-up";
import { crmWarning, syncContactToGoogleSheet } from "@/lib/google-sheet-crm";

export type SenderLaneStatus =
  | "LinkedIn Request Ready"
  | "LinkedIn Request Sent"
  | "LinkedIn Accepted"
  | "Message Ready"
  | "Message Sent"
  | "Replied"
  | "Call Scheduled"
  | "Call Completed"
  | "Follow-up"
  | "Opportunity"
  | "Closed"
  | "Not Interested"
  | "Do Not Contact"
  | "Suppressed";

type AnySupabase = any;

export async function getCurrentSenderContext(
  supabase: AnySupabase,
  workspaceId: string,
) {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) throw new Error("You must be signed in.");

  const table = supabase as AnySupabase;
  let { data: profile } = await table
    .from("workspace_sender_profiles")
    .select("workspace_id, user_id, display_name, crm_status_header, enabled")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!profile) {
    const emailName = String(user.email ?? "")
      .split("@")[0]
      .replace(/[._-]+/g, " ")
      .trim();
    const metadataName = String(
      user.user_metadata?.full_name ?? user.user_metadata?.name ?? "",
    ).trim();
    const displayName = metadataName || emailName || "Sender";

    const { count } = await table
      .from("workspace_sender_profiles")
      .select("user_id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId);

    const { data: inserted, error: insertError } = await table
      .from("workspace_sender_profiles")
      .insert({
        workspace_id: workspaceId,
        user_id: user.id,
        display_name: displayName,
        crm_status_header: (count ?? 0) === 0 ? "Ishan Status" : null,
        enabled: true,
      })
      .select("workspace_id, user_id, display_name, crm_status_header, enabled")
      .single();

    if (insertError) throw new Error(insertError.message);
    profile = inserted;
  }

  return {
    user,
    userId: user.id,
    displayName: profile?.display_name ?? "Sender",
    crmStatusHeader: profile?.crm_status_header ?? null,
    enabled: profile?.enabled !== false,
  };
}

export async function ensureTeamRequestLanes(
  supabase: AnySupabase,
  workspaceId: string,
) {
  const table = supabase as AnySupabase;

  const [{ data: members }, { data: contacts }] = await Promise.all([
    table.from("workspace_members").select("user_id").eq("workspace_id", workspaceId),
    table
      .from("contacts")
      .select("id, account_id, full_name, linkedin_url, overall_score, contact_status")
      .eq("workspace_id", workspaceId)
      .not("linkedin_url", "is", null)
      .in("contact_status", [
        "LinkedIn Request Ready",
        "LinkedIn Request Sent",
        "LinkedIn Accepted",
        "Message Ready",
        "Message Sent",
        "Replied",
        "Call Scheduled",
        "Call Completed",
        "Follow-up",
        "Opportunity",
        "Closed",
        "Not Interested",
        "Do Not Contact",
      ]),
  ]);

  const memberIds = [...new Set((members ?? []).map((row: any) => row.user_id))];
  if (!memberIds.length || !(contacts ?? []).length) return;

  const contactIds = (contacts ?? []).map((contact: any) => contact.id);
  const { data: existingStates } = await table
    .from("contact_outreach_states")
    .select("id, contact_id, sender_user_id, status, is_relationship_owner")
    .eq("workspace_id", workspaceId)
    .in("contact_id", contactIds);

  const byContact = new Map<string, any[]>();
  for (const state of existingStates ?? []) {
    const rows = byContact.get(state.contact_id) ?? [];
    rows.push(state);
    byContact.set(state.contact_id, rows);
  }

  const inserts: any[] = [];
  const now = new Date().toISOString();

  for (const contact of contacts ?? []) {
    if (!contact.linkedin_url) continue;

    const states = byContact.get(contact.id) ?? [];
    const owner = states.find((state) => state.is_relationship_owner);
    const relationshipAlreadyResolved = [
      "LinkedIn Accepted",
      "Message Ready",
      "Message Sent",
      "Replied",
      "Call Scheduled",
      "Call Completed",
      "Follow-up",
      "Opportunity",
      "Closed",
      "Not Interested",
      "Do Not Contact",
    ].includes(contact.contact_status);

    for (const userId of memberIds) {
      if (states.some((state) => state.sender_user_id === userId)) continue;

      const suppressed = Boolean(owner || relationshipAlreadyResolved);
      inserts.push({
        workspace_id: workspaceId,
        contact_id: contact.id,
        sender_user_id: userId,
        status: suppressed ? "Suppressed" : "LinkedIn Request Ready",
        suppressed_at: suppressed ? now : null,
        suppressed_reason: suppressed
          ? "Relationship already active through another sender."
          : null,
      });
    }
  }

  if (inserts.length) {
    // Insert one lane at a time because RLS only lets a user write their own lane.
    // Existing teammates receive their lane when they sign in and this function runs.
    const {
      data: { user },
    } = await table.auth.getUser();
    const mine = inserts.filter((row) => row.sender_user_id === user?.id);
    if (mine.length) {
      await table.from("contact_outreach_states").upsert(mine, {
        onConflict: "contact_id,sender_user_id",
        ignoreDuplicates: true,
      });
    }
  }

  // Build the current user's request tasks. Each teammate gets the same process
  // when they load Today/request mode, so no user can manufacture another user's lane.
  const {
    data: { user },
  } = await table.auth.getUser();
  if (!user) return;

  const { data: readyStates } = await table
    .from("contact_outreach_states")
    .select("contact_id, sender_user_id")
    .eq("workspace_id", workspaceId)
    .eq("sender_user_id", user.id)
    .eq("status", "LinkedIn Request Ready");

  if (!(readyStates ?? []).length) return;

  const readyContactIds = [...new Set((readyStates ?? []).map((state: any) => state.contact_id))];
  const { data: readyContacts } = await table
    .from("contacts")
    .select("id, account_id, full_name, overall_score")
    .eq("workspace_id", workspaceId)
    .in("id", readyContactIds);

  const contactMap = new Map((readyContacts ?? []).map((contact: any) => [contact.id, contact]));
  const { data: openTasks } = await table
    .from("tasks")
    .select("id, contact_id, assigned_user_id")
    .eq("workspace_id", workspaceId)
    .eq("assigned_user_id", user.id)
    .eq("task_type", "new_outreach")
    .eq("status", "open")
    .in("contact_id", readyContactIds);

  const existingContactIds = new Set((openTasks ?? []).map((task: any) => task.contact_id));
  const taskInserts = (readyStates ?? []).flatMap((state: any) => {
    if (existingContactIds.has(state.contact_id)) return [];
    const contact: any = contactMap.get(state.contact_id);
    if (!contact) return [];
    return [{
      workspace_id: workspaceId,
      contact_id: contact.id,
      account_id: contact.account_id,
      assigned_user_id: user.id,
      task_type: "new_outreach",
      title: `Send LinkedIn request to ${contact.full_name}`,
      due_at: now,
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: { source: "team_sender_lane" },
    }];
  });

  if (taskInserts.length) await table.from("tasks").insert(taskInserts);

  // Generic pre-v2.17 new-outreach tasks are superseded by sender-specific ones.
  await table
    .from("tasks")
    .update({ status: "completed", completed_at: now })
    .eq("workspace_id", workspaceId)
    .eq("task_type", "new_outreach")
    .eq("status", "open")
    .is("assigned_user_id", null)
    .in("contact_id", readyContactIds);
}

export async function getMyLane(
  supabase: AnySupabase,
  workspaceId: string,
  contactId: string,
  userId: string,
) {
  const { data } = await (supabase as AnySupabase)
    .from("contact_outreach_states")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("contact_id", contactId)
    .eq("sender_user_id", userId)
    .maybeSingle();
  return data ?? null;
}

export async function getRelationshipOwner(
  supabase: AnySupabase,
  workspaceId: string,
  contactId: string,
) {
  const { data } = await (supabase as AnySupabase)
    .from("contact_outreach_states")
    .select("sender_user_id")
    .eq("workspace_id", workspaceId)
    .eq("contact_id", contactId)
    .eq("is_relationship_owner", true)
    .maybeSingle();
  return data?.sender_user_id ?? null;
}

export async function assertRelationshipActionAllowed(
  supabase: AnySupabase,
  workspaceId: string,
  contactId: string,
  userId: string,
) {
  const owner = await getRelationshipOwner(supabase, workspaceId, contactId);
  if (owner && owner !== userId) {
    throw new Error("Another teammate owns this relationship, so duplicate outreach is blocked.");
  }
  return owner;
}

export async function setMyLaneStatus(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    contactId: string;
    userId: string;
    status: SenderLaneStatus;
    relationshipOwner?: boolean;
    requestSentAt?: string | null;
    acceptedAt?: string | null;
    lastContactedAt?: string | null;
    nextFollowUpAt?: string | null;
  },
) {
  const table = supabase as AnySupabase;
  const now = new Date().toISOString();
  const payload: Record<string, unknown> = {
    workspace_id: input.workspaceId,
    contact_id: input.contactId,
    sender_user_id: input.userId,
    status: input.status,
    is_relationship_owner: input.relationshipOwner ?? false,
    suppressed_at: null,
    suppressed_reason: null,
    updated_at: now,
  };

  if (input.requestSentAt !== undefined) payload.request_sent_at = input.requestSentAt;
  if (input.acceptedAt !== undefined) payload.accepted_at = input.acceptedAt;
  if (input.lastContactedAt !== undefined) payload.last_contacted_at = input.lastContactedAt;
  if (input.nextFollowUpAt !== undefined) payload.next_follow_up_at = input.nextFollowUpAt;

  const { error } = await table
    .from("contact_outreach_states")
    .upsert(payload, { onConflict: "contact_id,sender_user_id" });
  if (error) throw new Error(error.message);
}

export async function claimRelationship(
  supabase: AnySupabase,
  input: { workspaceId: string; contactId: string; userId: string },
) {
  const { data, error } = await (supabase as AnySupabase).rpc(
    "claim_contact_relationship",
    {
      p_workspace_id: input.workspaceId,
      p_contact_id: input.contactId,
      p_sender_user_id: input.userId,
    },
  );
  if (error) throw new Error(error.message);
  const result = Array.isArray(data) ? data[0] : data;
  return {
    claimed: Boolean(result?.claimed),
    ownerUserId: result?.owner_user_id ?? null,
  };
}

export async function syncMyLaneToCrm(
  supabase: AnySupabase,
  input: {
    workspaceId: string;
    contactId: string;
    status: string;
    crmStatusHeader: string | null;
    note?: string | null;
  },
) {
  if (!input.crmStatusHeader) {
    return {
      ok: true as const,
      skipped: true as const,
      message: "Your Google Sheet status column is not configured in Sender settings.",
    };
  }

  return syncContactToGoogleSheet({
    supabase,
    workspaceId: input.workspaceId,
    contactId: input.contactId,
    note: input.note ?? null,
    statusOverride: input.status,
    statusHeader: input.crmStatusHeader,
  });
}

export function senderCrmWarning(result: any) {
  return crmWarning(result as any);
}

export function requestFollowUpDate(now = new Date()) {
  return nextFollowUp("linkedin_connection_sent", now);
}
