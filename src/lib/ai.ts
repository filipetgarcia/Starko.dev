// Turns an incoming email into a summary, suggested actions and a draft reply.
// Uses Claude when ANTHROPIC_API_KEY is set and the club allows AI; otherwise falls back to simple rules so the demo still works.

export type InboxContext = {
  clubName: string
  userName: string
  today: string
  partners: { name: string; contact_name: string | null; contact_email: string | null }[]
  fixtures: { opponent: string; date: string }[]
  partnerContext?: {
    name: string
    allocations: { label: string; remaining: number; total: number }[]
    openObligations: { title: string; due_date: string }[]
    liveAssets: { title: string; channel: string | null }[]
  } | null
}

export type SuggestedAction = {
  kind: "task" | "obligation" | "allocation_request" | "asset_request" | "activation"
  title: string
  detail?: string | null
  due_date?: string | null
  fixture_opponent?: string | null
  quantity?: number | null
}

export type EmailAnalysis = {
  category: "partner" | "league" | "internal" | "prospect" | "other"
  partner_name: string | null
  summary: string
  actions: SuggestedAction[]
  draft_reply: string
  processed_by: string
}

const SCHEMA = {
  type: "object",
  properties: {
    category: { type: "string", enum: ["partner", "league", "internal", "prospect", "other"] },
    partner_name: { type: ["string", "null"], description: "Exact partner name from the list, or null" },
    summary: { type: "string", description: "One or two plain sentences: what the sender wants and by when" },
    actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["task", "obligation", "allocation_request", "asset_request", "activation"] },
          title: { type: "string" },
          detail: { type: ["string", "null"] },
          due_date: { type: ["string", "null"], description: "YYYY-MM-DD" },
          fixture_opponent: { type: ["string", "null"], description: "Opponent name from the fixtures list" },
          quantity: { type: ["integer", "null"] },
        },
        required: ["kind", "title"],
      },
    },
    draft_reply: { type: "string", description: "Reply email body, signed with the user's first name" },
  },
  required: ["category", "partner_name", "summary", "actions", "draft_reply"],
}

function systemPrompt(ctx: InboxContext) {
  return `You are the commercial operations assistant for ${ctx.clubName}, a sports club. You read emails sent to the commercial team and file them.
Today is ${ctx.today}. The user is ${ctx.userName}.

Action kinds:
- allocation_request: the sender asks for tickets, hospitality, parking etc. Set quantity and fixture_opponent.
- asset_request: artwork or files need to be sent, replaced or collected.
- obligation: a new deliverable the club must deliver (e.g. a league requirement or contract item), with a due date.
- activation: a partner activation needs planning (appearance, takeover, event).
- task: anything else someone at the club must do.

Rules: only suggest actions the email actually calls for. Use exact partner names and fixture opponents from the lists. Dates must be real dates in YYYY-MM-DD.
The draft reply must be short, warm and professional British English. Never promise anything you can't see in the context (for example, only confirm tickets if enough remain; otherwise say you'll check). Don't invent facts like times or prices: say you'll confirm.

Partners: ${ctx.partners.map((p) => `${p.name} (${p.contact_name ?? "?"}, ${p.contact_email ?? "?"})`).join("; ")}
Upcoming home fixtures: ${ctx.fixtures.map((f) => `${f.opponent} on ${f.date}`).join("; ") || "none"}
${
  ctx.partnerContext
    ? `Context for ${ctx.partnerContext.name}: allocations ${ctx.partnerContext.allocations.map((a) => `${a.label} ${a.remaining}/${a.total} left`).join(", ") || "none"}; open obligations ${ctx.partnerContext.openObligations.map((o) => `${o.title} due ${o.due_date}`).join(", ") || "none"}; live assets ${ctx.partnerContext.liveAssets.map((a) => a.title).join(", ") || "none"}.`
    : ""
}`
}

export async function analyseEmail(
  email: { from_name: string | null; from_email: string; subject: string; body: string },
  ctx: InboxContext,
  key: string | null
): Promise<EmailAnalysis> {
  if (!key) return ruleBased(email, ctx)

  const model = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5"
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model,
        max_tokens: 2000,
        system: systemPrompt(ctx),
        tools: [{ name: "file_email", description: "File the email with a summary, actions and draft reply", input_schema: SCHEMA }],
        tool_choice: { type: "tool", name: "file_email" },
        messages: [
          {
            role: "user",
            content: `From: ${email.from_name ?? ""} <${email.from_email}>\nSubject: ${email.subject}\n\n${email.body}`,
          },
        ],
      }),
    })
    if (!res.ok) throw new Error(`Anthropic API ${res.status}`)
    const json = (await res.json()) as { content: { type: string; input?: Omit<EmailAnalysis, "processed_by"> }[] }
    const out = json.content.find((c) => c.type === "tool_use")?.input
    if (!out) throw new Error("No tool output")
    return { ...out, actions: (out.actions ?? []).slice(0, 8), processed_by: model }
  } catch (error) {
    console.error("AI inbox failed, using rules instead:", error)
    return ruleBased(email, ctx)
  }
}

