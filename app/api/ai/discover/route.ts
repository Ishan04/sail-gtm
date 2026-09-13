import { NextResponse } from "next/server";
import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
import {
  DiscoveryOutputSchema,
  getOpenAI,
  OPENAI_WEB_MODEL,
} from "@/lib/ai/schemas";
import {
  normalizeDiscoveredAccount,
  normalizeFramework,
} from "@/lib/icp-scoring";
import { requireWorkspace } from "@/lib/workspace";
import {
  createDiscoveryDeadline,
  DiscoveryDeadlineError,
} from "@/lib/discovery-deadline";

// Allow the application deadline to return JSON before the platform terminates us.
export const maxDuration = 150;

const PublicUrlSchema = z
  .string()
  .describe("Absolute public URL beginning with https:// or http://");

const CandidateAccountSchema = z.object({
  company_name: z.string(),
  website: PublicUrlSchema.nullable(),
  linkedin_url: PublicUrlSchema.nullable(),
  industry: z.string().nullable(),
  employee_count: z.number().int().nonnegative().nullable(),
  funding_stage: z.string().nullable(),
  why_candidate: z.string(),
  why_now: z.string(),
  evidence_urls: z.array(PublicUrlSchema).max(3),
});

const CandidateDiscoverySchema = z.object({
  candidates: z.array(CandidateAccountSchema).max(18),
});

const SEARCH_INSTRUCTIONS = `
You are the candidate-generation stage of an ICP-driven B2B company discovery system.

The user's saved ICP is the sole definition of relevance. Do not add your own preferred industries, stages, geographies, personas, or sales motions.

Your job in this stage is NOT to score or rank precisely. Search the public web and assemble a strong candidate pool that gives the next stage enough evidence to make a rigorous decision.

Rules:
- Read the full ICP carefully before searching.
- Prefer companies that appear to satisfy multiple important parts of the ICP, not merely one keyword.
- Search using multiple ICP concepts when helpful rather than anchoring on one industry phrase.
- Prefer current primary/company sources plus credible recent sources.
- Do not invent facts or URLs.
- Do not include any company supplied in the existing-account list.
- Return up to 16 plausible candidates. Fewer is fine if evidence is weak.
- Keep why_candidate and why_now concise.
- Include up to 3 of the strongest evidence URLs per candidate.
`;

const RANKING_INSTRUCTIONS = `
You are the precision-ranking and explainability stage of an ICP-driven B2B company discovery system.

The saved ICP is the sole definition of fit.

You will receive:
1. the exact saved ICP, and
2. a candidate pool already gathered from public web search, with evidence.

Do NOT search for additional companies and do NOT introduce new factual claims beyond the supplied candidate evidence.

Your job:
- Derive a concise scoring framework directly from the ICP.
- Use 3-7 criteria, with weights summing to approximately 100.
- Mark every criterion as either must_have or preference.
- A must_have is only something the ICP language makes genuinely necessary; do not invent must-haves.
- Every criterion must trace back to something stated or clearly implied by the ICP.
- Score every candidate conservatively against every criterion.
- For every criterion, return a status: match, partial, miss, or unknown.
- Include criterion-specific evidence URLs only when they were supplied for that candidate.
- Missing evidence must be unknown, not silently treated as a match.
- Penalize candidates that miss a must-have even if they look attractive on other dimensions.
- A company matching only the broad category but not the ICP's operating/sales/technical requirements should rank poorly.
- Return only the strongest up to 8 accounts.
- It is better to return 4 excellent accounts than 8 mediocre ones.
- why_fit must explain the decisive ICP match, not generic company quality.
- why_now may use current timing signals, but timing must not rescue a poor ICP fit unless timing is itself part of the ICP.
- negative_factors should surface meaningful misses, partials, or evidence gaps. Do not manufacture negatives merely to fill the field.
- Preserve only evidence URLs supplied with that candidate.
- Echo the supplied ICP exactly in icp_used.

fit_score and fit_label are internal compatibility fields. Provide reasonable values, but the application will deterministically normalize them after your response. The UI will present explainable factors rather than numeric precision.
`;

