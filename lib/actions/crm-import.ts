"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  fetchGoogleSheetCrmRows,
  googleSheetCrmEnabled,
  mapGoogleSheetStatusToContactStatus,
} from "@/lib/google-sheet-crm";
import { requireWorkspace } from "@/lib/workspace";
import type { ContactStatus } from "@/types/domain";

function normalizeText(value: string | null | undefined) {
  return String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function normalizeLinkedIn(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "");
}

function shouldCreateTask(status: ContactStatus) {
  return [
    "Researching",
    "LinkedIn Request Ready",
    "LinkedIn Request Sent",
    "LinkedIn Accepted",
    "Message Ready",
    "Message Sent",
    "Replied",
  ].includes(status);
}

type ImportTaskType = "new_outreach" | "follow_up" | "reply" | "research";

function taskForStatus(status: ContactStatus, fullName: string): { task_type: ImportTaskType; title: string } | null {
  switch (status) {
    case "Researching":
      return { task_type: "research", title: `Research and add LinkedIn for ${fullName}` };
    case "LinkedIn Request Ready":
      return { task_type: "new_outreach", title: `Send LinkedIn request to ${fullName}` };
    case "LinkedIn Request Sent":
      return { task_type: "follow_up", title: `Check LinkedIn acceptance for ${fullName}` };
    case "LinkedIn Accepted":
    case "Message Ready":
      return { task_type: "follow_up", title: `Send LinkedIn message to ${fullName}` };
    case "Message Sent":
      return { task_type: "follow_up", title: `Follow up with ${fullName}` };
    case "Replied":
      return { task_type: "reply", title: `Respond to ${fullName}` };
    default:
      return null;
  }
}

