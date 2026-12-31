// Partner intelligence: news about partners and prospects, turned into signals and suggested actions.
// News comes from Google News search results (RSS). Claude classifies items when ANTHROPIC_API_KEY is set;
// otherwise keyword rules do it, so the feature works without a key.

import { clubSwitches } from "@/lib/ai-settings"
import { createAdminClient } from "@/lib/supabase/admin"

export type Signal = "funding" | "expansion" | "leadership" | "sponsorship" | "results" | "award" | "risk" | "other"

export const SIGNAL_LABELS: Record<Signal, string> = {
  funding: "Funding",
  expansion: "Expansion",
  leadership: "New leadership",
  sponsorship: "Sponsorship",
  results: "Results",
  award: "Award",
  risk: "Risk",
  other: "News",
}

export const SIGNAL_STYLE: Record<Signal, string> = {
  funding: "bg-emerald-50 text-emerald-800 border-emerald-200",
  expansion: "bg-sky-50 text-sky-800 border-sky-200",
  leadership: "bg-violet-50 text-violet-800 border-violet-200",
  sponsorship: "bg-amber-50 text-amber-800 border-amber-200",
  results: "bg-teal-50 text-teal-800 border-teal-200",
  award: "bg-yellow-50 text-yellow-800 border-yellow-200",
  risk: "bg-red-50 text-red-800 border-red-200",
  other: "bg-muted text-muted-foreground border-border",
}

type Company = { id: string; name: string; query: string; isPartner: boolean }
type NewsItem = { title: string; url: string; source: string | null; published_at: string | null }

const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim()

const tag = (xml: string, name: string) => {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"))
  return m ? decode(m[1]) : null
}

