/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { AddResearchSignal } from "@/components/add-research-signal";
import { ContactDetailsEditor } from "@/components/contact-details-editor";
import { CrmSyncCard } from "@/components/crm-sync-card";
import { LifecycleActions } from "@/components/lifecycle-actions";
import { MessageComposer } from "@/components/message-composer";
import { MessagingPersonaControl } from "@/components/messaging-persona-control";
import { MESSAGING_PERSONA_LABELS } from "@/lib/messaging/persona-templates";
import { OutcomeActions } from "@/components/outcome-actions";
import { PageHeader } from "@/components/page-header";
import { ResearchCard } from "@/components/research-card";
import { ScoreBadge } from "@/components/score-badge";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { googleSheetCrmEnabled, googleSheetCrmUrl } from "@/lib/google-sheet-crm";
import { getCurrentSenderContext } from "@/lib/outreach-senders";
import { requireWorkspace } from "@/lib/workspace";
import type { ContactStatus, DraftChannel } from "@/types/domain";

function defaultChannel(status: ContactStatus, hasLinkedIn: boolean): DraftChannel {
  if (status === "LinkedIn Accepted" || status === "Message Ready") return "LinkedIn DM";
  if (["Message Sent", "Follow-up", "Call Completed"].includes(status)) return "Follow-up";
  return hasLinkedIn ? "LinkedIn Connection" : "Email";
}

function allowedChannels(status: ContactStatus, hasLinkedIn: boolean): DraftChannel[] {
  if (["Recommended", "Researching", "LinkedIn Request Ready", "LinkedIn Request Sent"].includes(status)) {
    return hasLinkedIn ? ["LinkedIn Connection"] : ["Email"];
  }
  if (status === "LinkedIn Accepted" || status === "Message Ready") return ["LinkedIn DM"];
  if (status === "Message Sent") return ["Follow-up", "LinkedIn DM"];
  if (["Call Completed", "Follow-up"].includes(status)) return ["Follow-up", "LinkedIn DM", "Email"];
  return hasLinkedIn ? ["LinkedIn DM", "Email", "Follow-up"] : ["Email", "Follow-up"];
}

