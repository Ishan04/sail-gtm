"use server";

import { revalidatePath } from "next/cache";
import { parseAccountCsv } from "@/lib/csv";
import { requireWorkspace } from "@/lib/workspace";
import type { Database } from "@/types/database";
import { ACCOUNT_STATUSES, ACCOUNT_TIERS } from "@/types/domain";

type AccountStatus = Database["public"]["Tables"]["accounts"]["Row"]["account_status"];
type AccountTier = Database["public"]["Tables"]["accounts"]["Row"]["account_tier"];

export async function createAccount(formData: FormData) {
  const { supabase, workspace } = await requireWorkspace();
  const company_name = String(formData.get("company_name") ?? "").trim();
  if (!company_name) return { error: "Company name is required" };

  const tierRaw = String(formData.get("account_tier") ?? "");
  const account_tier = ACCOUNT_TIERS.includes(tierRaw as (typeof ACCOUNT_TIERS)[number])
    ? (tierRaw as AccountTier)
    : null;
  const statusRaw = String(formData.get("account_status") ?? "Researching");
  const account_status = ACCOUNT_STATUSES.includes(statusRaw as AccountStatus)
    ? (statusRaw as AccountStatus)
    : "Researching";
  const employeesRaw = String(formData.get("employee_count") ?? "");
  const employee_count = employeesRaw ? Number.parseInt(employeesRaw, 10) : null;

  const { error } = await supabase.from("accounts").insert({
    workspace_id: workspace.id,
    company_name,
    website: String(formData.get("website") ?? "") || null,
    linkedin_url: String(formData.get("linkedin_url") ?? "") || null,
    industry: String(formData.get("industry") ?? "") || null,
    employee_count: Number.isFinite(employee_count) ? employee_count : null,
    funding_stage: String(formData.get("funding_stage") ?? "") || null,
    headquarters: String(formData.get("headquarters") ?? "") || null,
    description: String(formData.get("description") ?? "") || null,
    account_tier,
    account_status,
    account_fit_score: null,
    source: "manual",
  });

  if (error) return { error: error.message };
  revalidatePath("/accounts");
  revalidatePath("/today");
  return { ok: true };
}

export async function importAccountsCsv(csvText: string) {
  const { supabase, workspace } = await requireWorkspace();
  const rows = parseAccountCsv(csvText);
  if (rows.length === 0) return { error: "No valid rows found" };

  const { error } = await supabase.from("accounts").insert(
    rows.map((row) => {
      const status = ACCOUNT_STATUSES.includes(row.account_status as AccountStatus)
        ? (row.account_status as AccountStatus)
        : "Researching";
      return {
        workspace_id: workspace.id,
        company_name: row.company_name,
        website: row.website,
        linkedin_url: row.linkedin_url,
        industry: row.industry,
        employee_count: row.employee_count,
        funding_stage: row.funding_stage,
        account_tier: row.account_tier,
        account_status: status,
        account_fit_score: null,
        source: "csv",
      };
    }),
  );

  if (error) return { error: error.message };
  revalidatePath("/accounts");
  return { ok: true, imported: rows.length };
}

export async function updateAccountStatus(accountId: string, status: AccountStatus) {
  const { supabase, workspace } = await requireWorkspace();
  const { error } = await supabase
    .from("accounts")
    .update({ account_status: status })
    .eq("id", accountId)
    .eq("workspace_id", workspace.id);

  if (error) return { error: error.message };
  revalidatePath("/accounts");
  revalidatePath(`/accounts/${accountId}`);
  return { ok: true };
}
