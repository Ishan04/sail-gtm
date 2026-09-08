"use client";

import { useRef, useState, useTransition } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { importAccountsCsv } from "@/lib/actions/accounts";

export function CsvImport() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onFile(file?: File) {
    if (!file) return;
    startTransition(async () => {
      try {
        const text = await file.text();
        const result = await importAccountsCsv(text);
        if ("error" in result && result.error) setMessage(result.error);
        else setMessage(`Imported ${result.imported ?? 0} accounts.`);
      } catch (error) {
        setMessage(error instanceof Error ? error.message : "Import failed");
      } finally {
        if (inputRef.current) inputRef.current.value = "";
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(event) => onFile(event.target.files?.[0])}
      />
      <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => inputRef.current?.click()}>
        <Upload className="size-4" /> {pending ? "Importing…" : "Import CSV"}
      </Button>
      {message ? <p className="text-xs text-muted-foreground">{message}</p> : null}
    </div>
  );
}
