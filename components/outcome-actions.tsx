"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { markContactOutcome } from "@/lib/actions/outreach";

const outcomes = [
  ["positive_reply", "Positive reply"],
  ["neutral_reply", "Neutral reply"],
  ["negative_reply", "Not interested"],
] as const;

export function OutcomeActions({ contactId }: { contactId: string }) {
  const [response, setResponse] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function mark(outcome: typeof outcomes[number][0]) {
    startTransition(async () => {
      const result = await markContactOutcome({ contactId, outcome, response: response || undefined });
      setNotice(result.error ?? ("crmWarning" in result && result.crmWarning ? `Reply saved in app. CRM sync issue: ${result.crmWarning}` : "Reply saved."));
      if (!result.error) setResponse("");
    });
  }

  return (
    <div className="space-y-3">
      <Textarea value={response} onChange={(event) => setResponse(event.target.value)} placeholder="Paste the reply or add a note…" className="min-h-20" />
      <div className="flex flex-wrap gap-2">{outcomes.map(([value, label]) => <Button key={value} size="sm" variant={value === "positive_reply" ? "default" : "outline"} disabled={pending} onClick={() => mark(value)}>{label}</Button>)}</div>
      {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
    </div>
  );
}
