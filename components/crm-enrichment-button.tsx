"use client";

import { useState, useTransition } from "react";
import { enrichCrmImportsAction } from "@/lib/actions/crm-enrichment";

export function CrmEnrichmentButton() {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);

  function run() {
    setMessage(null);

    startTransition(async () => {
      try {
        const result = await enrichCrmImportsAction(5);

        if (
          result.accounts_researched === 0 &&
          result.contacts_researched === 0 &&
          result.errors.length === 0
        ) {
          setMessage("All CRM imports already have research.");
          return;
        }

        const base = `Researched ${result.accounts_researched} accounts / ${result.contacts_researched} contacts`;
        setMessage(
          result.errors.length
            ? `${base}. ${result.errors.length} account errors.`
            : `${base}.`
        );
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Research failed.");
      }
    });
  }

  return (
    <div className="flex min-w-0 items-center gap-2">
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="inline-flex h-9 shrink-0 items-center justify-center rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-900 hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? "Researching up to 5 accounts..." : "Research missing CRM data"}
      </button>
      {message ? (
        <span className="max-w-72 truncate text-xs text-neutral-500" title={message}>
          {message}
        </span>
      ) : null}
    </div>
  );
}
