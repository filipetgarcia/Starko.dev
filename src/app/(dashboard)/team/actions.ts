"use server"

import { revalidatePath } from "next/cache"

import type { FormState } from "@/components/action-form"
import { email as readEmail, str } from "@/lib/form-values"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getActionWorkspace, type Role } from "@/lib/workspace"

const ROLES = new Set<Role>(["owner", "admin", "editor", "viewer"])

async function admin() {
  const w = await getActionWorkspace("admin")
  return { org: w.organisation!.id, me: w }
}

async function ownerCount(org: string) {
  const { count } = await createAdminClient()
    .from("memberships")
    .select("user_id", { count: "exact", head: true })
    .eq("organisation_id", org)
    .eq("role", "owner")
  return count ?? 0
}

export async function inviteMember(_prev: FormState, formData: FormData): Promise<FormState> {
  const { org, me } = await admin()
  const em = readEmail(formData, "email")
  if (!em.ok || !em.value) return { ok: false, message: "Enter a valid email." }
  const role = str(formData, "role", 10) as Role
  if (!ROLES.has(role)) return { ok: false, message: "Choose a role." }
  if (role === "owner" && me.role !== "owner") return { ok: false, message: "Only an owner can invite another owner." }

  const supabase = createAdminClient()
  const { error } = await supabase.from("invites").upsert(
    {
      email: em.value,
      organisation_id: org,
      role,
      display_name: str(formData, "name", 80) || null,
      invited_by: me.displayName,
    },
    { onConflict: "email,organisation_id" }
  )
  if (error) return { ok: false, message: "Couldn't save the invite. Try again." }
  revalidatePath("/team")
  return { ok: true, message: `Invited. Ask them to open Starko's sign-up page and use ${em.value}.` }
}

export async function revokeInvite(formData: FormData) {
  const { org } = await admin()
  await createAdminClient()
    .from("invites")
    .delete()
    .eq("organisation_id", org)
    .eq("email", String(formData.get("email") ?? ""))
  revalidatePath("/team")
}

export async function changeRole(userId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { org, me } = await admin()
  const role = str(formData, "role", 10) as Role
  if (!ROLES.has(role)) return { ok: false, message: "Choose a role." }
  const supabase = createAdminClient()
  const { data: target } = await supabase
    .from("memberships")
    .select("role")
    .eq("organisation_id", org)
    .eq("user_id", userId)
    .maybeSingle()
  if (!target) return { ok: false, message: "They're no longer in the team." }
  if ((role === "owner" || target.role === "owner") && me.role !== "owner") {
    return { ok: false, message: "Only an owner can change an owner." }
  }
  if (target.role === "owner" && role !== "owner" && (await ownerCount(org)) <= 1) {
    return { ok: false, message: "There must always be at least one owner." }
  }
  await supabase.from("memberships").update({ role }).eq("organisation_id", org).eq("user_id", userId)
  revalidatePath("/team")
  return { ok: true, message: "Saved." }
}

export async function removeMember(formData: FormData) {
  const { org, me } = await admin()
  const userId = String(formData.get("userId") ?? "")
  const supabase = createAdminClient()
  const { data: target } = await supabase
    .from("memberships")
    .select("role")
    .eq("organisation_id", org)
    .eq("user_id", userId)
    .maybeSingle()
  if (!target) return
  if (target.role === "owner" && (!atLeast(me.role, "owner") || (await ownerCount(org)) <= 1)) return
  await supabase.from("memberships").delete().eq("organisation_id", org).eq("user_id", userId)
  revalidatePath("/team")
}
