import "server-only";

import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey =
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secretKey) {
    throw new Error("Server-side Supabase admin credentials are not configured.");
  }

  // Only server-side secret/service-role keys are accepted here.
  // Never rename this env variable with NEXT_PUBLIC_.
  if (secretKey.startsWith("sb_publishable_")) {
    throw new Error("A Supabase publishable key cannot be used as an admin credential.");
  }

  return createClient<Database>(url, secretKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        "x-client-info": "gtm-outbound-server",
      },
    },
  });
}
