import OpenAI from "openai";
import { z } from "zod";

export function getOpenAI() {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured");
  return new OpenAI({ apiKey });
}

export const OPENAI_MODEL = process.env.OPENAI_MODEL ?? "gpt-4o-mini";
export const OPENAI_WEB_MODEL = process.env.OPENAI_WEB_MODEL ?? "gpt-5.6-luna";

const PublicUrlSchema = z
  .string()
  .describe("Absolute public URL beginning with https:// or http://");
const LinkedInProfileUrlSchema = z
  .string()
  .describe(
    "Direct public LinkedIn profile URL for the exact person, beginning with https://www.linkedin.com/in/",
  );

export const MessagingPersonaSchema = z.enum([
  "presales",
  "deployment",
  "business_leadership",
]);

export const PersonalizationConfidenceSchema = z.enum([
  "HIGH",
  "MEDIUM",
  "LOW",
]);

export const PersonalizationOutputSchema = z.object({
  persona: MessagingPersonaSchema,
  signal_type: z.string().nullable(),
  signal_text: z.string().nullable(),
  personalized_hook: z.string().nullable(),
  personalization_confidence: PersonalizationConfidenceSchema,
  source: PublicUrlSchema.nullable(),
  source_date: z
    .string()
    .nullable()
    .describe("Source publication date as YYYY-MM-DD when known; otherwise null"),
});

export const SourceBackedSignalSchema = z.object({
  title: z.string(),
  summary: z.string(),
  source_url: PublicUrlSchema,
  source_date: z.string().nullable(),
  strength: z.number().int().min(0).max(100),
});

export const ResearchOutputSchema = z.object({
  why_account: z.string(),
  why_person: z.string(),
  why_now: z.string(),
  verified_facts: z.array(z.string()),
  signals: z.array(z.string()),
  source_backed_signals: z.array(SourceBackedSignalSchema),
  pain_hypotheses: z.array(z.string()),
  recommended_positioning: z.object({
    primary: z.string(),
    secondary: z.string(),
    alternative: z.string(),
  }),
  personalization_hook: z.string(),
  messaging_persona: MessagingPersonaSchema,
  personalization_signal_type: z.string().nullable(),
  personalization_signal_text: z.string().nullable(),
  personalization_signal_source: PublicUrlSchema.nullable(),
  personalization_signal_source_date: z
    .string()
    .nullable()
    .describe("Source publication date as YYYY-MM-DD when known; otherwise null"),
  personalized_hook: z.string().nullable(),
  personalization_confidence: PersonalizationConfidenceSchema,
});

export const MessageOutputSchema = z.object({
  subject: z.string().nullable(),
  message: z.string(),
  personalization_used: z.string(),
  value_prop_used: z.string(),
  cta_used: z.string(),
  messaging_persona: MessagingPersonaSchema.nullable(),
  signal_type: z.string().nullable(),
  signal_text: z.string().nullable(),
  signal_source: PublicUrlSchema.nullable(),
  signal_source_date: z
    .string()
    .nullable()
    .describe("Source publication date as YYYY-MM-DD when known; otherwise null"),
  personalized_hook: z.string().nullable(),
  personalization_confidence: PersonalizationConfidenceSchema.nullable(),
  template_version: z.string().nullable(),
});

export const CriterionImportanceSchema = z.enum(["must_have", "preference"]);
export const CriterionMatchStatusSchema = z.enum([
  "match",
  "partial",
  "miss",
  "unknown",
]);

export const AccountFitLabelSchema = z.enum([
  "Strong Fit",
  "Good Fit",
  "Borderline Fit",
]);

export const PersonFitLabelSchema = z.enum([
  "Strong Role Match",
  "Good Role Match",
  "Possible Role Match",
]);

export const IcpCriterionSchema = z.object({
  name: z.string(),
  weight: z.number().min(0).max(100),
  description: z.string(),
  importance: CriterionImportanceSchema,
});

export const IcpCriterionScoreSchema = z.object({
  criterion: z.string(),
  weight: z.number().min(0).max(100),
  score: z.number().int().min(0).max(100),
  status: CriterionMatchStatusSchema,
  importance: CriterionImportanceSchema,
  rationale: z.string(),
  evidence_urls: z.array(PublicUrlSchema).max(3),
});

export const DiscoveryPersonSchema = z.object({
  full_name: z.string(),
  title: z.string(),
  linkedin_url: LinkedInProfileUrlSchema,
  persona: z.string(),
  messaging_persona: MessagingPersonaSchema,
  signal_type: z.string().nullable(),
  signal_text: z.string().nullable(),
  signal_source: PublicUrlSchema.nullable(),
  signal_source_date: z.string().nullable(),
  personalized_hook: z.string().nullable(),
  personalization_confidence: PersonalizationConfidenceSchema,
  fit_score: z.number().int().min(0).max(100),
  fit_label: PersonFitLabelSchema,
  why_person: z.string(),
  matched_icp_criteria: z.array(z.string()),
  negative_factors: z.array(z.string()).max(5),
  confidence: z.enum(["high", "medium"]),
});

export const DiscoveryAccountSchema = z.object({
  company_name: z.string(),
  website: PublicUrlSchema.nullable(),
  linkedin_url: PublicUrlSchema.nullable(),
  industry: z.string().nullable(),
  employee_count: z.number().int().nonnegative().nullable(),
  funding_stage: z.string().nullable(),
  fit_score: z.number().int().min(0).max(100),
  fit_label: AccountFitLabelSchema,
  why_fit: z.string(),
  why_now: z.string(),
  criterion_scores: z.array(IcpCriterionScoreSchema),
  negative_factors: z.array(z.string()).max(6),
  evidence_urls: z.array(PublicUrlSchema),
});

export const DiscoveryOutputSchema = z.object({
  icp_used: z.string(),
  summary: z.string(),
  scoring_framework: z.array(IcpCriterionSchema).max(10),
  accounts: z.array(DiscoveryAccountSchema).max(12),
});

export const AccountPeopleOutputSchema = z.object({
  icp_used: z.string(),
  summary: z.string(),
  people: z.array(DiscoveryPersonSchema).max(6),
});

export type PersonalizationOutputParsed = z.infer<typeof PersonalizationOutputSchema>;
export type ResearchOutputParsed = z.infer<typeof ResearchOutputSchema>;
export type MessageOutputParsed = z.infer<typeof MessageOutputSchema>;
export type DiscoveryOutputParsed = z.infer<typeof DiscoveryOutputSchema>;
export type AccountPeopleOutputParsed = z.infer<typeof AccountPeopleOutputSchema>;
