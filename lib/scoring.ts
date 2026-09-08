const clamp = (value: number) => Math.max(0, Math.min(100, value));

export function averageKnownScores(values: Array<number | null | undefined>) {
  const known = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (!known.length) return null;
  return Math.round(known.reduce((sum, value) => sum + clamp(value), 0) / known.length);
}

export function priorityLabel(score: number) {
  if (score >= 90) return "Excellent fit";
  if (score >= 80) return "Strong fit";
  if (score >= 70) return "Good fit";
  if (score >= 50) return "Possible fit";
  return "Low fit";
}

// Legacy helper kept generic for existing records/UI. It intentionally contains
// no title/persona assumptions. New AI discovery scores come directly from the
// user's current saved ICP and are persisted as score snapshots.
export function explainProspectScore(input: {
  accountFit: number | null | undefined;
  persona?: string | null | undefined;
  personaFit?: number | null | undefined;
  signalStrength: number | null | undefined;
  relationship: number | null | undefined;
}) {
  const accountFit = input.accountFit == null ? null : clamp(input.accountFit);
  const personaFit = input.personaFit == null ? null : clamp(input.personaFit);
  const signalStrength = input.signalStrength == null ? null : clamp(input.signalStrength);
  const relationship = input.relationship == null ? null : clamp(input.relationship);
  const overall = averageKnownScores([accountFit, personaFit, signalStrength, relationship]);

  return {
    accountFit,
    personaFit,
    signalStrength,
    relationship,
    overall,
  };
}
