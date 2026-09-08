"use client";

import { useRef, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { addResearchSignal } from "@/lib/actions/research";

export function AddResearchSignal({
  accountId,
  contactId,
  label = "Add research / insight",
}: {
  accountId: string;
  contactId?: string;
  label?: string;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  function submit(formData: FormData) {
    startTransition(async () => {
      const result = await addResearchSignal(formData);
      if ("error" in result && result.error) setNotice(result.error);
      else {
        setNotice("Insight saved. Refresh AI research to use it.");
        ref.current?.reset();
      }
    });
  }

  return (
    <details className="rounded-lg border bg-muted/20">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium">
        <span className="inline-flex items-center gap-2"><Plus className="size-4" /> {label}</span>
      </summary>
      <form ref={ref} action={submit} className="grid gap-3 border-t p-4 md:grid-cols-2">
        <input type="hidden" name="account_id" value={accountId} />
        {contactId ? <input type="hidden" name="contact_id" value={contactId} /> : null}
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor={`research-title-${contactId ?? accountId}`}>What did you learn?</Label>
          <Input id={`research-title-${contactId ?? accountId}`} name="title" required placeholder="e.g. Hiring 12 new Solutions Engineers" />
        </div>
        <div className="space-y-1.5 md:col-span-2">
          <Label htmlFor={`research-summary-${contactId ?? accountId}`}>Notes</Label>
          <Textarea id={`research-summary-${contactId ?? accountId}`} name="summary" className="min-h-24" placeholder="Paste your observation, context, or a short excerpt in your own words." />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`research-url-${contactId ?? accountId}`}>Source URL (optional)</Label>
          <Input id={`research-url-${contactId ?? accountId}`} name="source_url" type="url" placeholder="https://..." />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`research-strength-${contactId ?? accountId}`}>Signal strength (0-100)</Label>
          <Input id={`research-strength-${contactId ?? accountId}`} name="strength" type="number" min="0" max="100" defaultValue="75" />
        </div>
        <div className="md:col-span-2 flex items-center gap-3">
          <Button type="submit" size="sm" disabled={pending}>{pending ? "Saving…" : "Save insight"}</Button>
          {notice ? <span className="text-xs text-muted-foreground">{notice}</span> : null}
        </div>
      </form>
    </details>
  );
}
