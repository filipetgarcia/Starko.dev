"use server"

import { revalidatePath } from "next/cache"

import { logActivity } from "@/lib/activity"
import { totals, type Line } from "@/lib/proposals"
import { createAdminClient } from "@/lib/supabase/admin"

export type ReplyState = { ok: boolean; message: string } | null

async function find(token: string) {
  if (!/^[0-9a-f]{64}$/.test(token)) return null
  const { data } = await createAdminClient()
    .from("proposals")
    .select("id, organisation_id, deal_id, title, status, valid_until")
    .eq("token", token)
    .maybeSingle()
  return data
}

const clean = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max)

export async function respond(token: string, kind: "accept" | "decline" | "question", _prev: ReplyState, fd: FormData): Promise<ReplyState> {
  const p = await find(token)
  if (!p) return { ok: false, message: "This proposal isn't available any more." }
  if (p.status === "accepted" || p.status === "declined") return { ok: false, message: "This proposal already has an answer. Contact the club for changes." }
  const name = clean(fd.get("name"), 120)
  const note = clean(fd.get("note"), 2000)
  if (!name) return { ok: false, message: "Add your name." }
  if (kind === "accept" && fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm." }
  if (kind === "question" && !note) return { ok: false, message: "Write your question." }
  if (kind !== "question" && p.valid_until && p.valid_until < new Date().toISOString().slice(0, 10))
    return { ok: false, message: "This proposal has expired. Ask the club for an updated one." }

  const supabase = createAdminClient()
  const now = new Date().toISOString()
  if (kind !== "question") {
    await supabase
      .from("proposals")
      .update({ status: kind === "accept" ? "accepted" : "declined", responded_at: now, responder_name: name, response_note: note || null })
      .eq("id", p.id)
  }
  const body =
    kind === "accept"
      ? `Proposal accepted online by ${name}${note ? `: "${note}"` : ""}. Next: send the contract.`
      : kind === "decline"
        ? `Proposal declined online by ${name}${note ? `: "${note}"` : ""}`
        : `Question from ${name} on the proposal: "${note}"`
  await supabase.from("deal_activities").insert({ organisation_id: p.organisation_id, deal_id: p.deal_id, kind: "email", body, created_by: name })
  const { data: deal } = await supabase.from("deals").select("stage, partner_id").eq("id", p.deal_id).single()
  if (kind === "accept") {
    // Agreed in principle: the contract still has to be signed, so it moves to negotiating rather than won.
    // The accepted price becomes the deal's value, so the pipeline totals stay true.
    const { data: lines } = await supabase.from("proposal_lines").select("quantity, times, unit_price").eq("proposal_id", p.id)
    const { data: full } = await supabase.from("proposals").select("discount_pct").eq("id", p.id).single()
    const perYear = totals((lines ?? []) as Line[], full?.discount_pct ?? 0, 1).perYear
    if (deal && deal.stage !== "won")
      await supabase
        .from("deals")
        .update({
          stage: "negotiation",
          annual_value: Math.round(perYear * 100) / 100,
          next_step: "Send the contract for signature",
          next_step_due: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
          updated_at: now,
        })
        .eq("id", p.deal_id)
  } else if (kind === "question") {
    await supabase.from("deals").update({ next_step: `Reply to ${name}'s question on the proposal`, updated_at: now }).eq("id", p.deal_id)
  }
  await logActivity({
    org: p.organisation_id,
    actor: name,
    actorKind: "partner",
    action: `proposal.${kind}`,
    entity: "proposal",
    entityId: p.id,
    partnerId: deal?.partner_id,
    summary: kind === "accept" ? `Accepted proposal "${p.title}"` : kind === "decline" ? `Declined proposal "${p.title}"` : `Asked a question about "${p.title}"`,
  })
  revalidatePath(`/p/${token}`)
  revalidatePath(`/proposals/${p.id}`)
  revalidatePath(`/pipeline/${p.deal_id}`)
  return {
    ok: true,
    message:
      kind === "accept"
        ? "Thank you. The club has been told and will send the contract."
        : kind === "decline"
          ? "Thanks for letting us know."
          : "Sent. The club will get back to you.",
  }
}
