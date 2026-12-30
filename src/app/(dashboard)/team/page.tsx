import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, inputClass, PageHeader, Section, selectClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { fmtDate } from "@/lib/format"
import { createAdminClient } from "@/lib/supabase/admin"
import { atLeast, getWorkspace, ROLE_HELP, ROLE_LABELS, type Role } from "@/lib/workspace"

import { changeRole, inviteMember, removeMember, revokeInvite } from "./actions"

export const metadata: Metadata = { title: "Team" }

const ROLE_ORDER: Role[] = ["owner", "admin", "editor", "viewer"]

function RoleSelect({ value, allowOwner }: { value: Role; allowOwner: boolean }) {
  return (
    <select name="role" defaultValue={value} className={selectClass}>
      {ROLE_ORDER.filter((r) => allowOwner || r !== "owner" || value === "owner").map((r) => (
        <option key={r} value={r}>
          {ROLE_LABELS[r]}
        </option>
      ))}
    </select>
  )
}

export default async function TeamPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase.from("memberships").select("user_id, role, display_name, created_at").eq("organisation_id", org).order("created_at"),
    supabase.from("invites").select("email, role, display_name, invited_by, created_at").eq("organisation_id", org).order("created_at"),
  ])
  // One lookup for everyone's email, rather than one per person.
  const emails = new Map<string, string>()
  if (members?.length) {
    const { data } = await supabase.auth.admin.listUsers({ perPage: 1000 })
    const ids = new Set(members.map((m) => m.user_id))
    for (const u of data?.users ?? []) if (ids.has(u.id) && u.email) emails.set(u.id, u.email)
  }
  const canManage = atLeast(workspace.role, "admin")
  const isOwner = workspace.role === "owner"

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Team" description="Who can use this workspace, and what they can do." />

      {workspace.authMode === "demo" && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Demo mode: login is off, so invites are saved but nobody needs them yet. They start working when AUTH_MODE is set to
          required.
        </p>
      )}

      <Section title="Roles">
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          {ROLE_ORDER.map((r) => (
            <li key={r}>
              <span className="font-medium">{ROLE_LABELS[r]}</span>{" "}
              <span className="text-muted-foreground">{ROLE_HELP[r]}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="People" description={`${members?.length ?? 0} with access`} flush>
        {members?.length ? (
          <ul className="divide-y">
            {members.map((m) => (
              <li key={m.user_id} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {m.display_name || emails.get(m.user_id) || "Unnamed"}
                    {m.user_id === workspace.userId && <span className="text-muted-foreground"> (you)</span>}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {emails.get(m.user_id)} · joined {fmtDate(m.created_at)}
                  </p>
                </div>
                {canManage && m.user_id !== workspace.userId ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <ActionForm action={changeRole.bind(null, m.user_id)} submitLabel="Save" variant="outline" className="flex items-center gap-2">
                      <RoleSelect value={m.role as Role} allowOwner={isOwner} />
                    </ActionForm>
                    {(m.role !== "owner" || isOwner) && (
                      <form action={removeMember}>
                        <input type="hidden" name="userId" value={m.user_id} />
                        <Button type="submit" size="sm" variant="ghost" className="text-destructive">
                          Remove
                        </Button>
                      </form>
                    )}
                  </div>
                ) : (
                  <span className="text-sm text-muted-foreground">{ROLE_LABELS[m.role as Role]}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nobody has signed in yet.</Empty>
        )}
      </Section>

      <Section title="Invites waiting" description="They join as soon as they create an account with this email." flush>
        {invites?.length ? (
          <ul className="divide-y">
            {invites.map((i) => (
              <li key={i.email} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{i.display_name || i.email}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {i.email} · {ROLE_LABELS[i.role as Role]}
                    {i.invited_by && ` · invited by ${i.invited_by}`}
                  </p>
                </div>
                {canManage && (
                  <form action={revokeInvite}>
                    <input type="hidden" name="email" value={i.email} />
                    <Button type="submit" size="sm" variant="ghost">
                      Cancel invite
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>No invites waiting.</Empty>
        )}
      </Section>

      {canManage && (
        <Section title="Invite someone" description="Only invited emails can create an account.">
          <ActionForm action={inviteMember} submitLabel="Invite" resetOnSuccess>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Field label="Email">
                <input name="email" type="email" required className={inputClass} />
              </Field>
              <Field label="Name">
                <input name="name" className={inputClass} />
              </Field>
              <Field label="Role">
                <RoleSelect value="editor" allowOwner={isOwner} />
              </Field>
            </div>
          </ActionForm>
        </Section>
      )}
    </div>
  )
}
