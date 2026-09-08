import type { Tables } from "@/types/database";

const LOW_SAMPLE = 20;

export type FunnelCounts = {
  contacted: number;
  accepted: number;
  replies: number;
  positive_replies: number;
  meetings: number;
};

export type BreakdownRow = {
  key: string;
  sample: number;
  meetings: number;
  meeting_rate: number | null;
  directional: boolean;
};

export function funnelFromTouchpoints(touchpoints: Tables<"touchpoints">[]): FunnelCounts {
  const contactedIds = new Set(
    touchpoints.filter((t) => t.sent_at).map((t) => t.contact_id),
  );
  const acceptedIds = new Set(
    touchpoints.filter((t) => t.outcome === "Accepted").map((t) => t.contact_id),
  );
  const replyIds = new Set(
    touchpoints
      .filter((t) =>
        ["Positive Reply", "Neutral Reply", "Negative Reply"].includes(t.outcome ?? ""),
      )
      .map((t) => t.contact_id),
  );
  const positiveIds = new Set(
    touchpoints
      .filter((t) => t.outcome === "Positive Reply" || t.response_sentiment === "positive")
      .map((t) => t.contact_id),
  );
  const meetingIds = new Set(
    touchpoints.filter((t) => t.outcome === "Meeting").map((t) => t.contact_id),
  );

  return {
    contacted: contactedIds.size,
    accepted: acceptedIds.size,
    replies: replyIds.size,
    positive_replies: positiveIds.size,
    meetings: meetingIds.size,
  };
}

export function meetingRate(meetings: number, contacted: number): number | null {
  if (contacted === 0) return null;
  return meetings / contacted;
}

export function sampleNote(sample: number) {
  if (sample < LOW_SAMPLE) return "Directional — low sample size.";
  return null;
}

export function breakdown(
  groups: { key: string; contacted: number; meetings: number }[],
): BreakdownRow[] {
  return groups
    .filter((g) => g.contacted > 0)
    .map((g) => ({
      key: g.key,
      sample: g.contacted,
      meetings: g.meetings,
      meeting_rate: meetingRate(g.meetings, g.contacted),
      directional: g.contacted < LOW_SAMPLE,
    }))
    .sort((a, b) => b.sample - a.sample);
}
