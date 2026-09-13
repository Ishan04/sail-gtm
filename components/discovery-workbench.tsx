"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { Check, CheckCircle2, CircleMinus, ExternalLink, HelpCircle, Plus, Search, Sparkles, Users, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  saveRecommendedAccount,
  saveRecommendedAccountsBulk,
  saveRecommendedProspect,
  saveRecommendedProspectsBulk,
} from "@/lib/actions/discovery";
import { saveIcp } from "@/lib/actions/icp";
import { MESSAGING_PERSONA_LABELS } from "@/lib/messaging/persona-templates";
import type { DiscoveryAccount, DiscoveryOutput, DiscoveryPerson, IcpCriterionScore } from "@/types/domain";

type PeopleOutput = { icp_used: string; summary: string; people: DiscoveryPerson[] };

function criterionStatusMeta(status: IcpCriterionScore["status"]) {
  if (status === "match") return { label: "Matches", Icon: CheckCircle2 };
  if (status === "partial") return { label: "Partial", Icon: CircleMinus };
  if (status === "miss") return { label: "Does not match", Icon: XCircle };
  return { label: "Evidence missing", Icon: HelpCircle };
}

function importanceLabel(value: IcpCriterionScore["importance"]) {
  return value === "must_have" ? "Must-have" : "Preference";
}

function accountKey(account: DiscoveryAccount) {
  return account.website ?? account.company_name;
}

