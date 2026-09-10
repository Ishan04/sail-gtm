"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { setMessagingPersona } from "@/lib/actions/messaging-persona";
import {
  MESSAGING_PERSONA_LABELS,
  MESSAGING_PERSONAS,
} from "@/lib/messaging/persona-templates";
import type { MessagingPersona } from "@/types/domain";

export function MessagingPersonaControl({
  contactId,
  persona,
  source,
}: {
  contactId: string;
  persona: MessagingPersona | null;
  source: "ai" | "manual" | null;
}) {
  const [value, setValue] = useState<MessagingPersona | null>(persona);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function update(next: MessagingPersona) {
    startTransition(async () => {
      const result = await setMessagingPersona(contactId, next);
      if ("error" in result && result.error) {
        setNotice(result.error);
        return;
      }
      setValue(next);
      setNotice("Manual override saved. AI will not silently change it.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {value ? (
          <Badge variant="secondary">{MESSAGING_PERSONA_LABELS[value]}</Badge>
        ) : (
          <Badge variant="outline">Unclassified</Badge>
        )}
        {source === "manual" && value === persona ? (
          <Badge variant="outline">Manual override</Badge>
        ) : source === "ai" && value === persona ? (
          <Badge variant="outline">AI classified</Badge>
        ) : null}
      </div>
      <select
        aria-label="Messaging persona"
        value={value ?? ""}
        onChange={(event) => update(event.target.value as MessagingPersona)}
        className="h-9 w-full rounded-md border bg-background px-3 text-sm"
        disabled={pending}
      >
        <option value="" disabled>
          {pending ? "Saving…" : "Choose persona"}
        </option>
        {MESSAGING_PERSONAS.map((item) => (
          <option key={item} value={item}>
            {MESSAGING_PERSONA_LABELS[item]}
          </option>
        ))}
      </select>
      {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
    </div>
  );
}
