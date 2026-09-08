/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";
import type { ContactStatus } from "@/types/domain";

type DbClient = SupabaseClient<Database>;

type SyncResult =
  | { ok: true; skipped?: false; row?: number; message?: string }
  | { ok: true; skipped: true; message: string }
  | { ok: false; error: string };

export type GoogleSheetCrmRow = {
  row: number;
  company: string;
  name: string;
  title: string;
  linkedin: string;
  status: string;
  notes: string;
  sender_statuses?: Record<string, string>;
};

export type GoogleSheetCrmListResult =
  | { ok: true; rows: GoogleSheetCrmRow[] }
  | { ok: false; error: string };

const SHEET_STATUS: Record<ContactStatus, string> = {
  Recommended: "Recommended",
  Researching: "Researching",
  "LinkedIn Request Ready": "Ready to Connect",
  "LinkedIn Request Sent": "Connection Request Sent",
  "LinkedIn Accepted": "Request Accepted",
  "Message Ready": "Request Accepted",
  "Message Sent": "Message Sent",
  Replied: "Replied",
  "Call Scheduled": "Scheduled",
  "Call Completed": "Call Completed",
  "Follow-up": "Follow-up",
  Opportunity: "Opportunity",
  Closed: "Closed",
  "Not Interested": "Not Interested",
  "Do Not Contact": "Do Not Contact",
};

const APP_STATUS: Record<string, ContactStatus> = {
  recommended: "Recommended",
  researching: "Researching",
  "ready to connect": "LinkedIn Request Ready",
  "linkedin request ready": "LinkedIn Request Ready",
  "connection request sent": "LinkedIn Request Sent",
  "linkedin request sent": "LinkedIn Request Sent",
  "request accepted": "LinkedIn Accepted",
  "linkedin accepted": "LinkedIn Accepted",
  "message ready": "Message Ready",
  "message sent": "Message Sent",
  replied: "Replied",
  scheduled: "Call Scheduled",
  "call scheduled": "Call Scheduled",
  "call completed": "Call Completed",
  "follow-up": "Follow-up",
  "follow up": "Follow-up",
  opportunity: "Opportunity",
  closed: "Closed",
  "not interested": "Not Interested",
  "do not contact": "Do Not Contact",
};

function validateWebhookUrl(value: string) {
  const url = new URL(value);

  if (url.protocol !== "https:") {
    throw new Error("Google Sheet CRM webhook must use HTTPS.");
  }

  const allowedHosts = new Set([
    "script.google.com",
    "script.googleusercontent.com",
  ]);

  if (!allowedHosts.has(url.hostname)) {
    throw new Error("Google Sheet CRM webhook host is not allowed.");
  }

  return url.toString();
}

function configuredSecret() {
  const secret = process.env.GOOGLE_SHEET_CRM_SYNC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("Google Sheet CRM secret must be at least 32 characters.");
  }
  return secret;
}

export function googleSheetCrmEnabled() {
  try {
    const url = process.env.GOOGLE_SHEET_CRM_WEBHOOK_URL;
    if (!url) return false;
    validateWebhookUrl(url);
    configuredSecret();
    return true;
  } catch {
    return false;
  }
}

export function googleSheetCrmUrl() {
  const value = process.env.GOOGLE_SHEET_CRM_URL;
  if (!value) return null;

  try {
    const url = new URL(value);
    if (
      url.protocol === "https:" &&
      url.hostname === "docs.google.com" &&
      url.pathname.startsWith("/spreadsheets/")
    ) {
      return url.toString();
    }
  } catch {}

  return null;
}

export function mapGoogleSheetStatusToContactStatus(
  status: string | null | undefined,
  hasLinkedIn: boolean,
): ContactStatus {
  const normalized = String(status ?? "").trim().toLowerCase();
  if (normalized && APP_STATUS[normalized]) return APP_STATUS[normalized];
  return hasLinkedIn ? "LinkedIn Request Ready" : "Researching";
}

function sheetValueForStatus(status: string) {
  return (
    SHEET_STATUS[status as ContactStatus] ??
    status
  );
}

