// The clause library: the club's approved contract wording, so every contract says the same thing
// the same way. Contracts keep their own copy of each clause.

import { createAdminClient } from "@/lib/supabase/admin"

export const TOPICS = {
  general: "General",
  rights: "Rights and delivery",
  payment: "Fees and payment",
  exclusivity: "Exclusivity",
  brand: "Brand and approvals",
  term: "Term and ending the contract",
  data: "Data and confidentiality",
  other: "Other",
} as const
export type Topic = keyof typeof TOPICS
export const isTopic = (t: string): t is Topic => t in TOPICS

export type Clause = { id: string; title: string; body: string; topic: Topic; include_by_default: boolean; position: number; updated_by: string | null; updated_at: string }
export type ContractClause = { id: string; clause_id: string | null; title: string; body: string; position: number }

export const CLAUSE_COLUMNS = "id, title, body, topic, include_by_default, position, updated_by, updated_at"

// Whitespace differences don't count as a change in wording.
const norm = (s: string) => s.replace(/\s+/g, " ").trim()
export const sameWording = (a: string, b: string) => norm(a) === norm(b)

export async function getClauses(org: string) {
  const { data } = await createAdminClient().from("clauses").select(CLAUSE_COLUMNS).eq("organisation_id", org).order("position").order("title")
  return (data ?? []) as Clause[]
}

// Copies the library's default clauses into a contract that has none yet.
export async function addDefaultClauses(org: string, contractId: string) {
  const supabase = createAdminClient()
  const { count } = await supabase.from("contract_clauses").select("id", { count: "exact", head: true }).eq("contract_id", contractId)
  if (count) return 0
  const library = (await getClauses(org)).filter((c) => c.include_by_default)
  if (!library.length) return 0
  await supabase.from("contract_clauses").insert(
    library.map((c, i) => ({ organisation_id: org, contract_id: contractId, clause_id: c.id, title: c.title, body: c.body, position: i }))
  )
  return library.length
}

// Fills the contract's details into a clause: {partner}, {club}, {start}, {end}, {fee}.
export function fillClause(body: string, values: Record<string, string>) {
  return body.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m)
}