// Recent UK news mentioning the company, newest first.
export async function fetchNews(query: string, days = 45): Promise<NewsItem[]> {
  const q = `${query.includes('"') ? query : `"${query}"`} when:${days}d`
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-GB&gl=GB&ceid=GB:en`
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; StarkoBot/1.0)" }, cache: "no-store" })
  if (!res.ok) throw new Error(`News search returned ${res.status}`)
  const xml = await res.text()
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) ?? []
  return items
    .map((it) => {
      const source = tag(it, "source")
      let title = tag(it, "title") ?? ""
      // Google appends " - Source" to titles.
      if (source && title.endsWith(` - ${source}`)) title = title.slice(0, -(source.length + 3))
      const date = tag(it, "pubDate")
      return {
        title: title.slice(0, 300),
        url: (tag(it, "link") ?? "").slice(0, 1000),
        source,
        published_at: date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString() : null,
      }
    })
    .filter((i) => i.title && /^https:\/\//.test(i.url))
    .slice(0, 8)
}

const RULES: [Signal, RegExp][] = [
  ["risk", /\b(administration|administrators|insolven|redundanc|job cuts|layoffs?|losses|loss-making|fined|recall|lawsuit|sued|investigation|closure|to close|closing|collapse)/i],
  ["funding", /\b(raises?|raised|funding|investment round|series [a-f]\b|seed round|backed by|valuation|investor)/i],
  ["leadership", /\b(appoints?|appointed|new (ceo|chief|managing director|md|chair|head of)|chief executive|joins as|steps down|named (ceo|chair|head))/i],
  ["sponsorship", /\b(sponsor|sponsorship|partners? with|partnership with|ambassador|naming rights|kit deal|official partner)/i],
  ["expansion", /\b(plans? for (a )?new|planning application|restaurant plans|store plans|opens?|opening|new (store|shop|office|site|branch|showroom|headquarters|hq)|expan(ds|sion)|launch(es|ed)?|acquires?|acquisition|new jobs|creat(es|ing) \d+ jobs|hiring)/i],
  ["results", /\b(profits?|revenue|turnover|results|record year|sales (up|rise|grow))/i],
  ["award", /\b(award|awards|shortlisted|wins? best|named best|accolade)/i],
]

function suggest(signal: Signal, isPartner: boolean) {
  const s: Record<Signal, [string, string]> = {
    funding: ["Congratulate them, and explore a bigger package for next season", "Get in touch: new investment often comes with a marketing budget"],
    expansion: ["Offer an activation around their launch, such as a matchday takeover or hospitality for new staff", "Pitch local awareness around their opening: LED, screens and social"],
    leadership: ["Introduce yourself to the new leader and send the season delivery report", "New decision-maker: send a short intro and invite them to a match"],
    sponsorship: ["Check for category conflicts and whether their budget is moving elsewhere", "They're active in sponsorship: pitch a partnership with the club"],
    results: ["Good moment to talk about renewing or upgrading", "Strong results: approach them with a proposal"],
    award: ["Congratulate them, and offer a screen message or social post", "Congratulate them: a warm way to open a conversation"],
    risk: ["Check payments and contract risk, and speak to your contact", "Hold off for now and revisit later"],
    other: ["Worth a read before your next conversation", "Worth a read before you get in touch"],
  }
  return s[signal][isPartner ? 0 : 1]
}

// Stories where the company is only the setting (a crime in one of its shops, a celebrity seen there).
const NOISE = /\b(shoplift\w*|stole|stolen|theft|thief|robbed|robbery|jailed|spared jail|sentenced|court|police|arrested|stabb\w*|assault\w*|murder|crash|spotted|celebrity|recipe|i tried|i spent|taste test|ranked)\b/i

export function classifyByRules(title: string, isPartner: boolean) {
  const signal = RULES.find(([, re]) => re.test(title))?.[0] ?? "other"
  return { signal, summary: null as string | null, suggested_action: suggest(signal, isPartner), relevant: !NOISE.test(title) }
}

type Classified = { signal: Signal; summary: string | null; suggested_action: string; relevant: boolean }

async function classifyWithClaude(company: Company, items: NewsItem[], clubName: string, key: string | null): Promise<Classified[] | null> {
  if (!key || !items.length) return null
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 1500,
        system: `You help the commercial team at ${clubName}, a sports club, spot sponsorship opportunities and risks. ${company.name} is ${company.isPartner ? "a current partner (sponsor)" : "a prospect the club would like as a sponsor"}. For each headline decide: is it really about this company (not a namesake)? Which signal is it? Write a one-sentence plain-English summary and one specific suggested action for the club's partnerships team. British English. Never invent facts beyond the headline.`,
        tools: [
          {
            name: "classify",
            description: "Classify each headline, in the same order",
            input_schema: {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      relevant: { type: "boolean" },
                      signal: { type: "string", enum: Object.keys(SIGNAL_LABELS) },
                      summary: { type: "string" },
                      suggested_action: { type: "string" },
                    },
                    required: ["relevant", "signal", "summary", "suggested_action"],
                  },
                },
              },
              required: ["items"],
            },
          },
        ],
        tool_choice: { type: "tool", name: "classify" },
        messages: [{ role: "user", content: items.map((i, n) => `${n + 1}. ${i.title}${i.source ? ` (${i.source})` : ""}`).join("\n") }],
      }),
    })
    if (!res.ok) return null
    const json = (await res.json()) as { content: { type: string; input?: { items: Classified[] } }[] }
    const out = json.content.find((c) => c.type === "tool_use")?.input?.items
    return out && out.length === items.length ? out : null
  } catch {
    return null
  }
}