function normalizeText(value: string | null | undefined) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function normalizeUrl(value: string | null | undefined) {
  if (!value) return "";

  try {
    const url = new URL(value);
    return `${url.hostname.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return value.trim().toLowerCase().replace(/\/+$/, "");
  }
}

function companyKey(input: { company_name: string; website?: string | null }) {
  return input.website
    ? `website:${normalizeUrl(input.website)}`
    : `name:${normalizeText(input.company_name)}`;
}

function dedupeCandidates<T extends { company_name: string; website?: string | null }>(
  candidates: T[],
) {
  const seen = new Set<string>();
  const deduped: T[] = [];

  for (const candidate of candidates) {
    const key = companyKey(candidate);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(candidate);
  }

  return deduped;
}

export async function POST(request: Request) {
  const deadline = createDiscoveryDeadline(request.signal);
  try {
    const { supabase, workspace } = await deadline.run("context", () => requireWorkspace());

    const [{ data: activeIcp }, { data: existingAccounts }] =
      await deadline.run("data", () => Promise.all([
        supabase
          .from("icp_profiles")
          .select("description")
          .eq("workspace_id", workspace.id)
          .eq("is_active", true)
          .order("updated_at", { ascending: false })
          .limit(1)
          .abortSignal(deadline.signal)
          .maybeSingle(),
        supabase
          .from("accounts")
          .select("company_name, website")
          .eq("workspace_id", workspace.id)
          .limit(500)
          .abortSignal(deadline.signal),
      ]));

    const icp = activeIcp?.description?.trim();

    if (!icp) {
      return NextResponse.json(
        { error: "Save an ICP before running Discover." },
        { status: 400 },
      );
    }

    const existingKeys = new Set(
      (existingAccounts ?? []).flatMap((account) => {
        const keys = [`name:${normalizeText(account.company_name)}`];
        if (account.website) keys.push(`website:${normalizeUrl(account.website)}`);
        return keys;
      }),
    );

    const openai = getOpenAI();

    const candidateResponse = await deadline.run("candidates", () => openai.responses.parse({
      model: OPENAI_WEB_MODEL,
      tools: [{ type: "web_search", search_context_size: "medium" }],
      reasoning: { effort: "low" },
      max_output_tokens: 4_500,
      store: false,
      instructions: SEARCH_INSTRUCTIONS,
      input: JSON.stringify({
        current_icp: icp,
        existing_accounts: (existingAccounts ?? []).map((account) => ({
          company_name: account.company_name,
          website: account.website,
        })),
        task:
          "Build a candidate pool for today's discovery batch. Search broadly enough to capture strong fits, but require evidence that each candidate plausibly matches multiple important parts of the saved ICP.",
      }),
      text: {
        format: zodTextFormat(
          CandidateDiscoverySchema,
          "workspace_icp_candidate_discovery",
        ),
      },
    }, { signal: deadline.signal, maxRetries: 0 }));

    const rawCandidates = candidateResponse.output_parsed?.candidates ?? [];

    const candidates = dedupeCandidates(rawCandidates).filter((candidate) => {
      const nameKey = `name:${normalizeText(candidate.company_name)}`;
      const websiteKey = candidate.website
        ? `website:${normalizeUrl(candidate.website)}`
        : null;

      return !existingKeys.has(nameKey) && (!websiteKey || !existingKeys.has(websiteKey));
    });

    if (!candidates.length) {
      return NextResponse.json(
        { error: "No sufficiently evidenced new candidates were found." },
        { status: 502 },
      );
    }

    const candidateByKey = new Map(
      candidates.map((candidate) => [companyKey(candidate), candidate]),
    );
    const candidateByName = new Map(
      candidates.map((candidate) => [normalizeText(candidate.company_name), candidate]),
    );

    const rankingResponse = await deadline.run("ranking", () => openai.responses.parse({
      model: OPENAI_WEB_MODEL,
      reasoning: { effort: "medium" },
      max_output_tokens: 7_500,
      store: false,
      instructions: RANKING_INSTRUCTIONS,
      input: JSON.stringify({
        current_icp: icp,
        candidates,
        task:
          "Precision-rank the candidate pool against the complete ICP. Return only genuinely strong fits and make every positive, negative, and unknown factor explainable.",
      }),
      text: {
        format: zodTextFormat(
          DiscoveryOutputSchema,
          "workspace_icp_precision_explainable_ranking",
        ),
      },
    }, { signal: deadline.signal, maxRetries: 0 }));

    if (!rankingResponse.output_parsed) {
      return NextResponse.json(
        { error: "No structured recommendations were returned." },
        { status: 502 },
      );
    }

    const framework = normalizeFramework(
      rankingResponse.output_parsed.scoring_framework,
    );

    const normalizedAccounts = rankingResponse.output_parsed.accounts
      .flatMap((account) => {
        const candidate =
          candidateByKey.get(companyKey(account)) ??
          candidateByName.get(normalizeText(account.company_name));

        if (!candidate) return [];

        const allowedEvidence = new Set(candidate.evidence_urls.map(normalizeUrl));

        const criterionScores = account.criterion_scores.map((criterion) => ({
          ...criterion,
          evidence_urls: criterion.evidence_urls.filter((url) =>
            allowedEvidence.has(normalizeUrl(url)),
          ),
        }));

        const evidenceUrls = account.evidence_urls.filter((url) =>
          allowedEvidence.has(normalizeUrl(url)),
        );

        return [
          normalizeDiscoveredAccount(
            {
              ...account,
              company_name: candidate.company_name,
              website: candidate.website,
              linkedin_url: candidate.linkedin_url,
              industry: candidate.industry,
              employee_count: candidate.employee_count,
              funding_stage: candidate.funding_stage,
              criterion_scores: criterionScores,
              evidence_urls: evidenceUrls.length
                ? evidenceUrls
                : candidate.evidence_urls,
            },
            framework,
          ),
        ];
      })
      .slice(0, 8);

    return NextResponse.json({
      output: {
        ...rankingResponse.output_parsed,
        icp_used: icp,
        scoring_framework: framework,
        accounts: normalizedAccounts,
      },
      model: rankingResponse.model,
      discovery_mode: "two_stage_precision_explainable",
      candidates_considered: candidates.length,
    });
  } catch (error) {
    const failure = deadline.signal.aborted ? deadline.signal.reason : error;
    if (failure instanceof DiscoveryDeadlineError) {
      const labels = {
        context: "Loading your workspace",
        data: "Loading discovery data",
        candidates: "Company web research",
        ranking: "Company ranking",
      };
      return NextResponse.json({
        error: `${labels[failure.stage]} exceeded the discovery time budget. Your saved ICP is unchanged. Please try again.`,
        stage: failure.stage,
      }, { status: 504 });
    }
    if (deadline.signal.aborted) {
      return NextResponse.json({ error: "Discovery request cancelled." }, { status: 499 });
    }
    const message = error instanceof Error ? error.message : "Discovery failed";
    const status = message.includes("OPENAI_API_KEY") ? 503 : 500;

    return NextResponse.json({ error: message }, { status });
  } finally {
    deadline.dispose();
  }
}