export function DiscoveryWorkbench({ initialIcp }: { initialIcp: string }) {
  const [icp, setIcp] = useState(initialIcp);
  const [savedIcp, setSavedIcp] = useState(initialIcp);
  const [output, setOutput] = useState<DiscoveryOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<Record<string, string>>({});
  const [selectedAccounts, setSelectedAccounts] = useState<Record<string, boolean>>({});
  const [peopleByAccount, setPeopleByAccount] = useState<Record<string, PeopleOutput>>({});
  const [peopleLoading, setPeopleLoading] = useState<Record<string, boolean>>({});
  const [selectedPeople, setSelectedPeople] = useState<Record<string, boolean>>({});
  const [savedPeople, setSavedPeople] = useState<Record<string, string>>({});
  const [batchBusy, setBatchBusy] = useState(false);
  const [peopleProgress, setPeopleProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkSummary, setBulkSummary] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const selectedAccountList = useMemo(
    () => output?.accounts.filter((account) => selectedAccounts[accountKey(account)]) ?? [],
    [output, selectedAccounts],
  );

  const recommendedAccountCount =
    output?.accounts.filter(
      (account) =>
        account.fit_label === "Strong Fit" ||
        account.fit_label === "Good Fit",
    ).length ?? 0;

  const borderlineAccountCount =
    output?.accounts.filter(
      (account) => account.fit_label === "Borderline Fit",
    ).length ?? 0;

  const discoveredPeople = useMemo(() => {
    if (!output) return [] as Array<{ account: DiscoveryAccount; person: DiscoveryPerson }>;
    return output.accounts.flatMap((account) => {
      const people = peopleByAccount[accountKey(account)]?.people ?? [];
      return people.map((person) => ({ account, person }));
    });
  }, [output, peopleByAccount]);

  const selectedProspects = useMemo(
    () => discoveredPeople.filter(({ person }) => selectedPeople[person.linkedin_url] && !savedPeople[person.linkedin_url]),
    [discoveredPeople, selectedPeople, savedPeople],
  );

  async function discover() {
    setError(null);
    setBulkSummary(null);
    setDiscovering(true);
    setSelectedAccounts({});
    setSelectedPeople({});
    setPeopleByAccount({});
    setPeopleProgress(null);
    let timeout: number | undefined;
    try {
      const saveResult = await saveIcp(icp);
      if ("error" in saveResult && saveResult.error) throw new Error(saveResult.error);
      setSavedIcp(icp.trim());

      const controller = new AbortController();
      timeout = window.setTimeout(() => controller.abort(), 135_000);
      const response = await fetch("/api/ai/discover", {
        method: "POST",
        signal: controller.signal,
      });
      const payload = (await response.json()) as { output?: DiscoveryOutput; error?: string };
      if (!response.ok || !payload.output) throw new Error(payload.error || "Discovery failed");

      setOutput(payload.output);
      setSelectedAccounts(
        Object.fromEntries(
          payload.output.accounts.map((account) => [
            accountKey(account),
            account.fit_label === "Strong Fit" || account.fit_label === "Good Fit",
          ]),
        ),
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("No discovery response arrived within 135 seconds. Your saved ICP is unchanged; please try again.");
      } else {
        setError(err instanceof Error ? err.message : "Discovery failed");
      }
    } finally {
      window.clearTimeout(timeout);
      setDiscovering(false);
    }
  }

  function saveIcpOnly() {
    startTransition(async () => {
      setError(null);
      const result = await saveIcp(icp);
      if ("error" in result && result.error) {
        setError(result.error);
        return;
      }
      setSavedIcp(icp.trim());
      setBulkSummary("ICP saved. Future discovery, scoring, and contact selection will use this version.");
    });
  }

  function addAccount(account: DiscoveryAccount) {
    startTransition(async () => {
      setError(null);
      const result = await saveRecommendedAccount(account);
      if (!("id" in result)) {
        setError(result.error);
        return;
      }
      setSavedAccounts((current) => ({ ...current, [accountKey(account)]: result.id }));
    });
  }

  async function fetchPeople(account: DiscoveryAccount, accountId: string) {
    const key = accountKey(account);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 135_000);
    try {
      const response = await fetch("/api/ai/account-people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId }),
        signal: controller.signal,
      });
      const payload = (await response.json()) as { output?: PeopleOutput; error?: string };
      if (!response.ok || !payload.output) throw new Error(payload.error || "Contact discovery failed");
      setPeopleByAccount((current) => ({ ...current, [key]: payload.output! }));
      return payload.output;
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function findPeople(account: DiscoveryAccount, accountId: string) {
    const key = accountKey(account);
    setError(null);
    setPeopleLoading((current) => ({ ...current, [key]: true }));
    try {
      await fetchPeople(account, accountId);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(`Finding people at ${account.company_name} took longer than 135 seconds and was stopped. Please try again.`);
      } else {
        setError(err instanceof Error ? err.message : "Contact discovery failed");
      }
    } finally {
      setPeopleLoading((current) => ({ ...current, [key]: false }));
    }
  }

  async function addSelectedAccountsAndFindPeople() {
    if (!selectedAccountList.length) return;
    setError(null);
    setBulkSummary(null);
    setBatchBusy(true);
    setPeopleProgress({ done: 0, total: selectedAccountList.length });

    try {
      const saved = await saveRecommendedAccountsBulk(selectedAccountList);
      if ("error" in saved && saved.error) throw new Error(saved.error);
      const idByKey = Object.fromEntries((saved.results ?? []).map((item) => [item.key, item.id]));
      setSavedAccounts((current) => ({ ...current, ...idByKey }));

      let done = 0;
      for (let index = 0; index < selectedAccountList.length; index += 2) {
        const batch = selectedAccountList.slice(index, index + 2);
        await Promise.all(
          batch.map(async (account) => {
            const key = accountKey(account);
            const accountId = idByKey[key] ?? savedAccounts[key];
            if (!accountId) return;
            setPeopleLoading((current) => ({ ...current, [key]: true }));
            try {
              await fetchPeople(account, accountId);
            } catch (err) {
              setError((current) => current ?? (err instanceof Error ? err.message : `Could not find people at ${account.company_name}`));
            } finally {
              setPeopleLoading((current) => ({ ...current, [key]: false }));
              done += 1;
              setPeopleProgress({ done, total: selectedAccountList.length });
            }
          }),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process selected accounts");
    } finally {
      setBatchBusy(false);
    }
  }

  function savePerson(account: DiscoveryAccount, person: DiscoveryPerson) {
    startTransition(async () => {
      setError(null);
      const result = await saveRecommendedProspect({ account, person });
      if (!("id" in result)) {
        setError(result.error);
        return;
      }
      setSavedPeople((current) => ({ ...current, [person.linkedin_url]: result.id }));
      setSelectedPeople((current) => ({ ...current, [person.linkedin_url]: false }));
      setBulkSummary(result.crmWarning ? `Prospect added, but CRM sync needs attention: ${result.crmWarning}` : "Prospect added to People, Today, and the Google Sheet CRM.");
    });
  }

  async function addSelectedProspects() {
    if (!selectedProspects.length) return;
    setError(null);
    setBulkSummary(null);
    setBatchBusy(true);
    try {
      const result = await saveRecommendedProspectsBulk(selectedProspects);
      if ("error" in result && result.error) throw new Error(result.error);

      const newlySaved: Record<string, string> = {};
      for (const item of result.results ?? []) {
        if (item.id) newlySaved[item.linkedin_url] = item.id;
      }
      setSavedPeople((current) => ({ ...current, ...newlySaved }));
      setSelectedPeople((current) => {
        const next = { ...current };
        for (const url of Object.keys(newlySaved)) next[url] = false;
        return next;
      });

      const parts = [`${result.added ?? 0} added to outbound`];
      if (result.existing) parts.push(`${result.existing} already existed`);
      if (result.failed) parts.push(`${result.failed} failed`);
      if (result.crmWarnings) parts.push(`${result.crmWarnings} CRM sync warning${result.crmWarnings === 1 ? "" : "s"}`);
      setBulkSummary(`${parts.join(" · ")}. New contacts are now in People and queued for LinkedIn requests.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add selected contacts");
    } finally {
      setBatchBusy(false);
    }
  }

  function toggleAllAccounts(checked: boolean) {
    if (!output) return;
    setSelectedAccounts(Object.fromEntries(output.accounts.map((account) => [accountKey(account), checked])));
  }

  function toggleAllPeople(checked: boolean) {
    setSelectedPeople((current) => {
      const next = { ...current };
      for (const { person } of discoveredPeople) {
        if (!savedPeople[person.linkedin_url]) next[person.linkedin_url] = checked;
      }
      return next;
    });
  }

  return (
    <div className="space-y-6">
      <Card className="shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Your ICP</CardTitle>
          <p className="text-sm text-muted-foreground">
            This saved text is the source of truth for company relevance and which contacts the AI selects. Discover now shows explicit positive, negative, and unknown ICP factors instead of presenting AI-generated percentages as precise truth.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea value={icp} onChange={(event) => setIcp(event.target.value)} className="min-h-40 leading-6" placeholder="Describe the companies, market, roles, signals, constraints, and exclusions that define a good fit for your business." />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={discover} disabled={discovering || batchBusy || !icp.trim()}>
              <Sparkles className="size-4" /> {discovering ? "Finding companies…" : output ? "Discover a new batch" : "Recommend companies"}
            </Button>
            <Button type="button" variant="outline" onClick={saveIcpOnly} disabled={pending || discovering || !icp.trim() || icp.trim() === savedIcp.trim()}>
              Save ICP
            </Button>
            <p className="text-xs text-muted-foreground">{icp.trim() === savedIcp.trim() ? "Saved ICP is active." : "Unsaved ICP changes. Discover will save them before it runs."}</p>
          </div>
          {discovering ? (
            <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
              Searching for candidates, then precision-ranking them against your complete saved ICP. This may take about 1–2 minutes.
            </div>
          ) : null}
          {error ? <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div> : null}
          {bulkSummary ? <div className="rounded-md border bg-muted/30 p-3 text-sm">{bulkSummary}</div> : null}
        </CardContent>
      </Card>

      {output ? (
        <div className="space-y-4">
          <div className="rounded-md border p-4">
            <div className="font-medium">ICP scoring framework used for this batch</div>
            <p className="mt-1 text-xs text-muted-foreground">The AI derived these criteria from the saved ICP. Must-haves and preferences are shown explicitly; internal numeric scores are used only to rank the batch.</p>
            <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {output.scoring_framework.map((criterion) => (
                <div key={criterion.name} className="rounded-md bg-muted/40 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    <span>{criterion.name}</span>
                    <Badge variant={criterion.importance === "must_have" ? "default" : "outline"}>
                      {criterion.importance === "must_have" ? "Must-have" : "Preference"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{criterion.description}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-md border p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <Checkbox
                  checked={output.accounts.length > 0 && selectedAccountList.length === output.accounts.length}
                  onCheckedChange={(checked) => toggleAllAccounts(checked === true)}
                  aria-label="Select all discovered accounts"
                />
                <div>
                  <div className="font-medium">Daily discovery batch</div>
                  <p className="text-sm text-muted-foreground">
                    {recommendedAccountCount} recommended · {borderlineAccountCount} borderline · {selectedAccountList.length} selected
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Strong/Good fits are selected by default. Borderline fits stay visible for review but are not auto-selected.
                  </p>
                </div>
              </div>
              <p className="mt-2 max-w-3xl text-sm text-muted-foreground">{output.summary}</p>
            </div>
            <Button onClick={addSelectedAccountsAndFindPeople} disabled={!selectedAccountList.length || batchBusy}>
              <Users className="size-4" />
              {batchBusy && peopleProgress
                ? `Finding people ${peopleProgress.done}/${peopleProgress.total}`
                : `Add ${selectedAccountList.length || "selected"} accounts + find people`}
            </Button>
          </div>

          {discoveredPeople.length ? (
            <div className="flex flex-col gap-3 rounded-md border bg-muted/20 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-3">
                <Checkbox
                  checked={discoveredPeople.filter(({ person }) => !savedPeople[person.linkedin_url]).length > 0 && selectedProspects.length === discoveredPeople.filter(({ person }) => !savedPeople[person.linkedin_url]).length}
                  onCheckedChange={(checked) => toggleAllPeople(checked === true)}
                  aria-label="Select all verified contacts"
                />
                <div>
                  <div className="font-medium">Choose contacts for outbound</div>
                  <p className="text-sm text-muted-foreground">
                    {discoveredPeople.length} verified contacts found · {selectedProspects.length} selected. Selected contacts go to People + the Google Sheet CRM and enter the LinkedIn request queue.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => toggleAllPeople(true)} disabled={batchBusy}>Select all verified</Button>
                <Button onClick={addSelectedProspects} disabled={!selectedProspects.length || batchBusy}>
                  <Plus className="size-4" /> Add {selectedProspects.length || "selected"} to outbound
                </Button>
              </div>
            </div>
          ) : null}

          {output.accounts.length ? output.accounts.map((account) => {
            const key = accountKey(account);
            const accountId = savedAccounts[key];
            const peopleOutput = peopleByAccount[key];
            const searchingPeople = peopleLoading[key] ?? false;
            const selected = selectedAccounts[key] ?? false;
            const availablePeople = peopleOutput?.people.filter((person) => !savedPeople[person.linkedin_url]) ?? [];
            const selectedInAccount = availablePeople.filter((person) => selectedPeople[person.linkedin_url]).length;

            return (
              <Card key={key} className="shadow-none">
                <CardHeader className="pb-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex min-w-0 items-start gap-3">
                      <Checkbox
                        className="mt-1"
                        checked={selected}
                        onCheckedChange={(checked) => setSelectedAccounts((current) => ({ ...current, [key]: checked === true }))}
                        aria-label={`Select ${account.company_name}`}
                      />
                      <div>
                        <CardTitle className="text-lg">{account.company_name}</CardTitle>
                        <div className="mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
                          {account.industry ? <span>{account.industry}</span> : null}
                          {account.funding_stage ? <span>· {account.funding_stage}</span> : null}
                          {account.employee_count ? <span>· ~{account.employee_count.toLocaleString()} employees</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <Badge
                        variant={
                          account.fit_label === "Strong Fit"
                            ? "default"
                            : account.fit_label === "Borderline Fit"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {account.fit_label}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-md border p-4">
                      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why it fits</div>
                      <p className="mt-2 text-sm leading-6">{account.why_fit}</p>
                    </div>
                    <div className="rounded-md border p-4">
                      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Why now</div>
                      <p className="mt-2 text-sm leading-6">{account.why_now}</p>
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Why this company</div>
                    <div className="grid gap-2 md:grid-cols-2">
                      {account.criterion_scores.map((criterion) => {
                        const { label, Icon } = criterionStatusMeta(criterion.status);
                        return (
                          <div key={criterion.criterion} className="rounded-md border p-3">
                            <div className="flex items-start gap-2">
                              <Icon className="mt-0.5 size-4 shrink-0" />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                  <span>{criterion.criterion}</span>
                                  <Badge variant="outline">{label}</Badge>
                                  <Badge variant={criterion.importance === "must_have" ? "default" : "secondary"}>
                                    {importanceLabel(criterion.importance)}
                                  </Badge>
                                </div>
                                <p className="mt-1 text-xs leading-5 text-muted-foreground">{criterion.rationale}</p>
                                {criterion.evidence_urls.length ? (
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {criterion.evidence_urls.map((url, index) => (
                                      <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline underline-offset-4">
                                        Evidence {index + 1} <ExternalLink className="size-3" />
                                      </a>
                                    ))}
                                  </div>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {account.negative_factors.length ? (
                    <div className="rounded-md border border-dashed p-4">
                      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Negative / uncertain factors</div>
                      <div className="mt-2 space-y-2">
                        {account.negative_factors.map((factor) => (
                          <div key={factor} className="flex items-start gap-2 text-sm">
                            <CircleMinus className="mt-0.5 size-4 shrink-0" />
                            <span>{factor}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap gap-3 text-xs">
                      {account.website ? <a href={account.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">Website <ExternalLink className="size-3" /></a> : null}
                      {account.linkedin_url ? <a href={account.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">Company LinkedIn <ExternalLink className="size-3" /></a> : null}
                      {account.evidence_urls.slice(0, 3).map((url, index) => <a key={`${url}-${index}`} href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-muted-foreground underline underline-offset-4">Evidence {index + 1} <ExternalLink className="size-3" /></a>)}
                    </div>

                    {!accountId ? (
                      <Button size="sm" variant="outline" onClick={() => addAccount(account)} disabled={pending || batchBusy}>
                        <Plus className="size-4" /> Add company
                      </Button>
                    ) : (
                      <div className="flex gap-2">
                        <Button size="sm" variant="outline" onClick={() => findPeople(account, accountId)} disabled={searchingPeople || batchBusy}>
                          <Users className="size-4" /> {searchingPeople ? "Finding people…" : peopleOutput ? "Refresh people" : "Find people"}
                        </Button>
                        <Button asChild size="sm" variant="ghost"><Link href={`/accounts/${accountId}`}>Open account</Link></Button>
                      </div>
                    )}
                  </div>

                  {peopleOutput ? (
                    <div>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Verified LinkedIn contacts</div>
                          <p className="mt-1 text-xs text-muted-foreground">{peopleOutput.summary}</p>
                        </div>
                        {availablePeople.length ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setSelectedPeople((current) => {
                              const next = { ...current };
                              const shouldSelect = selectedInAccount !== availablePeople.length;
                              for (const person of availablePeople) next[person.linkedin_url] = shouldSelect;
                              return next;
                            })}
                          >
                            {selectedInAccount === availablePeople.length ? "Clear company" : "Select company contacts"}
                          </Button>
                        ) : null}
                      </div>
                      {peopleOutput.people.length ? (
                        <div className="divide-y rounded-md border">
                          {peopleOutput.people.map((person) => {
                            const savedId = savedPeople[person.linkedin_url];
                            const personSelected = selectedPeople[person.linkedin_url] ?? false;
                            return (
                              <div key={person.linkedin_url} className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
                                <div className="flex min-w-0 items-start gap-3">
                                  <Checkbox
                                    className="mt-1"
                                    checked={Boolean(savedId) || personSelected}
                                    disabled={Boolean(savedId)}
                                    onCheckedChange={(checked) => setSelectedPeople((current) => ({ ...current, [person.linkedin_url]: checked === true }))}
                                    aria-label={`Select ${person.full_name}`}
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="font-medium">{person.full_name}</span>
                                      <Badge variant={person.fit_label === "Strong Role Match" ? "default" : "outline"}>{person.fit_label}</Badge>
                                      <Badge variant="secondary">{person.confidence} confidence</Badge>
                                      {savedId ? <Badge><Check className="mr-1 size-3" /> Added</Badge> : null}
                                    </div>
                                    <div className="mt-1 text-sm text-muted-foreground">{person.title}</div>
                                    <div className="mt-2 flex flex-wrap items-center gap-2">
                                      <Badge variant="secondary">{MESSAGING_PERSONA_LABELS[person.messaging_persona]}</Badge>
                                      <span className="text-xs text-muted-foreground">{person.personalization_confidence} personalization confidence</span>
                                    </div>
                                    <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Why now</div>
                                    <p className="mt-1 max-w-3xl text-sm leading-6">
                                      {person.signal_text || "No strong source-backed personalization signal found. Use the clean persona template rather than fake personalization."}
                                    </p>
                                    {person.signal_source ? (
                                      <a href={person.signal_source} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs underline underline-offset-4">
                                        Signal source <ExternalLink className="size-3" />
                                      </a>
                                    ) : null}
                                    {person.personalized_hook ? (
                                      <>
                                        <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Opening hook</div>
                                        <p className="mt-1 max-w-3xl text-sm leading-6">{person.personalized_hook}</p>
                                      </>
                                    ) : null}
                                    <div className="mt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Why this person</div>
                                    <p className="mt-1 max-w-3xl text-sm leading-6">{person.why_person}</p>
                                    {person.matched_icp_criteria.length ? (
                                      <div className="mt-2 flex flex-wrap gap-1">
                                        {person.matched_icp_criteria.map((criterion) => (
                                          <Badge key={criterion} variant="outline"><Check className="mr-1 size-3" />{criterion}</Badge>
                                        ))}
                                      </div>
                                    ) : null}
                                    {person.negative_factors.length ? (
                                      <div className="mt-2 space-y-1">
                                        {person.negative_factors.map((factor) => (
                                          <div key={factor} className="flex items-start gap-2 text-xs text-muted-foreground">
                                            <CircleMinus className="mt-0.5 size-3.5 shrink-0" />
                                            <span>{factor}</span>
                                          </div>
                                        ))}
                                      </div>
                                    ) : null}
                                    <a href={person.linkedin_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-medium underline underline-offset-4">
                                      Open LinkedIn <ExternalLink className="size-3" />
                                    </a>
                                  </div>
                                </div>
                                <div className="shrink-0">
                                  {savedId ? (
                                    <Button asChild size="sm" variant="outline"><Link href={`/people/${savedId}`}>Open prospect</Link></Button>
                                  ) : (
                                    <Button size="sm" variant="outline" onClick={() => savePerson(account, person)} disabled={pending || batchBusy}>
                                      <Plus className="size-4" /> Add one
                                    </Button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                          No direct LinkedIn profiles were confidently verified. You can still add a person manually from People.
                        </div>
                      )}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          }) : (
            <Card className="shadow-none"><CardContent className="flex min-h-36 items-center justify-center text-sm text-muted-foreground"><Search className="mr-2 size-4" /> No new candidates were found in this batch. Run Discover again before changing the ICP.</CardContent></Card>
          )}

          {selectedProspects.length ? (
            <div className="flex flex-col gap-3 rounded-md border p-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="font-medium">{selectedProspects.length} contacts ready to add</div>
                <p className="text-sm text-muted-foreground">They will be added to People, synced to the Google Sheet CRM as Ready to Connect, and queued on Today.</p>
              </div>
              <Button onClick={addSelectedProspects} disabled={batchBusy}>
                <Plus className="size-4" /> Add selected to outbound
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
