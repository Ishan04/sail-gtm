/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ArrowLeft, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { LinkedInRequestQueue } from "@/components/linkedin-request-queue";
import {
  ensureTeamRequestLanes,
  getCurrentSenderContext,
} from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";

export default async function LinkedInRequestQueuePage() {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  await ensureTeamRequestLanes(supabase, workspace.id);

  const { data: states } = await table
    .from("contact_outreach_states")
    .select("contact_id")
    .eq("workspace_id", workspace.id)
    .eq("sender_user_id", sender.userId)
    .eq("status", "LinkedIn Request Ready");

  const contactIds = (states ?? []).map((state: any) => state.contact_id);

  const { data: contacts } = contactIds.length
    ? await table
        .from("contacts")
        .select(
          "id, account_id, full_name, title, persona, linkedin_url, overall_score, personalization_hook",
        )
        .eq("workspace_id", workspace.id)
        .in("id", contactIds)
        .not("linkedin_url", "is", null)
        .order("overall_score", {
          ascending: false,
          nullsFirst: false,
        })
    : { data: [] };

  const accountIds = [
    ...new Set((contacts ?? []).map((contact: any) => contact.account_id)),
  ];

  const { data: accounts } = accountIds.length
    ? await table
        .from("accounts")
        .select("id, company_name")
        .eq("workspace_id", workspace.id)
        .in("id", accountIds)
    : { data: [] };

  const accountMap = new Map(
    (accounts ?? []).map((account: any) => [
      account.id,
      account.company_name,
    ]),
  );

  const prospects = (contacts ?? [])
    .filter((contact: any) => Boolean(contact.linkedin_url))
    .map((contact: any) => ({
      id: contact.id,
      full_name: contact.full_name,
      title: contact.title,
      persona: contact.persona,
      linkedin_url: contact.linkedin_url,
      overall_score: contact.overall_score,
      personalization_hook: contact.personalization_hook,
      account_name:
        accountMap.get(contact.account_id) ?? "Unknown account",
    }));

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow={`${sender.displayName}'s LinkedIn request mode`}
        title="Send your connection requests without bouncing between CRM screens."
        description="Everyone on the team gets their own request lane. If one teammate gets accepted, the other active request lanes are automatically suppressed."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/settings/outreach">
                <Settings2 className="size-4" /> Sender settings
              </Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/today">
                <ArrowLeft className="size-4" /> Back to Today
              </Link>
            </Button>
          </div>
        }
      />

      <LinkedInRequestQueue prospects={prospects} />
    </div>
  );
}
