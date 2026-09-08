"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { markLinkedInAccepted } from "@/lib/actions/lifecycle";

export function LinkedInAcceptanceQuickActions({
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
          <a href={linkedinUrl} target="_blank" rel="noreferrer">
            Check LinkedIn <ExternalLink className="size-4" />
          </a>
        </Button>
      ) : null}

      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            await markLinkedInAccepted(contactId);
            router.refresh();
          })
        }
      >
        <Check className="size-4" />
        {pending ? "Updating..." : "Mark accepted"}
      </Button>
    </>
  );
}
