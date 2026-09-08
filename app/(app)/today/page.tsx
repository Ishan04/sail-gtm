/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import {
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Hourglass,
  MessageCircleReply,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Settings2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/page-header";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { requireWorkspace } from "@/lib/workspace";
import { TaskActions } from "@/components/task-actions";
import { RelationshipAutomationRunner } from "@/components/relationship-automation-runner";
import { LinkedInRequestQuickActions } from "@/components/linkedin-request-quick-actions";
import { LinkedInAcceptanceQuickActions } from "@/components/linkedin-acceptance-quick-actions";
import {
  ensureTeamRequestLanes,
  getCurrentSenderContext,
} from "@/lib/outreach-senders";
import type { Tables } from "@/types/database";

const groups = [
  {
    key: "research",
    title: "Research",
    description:
      "Prospects that need a verified LinkedIn profile or stronger evidence before outreach.",
    icon: Search,
  },
  {
    key: "new_outreach",
    title: "LinkedIn requests",
    description:
      "Your highest-value people ready for a first connection request.",
    icon: Send,
  },
  {
    key: "new_message",
    title: "New messages to send",
    description:
      "Newly accepted LinkedIn connections waiting for their first message from you.",
    icon: MessageSquarePlus,
  },
  {
    key: "follow_up",
    title: "Follow-ups",
    description:
      "People you have already contacted who are now due for another touch.",
    icon: RefreshCw,
  },
  {
    key: "reply",
    title: "Replies",
    description:
      "Prospects who responded to you and need a decision, response, or call scheduling.",
    icon: MessageCircleReply,
  },
  {
    key: "meeting",
    title: "Calls",
    description:
      "Your scheduled conversations that need preparation or completion.",
    icon: CalendarCheck,
  },
  {
    key: "post_call",
    title: "Post-call actions",
    description:
      "Your follow-ups and next steps created from completed calls.",
    icon: ClipboardCheck,
  },
] as const;

function dueLabel(value: string | null) {
  if (!value) return "No due date";
  const date = new Date(value);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();

  return sameDay
    ? "Today"
    : date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
}

function isDue(value: string | null) {
  if (!value) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.getTime() <= Date.now();
}

function taskMetadata(task: any) {
  return task?.metadata &&
    typeof task.metadata === "object" &&
    !Array.isArray(task.metadata)
    ? task.metadata
    : {};
}

function isNewMessageTask(task: any, myState: any) {
  if (task.task_type !== "follow_up") return false;

  const metadata =
    task.metadata && typeof task.metadata === "object" && !Array.isArray(task.metadata)
      ? task.metadata
      : {};

  return (
    myState?.status === "LinkedIn Accepted" ||
    myState?.status === "Message Ready" ||
    metadata.lifecycle_stage === "LinkedIn Accepted" ||
    String(task.title ?? "").toLowerCase().startsWith("send linkedin message")
  );
}

function taskMatchesGroup(task: any, groupKey: string, myState: any) {
  if (groupKey === "new_message") return isNewMessageTask(task, myState);

  if (groupKey === "follow_up") {
    return (
      task.task_type === "follow_up" &&
      myState?.status !== "LinkedIn Request Sent" &&
      !isNewMessageTask(task, myState)
    );
  }

  return task.task_type === groupKey;
}

export default async function TodayPage() {
  const { supabase, workspace } = await requireWorkspace();
  const table = supabase as any;
  const sender = await getCurrentSenderContext(supabase, workspace.id);

  await ensureTeamRequestLanes(supabase, workspace.id);

  const [{ data: taskRows }, { data: awaitingStateRows }] = await Promise.all([
    table
      .from("tasks")
      .select("*")
      .eq("workspace_id", workspace.id)
      .eq("assigned_user_id", sender.userId)
      .eq("status", "open")
      .order("priority", { ascending: false }),
    table
      .from("contact_outreach_states")
      .select(
        "contact_id, status, request_sent_at, next_follow_up_at, is_relationship_owner, suppressed_reason",
      )
      .eq("workspace_id", workspace.id)
      .eq("sender_user_id", sender.userId)
      .eq("status", "LinkedIn Request Sent")
      .order("request_sent_at", { ascending: false })
      .limit(100),
  ]);

  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  const dueTasks = ((taskRows ?? []) as Tables<"tasks">[]).filter(
    (task) => !task.due_at || new Date(task.due_at) <= endOfToday,
  );

  const seenTaskContacts = new Set<string>();
  const tasks = dueTasks.filter((task) => {
    if (!task.contact_id) return true;
    if (seenTaskContacts.has(task.contact_id)) return false;
    seenTaskContacts.add(task.contact_id);
    return true;
  });

  const taskContactIds = tasks.flatMap((task) =>
    task.contact_id ? [task.contact_id] : [],
  );
  const awaitingContactIds = (awaitingStateRows ?? []).map(
    (state: any) => state.contact_id,
  );
  const contactIds = [...new Set([...taskContactIds, ...awaitingContactIds])];

  const { data: contactRows } = contactIds.length
    ? await table
        .from("contacts")
        .select("*")
        .in("id", contactIds)
        .eq("workspace_id", workspace.id)
    : { data: [] };

  const contacts = new Map<string, any>(
    (contactRows ?? []).map((contact: any) => [contact.id, contact]),
  );

  const accountIds = [
    ...new Set([
      ...tasks.flatMap((task) => (task.account_id ? [task.account_id] : [])),
      ...(contactRows ?? []).flatMap((contact: any) =>
        contact.account_id ? [contact.account_id] : [],
      ),
    ]),
  ];

  const [{ data: accountRows }, { data: myStates }] = await Promise.all([
    accountIds.length
      ? table
          .from("accounts")
          .select("*")
          .in("id", accountIds)
          .eq("workspace_id", workspace.id)
      : Promise.resolve({ data: [] }),
    contactIds.length
      ? table
          .from("contact_outreach_states")
          .select(
            "contact_id, status, request_sent_at, next_follow_up_at, is_relationship_owner, suppressed_reason",
          )
          .eq("workspace_id", workspace.id)
          .eq("sender_user_id", sender.userId)
          .in("contact_id", contactIds)
      : Promise.resolve({ data: [] }),
  ]);

  const accounts = new Map<string, any>(
    (accountRows ?? []).map((account: any) => [account.id, account]),
  );
  const stateMap = new Map<string, any>(
    (myStates ?? []).map((state: any) => [state.contact_id, state]),
  );

  const normalizedLinkedIn = (value: string | null) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .split("?")[0]
      .split("#")[0]
      .replace(/\/+$/, "");

  const normalizedText = (value: string | null) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");

  const seenPeople = new Set<string>();
  const visibleTasks = tasks.filter((task) => {
    const contact = task.contact_id
      ? contacts.get(task.contact_id)
      : undefined;

    if (contact) {
      const myState = stateMap.get(contact.id);

      // Pending connection requests are intentionally shown in the separate
      // Awaiting acceptance section, even when their scheduled check becomes due.
      if (
        task.task_type === "follow_up" &&
        myState?.status === "LinkedIn Request Sent"
      ) {
        return false;
      }
    }

    if (!contact) return true;

    const account = accounts.get(contact.account_id);
    const linkedIn = normalizedLinkedIn(contact.linkedin_url);

    const identity = linkedIn
      ? `linkedin:${linkedIn}`
      : `person:${normalizedText(contact.full_name)}:${normalizedText(
          account?.company_name ?? null,
        )}`;

    if (seenPeople.has(identity)) return false;
    seenPeople.add(identity);
    return true;
  });

  const awaitingAcceptance = (awaitingStateRows ?? []).flatMap((state: any) => {
    const contact = contacts.get(state.contact_id);
    if (!contact) return [];

    return [
      {
        state,
        contact,
        account: accounts.get(contact.account_id),
      },
    ];
  });

  const highPriority = visibleTasks.filter(
    (task) => task.priority >= 70,
  ).length;

  return (
    <div className="space-y-8">
      <RelationshipAutomationRunner />
      <PageHeader
        eyebrow={`${sender.displayName}'s daily queue`}
        title={`You have ${highPriority} high-priority actions in your queue.`}
        description="This is your sender lane. Shared research stays team-wide, but outreach actions are personal to you."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/settings/outreach">
              <Settings2 className="size-4" /> Sender settings
            </Link>
          </Button>
        }
      />

      {visibleTasks.length === 0 ? (
        <Card className="shadow-none">
          <CardContent className="flex min-h-40 flex-col items-center justify-center text-center">
            <CheckCircle2 className="mb-3 size-8 text-muted-foreground" />
            <h2 className="font-semibold">No actions due right now</h2>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {awaitingAcceptance.length > 0
                ? `${awaitingAcceptance.length} LinkedIn request${
                    awaitingAcceptance.length === 1 ? " is" : "s are"
                  } still awaiting acceptance below.`
                : "Your active queue is clear."}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {groups.map((group) => {
        const groupTasks = visibleTasks.filter((task) =>
          taskMatchesGroup(
            task,
            group.key,
            task.contact_id ? stateMap.get(task.contact_id) : undefined,
          ),
        );

        if (groupTasks.length === 0) return null;

        const Icon = group.icon;

        return (
          <section key={group.key} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex size-8 items-center justify-center rounded-md border bg-muted/40">
                  <Icon className="size-4" />
                </div>

                <div>
                  <h2 className="text-sm font-semibold">
                    {group.title}
                    <span className="ml-1 text-muted-foreground">
                      {groupTasks.length}
                    </span>
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {group.description}
                  </p>
                </div>
              </div>

              {group.key === "new_outreach" ? (
                <Button asChild size="sm">
                  <Link href="/today/linkedin-requests">
                    Start request queue
                  </Link>
                </Button>
              ) : null}
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
              {groupTasks.map((task) => {
                const contact = task.contact_id
                  ? contacts.get(task.contact_id)
                  : undefined;

                const account = task.account_id
                  ? accounts.get(task.account_id)
                  : contact
                    ? accounts.get(contact.account_id)
                    : undefined;

                const myState = contact
                  ? stateMap.get(contact.id)
                  : undefined;

                return (
                  <Card
                    key={task.id}
                    className="shadow-none transition-shadow hover:shadow-sm"
                  >
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {contact ? (
                              <Link
                                href={`/people/${contact.id}`}
                                className="font-semibold hover:underline"
                              >
                                {contact.full_name}
                              </Link>
                            ) : (
                              <span className="font-semibold">{task.title}</span>
                            )}

                            {myState?.status && myState.status !== "Suppressed" ? (
                              <StatusBadge value={myState.status} />
                            ) : contact ? (
                              <StatusBadge value={contact.contact_status} />
                            ) : null}
                          </div>

                          {contact ? (
                            <div className="mt-1 text-sm text-muted-foreground">
                              {contact.title ?? contact.persona ?? "Prospect"}
                              {account ? ` · ${account.company_name}` : ""}
                            </div>
                          ) : null}
                        </div>

                        {contact ? (
                          <ScoreBadge score={contact.overall_score} />
                        ) : null}
                      </div>

                      <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                        <div>
                          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Why now
                          </div>
                          <p className="mt-1 line-clamp-3">
                            {contact?.personalization_hook ||
                              account?.research_summary ||
                              "Needs research before outreach."}
                          </p>
                        </div>

                        <div>
                          <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Next action
                          </div>
                          <p className="mt-1">{task.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Due {dueLabel(task.due_at)}
                          </p>
                          {taskMetadata(task).system_detected ? (
                            <p className="mt-1 text-xs font-medium">
                              System detected: {String(
                                taskMetadata(task).detected_reason ??
                                  "relationship state changed",
                              )}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-5 flex flex-wrap items-center gap-2">
                        {contact && group.key === "new_outreach" ? (
                          <>
                            <LinkedInRequestQuickActions
                              contactId={contact.id}
                              linkedinUrl={contact.linkedin_url}
                            />
                            <Button asChild size="sm" variant="ghost">
                              <Link href={`/people/${contact.id}`}>
                                View research
                              </Link>
                            </Button>
                          </>
                        ) : (
                          <>
                            {contact ? (
                              <Button asChild size="sm">
                                <Link href={`/people/${contact.id}`}>
                                  Open contact
                                </Link>
                              </Button>
                            ) : null}

                            <TaskActions taskId={task.id} />
                          </>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>
        );
      })}

      {awaitingAcceptance.length > 0 ? (
        <section className="space-y-3 border-t pt-7">
          <div className="flex items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-md border bg-muted/40">
              <Hourglass className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">
                Awaiting acceptance
                <span className="ml-1 text-muted-foreground">
                  {awaitingAcceptance.length}
                </span>
              </h2>
              <p className="text-xs text-muted-foreground">
                Requests you already sent. The system highlights them when the configured acceptance-check window has elapsed.
              </p>
            </div>
          </div>

          <div className="grid gap-3 xl:grid-cols-2">
            {awaitingAcceptance.map(({ state, contact, account }: any) => (
              <Card key={contact.id} className="shadow-none">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/people/${contact.id}`}
                          className="font-semibold hover:underline"
                        >
                          {contact.full_name}
                        </Link>
                        <StatusBadge value="LinkedIn Request Sent" />
                      </div>
                      <div className="mt-1 text-sm text-muted-foreground">
                        {contact.title ?? contact.persona ?? "Prospect"}
                        {account ? ` · ${account.company_name}` : ""}
                      </div>
                    </div>
                    <ScoreBadge score={contact.overall_score} />
                  </div>

                  <div className="mt-4 text-sm">
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {isDue(state.next_follow_up_at)
                        ? "Recommended now"
                        : "Scheduled check"}
                    </div>
                    <p className="mt-1">
                      {isDue(state.next_follow_up_at)
                        ? "Check whether the LinkedIn request was accepted"
                        : state.next_follow_up_at
                          ? dueLabel(state.next_follow_up_at)
                          : "No check scheduled"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {isDue(state.next_follow_up_at)
                        ? "System detected that the acceptance-check window has elapsed."
                        : "No action is due yet."}
                    </p>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center gap-2">
                    <LinkedInAcceptanceQuickActions
                      contactId={contact.id}
                      linkedinUrl={contact.linkedin_url}
                    />
                    <Button asChild size="sm" variant="ghost">
                      <Link href={`/people/${contact.id}`}>View research</Link>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