// Fallback: keyword rules. Good enough to demo the flow without an API key.
function ruleBased(
  email: { from_name: string | null; from_email: string; subject: string; body: string },
  ctx: InboxContext
): EmailAnalysis {
  const text = `${email.subject}\n${email.body}`.toLowerCase()
  const domain = email.from_email.split("@")[1] ?? ""
  const partner =
    ctx.partners.find((p) => p.contact_email && p.contact_email.toLowerCase() === email.from_email.toLowerCase()) ??
    ctx.partners.find((p) => p.contact_email?.split("@")[1] === domain) ??
    ctx.partners.find((p) => text.includes(p.name.toLowerCase().split(" ")[0])) ??
    null
  const league = /\b(efl|league|premiership|compliance|matchday pack)\b/.test(text) && !partner
  // Only name a match the email actually mentions; for league packs, the next home match.
  const mentioned = ctx.fixtures.find((f) => text.includes(f.opponent.toLowerCase().split(" ")[0])) ?? null

  const fixture = mentioned ?? (league ? (ctx.fixtures[0] ?? null) : null)
  const firstName = email.from_name?.split(" ")[0] ?? "there"
  const me = ctx.userName.split(" ")[0]
  const actions: SuggestedAction[] = []

  const qty = text.match(/(\d+)\s*(more\s+)?(tickets|seats|passes)/)
  if (qty) {
    actions.push({
      kind: "allocation_request",
      title: `${qty[1]} ${qty[3]} for ${partner?.name ?? email.from_name ?? "sender"}`,
      quantity: Number(qty[1]),
      fixture_opponent: fixture?.opponent ?? null,
      detail: "Requested by email",
    })
  }
  if (/(video|artwork|logo|upload|file|asset|creative)/.test(text)) {
    actions.push({
      kind: "asset_request",
      title: partner ? `Collect new artwork from ${partner.name} via the hub` : "Collect artwork",
      due_date: fixture ? fixture.date : null,
      detail: "Mentioned in email",
    })
  }
  if (league) {
    actions.push({
      kind: "obligation",
      title: "League partner LED rotation and in-bowl logo",
      due_date: fixture?.date ?? null,
      fixture_opponent: fixture?.opponent ?? null,
      detail: "From league matchday pack",
    })
    actions.push({ kind: "task", title: "Upload playout logs within 48 hours of full time", due_date: fixture ? addDays(fixture.date, 2) : null })
  }
  if (/(what time|arrive|bring the car|security|registration|parking)/.test(text)) {
    actions.push({ kind: "task", title: "Confirm arrival time and security details", due_date: fixture ? addDays(fixture.date, -2) : null })
  }
  if (/(appearance|takeover|event|launch)/.test(text) && partner) {
    actions.push({ kind: "activation", title: `Plan activation for ${partner.name}`, detail: "Raised by email" })
  }
  if (!actions.length) actions.push({ kind: "task", title: `Reply to ${email.from_name ?? email.from_email}` })

  const ticketLine = partner && qty
    ? (() => {
        const tickets = ctx.partnerContext?.allocations.find((a) => /ticket/i.test(a.label))
        return tickets && tickets.remaining >= Number(qty[1])
          ? `Happy to help with the ${qty[1]} tickets${fixture ? ` for ${fixture.opponent}` : ""}. I've logged the request and will confirm shortly.`
          : `I'll check what we can do on the tickets and come back to you.`
      })()
    : null
  const assetLine = /(video|artwork|upload)/.test(text) && partner
    ? "Thanks for the new artwork. Once it's in the hub I'll check it against the spec and get it scheduled."
    : null
  const body = league
    ? `Thanks for sending this over. We'll make sure the requirements are in place and upload the playout logs after the match.`
    : [ticketLine, assetLine, !ticketLine && !assetLine ? "Thanks for getting in touch. I'll look into this and come back to you shortly." : null]
        .filter(Boolean)
        .join("\n\n")

  return {
    category: league ? "league" : partner ? "partner" : "other",
    partner_name: partner?.name ?? null,
    summary: `${email.from_name ?? email.from_email} ${league ? "sent league requirements" : "wrote about"}: ${email.subject}.`,
    actions,
    draft_reply: `Hi ${firstName},\n\n${body}\n\nBest,\n${me}`,
    processed_by: "rules",
  }
}

function addDays(iso: string, days: number) {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
