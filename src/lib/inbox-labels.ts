export const CATEGORY_LABELS: Record<string, string> = {
  partner: "Partner",
  league: "League",
  internal: "Internal",
  prospect: "Prospect",
  other: "Other",
}

export const ACTION_LABELS: Record<string, { label: string; accept: string }> = {
  allocation_request: { label: "Ticket / hospitality request", accept: "Log request" },
  asset_request: { label: "Artwork", accept: "Collect via hub" },
  obligation: { label: "New deliverable", accept: "Add to obligations" },
  activation: { label: "Activation", accept: "Plan it" },
  task: { label: "Task", accept: "Add to tasks" },
}
