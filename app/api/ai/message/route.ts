import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { OUTBOUND_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import { getOpenAI, MessageOutputSchema, OPENAI_MODEL } from "@/lib/ai/schemas";
import { requireWorkspace } from "@/lib/workspace";
import type { DraftChannel } from "@/types/domain";

const channels: DraftChannel[] = ["LinkedIn Connection", "LinkedIn DM", "Email", "Follow-up"];

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { contactId?: string; channel?: DraftChannel; campaignId?: string | null; guidance?: string };
    if (!body.contactId || !body.channel || !channels.includes(body.channel)) {
      return NextResponse.json({ error: "Valid contactId and channel are required" }, { status: 400 });
    }

    const { supabase, workspace } = await requireWorkspace();
    const { data: contact } = await supabase.from("contacts").select("*").eq("id", body.contactId).eq("workspace_id", workspace.id).maybeSingle();
    if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

    const [{ data: account }, { data: signals }, { data: touchpoints }, { data: campaign }, { data: icp }] = await Promise.all([
      supabase.from("accounts").select("*").eq("id", contact.account_id).eq("workspace_id", workspace.id).maybeSingle(),
      supabase.from("research_signals").select("*").eq("account_id", contact.account_id).eq("workspace_id", workspace.id).order("strength", { ascending: false }).limit(8),
      supabase.from("touchpoints").select("channel, message, response, outcome, sent_at").eq("contact_id", contact.id).eq("workspace_id", workspace.id).order("created_at", { ascending: false }).limit(6),
      body.campaignId ? supabase.from("campaigns").select("*").eq("id", body.campaignId).eq("workspace_id", workspace.id).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from("icp_profiles").select("description").eq("workspace_id", workspace.id).eq("is_active", true).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    const limits: Record<DraftChannel, string> = {
      "LinkedIn Connection": "Extremely short. Aim for 25–45 words.",
      "LinkedIn DM": "Aim for 60–120 words.",
      Email: "Aim for 80–150 words. Include a concise subject.",
      "Follow-up": "Aim for 30–70 words. Add new value; do not merely bump the previous note.",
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
          ? "Use only the explicit user guidance/campaign context for sender claims. Do not invent credentials or product capabilities."
          : "No sender claims were supplied. Keep the message factual and do not invent credentials, customers, or product capabilities.",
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
        signals: (signals ?? []).map((signal) => ({ title: signal.title, summary: signal.summary, source_date: signal.source_date })),
        campaign: campaign ? { name: campaign.name, thesis: campaign.thesis, messaging_angle: campaign.messaging_angle } : null,
        previous_touchpoints: touchpoints ?? [],
      }),
      text: { format: zodTextFormat(MessageOutputSchema, "outbound_message") },
    });

    const output = response.output_parsed;
    if (!output) return NextResponse.json({ error: "The model did not return a structured message." }, { status: 502 });

    const { data: draft, error: draftError } = await supabase.from("message_drafts").insert({
      workspace_id: workspace.id,
      contact_id: contact.id,
      campaign_id: body.campaignId ?? null,
      channel: body.channel,
      subject: output.subject,
      generated_message: output.message,
      personalization_used: output.personalization_used,
      value_prop_used: output.value_prop_used,
      cta_used: output.cta_used,
      model: response.model,
      prompt_version: "v1",
    }).select("id").single();

    if (draftError) return NextResponse.json({ error: draftError.message }, { status: 500 });
    let nextStatus = contact.contact_status;
    if (body.channel === "LinkedIn Connection" && ["Recommended", "Researching"].includes(contact.contact_status)) {
      nextStatus = "LinkedIn Request Ready";
    } else if (["LinkedIn DM", "Email"].includes(body.channel) && contact.contact_status === "LinkedIn Accepted") {
      nextStatus = "Message Ready";
    }
    if (nextStatus !== contact.contact_status) {
      await supabase.from("contacts").update({ contact_status: nextStatus }).eq("id", contact.id).eq("workspace_id", workspace.id);
    }

    return NextResponse.json({ output, draftId: draft.id, model: response.model });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Message generation failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
