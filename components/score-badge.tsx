import { Badge } from "@/components/ui/badge";
import { priorityLabel } from "@/lib/scoring";
import { cn } from "@/lib/utils";

export function ScoreBadge({ score, showLabel = false }: { score: number | null; showLabel?: boolean }) {
  const value = score ?? 0;
  return (
    <div className="flex items-center gap-2">
      <Badge
        variant="outline"
        className={cn(
          "tabular-nums",
          value >= 90 && "border-foreground bg-foreground text-background",
          value >= 80 && value < 90 && "bg-muted",
        )}
      >
        {value}
      </Badge>
      {showLabel ? <span className="text-xs text-muted-foreground">{priorityLabel(value)}</span> : null}
    </div>
  );
}