export async function importGoogleSheetCrm() {
  if (!googleSheetCrmEnabled()) redirect("/people?crm_error=not_configured");

  const { supabase, workspace } = await requireWorkspace();
  const crm = await fetchGoogleSheetCrmRows();
  if (!crm.ok) redirect(`/people?crm_error=${encodeURIComponent(crm.error)}`);

  const [{ data: existingAccounts }, { data: existingContacts }] = await Promise.all([
    supabase
      .from("accounts")
      .select("id, company_name, account_fit_score")
      .eq("workspace_id", workspace.id),
    supabase
      .from("contacts")
      .select("id, account_id, full_name, linkedin_url, contact_status, external_id, overall_score")
      .eq("workspace_id", workspace.id),
  ]);

  const accountMap = new Map(
    (existingAccounts ?? []).map((account) => [normalizeText(account.company_name), account]),
  );
  const contactByExternalId = new Map(
    (existingContacts ?? [])
      .filter((contact) => contact.external_id)
      .map((contact) => [contact.external_id as string, contact]),
  );
  const contactByLinkedIn = new Map(
    (existingContacts ?? [])
      .filter((contact) => normalizeLinkedIn(contact.linkedin_url))
      .map((contact) => [normalizeLinkedIn(contact.linkedin_url), contact]),
  );
  const contactByAccountAndName = new Map(
    (existingContacts ?? []).map((contact) => [
      `${contact.account_id}:${normalizeText(contact.full_name)}`,
      contact,
    ]),
  );

  let created = 0;
  let updated = 0;
  let accountsCreated = 0;
  let skipped = 0;

  for (const row of crm.rows) {
    const companyKey = normalizeText(row.company);
    let account = accountMap.get(companyKey);

    if (!account) {
      const { data: newAccount, error: accountError } = await supabase
        .from("accounts")
        .insert({
          workspace_id: workspace.id,
          company_name: row.company,
          account_fit_score: null,
          account_status: "Target",
          source: "google-sheet-crm",
          external_id: `google-sheet-crm:company:${companyKey}`,
        })
        .select("id, company_name, account_fit_score")
        .single();
      if (accountError || !newAccount) {
        skipped += 1;
        continue;
      }
      account = newAccount;
      accountMap.set(companyKey, account);
      accountsCreated += 1;
    }

    const rowExternalId = `google-sheet-crm:row:${row.row}`;
    const linkedInKey = normalizeLinkedIn(row.linkedin);
    const nameKey = `${account.id}:${normalizeText(row.name)}`;
    const existing =
      contactByExternalId.get(rowExternalId) ??
      (linkedInKey ? contactByLinkedIn.get(linkedInKey) : undefined) ??
      contactByAccountAndName.get(nameKey);

    const mappedStatus = mapGoogleSheetStatusToContactStatus(row.status, Boolean(row.linkedin));
    const parts = row.name.split(/\s+/).filter(Boolean);

    let contactId: string | null = null;
    let finalStatus: ContactStatus = mappedStatus;

    if (existing) {
      finalStatus = row.status.trim() ? mappedStatus : existing.contact_status;
      const { error } = await supabase
        .from("contacts")
        .update({
          title: row.title || null,
          linkedin_url: row.linkedin || existing.linkedin_url || null,
          contact_status: finalStatus,
          source: "google-sheet-crm",
          external_id: rowExternalId,
        })
        .eq("id", existing.id)
        .eq("workspace_id", workspace.id);
      if (error) {
        skipped += 1;
        continue;
      }
      contactId = existing.id;
      const updatedRecord = {
        ...existing,
        account_id: account.id,
        full_name: row.name,
        linkedin_url: row.linkedin || existing.linkedin_url || null,
        contact_status: finalStatus,
        external_id: rowExternalId,
        overall_score: account.account_fit_score ?? null,
      };
      contactByExternalId.set(rowExternalId, updatedRecord);
      if (linkedInKey) contactByLinkedIn.set(linkedInKey, updatedRecord);
      contactByAccountAndName.set(nameKey, updatedRecord);
      updated += 1;
    } else {
      const { data: newContact, error } = await supabase
        .from("contacts")
        .insert({
          workspace_id: workspace.id,
          account_id: account.id,
          first_name: parts[0] ?? null,
          last_name: parts.slice(1).join(" ") || null,
          full_name: row.name,
          title: row.title || null,
          linkedin_url: row.linkedin || null,
          contact_status: finalStatus,
          source: "google-sheet-crm",
          external_id: rowExternalId,
        })
        .select("id")
        .single();
      if (error || !newContact) {
        skipped += 1;
        continue;
      }
      contactId = newContact.id;
      created += 1;

      const contactRecord = {
        id: newContact.id,
        account_id: account.id,
        full_name: row.name,
        linkedin_url: row.linkedin || null,
        contact_status: finalStatus,
        external_id: rowExternalId,
        overall_score: account.account_fit_score ?? null,
      };
      contactByExternalId.set(rowExternalId, contactRecord);
      if (linkedInKey) contactByLinkedIn.set(linkedInKey, contactRecord);
      contactByAccountAndName.set(nameKey, contactRecord);

      if (row.notes) {
        await supabase.from("research_signals").insert({
          workspace_id: workspace.id,
          account_id: account.id,
          contact_id: newContact.id,
          signal_type: "crm_note",
          title: "Imported CRM note",
          summary: row.notes,
          strength: 50,
          metadata: { source: "google-sheet-crm", row: row.row },
        });
      }
    }

    if (contactId) {
      const task = shouldCreateTask(finalStatus) ? taskForStatus(finalStatus, row.name) : null;
      const { data: openTasks } = await supabase
        .from("tasks")
        .select("id, task_type, title")
        .eq("workspace_id", workspace.id)
        .eq("contact_id", contactId)
        .eq("status", "open")
        .order("created_at", { ascending: false });

      const existingOpenTasks = openTasks ?? [];
      const matchingTask = task
        ? existingOpenTasks.find((openTask) => openTask.task_type === task.task_type && openTask.title === task.title)
        : undefined;
      const staleTaskIds = existingOpenTasks
        .filter((openTask) => !matchingTask || openTask.id !== matchingTask.id)
        .map((openTask) => openTask.id);

      if (staleTaskIds.length) {
        await supabase
          .from("tasks")
          .update({ status: "completed", completed_at: new Date().toISOString() })
          .in("id", staleTaskIds)
          .eq("workspace_id", workspace.id);
      }

      if (task && matchingTask) {
        await supabase
          .from("tasks")
          .update({
            account_id: account.id,
            due_at: new Date().toISOString(),
            priority: existing?.overall_score ?? account.account_fit_score ?? 50,
          })
          .eq("id", matchingTask.id)
          .eq("workspace_id", workspace.id);
      } else if (task) {
        await supabase.from("tasks").insert({
          workspace_id: workspace.id,
          contact_id: contactId,
          account_id: account.id,
          task_type: task.task_type,
          title: task.title,
          due_at: new Date().toISOString(),
          priority: existing?.overall_score ?? account.account_fit_score ?? 50,
          status: "open",
        });
      }
    }
  }

  revalidatePath("/people");
  revalidatePath("/accounts");
  revalidatePath("/today");
  redirect(
    `/people?crm_imported=${created}&crm_updated=${updated}&crm_accounts=${accountsCreated}&crm_skipped=${skipped}`,
  );
}
