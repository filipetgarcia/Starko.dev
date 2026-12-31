import { cache } from "react"
import { setRequestSport, setRequestTz } from "@/lib/tz"
import { connection } from "next/server"

import { initials as toInitials } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export type Role = "owner" | "admin" | "editor" | "viewer"

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
}

export const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including the team and settings.",
  admin: "Everything, including the team and settings.",
  editor: "Adds and changes partners, deliverables, assets and proof.",
  viewer: "Sees everything, changes nothing.",
}

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 }
export const atLeast = (role: Role, min: Role) => RANK[role] >= RANK[min]

export type Workspace = {
  displayName: string
  email: string
  initials: string
  role: Role
  userId: string | null
  // "demo": no login, everyone sees the demo club. "required": sign-in and an invite needed.
  authMode: "demo" | "required"
  signedIn: boolean
  organisation: { id: string; name: string; slug: string; currency: string; timezone: string; sport?: string } | null
}

export const authRequired = () => process.env.AUTH_MODE === "required"

const DEMO_SLUG = process.env.DEMO_ORG_SLUG ?? "riverside-fc"
const DEMO_USER = { displayName: "Sam Okafor", email: "sam@riversidefc.example", initials: "SO" }

// The demo club rarely changes, so its lookup is kept for a few minutes instead of being
// repeated before every page. (Only in demo mode; signed-in users are always checked.)
let demoOrg: { value: Workspace["organisation"]; until: number } | null = null

async function loadDemo(): Promise<Workspace> {
  let organisation = demoOrg && demoOrg.until > Date.now() ? demoOrg.value : undefined
  if (organisation === undefined) {
    const { data, error } = await createAdminClient()
      .from("organisations")
      .select("id, name, slug, currency, timezone, sport")
      .eq("slug", DEMO_SLUG)
      .maybeSingle()
    if (error) throw new Error(error.message)
    organisation = data
    if (data) demoOrg = { value: data, until: Date.now() + 5 * 60_000 }
  }
  return { ...DEMO_USER, role: "owner", userId: null, authMode: "demo", signedIn: true, organisation }
}

async function loadSignedIn(): Promise<Workspace> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  const user = data.user
  const empty: Workspace = {
    displayName: "",
    email: "",
    initials: "",
    role: "viewer",
    userId: null,
    authMode: "required",
    signedIn: false,
    organisation: null,
  }
  if (!user) return empty

  // Accounts with two-step verification must finish it before they see anything.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") return empty

  const admin = createAdminClient()
  let { data: memberships } = await admin
    .from("memberships")
    .select("role, display_name, organisations(id, name, slug, currency, timezone, sport)")
    .eq("user_id", user.id)
    .order("created_at")

  // Someone invited after they first signed in (e.g. with Microsoft): use up the invite now.
  if (!memberships?.length && user.email && user.email_confirmed_at) {
    const { data: invites } = await admin.from("invites").select("*").ilike("email", user.email)
    if (invites?.length) {
      await admin.from("memberships").upsert(
        invites.map((i) => ({
          organisation_id: i.organisation_id,
          user_id: user.id,
          role: i.role,
          display_name: i.display_name,
        })),
        { onConflict: "organisation_id,user_id", ignoreDuplicates: true }
      )
      await admin.from("invites").delete().ilike("email", user.email)
      ;({ data: memberships } = await admin
        .from("memberships")
        .select("role, display_name, organisations(id, name, slug, currency, timezone, sport)")
        .eq("user_id", user.id)
        .order("created_at"))
    }
  }

  const first = memberships?.[0]
  const org = first?.organisations as unknown as Workspace["organisation"]
  const name = first?.display_name || (user.user_metadata?.full_name as string | undefined) || user.email || "You"
  return {
    displayName: name,
    email: user.email ?? "",
    initials: toInitials(name),
    role: (first?.role as Role) ?? "viewer",
    userId: user.id,
    authMode: "required",
    signedIn: true,
    organisation: org ?? null,
  }
}

const loadWorkspace = () => (authRequired() ? loadSignedIn() : loadDemo())

// For pages: connection() marks the page as dynamic so it always reads fresh data.
export const getWorkspace = cache(async (): Promise<Workspace> => {
  await connection()
  const w = await loadWorkspace()
  // Every date on the page then shows in the club's time zone.
  setRequestTz(w.organisation?.timezone)
  setRequestSport(w.organisation?.sport)
  return w
})

export class PermissionError extends Error {}

// For server actions. connection() is for rendering only: inside an action it never resolves.
// Every club-side action changes data, so viewers are turned away here.
export const getActionWorkspace = cache(async (min: Role = "editor"): Promise<Workspace> => {
  const w = await loadWorkspace()
  if (!w.signedIn || !w.organisation) throw new PermissionError("Please sign in again.")
  setRequestTz(w.organisation.timezone)
  setRequestSport(w.organisation.sport)
  if (!atLeast(w.role, min)) {
    throw new PermissionError(
      min === "editor" ? "Your role can view but not change things." : "Only admins can do that."
    )
  }
  return w
})
