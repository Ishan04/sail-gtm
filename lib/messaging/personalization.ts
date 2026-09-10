import "server-only";

import { zodTextFormat } from "openai/helpers/zod";
import {
  getOpenAI,
  OPENAI_WEB_MODEL,
  PersonalizationOutputSchema,
} from "@/lib/ai/schemas";
import type {
  MessagingPersona,
  PersonalizationOutput,
} from "@/types/domain";

const BANNED_HOOK_PATTERNS = [
  /i came across your profile/i,
  /i noticed your impressive/i,
  /exciting journey/i,
  /impressive growth/i,
  /what'?s been validated/i,
  /what'?s at risk/i,
  /what should happen next/i,
];

const PERSONALIZATION_SYSTEM_PROMPT = `
Your task is NOT to write a cold message.

You are doing only three things for one outbound prospect:
1. classify the prospect into one messaging persona,
2. identify the SINGLE strongest recent company-specific signal relevant to that persona,
3. write ONE short conversational opening sentence based on that signal.

Messaging personas:
- presales: Solutions Engineering, Sales Engineering, Solutions Architecture/Consulting, technical pre-sales, or pre-sales FDE individual contributors and non-senior team members. Outcomes: higher technical win rates and helping every SE operate more like the best SE on the team.
- deployment: Deployment, Forward Deployed Engineering, Implementation, Professional Services, Customer Engineering, Technical Success, or other post-sales technical delivery functions. Outcomes: right solution live faster, faster customer value realization/expansion, and expertise available across the team.
- business_leadership: CEO, Founder, CRO, CCO, CSO, VP GTM, revenue leadership, or senior pre-sales leadership such as VP/Head/Director of Solutions Engineering, Sales Engineering, or technical pre-sales. Outcomes: more closed-won accounts and faster customer go-live without simply hiring at the same rate.

Signal priority, roughly:
1. hiring in the prospect's function
2. rapid team growth
3. building/expanding an SE/FDE/deployment organization
4. moving upmarket / enterprise expansion
5. new enterprise or technically complex product
6. recent funding connected to growth
7. major customer expansion
8. new GTM or technical leadership
9. increased implementation/integration complexity
10. another concrete role-relevant company signal

Hook requirements:
- source_date must be YYYY-MM-DD when the publication date is known, otherwise null
- one concrete fact
- relevant to the recipient's function
- makes the timing of outreach understandable
- conversational, not marketing copy
- approximately 10-25 words
- one signal only

Never use generic compliments or fake personalization.
Never invent or exaggerate a signal.
Do not use phrases like "I came across your profile", "I noticed your impressive", "exciting journey", or "impressive growth".
Do not frame the hook as a list of questions such as "what's been validated?", "what's at risk?", or "what should happen next?".

If there is no sufficiently strong recent signal, set personalized_hook to exactly NO_PERSONALIZATION, confidence LOW, and leave signal/source fields null where appropriate.

If forced_persona is supplied, use it exactly. It represents a human override and must never be silently changed.
`;

function wordCount(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).length;
}


function normalizeSourceDate(value: string | null) {
  const clean = value?.trim() || "";
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : null;
}

function isUsableSource(value: string | null) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizePersonalization(
  raw: PersonalizationOutput,
): PersonalizationOutput {
  const hook = raw.personalized_hook?.trim() || "";
  const invalidHook =
    !hook ||
    hook === "NO_PERSONALIZATION" ||
    wordCount(hook) < 10 ||
    wordCount(hook) > 25 ||
    BANNED_HOOK_PATTERNS.some((pattern) => pattern.test(hook));

  const lacksEvidence =
    !raw.signal_text?.trim() || !isUsableSource(raw.source);

  if (
    raw.personalization_confidence === "LOW" ||
    invalidHook ||
    lacksEvidence
  ) {
    return {
      ...raw,
      personalized_hook: null,
      personalization_confidence: "LOW",
    };
  }

  return {
    ...raw,
    signal_type: raw.signal_type?.trim() || null,
    signal_text: raw.signal_text?.trim() || null,
    personalized_hook: hook,
    source: raw.source?.trim() || null,
    source_date: normalizeSourceDate(raw.source_date),
  };
}

export async function researchMessagingPersonalization(input: {
  currentIcp: string | null;
  forcedPersona: MessagingPersona | null;
  account: Record<string, unknown>;
  contact: Record<string, unknown>;
  savedSignals: Array<Record<string, unknown>>;
  priorSignal?: string | null;
}) {
  const openai = getOpenAI();

  const response = await openai.responses.parse({
    model: OPENAI_WEB_MODEL,
    tools: [{ type: "web_search", search_context_size: "medium" }],
    reasoning: { effort: "low" },
    max_output_tokens: 1_500,
    store: false,
    instructions: PERSONALIZATION_SYSTEM_PROMPT,
    input: JSON.stringify({
      task:
        "Classify this prospect, research one strong recent company signal relevant to that persona, and write only the short opening hook. Do not write the cold message.",
      forced_persona: input.forcedPersona,
      current_icp: input.currentIcp,
      account: input.account,
      contact: input.contact,
      saved_signals: input.savedSignals,
      prior_signal_to_avoid_if_possible: input.priorSignal ?? null,
    }),
    text: {
      format: zodTextFormat(
        PersonalizationOutputSchema,
        "persona_signal_personalization",
      ),
    },
  });

  if (!response.output_parsed) {
    throw new Error("No structured personalization was returned.");
  }

  return {
    output: normalizePersonalization(response.output_parsed),
    model: response.model,
  };
}