// Checks the news for the companies looked at least recently. Returns how many new items were found.
export async function refreshIntel(org: string, opts: { limit?: number; partnerId?: string; prospectId?: string } = {}) {
  const switches = await clubSwitches(org)
  if (!switches.news) return { checked: 0, found: 0, errors: [] as string[] }
  const aiKey = switches.ai ? (process.env.ANTHROPIC_API_KEY ?? null) : null
  const supabase = createAdminClient()
  const limit = opts.limit ?? 12
  const [{ data: orgRow }, partnersRes, prospectsRes] = await Promise.all([
    supabase.from("organisations").select("name").eq("id", org).single(),
    opts.prospectId
      ? Promise.resolve({ data: [] as { id: string; name: string; news_query: string | null; news_checked_at: string | null }[] })
      : supabase
          .from("partners")
          .select("id, name, news_query, news_checked_at")
          .eq("organisation_id", org)
          .eq("watch_news", true)
          .match(opts.partnerId ? { id: opts.partnerId } : {}),
    opts.partnerId
      ? Promise.resolve({ data: [] as { id: string; name: string; news_query: string | null; news_checked_at: string | null }[] })
      : supabase
          .from("prospects")
          .select("id, name, news_query, news_checked_at")
          .eq("organisation_id", org)
          .eq("watch_news", true)
          .is("partner_id", null)
          .match(opts.prospectId ? { id: opts.prospectId } : {}),
  ])
  const companies = [
    ...(partnersRes.data ?? []).map((p) => ({ ...p, isPartner: true })),
    ...(prospectsRes.data ?? []).map((p) => ({ ...p, isPartner: false })),
  ]
    .sort((a, b) => (a.news_checked_at ?? "").localeCompare(b.news_checked_at ?? ""))
    .slice(0, limit)

  let found = 0
  const errors: string[] = []
  // A few at a time, to be polite to the news service.
  for (let i = 0; i < companies.length; i += 4) {
    await Promise.all(
      companies.slice(i, i + 4).map(async (c) => {
        const company: Company = { id: c.id, name: c.name, query: c.news_query || c.name, isPartner: c.isPartner }
        try {
          const news = await fetchNews(company.query)
          const { data: seen } = await supabase
            .from("intel_items")
            .select("url")
            .eq("organisation_id", org)
            .in("url", news.map((n) => n.url).length ? news.map((n) => n.url) : ["-"])
          const fresh = news.filter((n) => !(seen ?? []).some((s) => s.url === n.url))
          const classified = (await classifyWithClaude(company, fresh, orgRow?.name ?? "the club", aiKey)) ?? fresh.map((n) => classifyByRules(n.title, company.isPartner))
          const rows = fresh
            .map((n, idx) => ({ n, c: classified[idx] }))
            .filter(({ c: cl }) => cl.relevant)
            .map(({ n, c: cl }) => ({
              organisation_id: org,
              partner_id: company.isPartner ? company.id : null,
              prospect_id: company.isPartner ? null : company.id,
              title: n.title,
              url: n.url,
              source: n.source,
              published_at: n.published_at,
              signal: cl.signal,
              summary: cl.summary,
              suggested_action: cl.suggested_action,
            }))
          if (rows.length) {
            await supabase.from("intel_items").upsert(rows, { onConflict: "organisation_id,url", ignoreDuplicates: true })
            found += rows.length
          }
        } catch (e) {
          errors.push(`${company.name}: ${e instanceof Error ? e.message : "failed"}`)
        }
        await supabase
          .from(company.isPartner ? "partners" : "prospects")
          .update({ news_checked_at: new Date().toISOString() })
          .eq("id", company.id)
      })
    )
  }
  return { checked: companies.length, found, errors }
}

// A short, editable message to open the conversation. Plain text for a mail draft.
export function draftMessage(item: { title: string; signal: Signal }, company: string, contactName: string | null, from: string, club: string) {
  const first = contactName?.split(" ")[0]
  const hello = first ? `Hi ${first},` : "Hi,"
  const lines: Record<Signal, string> = {
    funding: `I saw the news ("${item.title}"). Congratulations to you and the team, that's a big moment.`,
    expansion: `I saw the news ("${item.title}"). Exciting times, congratulations.`,
    leadership: `I saw the news ("${item.title}") and wanted to say hello.`,
    sponsorship: `I saw the news ("${item.title}"). Great to see ${company} backing sport.`,
    results: `I saw the news ("${item.title}"). Congratulations on a strong year.`,
    award: `Congratulations on the news ("${item.title}"). Well deserved.`,
    risk: `I hope all's well at ${company}. I wanted to check in.`,
    other: `I saw the news ("${item.title}") and thought of you.`,
  }
  return [
    hello,
    "",
    lines[item.signal],
    "",
    `If it would be useful, I'd love to grab 20 minutes to talk about how ${club} could help, or have you along to a match as our guest.`,
    "",
    "Best wishes,",
    from,
  ].join("\n")
}
