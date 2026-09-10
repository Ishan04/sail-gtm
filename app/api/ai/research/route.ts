import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { RESEARCH_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import {
  getOpenAI,
  OPENAI_MODEL,
  OPENAI_WEB_MODEL,
  ResearchOutputSchema,
} from "@/lib/ai/schemas";
import { normalizePersonalization } from "@/lib/messaging/personalization";
import { requireWorkspace } from "@/lib/workspace";
import type { MessagingPersona } from "@/types/domain";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { contactId?: string; useWeb?: boolean };
    if (!body.contactId) {
      return NextResponse.json({ error: "contactId is required" }, { status: 400 });
    }

    const { supabase, workspace } = await requireWorkspace();
    const { data: contact } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", body.contactId)
      .eq("workspace_id", workspace.id)
      .maybeSingle();
    if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 });

    const [{ data: account }, { data: signals }, { data: icp }] = await Promise.all([
      supabase
        .from("accounts")
        .select("*")
        .eq("id", contact.account_id)
        .eq("workspace_id", workspace.id)
        .maybeSingle(),
      supabase
        .from("research_signals")
        .select("*")
        .eq("account_id", contact.account_id)
        .eq("workspace_id", workspace.id)
        .order("strength", { ascending: false }),
      supabase
        .from("icp_profiles")
        .select("description")
        .eq("workspace_id", workspace.id)
        .eq("is_active", true)
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (!account) return NextResponse.json({ error: "Account not found" }, { status: 404 });

    const useWeb = body.useWeb !== false;
    const openai = getOpenAI();
    const response = await openai.responses.parse({
      model: useWeb ? OPENAI_WEB_MODEL : OPENAI_MODEL,
      ...(useWeb ? { tools: [{ type: "web_search" as const }] } : {}),
      instructions: RESEARCH_SYSTEM_PROMPT,
      input: JSON.stringify({
        instruction: useWeb
          ? "Build a research card using supplied evidence, the saved ICP, and public web research. Also classify the messaging persona and select exactly one strongest recent role-relevant signal for a short hook. Do not write the full cold message. Verify claims, prefer primary/recent sources, and do not change stored fit scores."
          : "Synthesize a research card using ONLY supplied data and the saved ICP. Classify the messaging persona, but do not manufacture a personalization signal without source evidence. Do not write the full cold message or change stored fit scores.",
        forced_messaging_persona:
          contact.messaging_persona_source === "manual"
            ? contact.messaging_persona
            : null,
        current_icp: icp?.description ?? null,
        account: {
          company_name: account.company_name,
          website: account.website,
          linkedin_url: account.linkedin_url,
          industry: account.industry,
          employee_count: account.employee_count,
          funding_stage: account.funding_stage,
          description: account.description,
          account_fit_score_snapshot: account.account_fit_score,
          existing_research_summary: account.research_summary,
        },
        contact: {
          full_name: contact.full_name,
          title: contact.title,
          persona: contact.persona,
          messaging_persona: contact.messaging_persona,
          messaging_persona_source: contact.messaging_persona_source,
          linkedin_url: contact.linkedin_url,
          location: contact.location,
          personalization_hook: contact.personalization_hook,
          existing_personalization_signal: contact.personalization_signal_text,
        },
        saved_evidence: (signals ?? []).map((signal) => ({
          title: signal.title,
          summary: signal.summary,
          type: signal.signal_type,
          strength: signal.strength,
          source_url: signal.source_url,
          source_date: signal.source_date,
          scope: signal.contact_id === contact.id ? "contact" : "account",
        })),
      }),
      text: { format: zodTextFormat(ResearchOutputSchema, "gtm_research_card") },
    });

    const output = response.output_parsed;
    if (!output) {
      return NextResponse.json({ error: "The model did not return structured research." }, { status: 502 });
    }

    const forcedPersona =
      contact.messaging_persona_source === "manual"
        ? (contact.messaging_persona as MessagingPersona | null)
        : null;

    const personalization = normalizePersonalization({
      persona: forcedPersona ?? output.messaging_persona,
      signal_type: output.personalization_signal_type,
      signal_text: output.personalization_signal_text,
      personalized_hook: output.personalized_hook,
      personalization_confidence: output.personalization_confidence,
      source: output.personalization_signal_source,
      source_date: output.personalization_signal_source_date,
    });

    const normalizedOutput = {
      ...output,
      messaging_persona: personalization.persona,
      personalization_signal_type: personalization.signal_type,
      personalization_signal_text: personalization.signal_text,
      personalization_signal_source: personalization.source,
      personalization_signal_source_date: personalization.source_date,
      personalized_hook: personalization.personalized_hook,
      personalization_confidence: personalization.personalization_confidence,
    };

    const contactUpdate = {
      personalization_hook:
        personalization.personalized_hook || output.personalization_hook,
      ...(forcedPersona
        ? {}
        : {
            messaging_persona: personalization.persona,
            messaging_persona_source: "ai" as const,
          }),
      personalization_signal_type: personalization.signal_type,
      personalization_signal_text: personalization.signal_text,
      personalization_signal_source: personalization.source,
      personalization_signal_source_date: personalization.source_date,
      personalized_hook: personalization.personalized_hook,
      personalization_confidence: personalization.personalization_confidence,
      personalization_updated_at: new Date().toISOString(),
    };

    await Promise.all([
      supabase
        .from("accounts")
        .update({ research_summary: output.why_account })
        .eq("id", account.id)
        .eq("workspace_id", workspace.id),
      supabase
        .from("contacts")
        .update(contactUpdate)
        .eq("id", contact.id)
        .eq("workspace_id", workspace.id),
    ]);

    if (useWeb && output.source_backed_signals.length) {
      const urls = output.source_backed_signals.map((signal) => signal.source_url);
      const { data: existingRows } = await supabase
        .from("research_signals")
        .select("source_url")
        .eq("workspace_id", workspace.id)
        .eq("account_id", account.id)
        .in("source_url", urls);
      const existing = new Set((existingRows ?? []).map((row) => row.source_url).filter(Boolean));
      const newSignals = output.source_backed_signals.filter((signal) => !existing.has(signal.source_url));

      if (newSignals.length) {
        await supabase.from("research_signals").insert(
          newSignals.map((signal) => ({
            workspace_id: workspace.id,
            account_id: account.id,
            contact_id: contact.id,
            signal_type: "web_research",
            title: signal.title,
            summary: signal.summary,
            source_url: signal.source_url,
            source_date: signal.source_date,
            strength: signal.strength,
            metadata: { generated_by: "ai_web_research" },
          })),
        );
      }
    }

    if (
      useWeb &&
      personalization.signal_text &&
      personalization.source
    ) {
      const { data: existingPersonaSignal } = await supabase
        .from("research_signals")
        .select("id")
        .eq("workspace_id", workspace.id)
        .eq("contact_id", contact.id)
        .eq("signal_type", "persona_personalization_signal")
        .eq("source_url", personalization.source)
        .limit(1)
        .maybeSingle();

      if (!existingPersonaSignal) {
        await supabase.from("research_signals").insert({
          workspace_id: workspace.id,
          account_id: account.id,
          contact_id: contact.id,
          signal_type: "persona_personalization_signal",
          title: `Why now · ${personalization.signal_type || "role-relevant signal"}`,
          summary: personalization.signal_text,
          source_url: personalization.source,
          source_date: personalization.source_date,
          strength:
            personalization.personalization_confidence === "HIGH"
              ? 90
              : personalization.personalization_confidence === "MEDIUM"
                ? 75
                : 40,
          metadata: {
            generated_by: "ai_web_research",
            factor_type: "personalization_signal",
            messaging_persona: personalization.persona,
            personalized_hook: personalization.personalized_hook,
            confidence: personalization.personalization_confidence,
          },
        });
      }
    }

    return NextResponse.json({ output: normalizedOutput, model: response.model });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Research failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
