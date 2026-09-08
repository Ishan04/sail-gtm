"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { ExternalLink, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markLinkedInRequestSent } from "@/lib/actions/lifecycle";

export function LinkedInRequestQuickActions({
  contactId,
  linkedinUrl,
}: {
  contactId: string;
  linkedinUrl: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <>
      {linkedinUrl ? (
        <Button asChild size="sm" variant="outline">
          <a href={linkedinUrl} target="_blank" rel="noreferrer">Open LinkedIn <ExternalLink className="size-4" /></a>
        </Button>
      ) : null}
      <Button
        size="sm"
        disabled={pending || !linkedinUrl}
        onClick={() => startTransition(async () => {
          await markLinkedInRequestSent(contactId);
          router.refresh();
        })}
      >
        <Send className="size-4" /> {pending ? "Updating..." : "Mark request sent"}
      </Button>
    </>
  );
}
