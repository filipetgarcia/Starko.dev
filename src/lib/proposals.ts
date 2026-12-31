// Proposals: a priced package for a deal, built from the club's inventory and rate card,
// shared with the prospect as a link they can accept or ask about.

import { createAdminClient } from "@/lib/supabase/admin"

export type ProposalStatus = "draft" | "sent" | "viewed" | "accepted" | "declined"

export const STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Opened",
  accepted: "Accepted",
  declined: "Declined",
}
export const STATUS_STYLE: Record<ProposalStatus, string> = {
  draft: "border-border bg-muted text-muted-foreground",
  sent: "border-sky-200 bg-sky-50 text-sky-800",
  viewed: "border-violet-200 bg-violet-50 text-violet-800",
  accepted: "border-emerald-200 bg-emerald-50 text-emerald-800",
  declined: "border-red-200 bg-red-50 text-red-800",
}

export type Line = {
  id: string
  inventory_item_id: string | null
  description: string
  placement: string | null
  quantity: number
  times: number
  unit_label: string | null
  unit_price: number
  position: number
}

export type Proposal = {
  id: string
  deal_id: string
  token: string
  title: string
  intro: string | null
  years: number
  discount_pct: number
  valid_until: string | null
  status: ProposalStatus
  sent_at: string | null
  viewed_at: string | null
  responded_at: string | null
  responder_name: string | null
  response_note: string | null
  created_by: string | null
  created_at: string
  contract_id: string | null
}

export const PROPOSAL_COLUMNS =
  "id, deal_id, token, title, intro, years, discount_pct, valid_until, status, sent_at, viewed_at, responded_at, responder_name, response_note, created_by, created_at, contract_id"
export const LINE_COLUMNS = "id, inventory_item_id, description, placement, quantity, times, unit_label, unit_price, position"

export const lineTotal = (l: Pick<Line, "quantity" | "times" | "unit_price">) => l.quantity * l.times * Number(l.unit_price)

export function totals(lines: Line[], discountPct: number, years: number) {
  const list = lines.reduce((n, l) => n + lineTotal(l), 0)
  const discount = (list * Number(discountPct)) / 100
  const perYear = list - discount
  return { list, discount, perYear, total: perYear * years }
}

// Everything the editor and the public page need, scoped to the club.
export async function loadProposal(where: { org: string; id: string } | { token: string }) {
  const supabase = createAdminClient()
  let q = supabase.from("proposals").select(`${PROPOSAL_COLUMNS}, organisation_id`)
  q = "token" in where ? q.eq("token", where.token) : q.eq("id", where.id).eq("organisation_id", where.org)
  const { data: p } = await q.maybeSingle()
  if (!p) return null
  const [{ data: lines }, { data: deal }, { data: org }] = await Promise.all([
    supabase.from("proposal_lines").select(LINE_COLUMNS).eq("proposal_id", p.id).order("position"),
    supabase
      .from("deals")
      .select("id, title, stage, kind, partner_id, prospect_id, partners(name, contact_name, contact_email, category), prospects(id, name, contact_name, contact_email, sector, website, partner_id)")
      .eq("id", p.deal_id)
      .maybeSingle(),
    supabase.from("organisations").select("id, name, currency").eq("id", p.organisation_id).single(),
  ])
  type Company = { name: string; contact_name: string | null; contact_email: string | null; sector?: string | null; website?: string | null }
  const company = ((deal?.partners ?? deal?.prospects) as unknown as Company | null) ?? null
  return {
    proposal: p as unknown as Proposal & { organisation_id: string },
    lines: (lines ?? []) as Line[],
    deal,
    company,
    club: org as { id: string; name: string; currency: string },
  }
}

// A first draft of the opening paragraphs. Claude writes it when a key is set; otherwise a plain template.
export async function draftIntro(input: {
  club: string
  company: string
  contactName: string | null
  sector: string | null
  isPartner: boolean
  lines: string[]
  news: string[]
  from: string
  aiKey: string | null
}): Promise<string> {
  const first = input.contactName?.split(" ")[0]
  const template = [
    `${first ? `Dear ${first}` : "Hello"},`,
    "",
    input.isPartner
      ? `Thank you for everything ${input.company} has done with ${input.club}. Here is what we'd suggest for the next stage of the partnership.`
      : `Thank you for your time. Here is how ${input.company} and ${input.club} could work together.`,
    input.lines.length
      ? `The package puts ${input.company} in front of our supporters at every home match, and includes the hospitality to bring your own clients and team along.`
      : "",
    "",
    "Everything below can be adjusted to fit what you want to achieve. Accept online if you're happy, or ask a question and I'll come back to you.",
    "",
    "Best wishes,",
    input.from,
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n")

  const key = input.aiKey
  if (!key) return template
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 600,
        system:
          "You write the short opening of a sports sponsorship proposal from a club's partnerships team. British English, warm and plain, no hype, no clichés, no exclamation marks, 90 to 140 words. Mention why this fits the company only from the facts given; never invent facts or figures. End with the sender's name on its own line after 'Best wishes,'. Plain text only.",
        messages: [
          {
            role: "user",
            content: [
              `Club: ${input.club}`,
              `Company: ${input.company}${input.sector ? ` (${input.sector})` : ""}`,
              `Relationship: ${input.isPartner ? "existing partner (renewal or upgrade)" : "new prospect"}`,
              `Contact first name: ${first ?? "unknown"}`,
              `Package: ${input.lines.join("; ") || "to be confirmed"}`,
              input.news.length ? `Recent news about the company: ${input.news.join(" | ")}` : "",
              `Sender: ${input.from}`,
            ]
              .filter(Boolean)
              .join("\n"),
          },
        ],
      }),
    })
    if (!res.ok) return template
    const json = (await res.json()) as { content: { type: string; text?: string }[] }
    const text = json.content.find((c) => c.type === "text")?.text?.trim()
    return text && text.length > 40 ? text.slice(0, 3000) : template
  } catch {
    return template
  }
}
