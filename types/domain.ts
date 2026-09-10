export type MessagingPersona = "presales" | "deployment" | "business_leadership";
export type MessagingPersonaSource = "ai" | "manual";
export type PersonalizationConfidence = "HIGH" | "MEDIUM" | "LOW";

export type PersonalizationOutput = {
  persona: MessagingPersona;
  signal_type: string | null;
  signal_text: string | null;
  personalized_hook: string | null;
  personalization_confidence: PersonalizationConfidence;
  source: string | null;
  source_date: string | null;
};

export type AccountStatus =
  | "Researching"
  | "Target"
  | "Active"
  | "Engaged"
  | "Opportunity"
  | "Customer"
  | "Disqualified";

export type ContactStatus =
  | "Recommended"
  | "Researching"
  | "LinkedIn Request Ready"
  | "LinkedIn Request Sent"
  | "LinkedIn Accepted"
  | "Message Ready"
  | "Message Sent"
  | "Replied"
  | "Call Scheduled"
  | "Call Completed"
  | "Follow-up"
  | "Opportunity"
  | "Closed"
  | "Not Interested"
  | "Do Not Contact";

export type OutreachChannel =
  | "LinkedIn Connection"
  | "LinkedIn DM"
  | "Email"
  | "Referral"
  | "Other";

export type Account = {
  id: string;
  workspace_id: string;
  company_name: string;
  website: string | null;
  linkedin_url: string | null;
  industry: string | null;
  employee_count: number | null;
  funding_stage: string | null;
  headquarters: string | null;
  description: string | null;
  account_fit_score: number | null;
  account_tier: "Tier 1" | "Tier 2" | "Tier 3" | null;
  account_status: AccountStatus;
  research_summary: string | null;
};

export type Contact = {
  id: string;
  workspace_id: string;
  account_id: string;
  full_name: string;
  title: string | null;
  linkedin_url: string | null;
  email: string | null;
  timezone: string | null;
  persona: string | null;
  messaging_persona: MessagingPersona | null;
  messaging_persona_source: MessagingPersonaSource | null;
  messaging_persona_overridden_by: string | null;
  messaging_persona_overridden_at: string | null;
  personalization_signal_type: string | null;
  personalization_signal_text: string | null;
  personalization_signal_source: string | null;
  personalization_signal_source_date: string | null;
  personalized_hook: string | null;
  personalization_confidence: PersonalizationConfidence | null;
  personalization_updated_at: string | null;
  persona_fit_score: number | null;
  signal_score: number | null;
  relationship_score: number | null;
  overall_score: number | null;
  personalization_hook: string | null;
  contact_status: ContactStatus;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
};

export type CampaignStatus = "draft" | "active" | "paused" | "completed";

export type DraftChannel =
  | "LinkedIn Connection"
  | "LinkedIn DM"
  | "Email"
  | "Follow-up";

export type ResearchOutput = {
  why_account: string;
  why_person: string;
  why_now: string;
  verified_facts: string[];
  signals: string[];
  source_backed_signals: Array<{
    title: string;
    summary: string;
    source_url: string;
    source_date: string | null;
    strength: number;
  }>;
  pain_hypotheses: string[];
  recommended_positioning: {
    primary: string;
    secondary: string;
    alternative: string;
  };
  personalization_hook: string;
  messaging_persona: MessagingPersona;
  personalization_signal_type: string | null;
  personalization_signal_text: string | null;
  personalization_signal_source: string | null;
  personalization_signal_source_date: string | null;
  personalized_hook: string | null;
  personalization_confidence: PersonalizationConfidence;
};

export type MessageOutput = {
  subject: string | null;
  message: string;
  personalization_used: string;
  value_prop_used: string;
  cta_used: string;
  messaging_persona: MessagingPersona | null;
  signal_type: string | null;
  signal_text: string | null;
  signal_source: string | null;
  signal_source_date: string | null;
  personalized_hook: string | null;
  personalization_confidence: PersonalizationConfidence | null;
  template_version: string | null;
};

export type CriterionImportance = "must_have" | "preference";
export type CriterionMatchStatus = "match" | "partial" | "miss" | "unknown";
export type AccountFitLabel = "Strong Fit" | "Good Fit" | "Borderline Fit";
export type PersonFitLabel =
  | "Strong Role Match"
  | "Good Role Match"
  | "Possible Role Match";

export type IcpCriterion = {
  name: string;
  weight: number;
  description: string;
  importance: CriterionImportance;
};

export type IcpCriterionScore = {
  criterion: string;
  weight: number;
  score: number;
  status: CriterionMatchStatus;
  importance: CriterionImportance;
  rationale: string;
  evidence_urls: string[];
};

export type DiscoveryPerson = {
  full_name: string;
  title: string;
  linkedin_url: string;
  persona: string;
  messaging_persona: MessagingPersona;
  signal_type: string | null;
  signal_text: string | null;
  signal_source: string | null;
  signal_source_date: string | null;
  personalized_hook: string | null;
  personalization_confidence: PersonalizationConfidence;
  fit_score: number;
  fit_label: PersonFitLabel;
  why_person: string;
  matched_icp_criteria: string[];
  negative_factors: string[];
  confidence: "high" | "medium";
};

export type DiscoveryAccount = {
  company_name: string;
  website: string | null;
  linkedin_url: string | null;
  industry: string | null;
  employee_count: number | null;
  funding_stage: string | null;
  fit_score: number;
  fit_label: AccountFitLabel;
  why_fit: string;
  why_now: string;
  criterion_scores: IcpCriterionScore[];
  negative_factors: string[];
  evidence_urls: string[];
};

export type DiscoveryOutput = {
  icp_used: string;
  summary: string;
  scoring_framework: IcpCriterion[];
  accounts: DiscoveryAccount[];
};

export const ACCOUNT_STATUSES: AccountStatus[] = [
  "Researching",
  "Target",
  "Active",
  "Engaged",
  "Opportunity",
  "Customer",
  "Disqualified",
];

export const CONTACT_STATUSES: ContactStatus[] = [
  "Recommended",
  "Researching",
  "LinkedIn Request Ready",
  "LinkedIn Request Sent",
  "LinkedIn Accepted",
  "Message Ready",
  "Message Sent",
  "Replied",
  "Call Scheduled",
  "Call Completed",
  "Follow-up",
  "Opportunity",
  "Closed",
  "Not Interested",
  "Do Not Contact",
];

export const ACCOUNT_TIERS = ["Tier 1", "Tier 2", "Tier 3"] as const;

export const ACTIVE_OUTBOUND_STATUSES: ContactStatus[] = [
  "Recommended",
  "Researching",
  "LinkedIn Request Ready",
  "LinkedIn Request Sent",
  "LinkedIn Accepted",
  "Message Ready",
  "Message Sent",
  "Replied",
  "Call Scheduled",
  "Call Completed",
  "Follow-up",
];
