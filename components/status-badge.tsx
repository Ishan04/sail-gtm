import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function StatusBadge({ value }: { value: string }) {
  const strong = ["Opportunity", "Customer", "Replied", "LinkedIn Accepted", "Call Scheduled", "Call Completed"].includes(value);
  const muted = ["Researching", "Recommended", "LinkedIn Request Sent", "draft"].includes(value);
  return (
    <Badge
      variant={strong ? "default" : "outline"}
      className={cn(muted && "text-muted-foreground")}
    >
      {value}
    </Badge>
  );
}
