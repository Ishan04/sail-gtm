"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  Check,
  Clipboard,
  ExternalLink,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { setMessagingPersona } from "@/lib/actions/messaging-persona";
import {
  approveDraft,
  markDraftSent,
  resetDraftToTemplate,
  updateDraftMessage,
} from "@/lib/actions/outreach";
import {
  MESSAGING_PERSONA_LABELS,
  MESSAGING_PERSONAS,
} from "@/lib/messaging/persona-templates";
import type {
  DraftChannel,
  MessageOutput,
  MessagingPersona,
  PersonalizationConfidence,
} from "@/types/domain";

const CHANNELS: DraftChannel[] = [
  "LinkedIn Connection",
  "LinkedIn DM",
  "Email",
  "Follow-up",
];

type DraftState = MessageOutput & {
  draftId: string | null;
  approved: boolean;
  message_manually_edited: boolean;
};

type InitialPersonalization = {
  persona: MessagingPersona | null;
  personaSource: "ai" | "manual" | null;
  signalType: string | null;
  signalText: string | null;
  signalSource: string | null;
  signalSourceDate: string | null;
  personalizedHook: string | null;
  confidence: PersonalizationConfidence | null;
};

export function MessageComposer({
  contactId,
  campaigns,
  initialDrafts,
  defaultChannel,
  allowedChannels,
  initialPersonalization,
  linkedinUrl,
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
    messaging_persona: MessagingPersona | null;
    template_version: string | null;
    signal_type: string | null;
    signal_text: string | null;
    signal_source: string | null;
    signal_source_date: string | null;
    personalized_hook: string | null;
    personalization_confidence: PersonalizationConfidence | null;
    message_manually_edited: boolean;
  }>;
  defaultChannel: DraftChannel;
  allowedChannels?: DraftChannel[];
  initialPersonalization: InitialPersonalization;
  linkedinUrl?: string | null;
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
        messaging_persona: draft.messaging_persona,
        signal_type: draft.signal_type,
        signal_text: draft.signal_text,
        signal_source: draft.signal_source,
        signal_source_date: draft.signal_source_date,
        personalized_hook: draft.personalized_hook,
        personalization_confidence: draft.personalization_confidence,
        template_version: draft.template_version,
        approved: Boolean(draft.approved_at),
        message_manually_edited: draft.message_manually_edited,
      };
    }
    return map;
  }, [initialDrafts]);

  const availableChannels = allowedChannels?.length
    ? allowedChannels
    : CHANNELS;
  const [channel, setChannel] = useState<DraftChannel>(
    availableChannels.includes(defaultChannel)
      ? defaultChannel
      : availableChannels[0],
  );
  const [drafts, setDrafts] =
    useState<Partial<Record<DraftChannel, DraftState>>>(seeded);
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const [guidance, setGuidance] = useState("");
  const [persona, setPersona] = useState<MessagingPersona | null>(
    initialPersonalization.persona,
  );
  const [personaSource, setPersonaSource] = useState<
    "ai" | "manual" | null
  >(initialPersonalization.personaSource);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const current = drafts[channel];
  const isPersonaMessage = channel === "LinkedIn DM";

  const effectivePersona =
    current?.messaging_persona ?? persona ?? initialPersonalization.persona;
  const effectiveSignal =
    current?.signal_text ?? initialPersonalization.signalText;
  const effectiveSignalType =
    current?.signal_type ?? initialPersonalization.signalType;
  const effectiveSignalSource =
    current?.signal_source ?? initialPersonalization.signalSource;
  const effectiveSignalDate =
    current?.signal_source_date ?? initialPersonalization.signalSourceDate;
  const effectiveConfidence =
    current?.personalization_confidence ?? initialPersonalization.confidence;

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
        messaging_persona: current?.messaging_persona ?? effectivePersona ?? null,
        signal_type: current?.signal_type ?? effectiveSignalType ?? null,
        signal_text: current?.signal_text ?? effectiveSignal ?? null,
        signal_source: current?.signal_source ?? effectiveSignalSource ?? null,
        signal_source_date:
          current?.signal_source_date ?? effectiveSignalDate ?? null,
        personalized_hook:
          current?.personalized_hook ?? initialPersonalization.personalizedHook,
        personalization_confidence:
          current?.personalization_confidence ?? effectiveConfidence ?? null,
        template_version: current?.template_version ?? null,
        approved: current?.approved ?? false,
        message_manually_edited: current?.message_manually_edited ?? false,
        ...values,
      },
    }));
  }

  function generate(regenerateHook = false) {
    startTransition(async () => {
      setNotice(null);
      try {
        // A hook refresh must never discard text the user has already edited in
        // the composer, even if they did not press Save edit first.
        if (
          regenerateHook &&
          current?.draftId &&
          current.message_manually_edited
        ) {
          const saved = await updateDraftMessage(
            current.draftId,
            current.message,
          );
          if ("error" in saved && saved.error) {
            throw new Error(saved.error);
          }
        }

        const response = await fetch("/api/ai/message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contactId,
            channel,
            campaignId: campaignId || null,
            guidance: guidance || undefined,
            draftId: current?.draftId ?? null,
            regenerateHook,
          }),
        });
        const payload = (await response.json()) as {
          output?: MessageOutput;
          draftId?: string;
          error?: string;
          needsTemplate?: boolean;
          manualEditPreserved?: boolean;
        };
        if (!response.ok || !payload.output || !payload.draftId) {
          throw new Error(payload.error || "Message preparation failed");
        }

        const output = payload.output;
        setDrafts((existing) => ({
          ...existing,
          [channel]: {
            ...output,
            draftId: payload.draftId!,
            approved: false,
            message_manually_edited:
              payload.manualEditPreserved || current?.message_manually_edited || false,
          },
        }));
        if (output.messaging_persona) setPersona(output.messaging_persona);
        setNotice(
          payload.manualEditPreserved
            ? "Hook refreshed. Your manual message edit was preserved; reset to template if you want the new hook inserted."
            : isPersonaMessage
              ? output.personalization_confidence === "LOW"
                ? "No strong source-backed signal found. Clean persona template prepared without fake personalization."
                : "Persona message prepared from the approved template and one source-backed hook."
              : "Draft generated and saved.",
        );
        router.refresh();
      } catch (err) {
        setNotice(
          err instanceof Error ? err.message : "Message preparation failed",
        );
      }
    });
  }

  function overridePersona(value: MessagingPersona) {
    startTransition(async () => {
      const result = await setMessagingPersona(contactId, value);
      if ("error" in result && result.error) {
        setNotice(result.error);
        return;
      }
      setPersona(value);
      setPersonaSource("manual");
      setNotice(
        "Persona overridden manually. It will stay fixed; regenerate the hook to research a signal for this persona.",
      );
      router.refresh();
    });
  }

  function saveEdit() {
    if (!current?.draftId) return;
    startTransition(async () => {
      const result = await updateDraftMessage(current.draftId!, current.message);
      if ("error" in result && result.error) setNotice(result.error);
      else {
        patch({ message_manually_edited: true, approved: false });
        setNotice("Edit saved. Future hook regeneration will preserve this edit.");
      }
    });
  }

  function resetTemplate() {
    if (!current?.draftId) return;
    startTransition(async () => {
      const result = await resetDraftToTemplate(current.draftId!);
      if ("error" in result && result.error) {
        setNotice(result.error);
        return;
      }
      if ("message" in result && result.message) {
        patch({
          message: result.message,
          message_manually_edited: false,
          approved: false,
        });
      }
      setNotice("Reset to the latest assembled approved template.");
      router.refresh();
    });
  }

  function approve() {
    if (!current?.draftId) return;
    startTransition(async () => {
      const result = await approveDraft(current.draftId!);
      if ("error" in result && result.error) setNotice(result.error);
      else {
        patch({ approved: true });
        setNotice("Approved.");
      }
    });
  }

  function markSent() {
    if (!current?.message.trim()) return;
    startTransition(async () => {
      const result = await markDraftSent({
        contactId,
        draftId: current.draftId,
        channel,
        message: current.message,
      });
      setNotice(
        "error" in result && result.error
          ? result.error
          : "crmWarning" in result && result.crmWarning
            ? `Marked sent in app. CRM sync issue: ${result.crmWarning}`
            : result.nextFollowUpAt
              ? `Marked sent. Follow-up scheduled for ${new Date(result.nextFollowUpAt).toLocaleDateString()}.`
              : "Marked sent.",
      );
      router.refresh();
    });
  }

  async function copy() {
    if (!current?.message) return;
    await navigator.clipboard.writeText(
      current.subject
        ? `${current.subject}\n\n${current.message}`
        : current.message,
    );
    setNotice("Copied to clipboard.");
  }

  const actionLabel = isPersonaMessage
    ? current?.template_version
      ? "Regenerate Hook"
      : "Prepare message"
    : current
      ? channel === "Follow-up"
        ? "Regenerate follow-up"
        : `Regenerate ${channel.toLowerCase()}`
      : channel === "Follow-up"
        ? "Generate follow-up"
        : `Generate ${channel.toLowerCase()}`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2 border-b pb-3">
        {availableChannels.map((value) => (
          <Button
            key={value}
            size="sm"
            variant={channel === value ? "default" : "ghost"}
            onClick={() => setChannel(value)}
          >
            {value}
          </Button>
        ))}
      </div>

      {isPersonaMessage ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-md border p-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Persona
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {effectivePersona ? (
                  <Badge>{MESSAGING_PERSONA_LABELS[effectivePersona]}</Badge>
                ) : (
                  <Badge variant="outline">Needs classification</Badge>
                )}
                {personaSource === "manual" ? (
                  <Badge variant="secondary">Manual override</Badge>
                ) : effectivePersona ? (
                  <Badge variant="outline">AI classified</Badge>
                ) : null}
              </div>
            </div>
            <select
              aria-label="Messaging persona"
              value={effectivePersona ?? ""}
              onChange={(event) =>
                overridePersona(event.target.value as MessagingPersona)
              }
              className="h-9 rounded-md border bg-background px-3 text-sm"
              disabled={pending}
            >
              <option value="" disabled>
                Choose persona
              </option>
              {MESSAGING_PERSONAS.map((value) => (
                <option key={value} value={value}>
                  {MESSAGING_PERSONA_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-md border p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Why now
            </div>
            {effectiveSignal && effectiveConfidence !== "LOW" ? (
              <>
                <p className="mt-2 text-sm leading-6">{effectiveSignal}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {effectiveSignalType ? (
                    <Badge variant="outline">{effectiveSignalType}</Badge>
                  ) : null}
                  {effectiveConfidence ? (
                    <span>{effectiveConfidence} confidence</span>
                  ) : null}
                  {effectiveSignalDate ? <span>· {effectiveSignalDate}</span> : null}
                  {effectiveSignalSource ? (
                    <a
                      href={effectiveSignalSource}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline underline-offset-4"
                    >
                      Source <ExternalLink className="size-3" />
                    </a>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                No strong source-backed personalization signal is stored. The app
                will use the clean approved persona template rather than invent a
                hook.
              </p>
            )}
          </div>

          {campaigns.length ? (
            <select
              className="h-9 w-full rounded-md border bg-background px-3 text-sm md:w-72"
              value={campaignId}
              onChange={(event) => setCampaignId(event.target.value)}
            >
              <option value="">No campaign</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
          ) : null}

          {current ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Message
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Approved template {current.template_version || "legacy"}. AI
                    changes only the hook.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => generate(true)}
                >
                  <Sparkles className="size-4" /> {actionLabel}
                </Button>
              </div>

              <Textarea
                value={current.message}
                onChange={(event) =>
                  patch({
                    message: event.target.value,
                    approved: false,
                    message_manually_edited: true,
                  })
                }
                className="min-h-64 resize-y leading-6"
              />

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={copy}
                  disabled={pending}
                >
                  <Clipboard className="size-4" /> Copy
                </Button>
                {linkedinUrl ? (
                  <Button size="sm" variant="outline" asChild>
                    <a href={linkedinUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" /> Open LinkedIn
                    </a>
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={saveEdit}
                  disabled={!current.draftId || pending}
                >
                  Save edit
                </Button>
                {current.message_manually_edited ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={resetTemplate}
                    disabled={pending}
                  >
                    <RotateCcw className="size-4" /> Reset to template
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={approve}
                  disabled={!current.draftId || current.approved || pending}
                >
                  <Check className="size-4" />
                  {current.approved ? "Approved" : "Approve"}
                </Button>
                <Button size="sm" onClick={markSent} disabled={pending}>
                  <Send className="size-4" /> Mark sent
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              <p>
                Prepare the message from your approved persona template. AI will
                research only one source-backed hook.
              </p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => generate(false)}
                disabled={pending}
              >
                <Sparkles className="size-4" />
                {pending ? "Researching hook…" : "Prepare persona message"}
              </Button>
              <div className="mt-3">
                <Link
                  href="/settings/messaging"
                  className="text-xs underline underline-offset-4"
                >
                  Review approved templates
                </Link>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <select
              className="h-9 rounded-md border bg-background px-3 text-sm"
              value={campaignId}
              onChange={(event) => setCampaignId(event.target.value)}
            >
              <option value="">No campaign</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </option>
              ))}
            </select>
            <Input
              value={guidance}
              onChange={(event) => setGuidance(event.target.value)}
              placeholder="Optional guidance"
            />
            <Button disabled={pending} onClick={() => generate(false)}>
              <Sparkles className="size-4" />
              {pending ? "Working…" : actionLabel}
            </Button>
          </div>

          {current ? (
            <div className="space-y-3">
              {channel === "Email" ? (
                <Input
                  value={current.subject ?? ""}
                  onChange={(event) => patch({ subject: event.target.value })}
                  placeholder="Subject"
                />
              ) : null}
              <Textarea
                value={current.message}
                onChange={(event) =>
                  patch({ message: event.target.value, approved: false })
                }
                className="min-h-44 resize-y leading-6"
              />
              <div className="grid gap-2 text-xs text-muted-foreground md:grid-cols-3">
                <div className="rounded-md bg-muted/50 p-2">
                  <span className="font-medium text-foreground">
                    Personalization:
                  </span>{" "}
                  {current.personalization_used || "—"}
                </div>
                <div className="rounded-md bg-muted/50 p-2">
                  <span className="font-medium text-foreground">Value prop:</span>{" "}
                  {current.value_prop_used || "—"}
                </div>
                <div className="rounded-md bg-muted/50 p-2">
                  <span className="font-medium text-foreground">CTA:</span>{" "}
                  {current.cta_used || "—"}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={saveEdit}
                  disabled={!current.draftId || pending}
                >
                  Save edit
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={approve}
                  disabled={!current.draftId || current.approved || pending}
                >
                  <Check className="size-4" />
                  {current.approved ? "Approved" : "Approve"}
                </Button>
                <Button size="sm" variant="outline" onClick={copy}>
                  <Clipboard className="size-4" /> Copy
                </Button>
                {linkedinUrl && channel !== "Email" ? (
                  <Button size="sm" variant="outline" asChild>
                    <a href={linkedinUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4" /> Open LinkedIn
                    </a>
                  </Button>
                ) : null}
                <Button size="sm" onClick={markSent} disabled={pending}>
                  <Send className="size-4" /> Mark sent
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
              <p>Generate a draft or write the message yourself.</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                onClick={() => patch({ message: "" })}
              >
                Write manually
              </Button>
            </div>
          )}
        </>
      )}

      {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
    </div>
  );
}
