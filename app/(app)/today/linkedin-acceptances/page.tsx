import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { requireWorkspace } from "@/lib/workspace";
import {
  confirmAcceptanceEvent,
  dismissAcceptanceEvent,
} from "@/lib/actions/linkedin-acceptances";

export default async function LinkedInAcceptancesPage() {
  const { supabase, workspace } = await requireWorkspace();

  const [{ data: events }, { data: contacts }] = await Promise.all([
    supabase
      .from("linkedin_acceptance_events")
      .select("*")
      .eq("workspace_id", workspace.id)
      .eq("status", "needs_review")
      .order("received_at", { ascending: false }),
    supabase
      .from("contacts")
      .select("id, full_name, title, contact_status")
      .eq("workspace_id", workspace.id)
      .eq("contact_status", "LinkedIn Request Sent")
      .order("full_name"),
  ]);

  return (
    <div className="space-y-7">
      <div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/today"><ArrowLeft className="size-4" /> Back to Today</Link>
        </Button>
      </div>

      <PageHeader
        eyebrow="LinkedIn acceptance detector"
        title="Review possible acceptances"
        description="Only ambiguous forwarded LinkedIn notifications appear here. High-confidence exact-name matches are updated automatically."
      />

      {(events ?? []).length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="p-6 text-sm text-muted-foreground">
            No acceptance notifications need review.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {(events ?? []).map((event) => (
            <Card key={event.id} className="shadow-none">
              <CardContent className="space-y-4 p-5">
                <div>
                  <div className="text-sm font-semibold">{event.subject || "LinkedIn acceptance notification"}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{event.sender}</div>
                  {event.message_excerpt ? (
                    <p className="mt-3 line-clamp-3 text-sm">{event.message_excerpt}</p>
                  ) : null}
                </div>

                <form action={confirmAcceptanceEvent} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="event_id" value={event.id} />
                  <label className="min-w-64 flex-1 text-xs font-medium">
                    Match to contact
                    <select
                      name="contact_id"
                      required
                      className="mt-1 h-9 w-full rounded-md border bg-background px-3 text-sm"
                      defaultValue=""
                    >
                      <option value="" disabled>Select a pending LinkedIn request</option>
                      {(contacts ?? []).map((contact) => (
                        <option key={contact.id} value={contact.id}>
                          {contact.full_name}{contact.title ? ` — ${contact.title}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="sm">Confirm accepted</Button>
                </form>

                <form action={dismissAcceptanceEvent}>
                  <input type="hidden" name="event_id" value={event.id} />
                  <Button type="submit" size="sm" variant="ghost">Dismiss</Button>
                </form>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
