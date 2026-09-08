"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateContactDetails } from "@/lib/actions/contacts";

export function ContactDetailsEditor({
  contactId,
  linkedinUrl,
  email,
  location,
}: {
  contactId: string;
  linkedinUrl: string | null;
  email: string | null;
  location: string | null;
}) {
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <details className="mt-4 border-t pt-3">
      <summary className="cursor-pointer text-xs font-medium">Edit contact details</summary>
      <form action={(formData) => startTransition(async () => {
        const result = await updateContactDetails(contactId, formData);
        setNotice(result.error ?? "Contact updated.");
      })} className="mt-3 space-y-3">
        <div className="space-y-1"><Label htmlFor={`linkedin-${contactId}`} className="text-xs">LinkedIn URL</Label><Input id={`linkedin-${contactId}`} name="linkedin_url" type="url" defaultValue={linkedinUrl ?? ""} placeholder="https://www.linkedin.com/in/..." /></div>
        <div className="space-y-1"><Label htmlFor={`email-${contactId}`} className="text-xs">Email</Label><Input id={`email-${contactId}`} name="email" type="email" defaultValue={email ?? ""} /></div>
        <div className="space-y-1"><Label htmlFor={`location-${contactId}`} className="text-xs">Location</Label><Input id={`location-${contactId}`} name="location" defaultValue={location ?? ""} /></div>
        <Button type="submit" size="sm" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {notice ? <p className="text-xs text-muted-foreground">{notice}</p> : null}
      </form>
    </details>
  );
}
