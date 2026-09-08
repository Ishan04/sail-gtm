import { NextResponse } from "next/server";
import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
import {
  AccountPeopleOutputSchema,
  getOpenAI,
  OPENAI_WEB_MODEL,
} from "@/lib/ai/schemas";
import { normalizeDiscoveredPerson } from "@/lib/icp-scoring";
import { requireWorkspace } from "@/lib/workspace";

const LinkedInProfileUrlSchema = z
  .string()
  .describe(
    "Direct public LinkedIn profile URL for the exact person, beginning with https://www.linkedin.com/in/",
  );

const PublicUrlSchema = z
  .string()
  .describe("Absolute public URL beginning with https:// or http://");

const CandidatePersonSchema = z.object({
  full_name: z.string(),
  title: z.string(),
  linkedin_url: LinkedInProfileUrlSchema,
  why_candidate: z.string(),
  evidence_urls: z.array(PublicUrlSchema).max(3),
});

const CandidatePeopleSchema = z.object({
  candidates: z.array(CandidatePersonSchema).max(12),
});

const SEARCH_INSTRUCTIONS = `
You are the candidate-search stage for finding real outbound contacts at one company.

The user's current saved ICP is the sole definition of which people matter.

Use public web search.
- Infer relevant functions, titles, seniority, and stakeholder types from the supplied ICP. Do not default to a permanent title list or department.
- Search broadly enough to find plausible decision-makers and influential stakeholders, but only return people with a verified direct LinkedIn profile URL for that exact person.
- Never construct or guess LinkedIn URLs. Direct profile URLs must be linkedin.com/in/... .
- Do not return anyone in the existing-contact list.
- Return up to 10 plausible people for a later precision-ranking stage. Fewer is fine when evidence is weak.
- Keep why_candidate concise and evidence-based.
`;

const RANKING_INSTRUCTIONS = `
You are the precision-ranking and explainability stage for contact selection.

The saved ICP is the sole definition of which people are relevant.
You will receive a single company plus a candidate pool gathered from public web search.
Do not search for new people and do not invent facts beyond the supplied candidate evidence.

For each candidate:
- Score role relevance conservatively for internal ranking only.
- Explain why the person's actual role matters under the ICP and for this specific account.
- matched_icp_criteria must list the actual ICP criteria that support selecting this person.
- negative_factors must list meaningful reasons the person may be a weaker choice, such as uncertain seniority, adjacent ownership, or incomplete evidence. Do not manufacture negatives.
- confidence is high only when identity, current role, and ICP relevance are all well supported.
- Return only the strongest up to 5 people.
- It is better to return 2 excellent people than 5 weak ones.
- Echo the supplied ICP exactly in icp_used.

fit_score and fit_label are internal compatibility fields. Provide reasonable values, but the application will normalize fit_label and the UI will present explainable factors rather than numeric precision.
`;

function normalizeLinkedIn(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .split("?")[0]
    .split("#")[0]
    .replace(/\/+$/, "");
}

