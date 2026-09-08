// Demo seeding is intentionally disabled. The application does not ship with
// a built-in ICP, target market, preferred persona list, or example prospect universe.
// Workspaces start from user-entered ICP data, CRM imports, CSVs, and manual records.
export async function seedWorkspaceDemo() {
  return { ok: true, skipped: true } as const;
}
