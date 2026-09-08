"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, ArrowRight, ExternalLink, RotateCcw, Send, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markLinkedInRequestSent } from "@/lib/actions/lifecycle";

type QueueProspect = {
  id: string;
  full_name: string;
  title: string | null;
  persona: string | null;
  linkedin_url: string;
  overall_score: number | null;
  personalization_hook: string | null;
  account_name: string;
};

export function LinkedInRequestQueue({ prospects }: { prospects: QueueProspect[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [queue, setQueue] = useState(prospects);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [batchSize, setBatchSize] = useState<10 | 20 | "all">(20);
  const [autoOpenNext, setAutoOpenNext] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const visibleLimit = batchSize === "all" ? queue.length : batchSize;
  const batch = useMemo(() => queue.slice(0, visibleLimit), [queue, visibleLimit]);
  const currentInBatch = batch.length ? Math.min(currentIndex, batch.length - 1) : 0;
  const active = batch[currentInBatch] ?? null;

  useEffect(() => {
    if (currentIndex >= batch.length && batch.length > 0) setCurrentIndex(batch.length - 1);
  }, [batch.length, currentIndex]);

  function openLinkedIn(prospect = active) {
    if (!prospect?.linkedin_url) return;
    window.open(prospect.linkedin_url, "_blank", "noopener,noreferrer");
  }

  function moveNext() {
    if (batch.length <= 1) return;
    setCurrentIndex((index) => (index + 1) % batch.length);
    setNotice(null);
  }

  function movePrevious() {
    if (batch.length <= 1) return;
    setCurrentIndex((index) => (index - 1 + batch.length) % batch.length);
    setNotice(null);
  }

  function resetSession() {
    setQueue(prospects);
    setCurrentIndex(0);
    setSentCount(0);
    setNotice(null);
  }

  function markSentAndNext() {
    if (!active || pending) return;

    const nextProspect = batch.length > 1 ? batch[(currentInBatch + 1) % batch.length] : null;
    const popup = autoOpenNext && nextProspect?.linkedin_url
      ? window.open("about:blank", "_blank")
      : null;
    if (popup) popup.opener = null;

    startTransition(async () => {
      const result = await markLinkedInRequestSent(active.id);
      if (result?.error) {
        if (popup) popup.close();
        setNotice(result.error);
        return;
      }

      const remaining = queue.filter((prospect) => prospect.id !== active.id);
      setQueue(remaining);
      setSentCount((count) => count + 1);
      setCurrentIndex((index) => {
        if (remaining.length === 0) return 0;
        const maxIndex = Math.min(index, Math.max(0, (batchSize === "all" ? remaining.length : Math.min(batchSize, remaining.length)) - 1));
        return maxIndex;
      });
      setNotice(result?.crmWarning ? `Marked sent. CRM sync warning: ${result.crmWarning}` : "Marked sent and moved to the next prospect.");

      if (popup && nextProspect?.linkedin_url) {
        popup.location.href = nextProspect.linkedin_url;
      }
    });
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!rootRef.current?.contains(document.activeElement) && document.activeElement !== document.body) return;
      const tag = (event.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;

      if (event.key === "Enter") {
        event.preventDefault();
        openLinkedIn();
      } else if (event.key.toLowerCase() === "s") {
        event.preventDefault();
        markSentAndNext();
      } else if (event.key.toLowerCase() === "k" || event.key === "ArrowRight") {
        event.preventDefault();
        moveNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        movePrevious();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (prospects.length === 0) {
    return (
      <div className="rounded-lg border p-8 text-center">
        <h2 className="font-semibold">No LinkedIn requests ready</h2>
        <p className="mt-1 text-sm text-muted-foreground">Discover or prepare more prospects to repopulate this queue.</p>
        <Button asChild className="mt-4" size="sm"><Link href="/discover">Go to Discover</Link></Button>
      </div>
    );
  }

  if (!active) {
    return (
      <div className="rounded-lg border p-8 text-center">
        <h2 className="font-semibold">Request batch complete</h2>
        <p className="mt-1 text-sm text-muted-foreground">You marked {sentCount} request{sentCount === 1 ? "" : "s"} sent in this session.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button size="sm" variant="outline" onClick={resetSession}><RotateCcw className="size-4" /> Reset session</Button>
          <Button asChild size="sm"><Link href="/today">Back to Today</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} tabIndex={-1} className="space-y-5 outline-none">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="font-medium">{queue.length} remaining</span>
          <span className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">{sentCount} sent this session</span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Batch
            <select
              value={String(batchSize)}
              onChange={(event) => {
                const value = event.target.value;
                setBatchSize(value === "all" ? "all" : Number(value) as 10 | 20);
                setCurrentIndex(0);
              }}
              className="h-8 rounded-md border bg-background px-2 text-xs text-foreground"
            >
              <option value="10">Top 10</option>
              <option value="20">Top 20</option>
              <option value="all">All</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={autoOpenNext}
              onChange={(event) => setAutoOpenNext(event.target.checked)}
              className="size-4 rounded border"
            />
            Open next automatically
          </label>
        </div>
      </div>

      <div className="rounded-xl border bg-background p-6 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Prospect {currentInBatch + 1} of {batch.length}
          </div>
          <div className="rounded-md border px-2 py-1 text-sm font-semibold">{active.overall_score ?? "—"}</div>
        </div>

        <div className="mt-5">
          <h2 className="text-2xl font-semibold tracking-tight">{active.full_name}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {active.title ?? active.persona ?? "Prospect"} · {active.account_name}
          </p>
        </div>

        <div className="mt-6 max-w-2xl">
          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why now</div>
          <p className="mt-2 text-sm leading-6">
            {active.personalization_hook || "No additional research yet. Review the profile before sending the request."}
          </p>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-2">
          <Button size="lg" variant="outline" onClick={() => openLinkedIn()}>
            Open LinkedIn <ExternalLink className="size-4" />
          </Button>
          <Button size="lg" disabled={pending} onClick={markSentAndNext}>
            <Send className="size-4" /> {pending ? "Updating..." : "Mark sent & next"}
          </Button>
          <Button size="lg" variant="ghost" disabled={pending} onClick={moveNext}>
            <SkipForward className="size-4" /> Skip for now
          </Button>
          <Button asChild size="lg" variant="ghost"><Link href={`/people/${active.id}`}>View research</Link></Button>
        </div>

        {notice ? <p className="mt-4 text-xs text-muted-foreground">{notice}</p> : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={movePrevious} disabled={batch.length <= 1}><ArrowLeft className="size-4" /> Previous</Button>
          <Button size="sm" variant="ghost" onClick={moveNext} disabled={batch.length <= 1}>Next <ArrowRight className="size-4" /></Button>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span><kbd className="rounded border px-1.5 py-0.5">Enter</kbd> Open LinkedIn</span>
          <span><kbd className="rounded border px-1.5 py-0.5">S</kbd> Sent + next</span>
          <span><kbd className="rounded border px-1.5 py-0.5">K</kbd> Skip</span>
          <span><kbd className="rounded border px-1.5 py-0.5">←/→</kbd> Navigate</span>
        </div>
      </div>
    </div>
  );
}
