"use client";

import { useState, useTransition } from "react";
import { CalendarPlus, Check, ExternalLink, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  completeCall,
  markLinkedInAccepted,
  markLinkedInReady,
  markLinkedInRequestSent,
  scheduleCall,
  setPostCallStatus,
} from "@/lib/actions/lifecycle";
import type { ContactStatus } from "@/types/domain";

type MeetingSummary = {
  id: string;
  scheduled_at: string;
  meeting_url: string | null;
  status: "scheduled" | "completed" | "cancelled" | "no_show";
  notes: string | null;
  next_step: string | null;
};

export function LifecycleActions({
  contactId,
  status,
  linkedinUrl,
  latestMeeting,
}: {
  contactId: string;
  status: ContactStatus;
  linkedinUrl: string | null;
  latestMeeting: MeetingSummary | null;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [postCallNextStep, setPostCallNextStep] = useState("");
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ error?: string; ok?: boolean; crmWarning?: string }>) {
    startTransition(async () => {
      const result = await action();
      setNotice(result.error ?? (result.crmWarning ? `Updated in app. CRM sync issue: ${result.crmWarning}` : "Updated."));
    });
  }

  if (["Opportunity", "Closed", "Not Interested", "Do Not Contact"].includes(status)) {
    return (
      <div className="space-y-2">
        <div className="text-sm font-medium">No outbound action required.</div>
        <p className="text-sm text-muted-foreground">This contact is currently marked {status.toLowerCase()}.</p>
      </div>
    );
  }

  if (status === "Recommended" || status === "Researching") {
    return (
      <div className="space-y-3">
        <div>
          <div className="text-sm font-medium">Next action: prepare the LinkedIn request</div>
          <p className="mt-1 text-sm text-muted-foreground">Review the research card and verify the LinkedIn profile before starting outreach.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {linkedinUrl ? <Button asChild size="sm" variant="outline"><a href={linkedinUrl} target="_blank" rel="noreferrer">Open LinkedIn <ExternalLink className="size-4" /></a></Button> : null}
          <Button size="sm" disabled={pending || !linkedinUrl} onClick={() => run(() => markLinkedInReady(contactId))}>Ready for LinkedIn outreach</Button>
        </div>
        {!linkedinUrl ? <p className="text-xs text-amber-700">Add a LinkedIn profile URL in Contact details before this person can enter the outreach queue.</p> : null}
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "LinkedIn Request Ready") {
    return (
      <div className="space-y-3">
        <div>
          <div className="text-sm font-medium">Next action: send LinkedIn request</div>
          <p className="mt-1 text-sm text-muted-foreground">Open the verified profile, send the connection request manually, then mark it sent here.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {linkedinUrl ? <Button asChild size="sm" variant="outline"><a href={linkedinUrl} target="_blank" rel="noreferrer">Open LinkedIn <ExternalLink className="size-4" /></a></Button> : null}
          <Button size="sm" disabled={pending || !linkedinUrl} onClick={() => run(() => markLinkedInRequestSent(contactId))}><Send className="size-4" /> Mark request sent</Button>
        </div>
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "LinkedIn Request Sent") {
    return (
      <div className="space-y-3">
        <div>
          <div className="text-sm font-medium">Next action: wait for acceptance</div>
          <p className="mt-1 text-sm text-muted-foreground">When the connection is accepted, update the status here. Today will then queue the first LinkedIn message.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {linkedinUrl ? <Button asChild size="sm" variant="outline"><a href={linkedinUrl} target="_blank" rel="noreferrer">Check LinkedIn <ExternalLink className="size-4" /></a></Button> : null}
          <Button size="sm" disabled={pending} onClick={() => run(() => markLinkedInAccepted(contactId))}><Check className="size-4" /> Mark accepted</Button>
        </div>
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "LinkedIn Accepted" || status === "Message Ready") {
    return (
      <div className="space-y-3">
        <div>
          <div className="text-sm font-medium">Next action: send the first LinkedIn message</div>
          <p className="mt-1 text-sm text-muted-foreground">Use the AI research card to generate a targeted DM, edit it, then mark it sent.</p>
        </div>
        <Button asChild size="sm"><a href="#outbound-message">Go to LinkedIn message</a></Button>
      </div>
    );
  }

  if (status === "Message Sent") {
    return (
      <div className="space-y-2">
        <div className="text-sm font-medium">Next action: wait for a reply</div>
        <p className="text-sm text-muted-foreground">When they reply, log the response below. Positive replies will move the contact into call scheduling.</p>
        <Button asChild size="sm" variant="outline"><a href="#log-reply">Log a reply</a></Button>
      </div>
    );
  }

  if (status === "Replied") {
    return (
      <div className="space-y-4">
        <div>
          <div className="text-sm font-medium">Next action: schedule the call</div>
          <p className="mt-1 text-sm text-muted-foreground">Record the call here after you agree on a time. Calendar integration can be added later.</p>
        </div>
        <form action={(formData) => startTransition(async () => {
          formData.set("contact_id", contactId);
          const result = await scheduleCall(formData);
          setNotice(result.error ?? (result.crmWarning ? `Call scheduled in app. CRM sync issue: ${result.crmWarning}` : "Call scheduled."));
        })} className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="scheduled_at">Call date & time</Label><Input id="scheduled_at" name="scheduled_at" type="datetime-local" required /></div>
          <div className="space-y-1.5"><Label htmlFor="meeting_url">Meeting URL (optional)</Label><Input id="meeting_url" name="meeting_url" type="url" placeholder="https://meet.google.com/..." /></div>
          <div className="space-y-1.5 md:col-span-2"><Label htmlFor="meeting_notes">Scheduling note (optional)</Label><Textarea id="meeting_notes" name="notes" className="min-h-20" placeholder="Context to remember before the call" /></div>
          <div className="md:col-span-2"><Button type="submit" size="sm" disabled={pending}><CalendarPlus className="size-4" /> Mark call scheduled</Button></div>
        </form>
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "Call Scheduled") {
    return (
      <div className="space-y-4">
        <div>
          <div className="text-sm font-medium">Next action: complete the call</div>
          {latestMeeting ? <p className="mt-1 text-sm text-muted-foreground">Scheduled {new Date(latestMeeting.scheduled_at).toLocaleString()}.</p> : null}
          {latestMeeting?.meeting_url ? <a className="mt-2 inline-flex items-center gap-1 text-xs underline underline-offset-4" href={latestMeeting.meeting_url} target="_blank" rel="noreferrer">Open meeting <ExternalLink className="size-3" /></a> : null}
        </div>
        {latestMeeting ? (
          <form action={(formData) => startTransition(async () => {
            formData.set("contact_id", contactId);
            formData.set("meeting_id", latestMeeting.id);
            const result = await completeCall(formData);
            setNotice(result.error ?? (result.crmWarning ? `Call completed in app. CRM sync issue: ${result.crmWarning}` : "Call completed."));
          })} className="space-y-3">
            <div className="space-y-1.5"><Label htmlFor="call_notes">Call notes</Label><Textarea id="call_notes" name="notes" className="min-h-28" placeholder="Pain points, objections, context, what you learned…" /></div>
            <div className="space-y-1.5"><Label htmlFor="next_step">Next step</Label><Input id="next_step" name="next_step" placeholder="e.g. Send pilot proposal Friday" /></div>
            <Button type="submit" size="sm" disabled={pending}>Mark call completed</Button>
          </form>
        ) : <p className="text-sm text-muted-foreground">No scheduled call record was found.</p>}
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "Call Completed") {
    return (
      <div className="space-y-4">
        <div>
          <div className="text-sm font-medium">Next action: decide what happens after the call</div>
          <p className="mt-1 text-sm text-muted-foreground">Move the relationship forward, create a follow-up, or close it out.</p>
        </div>
        <Input value={postCallNextStep} onChange={(event) => setPostCallNextStep(event.target.value)} placeholder="Optional next step for follow-up" />
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setPostCallStatus(contactId, "Follow-up", postCallNextStep))}>Follow up</Button>
          <Button size="sm" disabled={pending} onClick={() => run(() => setPostCallStatus(contactId, "Opportunity", postCallNextStep))}>Opportunity</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => setPostCallStatus(contactId, "Closed", postCallNextStep))}>Closed</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setPostCallStatus(contactId, "Not Interested", postCallNextStep))}>Not interested</Button>
        </div>
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </div>
    );
  }

  if (status === "Follow-up") {
    return (
      <div className="space-y-2">
        <div className="text-sm font-medium">Next action: follow up after the call</div>
        <p className="text-sm text-muted-foreground">Use the follow-up composer to draft the next touch and keep the relationship moving.</p>
        <Button asChild size="sm"><a href="#outbound-message">Draft follow-up</a></Button>
      </div>
    );
  }

  return <p className="text-sm text-muted-foreground">Review this contact and choose the next lifecycle action.</p>;
}
