"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

export function RelationshipAutomationRunner() {
  const router = useRouter();
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const controller = new AbortController();

    void fetch("/api/relationship-events/process-due", {
      method: "POST",
      headers: { "content-type": "application/json" },
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) return null;
        return response.json() as Promise<{ emitted?: number; processed?: number }>;
      })
      .then((result) => {
        if ((result?.processed ?? 0) > 0 || (result?.emitted ?? 0) > 0) {
          router.refresh();
        }
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("Relationship timer reconciliation failed", error);
      });

    return () => controller.abort();
  }, [router]);

  return null;
}
