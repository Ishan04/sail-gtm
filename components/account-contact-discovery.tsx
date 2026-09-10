"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Check, CircleMinus, ExternalLink, Plus, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { saveRecommendedProspect } from "@/lib/actions/discovery";
import { MESSAGING_PERSONA_LABELS } from "@/lib/messaging/persona-templates";
import type { DiscoveryAccount, DiscoveryPerson } from "@/types/domain";

type Output = { summary: string; people: DiscoveryPerson[] };

export function AccountContactDiscovery({
  account,
}: {
  account: DiscoveryAccount & { id: string };
}) {
  const [output, setOutput] = useState<Output | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  function findPeople() {
    startTransition(async () => {
      setError(null);
      try {
        const response = await fetch("/api/ai/account-people", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accountId: account.id }),
        });
        const payload = (await response.json()) as {
          output?: Output;
          error?: string;
        };
        if (!response.ok || !payload.output) {
          throw new Error(payload.error || "Contact discovery failed");
        }
        setOutput(payload.output);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Contact discovery failed",
        );
      }
    });
  }

  function save(person: DiscoveryPerson) {
    startTransition(async () => {
      const result = await saveRecommendedProspect({ account, person });
      if (!("id" in result)) {
        setError(result.error);
        return;
      }
      setSaved((current) => ({
        ...current,
        [person.linkedin_url]: result.id,
      }));
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">Find the right people</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Uses the current saved ICP, verifies direct LinkedIn profiles, then
            precision-ranks the strongest people with explainable match factors.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={findPeople}
          disabled={pending}
        >
          <Sparkles className="size-4" />{" "}
          {pending
            ? "Searching…"
            : output
              ? "Refresh people"
              : "Find people with AI"}
        </Button>
      </div>

      {error ? (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {output ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">{output.summary}</p>
          {output.people.length ? (
            output.people.map((person) => {
              const savedId = saved[person.linkedin_url];
              return (
                <div key={person.linkedin_url} className="rounded-md border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium">
                          {person.full_name}
                        </span>
                        <Badge
                          variant={
                            person.fit_label === "Strong Role Match"
                              ? "default"
                              : "outline"
                          }
                        >
                          {person.fit_label}
                        </Badge>
                        <Badge variant="secondary">
                          {person.confidence} confidence
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {person.title}
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge variant="secondary">
                          {MESSAGING_PERSONA_LABELS[person.messaging_persona]}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {person.personalization_confidence} personalization confidence
                        </span>
                      </div>

                      <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Why now
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {person.signal_text ||
                          "No strong source-backed personalization signal found. Use the clean persona template rather than fake personalization."}
                      </p>
                      {person.signal_source ? (
                        <a
                          href={person.signal_source}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-xs underline underline-offset-4"
                        >
                          Signal source <ExternalLink className="size-3" />
                        </a>
                      ) : null}

                      {person.personalized_hook ? (
                        <>
                          <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Opening hook
                          </div>
                          <p className="mt-1 text-xs leading-5">
                            {person.personalized_hook}
                          </p>
                        </>
                      ) : null}

                      <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Why this person
                      </div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">
                        {person.why_person}
                      </p>

                      {person.matched_icp_criteria.length ? (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {person.matched_icp_criteria.map((criterion) => (
                            <Badge key={criterion} variant="outline">
                              <Check className="mr-1 size-3" />
                              {criterion}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      {person.negative_factors.length ? (
                        <div className="mt-2 space-y-1">
                          {person.negative_factors.map((factor) => (
                            <div
                              key={factor}
                              className="flex items-start gap-2 text-xs text-muted-foreground"
                            >
                              <CircleMinus className="mt-0.5 size-3.5 shrink-0" />
                              <span>{factor}</span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <a
                        href={person.linkedin_url}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-2 inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4"
                      >
                        LinkedIn <ExternalLink className="size-3" />
                      </a>
                    </div>

                    {savedId ? (
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/people/${savedId}`}>Open</Link>
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        onClick={() => save(person)}
                        disabled={pending}
                      >
                        <Plus className="size-4" /> Add
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
              No direct LinkedIn profiles could be verified strongly enough
              against the current ICP. You can still add a person manually below.
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
