import "server-only";

import { createHash, timingSafeEqual } from "crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncContactToGoogleSheet } from "@/lib/google-sheet-crm";

export type InboundAcceptanceEmail = {
  from?: string | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  message_id?: string | null;
};

const ACCEPTANCE_PHRASES = [
  "accepted your invitation",
  "accepted your connection request",
  "is now a connection",
  "you are now connected",
  "you’re now connected",
  "you're now connected",
];

const MAX_SCAN_CHARS = 50_000;
const EVENT_RETENTION_DAYS = 30;
const MAX_EVENTS_PER_HOUR = 100;

function bounded(value: string | null | undefined, max: number) {
  return String(value ?? "").slice(0, max);
}

function normalizeText(value: string | null | undefined) {
  return bounded(value, MAX_SCAN_CHARS)
    .toLowerCase()
    .replace(/&nbsp;/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[^\p{L}\p{N}\s.'’()@:/_-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeName(value: string | null | undefined) {
  return normalizeText(value)
    .replace(/\b(mr|mrs|ms|dr)\.?\s+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function safeEqual(a: string, b: string) {
  const ah = createHash("sha256").update(a).digest();
  const bh = createHash("sha256").update(b).digest();
  return timingSafeEqual(ah, bh);
}

export function validateInboundSecret(secret: string | null) {
  const expected = process.env.LINKEDIN_ACCEPTANCE_WEBHOOK_SECRET;

  if (!expected || expected.length < 32 || !secret) {
    return false;
  }

  return safeEqual(expected, secret);
}

export function looksLikeLinkedInAcceptance(email: InboundAcceptanceEmail) {
  const sender = normalizeText(email.from);
  const body = normalizeText(
    `${email.subject ?? ""} ${email.text ?? ""} ${email.html ?? ""}`,
  );

  // A forwarded message may have the user's address in the outer envelope,
  // so accept either an original LinkedIn sender or LinkedIn identity in the
  // forwarded content. The endpoint secret remains the primary authentication.
  const mentionsLinkedIn =
    sender.includes("@linkedin.com") ||
    sender.includes("@e.linkedin.com") ||
    body.includes("linkedin.com") ||
    body.includes("linkedin");

  const containsAcceptancePhrase = ACCEPTANCE_PHRASES.some((phrase) =>
    body.includes(normalizeText(phrase)),
  );

  return mentionsLinkedIn && containsAcceptancePhrase;
}

function textContainsFullName(haystack: string, fullName: string) {
  const normalizedHaystack = ` ${normalizeText(haystack)} `;
  const normalizedName = normalizeName(fullName);

  if (!normalizedName || normalizedName.length < 4) return false;

  return normalizedHaystack.includes(` ${normalizedName} `);
}

async function enforceRetentionAndRateLimit(
  admin: ReturnType<typeof createAdminClient>,
  workspaceId: string,
) {
  const cutoff = new Date(
    Date.now() - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  // Data minimization: acceptance notification audit records auto-expire.
  await admin
    .from("linkedin_acceptance_events")
    .delete()
    .eq("workspace_id", workspaceId)
    .lt("received_at", cutoff);

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  const { count, error } = await admin
    .from("linkedin_acceptance_events")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .gte("received_at", hourAgo);

  if (error) throw error;

  if ((count ?? 0) >= MAX_EVENTS_PER_HOUR) {
    throw new Error("Inbound acceptance rate limit exceeded.");
  }
}

export async function processLinkedInAcceptanceEmail(
  email: InboundAcceptanceEmail,
) {
  const workspaceId = process.env.LINKEDIN_ACCEPTANCE_WORKSPACE_ID;

  if (!workspaceId) {
    throw new Error("Acceptance workspace is not configured.");
  }

  const admin = createAdminClient();
  await enforceRetentionAndRateLimit(admin, workspaceId);

  const subject = bounded(email.subject, 300);
  const sender = bounded(email.from, 500);
  const text = bounded(email.text, MAX_SCAN_CHARS);
  const html = bounded(email.html, MAX_SCAN_CHARS);
  const rawText = `${subject}\n${text}\n${html}`;

  const { data: pendingContacts, error: contactsError } = await admin
    .from("contacts")
    .select(
      "id, account_id, full_name, linkedin_url, overall_score, contact_status",
    )
    .eq("workspace_id", workspaceId)
    .eq("contact_status", "LinkedIn Request Sent")
    .limit(1000);

  if (contactsError) throw contactsError;

  const exactMatches = (pendingContacts ?? []).filter((contact) =>
    textContainsFullName(rawText, contact.full_name),
  );

  const fingerprint = createHash("sha256")
    .update(
      [
        bounded(email.message_id, 500),
        sender,
        subject,
        normalizeText(text || html),
      ].join("|"),
    )
    .digest("hex");

  const { data: existing } = await admin
    .from("linkedin_acceptance_events")
    .select("id, status, matched_contact_id")
    .eq("workspace_id", workspaceId)
    .eq("fingerprint", fingerprint)
    .maybeSingle();

  if (existing) {
    return {
      ok: true,
      duplicate: true,
      status: existing.status,
      contact_id: existing.matched_contact_id,
    };
  }

  const now = new Date().toISOString();

  if (exactMatches.length === 1) {
    const contact = exactMatches[0];

    const { data: connectionTouch } = await admin
      .from("touchpoints")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contact.id)
      .eq("channel", "LinkedIn Connection")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (connectionTouch) {
      await admin
        .from("touchpoints")
        .update({ outcome: "Accepted", next_follow_up_at: null })
        .eq("id", connectionTouch.id);
    }

    await admin
      .from("contacts")
      .update({
        contact_status: "LinkedIn Accepted",
        next_follow_up_at: null,
      })
      .eq("workspace_id", workspaceId)
      .eq("id", contact.id);

    await admin
      .from("tasks")
      .update({ status: "completed", completed_at: now })
      .eq("workspace_id", workspaceId)
      .eq("contact_id", contact.id)
      .eq("status", "open");

    await admin.from("tasks").insert({
      workspace_id: workspaceId,
      contact_id: contact.id,
      account_id: contact.account_id,
      task_type: "follow_up",
      title: `Send LinkedIn message to ${contact.full_name}`,
      due_at: now,
      priority: contact.overall_score ?? 50,
      status: "open",
      metadata: {
        source: "linkedin_acceptance_email",
      },
    });

    const { data: event, error: eventError } = await admin
      .from("linkedin_acceptance_events")
      .insert({
        workspace_id: workspaceId,
        fingerprint,
        // Store only minimal metadata, never the full email body/HTML.
        sender: sender || null,
        subject: subject || null,
        message_excerpt: normalizeText(text || html).slice(0, 350),
        status: "auto_matched",
        matched_contact_id: contact.id,
        match_confidence: 1,
        received_at: now,
        processed_at: now,
      })
      .select("id")
      .single();

    if (eventError) throw eventError;

    const crm = await syncContactToGoogleSheet({
      supabase: admin as any,
      workspaceId,
      contactId: contact.id,
      note: "LinkedIn acceptance detected from forwarded notification email.",
    });

    return {
      ok: true,
      duplicate: false,
      status: "auto_matched",
      event_id: event.id,
      contact_id: contact.id,
      contact_name: contact.full_name,
      crm_ok: crm.ok,
    };
  }

  const { data: event, error: eventError } = await admin
    .from("linkedin_acceptance_events")
    .insert({
      workspace_id: workspaceId,
      fingerprint,
      sender: sender || null,
      subject: subject || null,
      message_excerpt: normalizeText(text || html).slice(0, 350),
      status: "needs_review",
      matched_contact_id: null,
      match_confidence: exactMatches.length > 1 ? 0.5 : 0,
      candidate_contact_ids: exactMatches.map((contact) => contact.id),
      received_at: now,
    })
    .select("id")
    .single();

  if (eventError) throw eventError;

  return {
    ok: true,
    duplicate: false,
    status: "needs_review",
    event_id: event.id,
    candidate_count: exactMatches.length,
  };
}
