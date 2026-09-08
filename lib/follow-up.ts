export type FollowUpEvent =
  | "linkedin_connection_sent"
  | "linkedin_connection_accepted"
  | "linkedin_dm_sent"
  | "email_sent"
  | "positive_reply"
  | "meeting_booked";

const addBusinessDays = (date: Date, days: number) => {
  const result = new Date(date);
  let remaining = days;

  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) remaining--;
  }

  return result;
};

export function nextFollowUp(
  event: FollowUpEvent,
  now = new Date()
): Date | null {
  switch (event) {
    case "linkedin_connection_sent":
      return addBusinessDays(now, 3);
    case "linkedin_connection_accepted":
      return now;
    case "linkedin_dm_sent":
      return addBusinessDays(now, 4);
    case "email_sent":
      return addBusinessDays(now, 4);
    case "positive_reply":
    case "meeting_booked":
      return null;
  }
}
