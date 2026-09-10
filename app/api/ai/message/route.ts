import { NextResponse } from "next/server";
import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
import { OUTBOUND_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { getOpenAI, OPENAI_MODEL } from "@/lib/ai/schemas";
import {
  assemblePersonaMessage,
  ISHAN_APPROVED_TEMPLATES,
  MESSAGING_PERSONA_LABELS,
  templateSnapshotVersion,
} from "@/lib/messaging/persona-templates";
import {
  normalizePersonalization,
  researchMessagingPersonalization,
} from "@/lib/messaging/personalization";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";
import type {
  DraftChannel,
  MessageOutput,
  MessagingPersona,
  PersonalizationOutput,
} from "@/types/domain";

const channels: DraftChannel[] = [
  "LinkedIn Connection",
  "LinkedIn DM",
  "Email",
  "Follow-up",
];

const LegacyMessageOutputSchema = z.object({
  subject: z.string().nullable(),
  message: z.string(),
  personalization_used: z.string(),
  value_prop_used: z.string(),
  cta_used: z.string(),
});

function firstName(contact: { first_name: string | null; full_name: string }) {
  return contact.first_name?.trim() || contact.full_name.trim().split(/\s+/)[0] || "there";
}

function storedPersonalization(contact: {
  messaging_persona: MessagingPersona | null;
  personalization_signal_type: string | null;
  personalization_signal_text: string | null;
  personalized_hook: string | null;
  personalization_confidence: "HIGH" | "MEDIUM" | "LOW" | null;
  personalization_signal_source: string | null;
  personalization_signal_source_date: string | null;
}): PersonalizationOutput | null {
  if (!contact.messaging_persona) return null;

  return normalizePersonalization({
    persona: contact.messaging_persona as MessagingPersona,
    signal_type: contact.personalization_signal_type,
    signal_text: contact.personalization_signal_text,
    personalized_hook: contact.personalized_hook,
    personalization_confidence: contact.personalization_confidence ?? "LOW",
    source: contact.personalization_signal_source,
    source_date: contact.personalization_signal_source_date,
  });
}

async function loadSenderTemplate(input: {
  supabase: Awaited<ReturnType<typeof requireWorkspace>>["supabase"];
  workspaceId: string;
  senderUserId: string;
  senderDisplayName: string;
  senderCrmStatusHeader: string | null;
  persona: MessagingPersona;
}) {
  const { data: row } = await input.supabase
    .from("workspace_message_templates")
    .select("id, version, body_template")
    .eq("workspace_id", input.workspaceId)
    .eq("sender_user_id", input.senderUserId)
    .eq("persona", input.persona)
    .maybeSingle();

  if (row) return row as { id: string; version: number; body_template: string };

  if (
    input.senderDisplayName.trim().toLowerCase() === "ishan" ||
    input.senderCrmStatusHeader === "Ishan Status"
  ) {
    const bodyTemplate = ISHAN_APPROVED_TEMPLATES[input.persona];
    const { data: created, error } = await input.supabase
      .from("workspace_message_templates")
      .insert({
        workspace_id: input.workspaceId,
        sender_user_id: input.senderUserId,
        persona: input.persona,
        version: 1,
        body_template: bodyTemplate,
      })
      .select("id, version, body_template")
      .single();

    if (error || !created) {
      return { id: "code-default", version: 1, body_template: bodyTemplate };
    }
    return created as { id: string; version: number; body_template: string };
  }

  return null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      contactId?: string;
      channel?: DraftChannel;
      campaignId?: string | null;
      guidance?: string;
      draftId?: string | null;
      regenerateHook?: boolean;
    };

    if (!body.contactId || !body.channel || !channels.includes(body.channel)) {
      return NextResponse.json(
        { error: "Valid contactId and channel are required" },
        { status: 400 },
      );
    }

    const { supabase, workspace } = await requireWorkspace();
    const table = supabase;
    const sender = await getCurrentSenderContext(supabase, workspace.id);

    const { data: contact } = await table
      .from("contacts")
      .select("*")
      .eq("id", body.contactId)
      .eq("workspace_id", workspace.id)
      .maybeSingle();

    if (!contact) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }

    const [
      { data: account },
      { data: signals },
      { data: touchpoints },
      { data: campaign },
      { data: icp },
    ] = await Promise.all([
      table
        .from("accounts")
        .select("*")
        .eq("id", contact.account_id)
        .eq("workspace_id", workspace.id)
        .maybeSingle(),
      table
        .from("research_signals")
        .select("*")
        .eq("account_id", contact.account_id)
        .eq("workspace_id", workspace.id)
        .order("strength", { ascending: false })
        .limit(10),
      table
        .from("touchpoints")
        .select("channel, message, response, outcome, sent_at")
        .eq("contact_id", contact.id)
        .eq("workspace_id", workspace.id)
        .eq("sender_user_id", sender.userId)
        .order("created_at", { ascending: false })
        .limit(6),
      body.campaignId
        ? table
            .from("campaigns")
            .select("*")
            .eq("id", body.campaignId)
            .eq("workspace_id", workspace.id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      table
        .from("icp_profiles")
        .select("description")
        .eq("workspace_id", workspace.id)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    if (!account) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }

    // v2.22: initial LinkedIn cold message is deterministic. AI supplies only
    // persona + one source-backed signal + a short hook.
    if (body.channel === "LinkedIn DM") {
      const existingPersonalization = storedPersonalization(contact);
      const forcedPersona =
        contact.messaging_persona_source === "manual"
          ? (contact.messaging_persona as MessagingPersona | null)
          : null;

      let personalization = existingPersonalization;
      let researchModel: string | null = null;

      const needsResearch =
        body.regenerateHook === true ||
        !personalization ||
        !personalization.persona ||
        contact.messaging_persona_source === "manual" &&
          (!personalization.signal_text || !personalization.personalized_hook);

      if (needsResearch) {
        const researched = await researchMessagingPersonalization({
          currentIcp: icp?.description ?? null,
          forcedPersona,
          account: {
            company_name: account.company_name,
            website: account.website,
            linkedin_url: account.linkedin_url,
            industry: account.industry,
            employee_count: account.employee_count,
            funding_stage: account.funding_stage,
            description: account.description,
            research_summary: account.research_summary,
          },
          contact: {
            full_name: contact.full_name,
            first_name: contact.first_name,
            title: contact.title,
            linkedin_url: contact.linkedin_url,
            existing_persona: contact.messaging_persona,
          },
          savedSignals: (signals ?? []).map((signal) => ({
            title: signal.title,
            summary: signal.summary,
            source_url: signal.source_url,
            source_date: signal.source_date,
            type: signal.signal_type,
          })),
          priorSignal:
            body.regenerateHook === true
              ? contact.personalization_signal_text
              : null,
        });

        personalization = researched.output;
        researchModel = researched.model;

        await table
          .from("contacts")
          .update({
            ...(forcedPersona
              ? {}
              : {
                  messaging_persona: personalization.persona,
                  messaging_persona_source: "ai",
                }),
            personalization_signal_type: personalization.signal_type,
            personalization_signal_text: personalization.signal_text,
            personalization_signal_source: personalization.source,
            personalization_signal_source_date: personalization.source_date,
            personalized_hook: personalization.personalized_hook,
            personalization_confidence:
              personalization.personalization_confidence,
            personalization_updated_at: new Date().toISOString(),
            personalization_hook:
              personalization.personalized_hook || contact.personalization_hook,
          })
          .eq("id", contact.id)
          .eq("workspace_id", workspace.id);
      }

      if (!personalization?.persona) {
        return NextResponse.json(
          { error: "Could not determine a messaging persona for this prospect." },
          { status: 422 },
        );
      }

      const template = await loadSenderTemplate({
        supabase: table,
        workspaceId: workspace.id,
        senderUserId: sender.userId,
        senderDisplayName: sender.displayName,
        senderCrmStatusHeader: sender.crmStatusHeader,
        persona: personalization.persona,
      });

      if (!template) {
        return NextResponse.json(
          {
            error: `No approved ${MESSAGING_PERSONA_LABELS[personalization.persona]} template is configured for ${sender.displayName}. Add it in Messaging settings before generating this message.`,
            needsTemplate: true,
          },
          { status: 409 },
        );
      }

      const usableHook =
        personalization.personalization_confidence === "LOW"
          ? null
          : personalization.personalized_hook;
      const assembledMessage = assemblePersonaMessage({
        template: template.body_template,
        firstName: firstName(contact),
        hook: usableHook,
      });
      const templateVersion = templateSnapshotVersion(
        personalization.persona,
        template.version,
      );

      let draftId = body.draftId ?? null;
      let finalMessage = assembledMessage;
      let manualEditPreserved = false;

      if (draftId) {
        const { data: existingDraft } = await table
          .from("message_drafts")
          .select("id, edited_message, message_manually_edited")
          .eq("id", draftId)
          .eq("workspace_id", workspace.id)
          .eq("contact_id", contact.id)
          .eq("sender_user_id", sender.userId)
          .eq("channel", "LinkedIn DM")
          .maybeSingle();

        if (existingDraft) {
          manualEditPreserved = Boolean(
            existingDraft.message_manually_edited && existingDraft.edited_message,
          );
          finalMessage = manualEditPreserved
            ? existingDraft.edited_message ?? assembledMessage
            : assembledMessage;

          const { error } = await table
            .from("message_drafts")
            .update({
              generated_message: assembledMessage,
              messaging_persona: personalization.persona,
              template_version: templateVersion,
              signal_type: personalization.signal_type,
              signal_text: personalization.signal_text,
              signal_source: personalization.source,
              signal_source_date: personalization.source_date,
              personalized_hook: usableHook,
              personalization_confidence:
                personalization.personalization_confidence,
              personalization_used: usableHook || "No personalization",
              value_prop_used: MESSAGING_PERSONA_LABELS[personalization.persona],
              cta_used: "15-minute perspective conversation",
              model: researchModel,
              prompt_version: "persona-template-v1",
              approved_at: null,
            })
            .eq("id", draftId)
            .eq("sender_user_id", sender.userId);

          if (error) {
            return NextResponse.json({ error: error.message }, { status: 500 });
          }
        } else {
          draftId = null;
        }
      }

      if (!draftId) {
        const { data: draft, error } = await table
          .from("message_drafts")
          .insert({
            workspace_id: workspace.id,
            contact_id: contact.id,
            sender_user_id: sender.userId,
            campaign_id: body.campaignId ?? null,
            channel: "LinkedIn DM",
            subject: null,
            generated_message: assembledMessage,
            personalization_used: usableHook || "No personalization",
            value_prop_used: MESSAGING_PERSONA_LABELS[personalization.persona],
            cta_used: "15-minute perspective conversation",
            messaging_persona: personalization.persona,
            template_version: templateVersion,
            signal_type: personalization.signal_type,
            signal_text: personalization.signal_text,
            signal_source: personalization.source,
            signal_source_date: personalization.source_date,
            personalized_hook: usableHook,
            personalization_confidence:
              personalization.personalization_confidence,
            message_manually_edited: false,
            model: researchModel,
            prompt_version: "persona-template-v1",
          })
          .select("id")
          .single();

        if (error || !draft) {
          return NextResponse.json(
            { error: error?.message ?? "Could not save message" },
            { status: 500 },
          );
        }
        draftId = draft.id;
      }

      if (contact.contact_status === "LinkedIn Accepted") {
        await table
          .from("contacts")
          .update({ contact_status: "Message Ready" })
          .eq("id", contact.id)
          .eq("workspace_id", workspace.id);
      }

      const output: MessageOutput = {
        subject: null,
        message: finalMessage,
        personalization_used: usableHook || "No personalization",
        value_prop_used: MESSAGING_PERSONA_LABELS[personalization.persona],
        cta_used: "15-minute perspective conversation",
        messaging_persona: personalization.persona,
        signal_type: personalization.signal_type,
        signal_text: personalization.signal_text,
        signal_source: personalization.source,
        signal_source_date: personalization.source_date,
        personalized_hook: usableHook,
        personalization_confidence:
          personalization.personalization_confidence,
        template_version: templateVersion,
      };

      return NextResponse.json({
        output,
        draftId,
        model: researchModel,
        assembledMessage,
        manualEditPreserved,
      });
    }

    // Preserve the existing generation behavior for connection notes, follow-ups,
    // and email. v2.22 changes the initial persona-based LinkedIn cold message only.
    const limits: Record<DraftChannel, string> = {
      "LinkedIn Connection": "Extremely short. Aim for 25–45 words.",
      "LinkedIn DM": "Aim for 60–120 words.",
      Email: "Aim for 80–150 words. Include a concise subject.",
      "Follow-up":
        "Aim for 30–70 words. Add new value; do not merely bump the previous note.",
    };

    const openai = getOpenAI();
    const response = await openai.responses.parse({
      model: OPENAI_MODEL,
      instructions: OUTBOUND_SYSTEM_PROMPT,
      input: JSON.stringify({
        instruction: `Write a ${body.channel}. ${limits[body.channel]} Use only supplied facts. If there is no strong personalization signal, write a credible role/company-specific message instead of fabricating one.`,
        optional_user_guidance: body.guidance || null,
        targeting_context: icp?.description ?? null,
        sender_context: body.guidance
          ? "Use only explicit user guidance/campaign context for sender claims."
          : "No sender claims were supplied. Do not invent credentials, customers, or product capabilities.",
        account: {
          company_name: account.company_name,
          industry: account.industry,
          description: account.description,
          research_summary: account.research_summary,
          funding_stage: account.funding_stage,
          employee_count: account.employee_count,
        },
        contact: {
          full_name: contact.full_name,
          first_name: contact.first_name,
          title: contact.title,
          persona: contact.persona,
          personalization_hook: contact.personalization_hook,
        },
        signals: (signals ?? []).map((signal) => ({
          title: signal.title,
          summary: signal.summary,
          source_date: signal.source_date,
        })),
        campaign: campaign
          ? {
              name: campaign.name,
              thesis: campaign.thesis,
              messaging_angle: campaign.messaging_angle,
            }
          : null,
        previous_touchpoints: touchpoints ?? [],
      }),
      text: {
        format: zodTextFormat(LegacyMessageOutputSchema, "outbound_message"),
      },
    });

    const legacy = response.output_parsed;
    if (!legacy) {
      return NextResponse.json(
        { error: "The model did not return a structured message." },
        { status: 502 },
      );
    }

    const output: MessageOutput = {
      ...legacy,
      messaging_persona: null,
      signal_type: null,
      signal_text: null,
      signal_source: null,
      signal_source_date: null,
      personalized_hook: null,
      personalization_confidence: null,
      template_version: null,
    };

    const { data: draft, error: draftError } = await table
      .from("message_drafts")
      .insert({
        workspace_id: workspace.id,
        contact_id: contact.id,
        sender_user_id: sender.userId,
        campaign_id: body.campaignId ?? null,
        channel: body.channel,
        subject: output.subject,
        generated_message: output.message,
        personalization_used: output.personalization_used,
        value_prop_used: output.value_prop_used,
        cta_used: output.cta_used,
        model: response.model,
        prompt_version: "v1",
      })
      .select("id")
      .single();

    if (draftError) {
      return NextResponse.json({ error: draftError.message }, { status: 500 });
    }

    let nextStatus = contact.contact_status;
    if (
      body.channel === "LinkedIn Connection" &&
      ["Recommended", "Researching"].includes(contact.contact_status)
    ) {
      nextStatus = "LinkedIn Request Ready";
    }
    if (nextStatus !== contact.contact_status) {
      await table
        .from("contacts")
        .update({ contact_status: nextStatus })
        .eq("id", contact.id)
        .eq("workspace_id", workspace.id);
    }

    return NextResponse.json({
      output,
      draftId: draft.id,
      model: response.model,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Message generation failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
