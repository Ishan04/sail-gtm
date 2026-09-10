import type { MessagingPersona } from "@/types/domain";

export const MESSAGING_PERSONAS: MessagingPersona[] = [
  "presales",
  "deployment",
  "business_leadership",
];

export const MESSAGING_PERSONA_LABELS: Record<MessagingPersona, string> = {
  presales: "Solutions Engineering / Technical Pre-sales",
  deployment: "Deployment / FDE / Post-sales",
  business_leadership: "CEO / GTM / Pre-sales Leadership",
};

export const ISHAN_APPROVED_TEMPLATES: Record<MessagingPersona, string> = {
  presales: `Hi [First], hope things are going well! [PERSONALIZED HOOK]

I just dropped out from my Harvard MBA to join the founding team at SAIL. We’re building for technical sales teams with a pretty simple goal: improve technical win rates and help every SE operate more like the best SE on the team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)`,
  deployment: `Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I just dropped out from my Harvard MBA to join the founding team at SAIL. We’re building for deployment and FDE teams to help them get the right solutions live faster, accelerate customer value and expansion, and make the expertise of their strongest people available across the whole team.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)`,
  business_leadership: `Hi [First] — hope things are going well! [PERSONALIZED HOOK]

I just dropped out of my MBA at Harvard to join SAIL's founding team. We're trying to help technical GTM teams close more deals and get customers to live faster, without just hiring their way there.

I’m spending a lot of time learning from leaders in the space and would love to grab 15 minutes to hear your perspective if you’re open to it :)`,
};

export function templateSnapshotVersion(persona: MessagingPersona, version: number) {
  return `${persona}-v${Math.max(1, version)}`;
}

export function assemblePersonaMessage(input: {
  template: string;
  firstName: string;
  hook: string | null;
}) {
  const cleanHook = input.hook?.trim() || "";
  const withName = input.template.replaceAll("[First]", input.firstName.trim());
  const withHook = withName.replaceAll("[PERSONALIZED HOOK]", cleanHook);

  return withHook
    .replace(/[ \t]+\n/g, "\n")
    .replace(/! +\n/g, "!\n")
    .replace(/ {2,}/g, " ")
    .trim();
}
