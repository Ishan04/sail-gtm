"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { completeTask, dismissTask } from "@/lib/actions/tasks";

export function TaskActions({ taskId }: { taskId: string }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => startTransition(async () => { await completeTask(taskId); router.refresh(); })}>Complete</Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => startTransition(async () => { await dismissTask(taskId); router.refresh(); })}>Skip</Button>
    </>
  );
}
