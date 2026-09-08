export type AccountCsvRow = {
  company_name: string;
  website: string | null;
  linkedin_url: string | null;
  industry: string | null;
  employee_count: number | null;
  funding_stage: string | null;
  account_tier: "Tier 1" | "Tier 2" | "Tier 3" | null;
  account_status: string | null;
};

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, "_");
}

export function parseAccountCsv(text: string): AccountCsvRow[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]).map(normalizeHeader);
  const rows: AccountCsvRow[] = [];

  for (const line of lines.slice(1)) {
    const values = splitCsvLine(line);
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = values[index] ?? "";
    });

    const company = record.company_name || record.company || record.name;
    if (!company) continue;

    const tierRaw = record.account_tier || record.tier;
    const tier =
      tierRaw === "Tier 1" || tierRaw === "Tier 2" || tierRaw === "Tier 3"
        ? tierRaw
        : null;

    const employees = record.employee_count
      ? Number.parseInt(record.employee_count, 10)
      : null;

    rows.push({
      company_name: company,
      website: record.website || null,
      linkedin_url: record.linkedin_url || null,
      industry: record.industry || null,
      employee_count: Number.isFinite(employees) ? employees : null,
      funding_stage: record.funding_stage || null,
      account_tier: tier,
      account_status: record.account_status || null,
    });
  }

  return rows;
}
