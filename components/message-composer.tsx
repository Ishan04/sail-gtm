"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Check, Clipboard, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { approveDraft, markDraftSent, updateDraftMessage } from "@/lib/actions/outreach";
import type { DraftChannel, MessageOutput } from "@/types/domain";

const CHANNELS: DraftChannel[] = ["LinkedIn Connection", "LinkedIn DM", "Email", "Follow-up"];

type DraftState = MessageOutput & { draftId: string | null; approved: boolean };

export function MessageComposer({
  contactId,
  campaigns,
  initialDrafts,
  defaultChannel,
  allowedChannels,
}: {
  contactId: string;
  campaigns: { id: string; name: string }[];
  initialDrafts: Array<{
    id: string;
    channel: DraftChannel;
    subject: string | null;
    generated_message: string;
    edited_message: string | null;
    personalization_used: string | null;
    value_prop_used: string | null;
    cta_used: string | null;
    approved_at: string | null;
  }>;
  defaultChannel: DraftChannel;
  allowedChannels?: DraftChannel[];
}) {
  const seeded = useMemo(() => {
    const map = {} as Partial<Record<DraftChannel, DraftState>>;
    for (const draft of initialDrafts) {
      if (map[draft.channel]) continue;
      map[draft.channel] = {
        draftId: draft.id,
        subject: draft.subject,
        message: draft.edited_message || draft.generated_message,
        personalization_used: draft.personalization_used || "",
        value_prop_used: draft.value_prop_used || "",
        cta_used: draft.cta_used || "",
        approved: Boolean(draft.approved_at),
      };
    }
    return map;
  }, [initialDrafts]);

  const availableChannels = allowedChannels?.length ? allowedChannels : CHANNELS;
  const [channel, setChannel] = useState<DraftChannel>(availableChannels.includes(defaultChannel) ? defaultChannel : availableChannels[0]);
  const [drafts, setDrafts] = useState<Partial<Record<DraftChannel, DraftState>>>(seeded);
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const [guidance, setGuidance] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const current = drafts[channel];

  function patch(values: Partial<DraftState>) {
    setDrafts((existing) => ({
      ...existing,
      [channel]: {
        draftId: current?.draftId ?? null,
        subject: current?.subject ?? null,
        message: current?.message ?? "",
        personalization_used: current?.personalization_used ?? "",
        value_prop_used: current?.value_prop_used ?? "",
        cta_used: current?.cta_used ?? "",
        approved: current?.approved ?? false,
        ...values,
      },
    }));
  }

  function generate() {
    startTransition(async () => {
      setNotice(null);
      try {
        const response = await fetch("/api/ai/message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contactId, channel, campaignId: campaignId || null, guidance: guidance || undefined }),
        });
        const payload = (await response.json()) as { output?: MessageOutput; draftId?: string; error?: string };
        if (!response.ok || !payload.output || !payload.draftId) throw new Error(payload.error || "Message generation failed");
        setDrafts((existing) => ({ ...existing, [channel]: { ...payload.output!, draftId: payload.draftId!, approved: false } }));
        setNotice("Draft generated and saved.");
        router.refresh();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "Message generation failed");
      }
    });
  }

  function saveEdit() {
    if (!current?.draftId) return;
    startTransition(async () => {
      const result = await updateDraftMessage(current.draftId!, current.message);
      setNotice("error" in result && result.error ? result.error : "Edit saved.");
    });
  }

  function approve() {
    if (!current?.draftId) return;
    startTransition(async () => {
      const result = await approveDraft(current.draftId!);
      if ("error" in result && result.error) setNotice(result.error);
      else { patch({ approved: true }); setNotice("Approved."); }
    });
  }

  function markSent() {
    if (!current?.message.trim()) return;
    startTransition(async () => {
      const result = await markDraftSent({ contactId, draftId: current.draftId, channel, message: current.message });
      setNotice("error" in result && result.error ? result.error : "crmWarning" in result && result.crmWarning ? `Marked sent in app. CRM sync issue: ${result.crmWarning}` : result.nextFollowUpAt ? `Marked sent. Follow-up scheduled for ${new Date(result.nextFollowUpAt).toLocaleDateString()}.` : "Marked sent.");
      router.refresh();
    });
  }

  async function copy() {
    if (!current?.message) return;
    await navigator.clipboard.writeText(current.subject ? `${current.subject}\n\n${current.message}` : current.message);
    setNotice("Copied to clipboard.");
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        {availableChannels.map((value) => <Button key={value} size="sm" variant={channel === value ? "default" : "ghost"} onClick={() => setChannel(value)}>{value}</Button>)}
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
        <select className="h-9 rounded-md border bg-background px-3 text-sm" value={campaignId} onChange={(event) => setCampaignId(event.target.value)}><option value="">No campaign</option>{campaigns.map((campaign) => <option key={campaign.id} value={campaign.id}>{campaign.name}</option>)}</select>
        <Input value={guidance} onChange={(event) => setGuidance(event.target.value)} placeholder="Optional guidance, e.g. emphasize ramp time" />
        <Button disabled={pending} onClick={generate}><Sparkles className="size-4" /> {pending ? "Working…" : current ? "Regenerate" : "Generate"}</Button>
      </div>

      {current ? (
        <div className="space-y-3">
          {channel === "Email" ? <Input value={current.subject ?? ""} onChange={(event) => patch({ subject: event.target.value })} placeholder="Subject" /> : null}
          <Textarea value={current.message} onChange={(event) => patch({ message: event.target.value, approved: false })} className="min-h-44 resize-y leading-6" />
          <div className="grid gap-2 text-xs text-muted-foreground md:grid-cols-3">
            <div className="rounded-md bg-muted/50 p-2"><span className="font-medium text-foreground">Personalization:</span> {current.personalization_used || "—"}</div>
            <div className="rounded-md bg-muted/50 p-2"><span className="font-medium text-foreground">Value prop:</span> {current.value_prop_used || "—"}</div>
            <div className="rounded-md bg-muted/50 p-2"><span className="font-medium text-foreground">CTA:</span> {current.cta_used || "—"}</div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={saveEdit} disabled={!current.draftId || pending}>Save edit</Button>
            <Button size="sm" variant="outline" onClick={approve} disabled={!current.draftId || current.approved || pending}><Check className="size-4" /> {current.approved ? "Approved" : "Approve"}</Button>
            <Button size="sm" variant="outline" onClick={copy}><Clipboard className="size-4" /> Copy</Button>
            <Button size="sm" onClick={markSent} disabled={pending}><Send className="size-4" /> Mark sent</Button>
          </div>
        </div>
      ) : <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground"><p>Generate an AI draft or write the message yourself.</p><Button size="sm" variant="outline" className="mt-3" onClick={() => patch({ message: "" })}>Write manually</Button></div>}
      {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
    </div>
  );
}
