import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCampaign } from "@/lib/actions/campaigns";
import { saveMyMessageTemplate } from "@/lib/actions/message-templates";
import {
  ISHAN_APPROVED_TEMPLATES,
  MESSAGING_PERSONA_LABELS,
  MESSAGING_PERSONAS,
} from "@/lib/messaging/persona-templates";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";

async function submitCreateCampaign(formData: FormData) {
  "use server";
  await createCampaign(formData);
}

async function saveTemplateAction(formData: FormData) {
  "use server";
  await saveMyMessageTemplate(formData);
}

export default async function CampaignsPage() {
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  const [{ data: campaigns }, { data: templateRows }] = await Promise.all([
    supabase
      .from("campaigns")
      .select("*")
      .eq("workspace_id", workspace.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("workspace_message_templates")
      .select("persona, version, body_template")
      .eq("workspace_id", workspace.id)
      .eq("sender_user_id", sender.userId),
  ]);

  const ids = (campaigns ?? []).map((campaign) => campaign.id);
  const { data: links } = ids.length
    ? await supabase
        .from("campaign_contacts")
        .select("campaign_id, contact_id")
        .in("campaign_id", ids)
    : { data: [] };

  const countMap = new Map<string, number>();
  for (const link of links ?? []) {
    countMap.set(link.campaign_id, (countMap.get(link.campaign_id) ?? 0) + 1);
  }

  const templateMap = new Map(
    (templateRows ?? []).map((row) => [row.persona, row]),
  );
  const isIshan =
    sender.displayName.trim().toLowerCase() === "ishan" ||
    sender.crmStatusHeader === "Ishan Status";

  return (
    <div className="space-y-9">
      <PageHeader
        eyebrow="Outbound"
        title="Messaging"
        description="Manage the approved messages you send, then organize outbound experiments into campaigns."
      />

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Approved persona templates</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            AI can classify, research, and write one short personalized hook. The approved body copy stays fixed unless you edit it here.
          </p>
        </div>

        <div className="space-y-4">
          {MESSAGING_PERSONAS.map((persona) => {
            const row = templateMap.get(persona) as
              | { version: number; body_template: string }
              | undefined;
            const value =
              row?.body_template ??
              (isIshan ? ISHAN_APPROVED_TEMPLATES[persona] : "");

            return (
              <Card key={persona} className="shadow-none">
                <CardHeader>
                  <CardTitle className="flex items-center justify-between gap-3 text-base">
                    <span>{MESSAGING_PERSONA_LABELS[persona]}</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {row ? `v${row.version}` : "Not saved"}
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <form action={saveTemplateAction} className="space-y-3">
                    <input type="hidden" name="persona" value={persona} />
                    <textarea
                      name="body_template"
                      defaultValue={value}
                      placeholder="Add your approved sender-specific template. Keep [First] and [PERSONALIZED HOOK]."
                      className="min-h-56 w-full rounded-md border bg-background px-3 py-2 text-sm leading-6"
                      required
                    />
                    <Button type="submit" size="sm">
                      Save template
                    </Button>
                  </form>
                  {!row && !isIshan ? (
                    <p className="text-xs text-muted-foreground">
                      No approved copy is configured for {sender.displayName}. Add this sender&apos;s approved template before preparing messages for this persona.
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <section className="space-y-4 border-t pt-8">
        <div>
          <h2 className="text-lg font-semibold">Campaign experiments</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Group prospects around a persona, thesis, and messaging angle so you can learn what converts.
          </p>
        </div>

        <details className="rounded-lg border bg-muted/20">
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">
            <span className="inline-flex items-center gap-2">
              <Plus className="size-4" /> Create campaign
            </span>
          </summary>
          <form
            action={submitCreateCampaign}
            className="grid gap-4 border-t p-4 md:grid-cols-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="persona">Persona / audience</Label>
              <Input
                id="persona"
                name="persona"
                placeholder="Optional — define the audience for this campaign"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="thesis">Thesis</Label>
              <Textarea id="thesis" name="thesis" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="messaging_angle">Messaging angle</Label>
              <Textarea id="messaging_angle" name="messaging_angle" />
            </div>
            <div className="md:col-span-2">
              <Button type="submit">Create campaign</Button>
            </div>
          </form>
        </details>

        <div className="grid gap-4 lg:grid-cols-2">
          {(campaigns ?? []).map((campaign) => (
            <Link
              key={campaign.id}
              href={`/campaigns/${campaign.id}`}
              className="block"
            >
              <Card className="h-full shadow-none transition-shadow hover:shadow-sm">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-semibold">{campaign.name}</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {campaign.persona ?? "Cross-persona"}
                      </p>
                    </div>
                    <StatusBadge value={campaign.status} />
                  </div>
                  <p className="mt-4 line-clamp-3 text-sm leading-6">
                    {campaign.thesis ?? "No campaign thesis yet."}
                  </p>
                  <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                    <span>{countMap.get(campaign.id) ?? 0} prospects</span>
                    <span>{campaign.messaging_angle ?? "No messaging angle"}</span>
                  </div>
                </CardContent>
              </Card>
            </Link>
          ))}
          {(campaigns ?? []).length === 0 ? (
            <Card className="shadow-none">
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No campaign experiments yet.
              </CardContent>
            </Card>
          ) : null}
        </div>
      </section>
    </div>
  );
}
