/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/page-header";
import { updateMySenderProfile } from "@/lib/actions/sender-settings";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";

export default async function OutreachSettingsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const { data: team } = await (supabase as any)
    .from("workspace_sender_profiles")
    .select("user_id, display_name, crm_status_header, enabled")
    .eq("workspace_id", workspace.id)
    .order("created_at");

  return (
    <div className="space-y-7">
      <PageHeader
        eyebrow="Team outreach"
        title="Sender settings"
        description="Each teammate has an independent LinkedIn outreach lane and their own Google Sheet status column."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/campaigns">Messaging</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/today">
                <ArrowLeft className="size-4" /> Back to Today
              </Link>
            </Button>
          </div>
        }
      />

      <Card className="max-w-2xl shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Your sender identity</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={updateMySenderProfile} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="display_name">Display name</Label>
              <Input
                id="display_name"
                name="display_name"
                defaultValue={sender.displayName}
                placeholder="Ishan"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="crm_status_header">
                Google Sheet status column
              </Label>
              <Input
                id="crm_status_header"
                name="crm_status_header"
                defaultValue={sender.crmStatusHeader ?? ""}
                placeholder="Ishan Status"
              />
              <p className="text-xs text-muted-foreground">
                For you this should be Ishan Status. When Rishabh joins, his
                profile should use Rishabh Status.
              </p>
            </div>

            <Button type="submit" size="sm">
              Save sender settings
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card className="max-w-2xl shadow-none">
        <CardHeader>
          <CardTitle className="text-base">Workspace senders</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {(team ?? []).map((member: any) => (
            <div
              key={member.user_id}
              className="flex items-center justify-between gap-4 rounded-md border p-3 text-sm"
            >
              <div>
                <div className="font-medium">{member.display_name}</div>
                <div className="text-xs text-muted-foreground">
                  {member.user_id === sender.userId ? "You" : "Teammate"}
                </div>
              </div>
              <div className="text-right text-xs text-muted-foreground">
                {member.crm_status_header || "CRM column not configured"}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
