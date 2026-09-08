import type {
  AccountFitLabel,
  DiscoveryAccount,
  DiscoveryPerson,
  IcpCriterion,
  IcpCriterionScore,
  PersonFitLabel,
} from "@/types/domain";

function key(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function normalizeFramework(criteria: IcpCriterion[]): IcpCriterion[] {
  if (!criteria.length) return [];

  const rawTotal =
    criteria.reduce(
      (sum, criterion) => sum + Math.max(0, criterion.weight),
      0,
    ) || criteria.length;

  return criteria.map((criterion) => ({
    ...criterion,
    weight: (Math.max(0, criterion.weight) / rawTotal) * 100,
  }));
}

export function normalizeCriterionScores(
  framework: IcpCriterion[],
  scores: IcpCriterionScore[],
): IcpCriterionScore[] {
  const byName = new Map(scores.map((score) => [key(score.criterion), score]));

  return framework.map((criterion) => {
    const match = byName.get(key(criterion.name));

    return {
      criterion: criterion.name,
      weight: criterion.weight,
      score: Math.max(0, Math.min(100, match?.score ?? 0)),
      status: match?.status ?? "unknown",
      importance: criterion.importance,
      rationale:
        match?.rationale?.trim() ||
        "No verified evidence was found for this ICP criterion.",
      evidence_urls: [...new Set(match?.evidence_urls ?? [])].slice(0, 3),
    };
  });
}

export function calculateIcpFitScore(scores: IcpCriterionScore[]) {
  const totalWeight = scores.reduce(
    (sum, score) => sum + Math.max(0, score.weight),
    0,
  );

  if (!scores.length || totalWeight <= 0) return 0;

  const weighted = scores.reduce(
    (sum, score) =>
      sum +
      Math.max(0, Math.min(100, score.score)) * Math.max(0, score.weight),
    0,
  );

  return Math.round(weighted / totalWeight);
}

export function deriveAccountFitLabel(
  scores: IcpCriterionScore[],
  numericScore: number,
): AccountFitLabel {
  const mustHaves = scores.filter((score) => score.importance === "must_have");
  const hasMustHaveMiss = mustHaves.some((score) => score.status === "miss");
  const hasMustHaveUnknown = mustHaves.some((score) => score.status === "unknown");
  const hasMustHavePartial = mustHaves.some((score) => score.status === "partial");

  if (hasMustHaveMiss) return "Borderline Fit";

  if (
    numericScore >= 82 &&
    !hasMustHaveUnknown &&
    !hasMustHavePartial
  ) {
    return "Strong Fit";
  }

  if (numericScore >= 68 && !hasMustHaveMiss) return "Good Fit";
  return "Borderline Fit";
}

export function normalizeDiscoveredAccount(
  account: DiscoveryAccount,
  framework: IcpCriterion[],
): DiscoveryAccount {
  const criterionScores = normalizeCriterionScores(
    framework,
    account.criterion_scores ?? [],
  );
  const fitScore = calculateIcpFitScore(criterionScores);

  const derivedNegatives = criterionScores
    .filter(
      (criterion) =>
        criterion.status === "miss" || criterion.status === "unknown",
    )
    .map((criterion) => `${criterion.criterion}: ${criterion.rationale}`);

  return {
    ...account,
    criterion_scores: criterionScores,
    fit_score: fitScore,
    fit_label: deriveAccountFitLabel(criterionScores, fitScore),
    negative_factors: [...new Set([
      ...(account.negative_factors ?? []),
      ...derivedNegatives,
    ])].slice(0, 6),
    evidence_urls: [...new Set(account.evidence_urls ?? [])].slice(0, 8),
  };
}

export function derivePersonFitLabel(person: {
  fit_score: number;
  confidence: "high" | "medium";
  matched_icp_criteria: string[];
  negative_factors: string[];
}): PersonFitLabel {
  if (
    person.confidence === "high" &&
    person.fit_score >= 80 &&
    person.matched_icp_criteria.length >= 2 &&
    person.negative_factors.length === 0
  ) {
    return "Strong Role Match";
  }

  if (person.fit_score >= 65 && person.matched_icp_criteria.length >= 1) {
    return "Good Role Match";
  }

  return "Possible Role Match";
}

export function normalizeDiscoveredPerson(
  person: DiscoveryPerson,
): DiscoveryPerson {
  const normalized = {
    ...person,
    fit_score: Math.max(0, Math.min(100, person.fit_score)),
    matched_icp_criteria: [...new Set(person.matched_icp_criteria ?? [])].slice(
      0,
      5,
    ),
    negative_factors: [...new Set(person.negative_factors ?? [])].slice(0, 5),
  };

  return {
    ...normalized,
    fit_label: derivePersonFitLabel(normalized),
  };
}

export function combineAccountAndPersonFit(
  accountFit: number | null | undefined,
  personFit: number | null | undefined,
) {
  const scores = [accountFit, personFit].filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value),
  );

  if (!scores.length) return null;

  return Math.round(
    scores.reduce(
      (sum, value) => sum + Math.max(0, Math.min(100, value)),
      0,
    ) / scores.length,
  );
}