async function callGoogleSheetWebhook(payload: Record<string, unknown>) {
  const rawWebhookUrl = process.env.GOOGLE_SHEET_CRM_WEBHOOK_URL;

  if (!rawWebhookUrl) {
    return {
      ok: false as const,
      error: "Google Sheet CRM sync is not configured.",
    };
  }

  let webhookUrl: string;
  let secret: string;

  try {
    webhookUrl = validateWebhookUrl(rawWebhookUrl);
    secret = configuredSecret();
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof Error
          ? error.message
          : "Google Sheet CRM configuration is invalid.",
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
      body: JSON.stringify({ secret, ...payload }),
      signal: controller.signal,
      cache: "no-store",
      redirect: "follow",
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};

    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {}

    if (!response.ok || parsed.ok === false) {
      console.error("Google Sheet CRM webhook failed", {
        status: response.status,
        operation: payload.operation,
      });

      return { ok: false as const, error: "Google Sheet CRM sync failed." };
    }

    return { ok: true as const, payload: parsed };
  } catch (error) {
    console.error("Google Sheet CRM request failed", {
      operation: payload.operation,
      error: error instanceof Error ? error.name : "unknown",
    });

    return { ok: false as const, error: "Google Sheet CRM sync failed." };
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchGoogleSheetCrmRows(): Promise<GoogleSheetCrmListResult> {
  const result = await callGoogleSheetWebhook({ operation: "list" });
  if (!result.ok) return result;

  const rawRows = Array.isArray(result.payload.rows)
    ? result.payload.rows
    : [];

  const rows: GoogleSheetCrmRow[] = rawRows.slice(0, 2000).flatMap((raw) => {
    if (!raw || typeof raw !== "object") return [];

    const row = raw as Record<string, unknown>;
    const company = String(row.company ?? "").trim().slice(0, 300);
    const name = String(row.name ?? "").trim().slice(0, 300);

    if (!company || !name) return [];

    const senderStatuses =
      row.sender_statuses &&
      typeof row.sender_statuses === "object" &&
      !Array.isArray(row.sender_statuses)
        ? Object.fromEntries(
            Object.entries(row.sender_statuses as Record<string, unknown>).map(
              ([key, value]) => [
                String(key).slice(0, 100),
                String(value ?? "").slice(0, 200),
              ],
            ),
          )
        : undefined;

    return [
      {
        row: Number(row.row) || 0,
        company,
        name,
        title: String(row.title ?? "").trim().slice(0, 500),
        linkedin: String(row.linkedin ?? "").trim().slice(0, 1000),
        status: String(row.status ?? "").trim().slice(0, 200),
        notes: String(row.notes ?? "").trim().slice(0, 5000),
        sender_statuses: senderStatuses,
      },
    ];
  });

  return { ok: true, rows };
}

export async function syncContactToGoogleSheet(input: {
  supabase: DbClient | any;
  workspaceId: string;
  contactId: string;
  note?: string | null;
  statusOverride?: string | null;
  statusHeader?: string | null;
}): Promise<SyncResult> {
  if (!googleSheetCrmEnabled()) {
    return {
      ok: true,
      skipped: true,
      message: "Google Sheet CRM sync is not configured.",
    };
  }

  const { data: contact, error: contactError } = await input.supabase
    .from("contacts")
    .select("id, account_id, full_name, title, linkedin_url, contact_status")
    .eq("id", input.contactId)
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();

  if (contactError || !contact) {
    return { ok: false, error: "Contact not found." };
  }

  const { data: account, error: accountError } = await input.supabase
    .from("accounts")
    .select("company_name")
    .eq("id", contact.account_id)
    .eq("workspace_id", input.workspaceId)
    .maybeSingle();

  if (accountError || !account) {
    return { ok: false, error: "Account not found." };
  }

  const status = input.statusOverride ?? contact.contact_status;

  const result = await callGoogleSheetWebhook({
    operation: "upsert",
    company: account.company_name,
    name: contact.full_name,
    title: contact.title,
    linkedin: contact.linkedin_url,
    status: sheetValueForStatus(status),
    status_header:
      input.statusHeader ??
      process.env.GOOGLE_SHEET_CRM_STATUS_HEADER ??
      "Ishan Status",
    note: input.note?.trim().slice(0, 3000) || null,
  });

  if (!result.ok) return result;

  return {
    ok: true,
    row:
      typeof result.payload.row === "number"
        ? result.payload.row
        : undefined,
    message:
      typeof result.payload.message === "string"
        ? result.payload.message
        : undefined,
  };
}

export function crmWarning(result: SyncResult) {
  if (!result.ok) return result.error;
  if (result.skipped) return result.message;
  return undefined;
}
