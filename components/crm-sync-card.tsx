"use client";

import { useState, useTransition } from "react";
import { ExternalLink, RefreshCw, Sheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { syncContactCrm } from "@/lib/actions/crm";

export function CrmSyncCard({
  contactId,
  enabled,
  sheetUrl,
  sheetName,
  statusHeader,
}: {
  contactId: string;
  enabled: boolean;
  sheetUrl: string | null;
  sheetName: string;
  statusHeader: string;
}) {
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<string | null>(null);

  function sync() {
    startTransition(async () => {
      const result = await syncContactCrm(contactId);
      if (!result.ok) setNotice(result.error);
      else if ("skipped" in result && result.skipped) setNotice(result.message);
      else setNotice(result.row ? `Synced to CRM row ${result.row}.` : "Synced to Google Sheet CRM.");
    });
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-2">
        <Sheet className="mt-0.5 size-4 shrink-0" />
        <div>
          <div className="font-medium">{enabled ? "Automatic sync on" : "Not connected"}</div>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {enabled
              ? `Status changes sync to ${sheetName} → ${statusHeader}. Existing rows are matched by LinkedIn first, then company + name.`
              : "Configure the Google Sheet CRM webhook to mirror this contact's lifecycle."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={pending || !enabled} onClick={sync}>
          <RefreshCw className={`size-4 ${pending ? "animate-spin" : ""}`} />
          Sync now
        </Button>
        {sheetUrl ? (
          <Button asChild size="sm" variant="ghost">
            <a href={sheetUrl} target="_blank" rel="noreferrer">
              Open CRM <ExternalLink className="size-4" />
            </a>
          </Button>
        ) : null}
      </div>
      {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
    </div>
  );
}
