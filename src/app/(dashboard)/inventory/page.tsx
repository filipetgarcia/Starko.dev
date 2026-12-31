import type { Metadata } from "next"

import { ActionForm, Field } from "@/components/action-form"
import { Empty, inputClass, PageHeader, Section, selectClass } from "@/components/page-header"
import { PLACEMENT_LABELS } from "@/lib/contracts"
import Link from "next/link"

import { fmtDate, fmtDay } from "@/lib/format"
import { freeOf, getInventoryPicture, unitLabel } from "@/lib/inventory"
import { currencySymbol, formatMoney } from "@/lib/money"
import { createAdminClient } from "@/lib/supabase/admin"
import { ALLOCATION_RATE_KEYS, getRates, PLACEMENT_RATE_KEYS } from "@/lib/valuation"
import { getWorkspace } from "@/lib/workspace"

import { createItem, deleteItem, updateItem } from "../contracts/actions"
import { saveRates } from "./actions"

export const metadata: Metadata = { title: "Inventory" }

type Item = { id: string; name: string; placement: string | null; unit: string; capacity_per_match: number; notes: string | null; rate: number | null }

function ItemFields({ i, currency }: { i?: Item; currency: string }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Field label="Name">
        <input name="name" required defaultValue={i?.name} placeholder="e.g. LED rotation slots (30s)" className={inputClass} />
      </Field>
      <Field label="Placement">
        <select name="placement" defaultValue={i?.placement ?? "led"} className={selectClass}>
          {Object.entries(PLACEMENT_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Available each match">
        <input name="capacity_per_match" type="number" min={1} required defaultValue={i?.capacity_per_match ?? ""} className={inputClass} />
      </Field>
      <Field label="Counted in">
        <input name="unit" defaultValue={i?.unit ?? "slots"} placeholder="slots, minutes, boxes" className={inputClass} />
      </Field>
      <Field label={`Rate per unit, each match (${currencySymbol(currency)})`} hint="Used for valuation and proposals">
        <input name="rate" inputMode="decimal" defaultValue={i?.rate ?? ""} className={inputClass} />
      </Field>
    </div>
  )
}

export default async function InventoryPage() {
  const workspace = await getWorkspace()
  const org = workspace.organisation!.id
  const supabase = createAdminClient()
  const currency = workspace.organisation!.currency
  const [{ data: itemsData }, picture, rates] = await Promise.all([
    supabase.from("inventory_items").select("id, name, placement, unit, capacity_per_match, notes, rate").eq("organisation_id", org).order("name"),
    getInventoryPicture(org),
    getRates(org),
  ])
  const items = (itemsData ?? []) as Item[]
  const fixtures = picture.fixtures
  const pics = new Map(picture.items.map((p) => [p.id, p]))
  const holds = picture.items.flatMap((p) => p.holds.map((h) => ({ ...h, item: p.name, unit: p.unit, free: freeOf(p) })))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description="What the club has to sell each match, and how much of it contracts already use. Link rights to inventory on each contract."
      />

      <Section
        title="Sold vs available, next home matches"
        description="Each cell shows what's sold out of what's available, plus what's pencilled in by proposals that are out with prospects. Hover for which partners use it."
        flush
      >
        {items.length && fixtures?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40 text-left">
                  <th className="min-w-44 p-3 font-medium">Inventory</th>
                  {fixtures.map((f) => (
                    <th key={f.id} className="min-w-28 p-3 font-normal">
                      <span className="block font-medium">{f.opponent}</span>
                      <span className="text-xs text-muted-foreground">{fmtDay(f.kickoff)}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-b last:border-0">
                    <td className="p-3">
                      <span className="block font-medium">{i.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {i.capacity_per_match} {i.unit} a match
                      </span>
                    </td>
                    {fixtures.map((f) => {
                      const pic = pics.get(i.id)
                      const cell = pic?.sold.get(f.id)
                      const used = cell?.used ?? 0
                      const held = pic?.held ?? 0
                      const pct = Math.min(100, (used / i.capacity_per_match) * 100)
                      const heldPct = Math.max(0, Math.min(100 - pct, (held / i.capacity_per_match) * 100))
                      const over = used > i.capacity_per_match
                      const tight = !over && used + held > i.capacity_per_match
                      return (
                        <td key={f.id} className="p-3 align-top" title={cell ? [...cell.partners].join(", ") : "Nothing sold"}>
                          <span className={`tabular-nums ${over ? "font-medium text-destructive" : ""}`}>
                            {used}/{i.capacity_per_match}
                          </span>
                          <span className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-muted">
                            <span className={`block h-full ${over ? "bg-destructive" : "bg-primary"}`} style={{ width: `${pct}%` }} />
                            <span className="block h-full bg-amber-400" style={{ width: `${heldPct}%` }} />
                          </span>
                          <span className={`mt-1 block text-xs ${tight ? "text-amber-700" : "text-muted-foreground"}`}>
                            {over
                              ? `${used - i.capacity_per_match} oversold`
                              : held
                                ? tight
                                  ? `${held} pencilled in, ${used + held - i.capacity_per_match} too many`
                                  : `${i.capacity_per_match - used - held} free, ${held} pencilled in`
                                : `${i.capacity_per_match - used} left`}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>{items.length ? "No upcoming home matches in Fixtures." : "Add your inventory below to see what's left to sell."}</Empty>
        )}
      </Section>

      <Section
        title="Pencilled in"
        description="Proposals that are out with prospects, accepted proposals and draft contracts. They stop counting here once they're declined, expire or the contract is signed."
        flush
      >
        {holds.length ? (
          <ul className="divide-y">
            {holds.map((h) => (
              <li key={`${h.proposalId}-${h.itemId}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <Link href={h.kind === "contract" ? `/contracts/${h.proposalId}` : `/proposals/${h.proposalId}`} className="font-medium hover:underline">
                    {h.company}: {h.units} {unitLabel(h.units, h.unit)} of {h.item}
                  </Link>
                  <span className="block text-xs text-muted-foreground">
                    {h.title} · {h.kind === "contract" ? "draft contract, waiting for signature" : h.status === "accepted" ? "accepted, waiting for a contract" : h.validUntil ? `open until ${fmtDate(h.validUntil)}` : "open, no expiry date"}
                  </span>
                </span>
                {h.free < 0 && <span className="text-xs font-medium text-amber-700">Over by {-h.free} if every open proposal is accepted</span>}
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing pencilled in. Lines from your inventory in sent proposals show up here.</Empty>
        )}
      </Section>

      <Section title="Your inventory" flush>
        {items.length ? (
          <ul className="divide-y">
            {items.map((i) => (
              <li key={i.id}>
                <details>
                  <summary className="flex cursor-pointer items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-muted/50">
                    <span className="font-medium">{i.name}</span>
                    <span className="text-muted-foreground">
                      {PLACEMENT_LABELS[i.placement ?? "other"]} · {i.capacity_per_match} {i.unit} a match
                      {i.rate != null && ` · ${formatMoney(i.rate, currency)} each`}
                    </span>
                  </summary>
                  <div className="flex flex-col gap-3 border-t bg-muted/20 px-4 py-4">
                    <ActionForm action={updateItem.bind(null, i.id)}>
                      <ItemFields i={i} currency={currency} />
                    </ActionForm>
                    <ActionForm action={deleteItem.bind(null, i.id)} submitLabel="Remove" variant="outline" className="flex items-center gap-2">
                      {null}
                    </ActionForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing yet.</Empty>
        )}
      </Section>

      <Section
        title="Rate card"
        description="What each thing is worth when it's delivered. Starko uses it to estimate the value each partner received, and to price proposals. Inventory rates above take priority over these."
      >
        <ActionForm action={saveRates}>
          <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {[...PLACEMENT_RATE_KEYS, ...ALLOCATION_RATE_KEYS].map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-muted-foreground">{label}</span>
                <span className="flex items-center gap-1">
                  <span className="text-xs text-muted-foreground">{currencySymbol(currency)}</span>
                  <input name={key} inputMode="decimal" defaultValue={rates.get(key) ?? ""} className={`${inputClass} w-28`} />
                </span>
              </label>
            ))}
          </div>
        </ActionForm>
      </Section>

      <Section title="Add inventory" description="For example: 20 LED rotation slots of 30 seconds a match, 4 in-bowl screen slots, 12 hospitality boxes.">
        <ActionForm action={createItem} submitLabel="Add" resetOnSuccess>
          <ItemFields currency={currency} />
        </ActionForm>
      </Section>
    </div>
  )
}
