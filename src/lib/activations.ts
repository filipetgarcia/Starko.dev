import { createAdminClient } from "@/lib/supabase/admin"

export type ActivationStep = {
  id: string
  position: number
  title: string
  due_date: string
  owner: "club" | "partner"
  assignee: string | null
  needs_proof: boolean
  done_at: string | null
  done_by: string | null
  note: string | null
}

export type ActivationSummary = {
  id: string
  title: string
  activation_date: string
  status: "planned" | "in_progress" | "done" | "cancelled"
  owner_name: string | null
  partner: { id: string; name: string } | null
  fixture: { opponent: string; kickoff: string } | null
  playbook: { name: string } | null
  total: number
  done: number
  overdue: number
  nextStep: ActivationStep | null
}

export async function getPlaybooks(organisationId: string) {
  const { data, error } = await createAdminClient()
    .from("playbooks")
    .select("id, name, description, playbook_steps(id, position, title, offset_days, owner, needs_proof)")
    .eq("organisation_id", organisationId)
    .order("name")
  if (error) throw new Error(error.message)
  return (data ?? []).map((p) => ({
    ...p,
    playbook_steps: [...((p.playbook_steps ?? []) as {
      id: string
      position: number
      title: string
      offset_days: number
      owner: "club" | "partner"
      needs_proof: boolean
    }[])].sort((a, b) => a.position - b.position),
  }))
}

export async function getActivations(organisationId: string, today: string) {
  const { data, error } = await createAdminClient()
    .from("activations")
    .select(
      "id, title, activation_date, status, owner_name, partners(id, name), fixtures(opponent, kickoff), playbooks(name), activation_steps(id, position, title, due_date, owner, assignee, needs_proof, done_at, done_by, note)"
    )
    .eq("organisation_id", organisationId)
    .order("activation_date")
  if (error) throw new Error(error.message)

  return (data ?? []).map((row) => {
    const r = row as unknown as Omit<ActivationSummary, "partner" | "fixture" | "playbook" | "total" | "done" | "overdue" | "nextStep"> & {
      partners: ActivationSummary["partner"]
      fixtures: ActivationSummary["fixture"]
      playbooks: ActivationSummary["playbook"]
      activation_steps: ActivationStep[]
    }
    const steps = [...r.activation_steps].sort((a, b) => a.position - b.position)
    const open = steps.filter((s) => !s.done_at)
    return {
      id: r.id,
      title: r.title,
      activation_date: r.activation_date,
      status: r.status,
      owner_name: r.owner_name,
      partner: r.partners,
      fixture: r.fixtures,
      playbook: r.playbooks,
      total: steps.length,
      done: steps.length - open.length,
      overdue: open.filter((s) => s.due_date < today).length,
      nextStep: open.sort((a, b) => a.due_date.localeCompare(b.due_date))[0] ?? null,
    } satisfies ActivationSummary
  })
}

export async function getActivation(organisationId: string, id: string) {
  const { data, error } = await createAdminClient()
    .from("activations")
    .select(
      "id, title, activation_date, status, owner_name, notes, partner_id, partners(id, name, contact_name), fixtures(opponent, kickoff), playbooks(name), activation_steps(id, position, title, due_date, owner, assignee, needs_proof, done_at, done_by, note)"
    )
    .eq("organisation_id", organisationId)
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const r = data as unknown as {
    id: string
    title: string
    activation_date: string
    status: ActivationSummary["status"]
    owner_name: string | null
    notes: string | null
    partner_id: string
    partners: { id: string; name: string; contact_name: string | null } | null
    fixtures: { opponent: string; kickoff: string } | null
    playbooks: { name: string } | null
    activation_steps: ActivationStep[]
  }
  return { ...r, steps: [...r.activation_steps].sort((a, b) => a.position - b.position || a.due_date.localeCompare(b.due_date)) }
}