function isDirectLinkedInProfile(value: string | null | undefined) {
  const normalized = normalizeLinkedIn(value);
  return /^https:\/\/(www\.)?linkedin\.com\/in\/[a-z0-9%._~-]+/i.test(
    normalized,
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { accountId?: string };

    if (!body.accountId) {
      return NextResponse.json(
        { error: "accountId is required" },
        { status: 400 },
      );
    }

    const { supabase, workspace } = await requireWorkspace();

    const [{ data: account }, { data: contacts }, { data: icp }] =
      await Promise.all([
        supabase
          .from("accounts")
          .select("*")
          .eq("id", body.accountId)
          .eq("workspace_id", workspace.id)
          .maybeSingle(),
        supabase
          .from("contacts")
          .select("full_name, title, linkedin_url")
          .eq("account_id", body.accountId)
          .eq("workspace_id", workspace.id),
        supabase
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

    const currentIcp = icp?.description?.trim();

    if (!currentIcp) {
      return NextResponse.json(
        { error: "Save an ICP before finding people." },
        { status: 400 },
      );
    }

    const existingLinkedIn = new Set(
      (contacts ?? [])
        .map((contact) => normalizeLinkedIn(contact.linkedin_url))
        .filter(Boolean),
    );

    const openai = getOpenAI();

    const candidateResponse = await openai.responses.parse({
      model: OPENAI_WEB_MODEL,
      tools: [{ type: "web_search", search_context_size: "medium" }],
      reasoning: { effort: "low" },
      max_output_tokens: 4_000,
      store: false,
      instructions: SEARCH_INSTRUCTIONS,
      input: JSON.stringify({
        task:
          "Find a verified candidate pool of real people at this company using the current saved ICP to decide which roles matter.",
        current_icp: currentIcp,
        account: {
          company_name: account.company_name,
          website: account.website,
          company_linkedin: account.linkedin_url,
          industry: account.industry,
          funding_stage: account.funding_stage,
          description: account.description,
          research_summary: account.research_summary,
        },
        existing_contacts: contacts ?? [],
      }),
      text: {
        format: zodTextFormat(
          CandidatePeopleSchema,
          "workspace_icp_contact_candidate_search",
        ),
      },
    });

    const seen = new Set<string>();
    const candidates = (candidateResponse.output_parsed?.candidates ?? []).filter(
      (candidate) => {
        const linkedIn = normalizeLinkedIn(candidate.linkedin_url);
        if (!isDirectLinkedInProfile(linkedIn)) return false;
        if (existingLinkedIn.has(linkedIn) || seen.has(linkedIn)) return false;
        seen.add(linkedIn);
        return true;
      },
    );

    if (!candidates.length) {
      return NextResponse.json({
        output: {
          icp_used: currentIcp,
          summary:
            "No direct LinkedIn profiles were confidently verified for this account against the current ICP.",
          people: [],
        },
        model: candidateResponse.model,
        discovery_mode: "two_stage_contact_precision",
        candidates_considered: 0,
      });
    }

    const candidateByLinkedIn = new Map(
      candidates.map((candidate) => [
        normalizeLinkedIn(candidate.linkedin_url),
        candidate,
      ]),
    );

    const rankingResponse = await openai.responses.parse({
      model: OPENAI_WEB_MODEL,
      reasoning: { effort: "medium" },
      max_output_tokens: 4_500,
      store: false,
      instructions: RANKING_INSTRUCTIONS,
      input: JSON.stringify({
        task:
          "Precision-rank these verified candidates against the full saved ICP. Return only the strongest people and make the reasons for and against each person explicit.",
        current_icp: currentIcp,
        account: {
          company_name: account.company_name,
          website: account.website,
          industry: account.industry,
          funding_stage: account.funding_stage,
          description: account.description,
          research_summary: account.research_summary,
          saved_account_fit_score: account.account_fit_score,
        },
        candidates,
      }),
      text: {
        format: zodTextFormat(
          AccountPeopleOutputSchema,
          "workspace_icp_contact_precision_ranking",
        ),
      },
    });

    if (!rankingResponse.output_parsed) {
      return NextResponse.json(
        { error: "No structured contacts were returned." },
        { status: 502 },
      );
    }

    const people = rankingResponse.output_parsed.people
      .flatMap((person) => {
        const linkedIn = normalizeLinkedIn(person.linkedin_url);
        const candidate = candidateByLinkedIn.get(linkedIn);
        if (!candidate) return [];

        return [
          normalizeDiscoveredPerson({
            ...person,
            full_name: candidate.full_name,
            title: candidate.title,
            linkedin_url: candidate.linkedin_url,
          }),
        ];
      })
      .filter((person) => person.fit_label !== "Possible Role Match")
      .slice(0, 5);

    return NextResponse.json({
      output: {
        ...rankingResponse.output_parsed,
        icp_used: currentIcp,
        people,
      },
      model: rankingResponse.model,
      discovery_mode: "two_stage_contact_precision",
      candidates_considered: candidates.length,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Contact discovery failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;

    return NextResponse.json({ error: message }, { status });
  }
}
