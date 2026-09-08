"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { assignContactsToCampaign, bulkUpdateContactStatus } from "@/lib/actions/contacts";
import { CONTACT_STATUSES, type ContactStatus } from "@/types/domain";

export type PeopleRow = {
  id: string;
  full_name: string;
  title: string | null;
  persona: string | null;
  overall_score: number | null;
  personalization_hook: string | null;
  contact_status: ContactStatus;
  last_contacted_at: string | null;
  next_follow_up_at: string | null;
  account_name: string;
  account_id: string;
};

export function PeopleTable({ rows, campaigns }: { rows: PeopleRow[]; campaigns: { id: string; name: string }[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [status, setStatus] = useState<ContactStatus>("LinkedIn Request Ready");
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const allSelected = rows.length > 0 && selected.length === rows.length;
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  function toggleAll(checked: boolean) {
    setSelected(checked ? rows.map((row) => row.id) : []);
  }

  function toggleOne(id: string, checked: boolean) {
    setSelected((current) => checked ? [...new Set([...current, id])] : current.filter((value) => value !== id));
  }

  function runStatusUpdate() {
    if (!selected.length) return;
    startTransition(async () => {
      const result = await bulkUpdateContactStatus(selected, status);
      setMessage("error" in result && result.error ? result.error : `Updated ${selected.length} contacts.`);
      if (!("error" in result) || !result.error) setSelected([]);
      router.refresh();
    });
  }

  function runCampaignAssign() {
    if (!selected.length || !campaignId) return;
    startTransition(async () => {
      const result = await assignContactsToCampaign(selected, campaignId);
      setMessage("error" in result && result.error ? result.error : `Assigned ${selected.length} contacts to campaign.`);
      router.refresh();
    });
  }

  return (
    <div className="space-y-3">
      {selected.length ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-3">
          <span className="mr-2 text-sm font-medium">{selected.length} selected</span>
          <select className="h-8 rounded-md border bg-background px-2 text-xs" value={status} onChange={(event) => setStatus(event.target.value as ContactStatus)}>
            {CONTACT_STATUSES.map((value) => <option key={value}>{value}</option>)}
          </select>
          <Button size="sm" variant="outline" disabled={pending} onClick={runStatusUpdate}>Update status</Button>
          {campaigns.length ? <><select className="h-8 rounded-md border bg-background px-2 text-xs" value={campaignId} onChange={(event) => setCampaignId(event.target.value)}>{campaigns.map((campaign) => <option value={campaign.id} key={campaign.id}>{campaign.name}</option>)}</select><Button size="sm" variant="outline" disabled={pending} onClick={runCampaignAssign}>Add to campaign</Button></> : null}
          <Button size="sm" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
          {message ? <span className="text-xs text-muted-foreground">{message}</span> : null}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-lg border">
        <Table className="min-w-[1420px] table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10"><Checkbox checked={allSelected} onCheckedChange={(value) => toggleAll(value === true)} aria-label="Select all" /></TableHead>
              <TableHead className="w-[250px]">Person</TableHead>
              <TableHead className="w-[165px]">Company</TableHead>
              <TableHead className="w-[250px]">Persona</TableHead>
              <TableHead className="w-[70px]">Score</TableHead>
              <TableHead className="w-[340px]">Why now</TableHead>
              <TableHead className="w-[175px]">Status</TableHead>
              <TableHead className="w-[105px]">Last touch</TableHead>
              <TableHead className="w-[110px]">Next action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} data-state={selectedSet.has(row.id) ? "selected" : undefined}>
                <TableCell><Checkbox checked={selectedSet.has(row.id)} onCheckedChange={(value) => toggleOne(row.id, value === true)} aria-label={`Select ${row.full_name}`} /></TableCell>
                <TableCell className="min-w-0 whitespace-normal">
                  <Link href={`/people/${row.id}`} className="block truncate font-medium hover:underline" title={row.full_name}>{row.full_name}</Link>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground" title={row.title ?? undefined}>{row.title ?? "—"}</div>
                </TableCell>
                <TableCell className="min-w-0 whitespace-normal">
                  <Link href={`/accounts/${row.account_id}`} className="block truncate hover:underline" title={row.account_name}>{row.account_name}</Link>
                </TableCell>
                <TableCell className="min-w-0 whitespace-normal align-top">
                  <p className="line-clamp-2 break-words text-sm leading-5" title={row.persona ?? undefined}>{row.persona ?? "—"}</p>
                </TableCell>
                <TableCell className="whitespace-nowrap align-top"><ScoreBadge score={row.overall_score} /></TableCell>
                <TableCell className="min-w-0 whitespace-normal align-top">
                  <p className="line-clamp-2 break-words text-sm leading-5 text-muted-foreground" title={row.personalization_hook ?? undefined}>{row.personalization_hook ?? "Needs research."}</p>
                </TableCell>
                <TableCell className="whitespace-nowrap align-top"><StatusBadge value={row.contact_status} /></TableCell>
                <TableCell className="whitespace-nowrap align-top text-xs text-muted-foreground">{row.last_contacted_at ? new Date(row.last_contacted_at).toLocaleDateString() : "—"}</TableCell>
                <TableCell className="whitespace-nowrap align-top text-xs text-muted-foreground">{row.next_follow_up_at ? new Date(row.next_follow_up_at).toLocaleDateString() : ["Recommended", "Researching", "LinkedIn Request Ready", "LinkedIn Accepted", "Message Ready", "Replied", "Call Completed", "Follow-up"].includes(row.contact_status) ? "Action now" : "—"}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 ? <TableRow><TableCell colSpan={9} className="h-32 text-center text-muted-foreground">No prospects match these filters.</TableCell></TableRow> : null}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
