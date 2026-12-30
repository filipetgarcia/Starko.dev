"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import { addDays } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { getActionWorkspace } from "@/lib/workspace"

async function context() {
  const workspace = await getActionWorkspace()
  const org = workspace.organisation?.id
  if (!org) throw new Error("No workspace")
  return { org, user: workspace.displayName }
}

function refresh(activationId?: string) {
  revalidatePath("/activations")
  revalidatePath("/overview")
  revalidatePath("/partners")
  if (activationId) revalidatePath(`/activations/${activationId}`)
}

// Creates a plan for a partner from a playbook. Step dates count back from the activation date.
export async function createActivation(formData: FormData) {
  const { org, user } = await context()
  const supabase = createAdminClient()
  const partnerId = String(formData.get("partnerId") ?? "")
  const playbookId = String(formData.get("playbookId") ?? "") || null
  const fixtureId = String(formData.get("fixtureId") ?? "") || null
  let date = String(formData.get("date") ?? "")
  let title = String(formData.get("title") ?? "").trim()

  const { data: partner } = await supabase.from("partners").select("id, name").eq("id", partnerId).eq("organisation_id", org).maybeSingle()
  if (!partner) return

  if (fixtureId) {
    const { data: fixture } = await supabase.from("fixtures").select("kickoff").eq("id", fixtureId).eq("organisation_id", org).maybeSingle()
    if (!fixture) return
    date = date || fixture.kickoff.slice(0, 10)
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return

  const { data: playbook } = playbookId
    ? await supabase
        .from("playbooks")
        .select("id, name, playbook_steps(position, title, offset_days, owner, needs_proof)")
        .eq("id", playbookId)
        .eq("organisation_id", org)
        .maybeSingle()
    : { data: null }

  title = title || `${partner.name}: ${playbook?.name ?? "activation"}`

  const { data: activation, error } = await supabase
    .from("activations")
    .insert({
      organisation_id: org,
      partner_id: partner.id,
      fixture_id: fixtureId,
      playbook_id: playbook?.id ?? null,
      title: title.slice(0, 200),
      activation_date: date,
      owner_name: user,
    })
    .select("id")
    .single()
  if (error || !activation) return

  const steps = (playbook?.playbook_steps ?? []) as { position: number; title: string; offset_days: number; owner: string; needs_proof: boolean }[]
  if (steps.length) {
    await supabase.from("activation_steps").insert(
      steps.map((s) => ({
        organisation_id: org,
        activation_id: activation.id,
        position: s.position,
        title: s.title,
        due_date: addDays(date, s.offset_days),
        owner: s.owner,
        assignee: s.owner === "club" ? user : null,
        needs_proof: s.needs_proof,
      }))
    )
  }

  refresh()
  redirect(`/activations/${activation.id}`)
}

async function stepInOrg(org: string, stepId: string) {
  const { data } = await createAdminClient()
    .from("activation_steps")
    .select("id, activation_id")
    .eq("id", stepId)
    .eq("organisation_id", org)
    .maybeSingle()
  return data
}

async function syncStatus(activationId: string) {
  const supabase = createAdminClient()
  const { data: steps } = await supabase.from("activation_steps").select("done_at").eq("activation_id", activationId)
  const done = (steps ?? []).filter((s) => s.done_at).length
  const total = (steps ?? []).length
  const status = total && done === total ? "done" : done > 0 ? "in_progress" : "planned"
  await supabase.from("activations").update({ status }).eq("id", activationId).neq("status", "cancelled")
}

export async function toggleStep(formData: FormData) {
  const { org, user } = await context()
  const step = await stepInOrg(org, String(formData.get("stepId") ?? ""))
  if (!step) return
  const done = formData.get("done") === "1"
  await createAdminClient()
    .from("activation_steps")
    .update(done ? { done_at: new Date().toISOString(), done_by: user } : { done_at: null, done_by: null })
    .eq("id", step.id)
  await syncStatus(step.activation_id)
  refresh(step.activation_id)
}

export async function updateStep(formData: FormData) {
  const { org } = await context()
  const step = await stepInOrg(org, String(formData.get("stepId") ?? ""))
  if (!step) return
  const patch: Record<string, string | null> = {}
  const assignee = formData.get("assignee")
  const due = formData.get("due_date")
  const note = formData.get("note")
  if (assignee !== null) patch.assignee = String(assignee).trim() || null
  if (due !== null && /^\d{4}-\d{2}-\d{2}$/.test(String(due))) patch.due_date = String(due)
  if (note !== null) patch.note = String(note).trim().slice(0, 1000) || null
  await createAdminClient().from("activation_steps").update(patch).eq("id", step.id)
  refresh(step.activation_id)
}

export async function addStep(formData: FormData) {
  const { org, user } = await context()
  const activationId = String(formData.get("activationId") ?? "")
  const title = String(formData.get("title") ?? "").trim()
  const due = String(formData.get("due_date") ?? "")
  const owner = formData.get("owner") === "partner" ? "partner" : "club"
  if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return
  const supabase = createAdminClient()
  const { data: activation } = await supabase.from("activations").select("id").eq("id", activationId).eq("organisation_id", org).maybeSingle()
  if (!activation) return
  const { count } = await supabase.from("activation_steps").select("id", { count: "exact", head: true }).eq("activation_id", activationId)
  await supabase.from("activation_steps").insert({
    organisation_id: org,
    activation_id: activationId,
    position: (count ?? 0) + 1,
    title: title.slice(0, 300),
    due_date: due,
    owner,
    assignee: owner === "club" ? user : null,
  })
  await syncStatus(activationId)
  refresh(activationId)
}

export async function setActivationStatus(formData: FormData) {
  const { org } = await context()
  const id = String(formData.get("activationId") ?? "")
  const status = String(formData.get("status") ?? "")
  if (!["planned", "in_progress", "done", "cancelled"].includes(status)) return
  await createAdminClient().from("activations").update({ status }).eq("id", id).eq("organisation_id", org)
  refresh(id)
}

// Saves a finished plan's steps as a reusable playbook.
export async function saveAsPlaybook(formData: FormData) {
  const { org } = await context()
  const id = String(formData.get("activationId") ?? "")
  const name = String(formData.get("name") ?? "").trim()
  if (!name) return
  const supabase = createAdminClient()
  const { data: activation } = await supabase
    .from("activations")
    .select("activation_date, activation_steps(position, title, due_date, owner, needs_proof)")
    .eq("id", id)
    .eq("organisation_id", org)
    .maybeSingle()
  if (!activation) return
  const { data: playbook } = await supabase.from("playbooks").insert({ organisation_id: org, name: name.slice(0, 120) }).select("id").single()
  if (!playbook) return
  const base = new Date(`${activation.activation_date}T12:00:00Z`).getTime()
  const steps = (activation.activation_steps ?? []) as { position: number; title: string; due_date: string; owner: string; needs_proof: boolean }[]
  if (steps.length) {
    await supabase.from("playbook_steps").insert(
      steps.map((s) => ({
        playbook_id: playbook.id,
        position: s.position,
        title: s.title,
        offset_days: Math.round((new Date(`${s.due_date}T12:00:00Z`).getTime() - base) / 86_400_000),
        owner: s.owner,
        needs_proof: s.needs_proof,
      }))
    )
  }
  refresh(id)
}
