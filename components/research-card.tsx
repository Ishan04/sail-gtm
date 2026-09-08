"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ResearchOutput } from "@/types/domain";

export function ResearchCard({
  contactId,
  fallbackWhyAccount,
  fallbackWhyPerson,
  fallbackWhyNow,
  fallbackSignals,
}: {
  contactId: string;
  fallbackWhyAccount: string;
  fallbackWhyPerson: string;
  fallbackWhyNow: string;
  fallbackSignals: string[];
}) {
  const [research, setResearch] = useState<ResearchOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function generate(useWeb: boolean) {
    startTransition(async () => {
      setError(null);
      try {
        const response = await fetch("/api/ai/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contactId, useWeb }),
        });
        const payload = (await response.json()) as { output?: ResearchOutput; error?: string };
        if (!response.ok || !payload.output) throw new Error(payload.error || "Research failed");
        setResearch(payload.output);
        router.refresh();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Research failed");
      }
    });
  }

  const whyAccount = research?.why_account ?? fallbackWhyAccount;
  const whyPerson = research?.why_person ?? fallbackWhyPerson;
  const whyNow = research?.why_now ?? fallbackWhyNow;
  const signals = research?.signals?.length ? research.signals : fallbackSignals;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold">AI research card</h2>
          <p className="mt-1 text-xs text-muted-foreground">Combine your saved research with public web research, or synthesize only the evidence you have added yourself.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={() => generate(false)}>Use saved evidence</Button>
          <Button size="sm" disabled={pending} onClick={() => generate(true)}>
            <Sparkles className="size-4" /> {pending ? "Researching…" : "Research web"}
          </Button>
        </div>
      </div>

      {error ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-md border p-4"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why this account</div><p className="mt-2 text-sm leading-6">{whyAccount}</p></div>
        <div className="rounded-md border p-4"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why this person</div><p className="mt-2 text-sm leading-6">{whyPerson}</p></div>
        <div className="rounded-md border p-4"><div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why now</div><p className="mt-2 text-sm leading-6">{whyNow}</p></div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Signals</div>
          <div className="space-y-2">{signals.length ? signals.map((signal, index) => <div key={`${signal}-${index}`} className="rounded-md bg-muted/50 px-3 py-2 text-sm">{signal}</div>) : <p className="text-sm text-muted-foreground">No source-backed signals have been saved yet.</p>}</div>
        </div>
        <div>
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Pain hypotheses</div>
          <div className="space-y-2">{research?.pain_hypotheses?.length ? research.pain_hypotheses.map((item, index) => <div key={`${item}-${index}`} className="rounded-md border border-dashed px-3 py-2 text-sm"><span className="mr-1 text-xs font-medium text-muted-foreground">Hypothesis:</span>{item}</div>) : <p className="text-sm text-muted-foreground">Generate research to produce clearly labeled pain hypotheses.</p>}</div>
        </div>
      </div>

      {research ? (
        <div className="rounded-md border p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Suggested positioning</div>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div><div className="text-xs text-muted-foreground">Primary</div><p className="mt-1 text-sm font-medium">{research.recommended_positioning.primary}</p></div>
            <div><div className="text-xs text-muted-foreground">Secondary</div><p className="mt-1 text-sm">{research.recommended_positioning.secondary}</p></div>
            <div><div className="text-xs text-muted-foreground">Alternative</div><p className="mt-1 text-sm">{research.recommended_positioning.alternative}</p></div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