export default async function PersonDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, workspace } = await requireWorkspace();
  const sender = await getCurrentSenderContext(supabase, workspace.id);
  const { data: contact } = await supabase
    .from("contacts")
    .select("*")
    .eq("id", id)
    .eq("workspace_id", workspace.id)
    .maybeSingle();
  if (!contact) notFound();

  const [
    { data: account },
    { data: signals },
    { data: touches },
    { data: drafts },
    { data: campaigns },
    { data: meetings },
    { data: relationshipEvents },
  ] = await Promise.all([
    supabase.from("accounts").select("*").eq("id", contact.account_id).eq("workspace_id", workspace.id).maybeSingle(),
    supabase.from("research_signals").select("*").eq("account_id", contact.account_id).eq("workspace_id", workspace.id).order("strength", { ascending: false }),
    supabase.from("touchpoints").select("*").eq("contact_id", contact.id).eq("workspace_id", workspace.id).order("created_at", { ascending: false }),
    supabase
      .from("message_drafts")
      .select("*")
      .eq("contact_id", contact.id)
      .eq("workspace_id", workspace.id)
      .eq("sender_user_id", sender.userId)
      .order("created_at", { ascending: false }),
    supabase.from("campaigns").select("id, name").eq("workspace_id", workspace.id).order("name"),
    supabase.from("meetings").select("*").eq("contact_id", contact.id).eq("workspace_id", workspace.id).order("scheduled_at", { ascending: false }),
    (supabase as any)
      .from("relationship_events")
      .select("id, event_type, source, occurred_at, state_before, state_after, next_action_title, next_action_due_at, processing_error")
      .eq("contact_id", contact.id)
      .eq("workspace_id", workspace.id)
      .order("occurred_at", { ascending: false })
      .limit(20),
  ]);

  const { data: outreachStates } = await (supabase as any)
    .from("contact_outreach_states")
    .select("sender_user_id, status, is_relationship_owner, suppressed_reason")
    .eq("workspace_id", workspace.id)
    .eq("contact_id", contact.id);

  const senderIds = [...new Set((outreachStates ?? []).map((state: any) => state.sender_user_id))];
  const { data: senderProfiles } = senderIds.length
    ? await (supabase as any)
        .from("workspace_sender_profiles")
        .select("user_id, display_name")
        .eq("workspace_id", workspace.id)
        .in("user_id", senderIds)
    : { data: [] };

  const profileMap = new Map<string, string>((senderProfiles ?? []).map((profile: any) => [profile.user_id, profile.display_name]));
  const relationshipOwnerState = (outreachStates ?? []).find((state: any) => state.is_relationship_owner);
  const myOutreachState = (outreachStates ?? []).find((state: any) => state.sender_user_id === sender.userId);
  const relationshipOwnerName = relationshipOwnerState
    ? profileMap.get(relationshipOwnerState.sender_user_id) ?? "Teammate"
    : null;

  if (!account) notFound();

  const fallbackSignals = (signals ?? []).map((signal) => signal.summary || signal.title).filter(Boolean) as string[];
  const researchSignals = (signals ?? []).filter((signal) => !signal.contact_id || signal.contact_id === contact.id);
  const accountFitReasons = (signals ?? []).filter((signal) => signal.signal_type === "icp_fit_reason" && !signal.contact_id);
  const contactFitReason = (signals ?? []).find((signal) => signal.signal_type === "icp_contact_fit" && signal.contact_id === contact.id);
  const latestMeeting = meetings?.[0] ?? null;
  const status = contact.contact_status as ContactStatus;
  const channel = defaultChannel(status, Boolean(contact.linkedin_url));
  const channels = allowedChannels(status, Boolean(contact.linkedin_url));
  const crmEnabled = googleSheetCrmEnabled();
  const crmSheetUrl = googleSheetCrmUrl();

  return (
    <div className="space-y-7">
      <Button asChild variant="ghost" size="sm"><Link href="/people"><ArrowLeft className="size-4" /> People</Link></Button>
      <PageHeader
        eyebrow={
          contact.messaging_persona
            ? MESSAGING_PERSONA_LABELS[contact.messaging_persona]
            : contact.persona ?? "Prospect"
        }
        title={contact.full_name}
        description={`${contact.title ?? "Prospect"} · ${account.company_name}`}
        actions={<><ScoreBadge score={contact.overall_score} showLabel /><StatusBadge value={contact.contact_status} /></>}
      />

      <Card className="border-foreground/15 shadow-none">
        <CardHeader className="pb-3"><CardTitle className="text-base">Next action</CardTitle></CardHeader>
        <CardContent>
          <LifecycleActions
            contactId={contact.id}
            status={status}
            linkedinUrl={contact.linkedin_url}
            latestMeeting={latestMeeting ? {
              id: latestMeeting.id,
              scheduled_at: latestMeeting.scheduled_at,
              meeting_url: latestMeeting.meeting_url,
              status: latestMeeting.status,
              notes: latestMeeting.notes,
              next_step: latestMeeting.next_step,
            } : null}
          />
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Card id="outbound-message" className="scroll-mt-6 shadow-none">
            <CardHeader><CardTitle className="text-base">Outbound message</CardTitle></CardHeader>
            <CardContent>
              <MessageComposer
                contactId={contact.id}
                campaigns={campaigns ?? []}
                initialDrafts={(drafts ?? []).map((draft) => ({
                  id: draft.id,
                  channel: draft.channel as DraftChannel,
                  subject: draft.subject,
                  generated_message: draft.generated_message,
                  edited_message: draft.edited_message,
                  personalization_used: draft.personalization_used,
                  value_prop_used: draft.value_prop_used,
                  cta_used: draft.cta_used,
                  approved_at: draft.approved_at,
                  messaging_persona: draft.messaging_persona,
                  template_version: draft.template_version,
                  signal_type: draft.signal_type,
                  signal_text: draft.signal_text,
                  signal_source: draft.signal_source,
                  signal_source_date: draft.signal_source_date,
                  personalized_hook: draft.personalized_hook,
                  personalization_confidence: draft.personalization_confidence,
                  message_manually_edited: draft.message_manually_edited,
                }))}
                defaultChannel={channel}
                allowedChannels={channels}
                linkedinUrl={contact.linkedin_url}
                initialPersonalization={{
                  persona: contact.messaging_persona,
                  personaSource: contact.messaging_persona_source,
                  signalType: contact.personalization_signal_type,
                  signalText: contact.personalization_signal_text,
                  signalSource: contact.personalization_signal_source,
                  signalSourceDate: contact.personalization_signal_source_date,
                  personalizedHook: contact.personalized_hook,
                  confidence: contact.personalization_confidence,
                }}
              />
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardContent className="p-5">
              <ResearchCard
                contactId={contact.id}
                fallbackWhyAccount={account.research_summary || account.description || `${account.company_name} is a target account.`}
                fallbackWhyPerson={`${contact.full_name} is ${contact.title || contact.persona || "a relevant operator"} at ${account.company_name}.`}
                fallbackWhyNow={contact.personalization_signal_text || contact.personalized_hook || contact.personalization_hook || fallbackSignals[0] || "No high-confidence trigger has been stored yet."}
                fallbackSignals={fallbackSignals}
              />
              <div className="mt-5"><AddResearchSignal accountId={account.id} contactId={contact.id} label="Add your own contact research" /></div>
            </CardContent>
          </Card>

          {status === "Message Sent" ? (
            <Card id="log-reply" className="scroll-mt-6 shadow-none">
              <CardHeader><CardTitle className="text-base">Log reply</CardTitle></CardHeader>
              <CardContent><OutcomeActions contactId={contact.id} /></CardContent>
            </Card>
          ) : null}

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Activity</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {(relationshipEvents ?? []).map((event: any) => (
                <div key={`event-${event.id}`} className="grid gap-1 border-l pl-4 text-sm">
                  <div className="font-medium">
                    System event · {String(event.event_type).replaceAll("_", " ")}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {new Date(event.occurred_at).toLocaleString()} · {event.source}
                  </div>
                  {event.state_before || event.state_after ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {event.state_before ?? "—"} → {event.state_after ?? "—"}
                    </p>
                  ) : null}
                  {event.next_action_title ? (
                    <div className="mt-1 rounded-md bg-muted/50 p-2">
                      <span className="text-xs font-medium">Next action:</span>{" "}
                      {event.next_action_title}
                      {event.next_action_due_at
                        ? ` · ${new Date(event.next_action_due_at).toLocaleString()}`
                        : ""}
                    </div>
                  ) : null}
                  {event.processing_error ? (
                    <p className="mt-1 text-xs text-destructive">
                      Event processing issue: {event.processing_error}
                    </p>
                  ) : null}
                </div>
              ))}
              {(touches ?? []).length ? (touches ?? []).map((touch) => (
                <div key={touch.id} className="grid gap-1 border-l pl-4 text-sm">
                  <div className="font-medium">{touch.channel} · {touch.outcome ?? "Touch"}</div>
                  <div className="text-xs text-muted-foreground">{touch.sent_at ? new Date(touch.sent_at).toLocaleString() : new Date(touch.created_at).toLocaleString()}</div>
                  {touch.message ? <p className="mt-1 text-muted-foreground">{touch.message}</p> : null}
                  {touch.response ? <div className="mt-1 rounded-md bg-muted/50 p-2"><span className="text-xs font-medium">Response:</span> {touch.response}</div> : null}
                </div>
              )) : <p className="text-sm text-muted-foreground">No touchpoints yet.</p>}
              {(meetings ?? []).map((meeting) => (
                <div key={meeting.id} className="grid gap-1 border-l pl-4 text-sm">
                  <div className="font-medium">Call · {meeting.status}</div>
                  <div className="text-xs text-muted-foreground">{new Date(meeting.scheduled_at).toLocaleString()}</div>
                  {meeting.notes ? <p className="mt-1 text-muted-foreground">{meeting.notes}</p> : null}
                  {meeting.next_step ? <div className="mt-1 rounded-md bg-muted/50 p-2"><span className="text-xs font-medium">Next step:</span> {meeting.next_step}</div> : null}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-5">
          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Relationship</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Owner</span>
                <span className="font-medium">{relationshipOwnerName ?? "Not resolved yet"}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Your lane</span>
                <span className="font-medium">{myOutreachState?.status ?? "Not started"}</span>
              </div>
              {myOutreachState?.suppressed_reason ? (
                <p className="border-t pt-2 text-xs text-muted-foreground">{myOutreachState.suppressed_reason}</p>
              ) : null}
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Messaging persona</CardTitle></CardHeader>
            <CardContent>
              <MessagingPersonaControl
                contactId={contact.id}
                persona={contact.messaging_persona}
                source={contact.messaging_persona_source}
              />
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">ICP fit snapshot</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between text-sm"><span>Account fit</span><ScoreBadge score={account.account_fit_score} /></div>
              <div className="flex items-center justify-between text-sm"><span>Contact fit</span><ScoreBadge score={contact.persona_fit_score} /></div>
              <div className="flex items-center justify-between border-t pt-3 text-sm font-medium"><span>Overall snapshot</span><ScoreBadge score={contact.overall_score} /></div>
              {accountFitReasons.length ? (
                <div className="space-y-3 border-t pt-3">
                  <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Criteria used when this account was scored</div>
                  {accountFitReasons.map((reason) => (
                    <div key={reason.id}>
                      <div className="flex items-center justify-between gap-3 text-xs font-medium"><span>{reason.title.replace("ICP criterion: ", "")}</span><span>{reason.strength ?? "—"}/100</span></div>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{reason.summary}</p>
                    </div>
                  ))}
                </div>
              ) : <p className="border-t pt-3 text-xs text-muted-foreground">No ICP scoring snapshot is stored for this record. Existing CRM records are intentionally not rescored just because the ICP changes.</p>}
              {contactFitReason ? <div className="border-t pt-3"><div className="text-xs font-medium">Why this contact matched</div><p className="mt-1 text-xs leading-5 text-muted-foreground">{contactFitReason.summary}</p></div> : null}
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Contact</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {contact.email ? <a className="block truncate underline underline-offset-4" href={`mailto:${contact.email}`}>{contact.email}</a> : <div className="text-muted-foreground">No email</div>}
              {contact.linkedin_url ? <a href={contact.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">LinkedIn <ExternalLink className="size-3" /></a> : <div className="text-muted-foreground">No LinkedIn URL</div>}
              <div className="pt-2 text-xs text-muted-foreground">{contact.location ?? "Location unknown"}{contact.timezone ? ` · ${contact.timezone}` : ""}</div>
              <ContactDetailsEditor contactId={contact.id} linkedinUrl={contact.linkedin_url} email={contact.email} location={contact.location} />
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Google Sheet CRM</CardTitle></CardHeader>
            <CardContent>
              <CrmSyncCard
                contactId={contact.id}
                enabled={crmEnabled}
                sheetUrl={crmSheetUrl}
                sheetName={process.env.GOOGLE_SHEET_CRM_TAB ?? "GTM list"}
                statusHeader={sender.crmStatusHeader ?? "Not configured"}
              />
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle className="text-base">Source-backed signals</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {researchSignals.length ? researchSignals.map((signal) => (
                <div key={signal.id} className="text-sm">
                  <div className="font-medium">{signal.title}</div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">{signal.summary}</p>
                  {signal.source_url ? <a href={signal.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs underline underline-offset-4">Source <ExternalLink className="size-3" /></a> : null}
                </div>
              )) : <p className="text-sm text-muted-foreground">No stored evidence yet.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
