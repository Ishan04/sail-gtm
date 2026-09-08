import { NextResponse } from "next/server";
import { zodTextFormat } from "openai/helpers/zod";
import { RESEARCH_SYSTEM_PROMPT } from "@/lib/ai/prompts";
import {
  getOpenAI,
  OPENAI_MODEL,
  OPENAI_WEB_MODEL,
  ResearchOutputSchema,
} from "@/lib/ai/schemas";
import { requireWorkspace } from "@/lib/workspace";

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
          ? "Build a research card using the supplied evidence, the current saved ICP, and public web research. Verify claims. Prefer recent, primary sources. Only return source URLs you actually found. Treat inferred pain points as hypotheses. Use the ICP to explain relevance, but do not change stored fit scores."
          : "Synthesize a research card using ONLY the supplied data and current saved ICP. Do not invent external facts. If evidence is weak, say so explicitly. Do not change stored fit scores.",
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
          linkedin_url: contact.linkedin_url,
          location: contact.location,
          personalization_hook: contact.personalization_hook,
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

    await Promise.all([
      supabase
        .from("accounts")
        .update({ research_summary: output.why_account })
        .eq("id", account.id)
        .eq("workspace_id", workspace.id),
      supabase
        .from("contacts")
        .update({ personalization_hook: output.personalization_hook })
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

    return NextResponse.json({ output, model: response.model });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Research failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
