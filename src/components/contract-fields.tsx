import { Field } from "@/components/action-form"
import { inputClass, selectClass, textareaClass } from "@/components/page-header"
import { currencySymbol } from "@/lib/money"
import { CADENCE_LABELS, PLACEMENT_LABELS, type Cadence, type Right } from "@/lib/contracts"

export type ContractValues = {
  title: string
  starts_on: string
  ends_on: string
  annual_value: number | null
  status: string
  notes: string | null
  track_from: string | null
  category_exclusive?: boolean
}

export function ContractFields({
  c,
  partners,
  today,
  defaultPartner,
  currency = "GBP",
}: {
  c?: ContractValues
  partners?: { id: string; name: string }[]
  today: string
  defaultPartner?: string
  currency?: string
}) {
  return (
    <>
      <div className="flex flex-col gap-2 sm:flex-row">
        {partners && (
          <Field label="Partner">
            <select name="partner_id" required className={selectClass} defaultValue={defaultPartner ?? ""}>
              <option value="" disabled>
                Choose…
              </option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Contract name">
          <input name="title" required defaultValue={c?.title} placeholder="e.g. Principal partnership 2026–28" className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Field label="Starts">
          <input name="starts_on" type="date" required defaultValue={c?.starts_on} className={inputClass} />
        </Field>
        <Field label="Ends">
          <input name="ends_on" type="date" required defaultValue={c?.ends_on} className={inputClass} />
        </Field>
        <Field label={`Value per year (${currencySymbol(currency)})`} hint="Optional. Only your team sees it.">
          <input name="annual_value" inputMode="decimal" defaultValue={c?.annual_value ?? ""} className={inputClass} />
        </Field>
        <Field label="Status">
          <select name="status" defaultValue={c?.status ?? "active"} className={selectClass}>
            <option value="active">Active: generates deliverables</option>
            <option value="draft">Draft: not signed yet</option>
            <option value="ended">Ended</option>
          </select>
        </Field>
      </div>
      <Field
        label="Create deliverables from"
        hint="Matches before this date aren't added, so a contract set up mid-season doesn't fill up with overdue items. Set it to the start date to include them."
      >
        <input name="track_from" type="date" defaultValue={c?.track_from ?? today} className={inputClass} />
      </Field>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="category_exclusive" defaultChecked={c?.category_exclusive ?? false} className="mt-0.5" />
        <span>
          Exclusive in their business category
          <span className="block text-xs text-muted-foreground">Starko warns you before you pitch to or sign a competitor while this contract is active.</span>
        </span>
      </label>
      <Field label="Notes">
        <textarea name="notes" rows={2} defaultValue={c?.notes ?? ""} className={textareaClass} />
      </Field>
    </>
  )
}

export function RightFields({
  kind,
  r,
  inventory,
}: {
  kind: "deliverable" | "allocation"
  r?: Partial<Right>
  inventory: { id: string; name: string; unit: string }[]
}) {
  if (kind === "allocation") {
    return (
      <>
        <input type="hidden" name="kind" value="allocation" />
        <div className="flex flex-col gap-2 sm:flex-row">
          <Field label="Allocation">
            <input name="title" required defaultValue={r?.title} placeholder="e.g. Matchday tickets" className={inputClass} />
          </Field>
          <Field label="Type">
            <select name="allocation_kind" defaultValue={r?.allocation_kind ?? "tickets"} className={selectClass}>
              <option value="tickets">Tickets</option>
              <option value="hospitality">Hospitality</option>
              <option value="parking">Parking</option>
              <option value="experience">Experience</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Total for the season">
            <input name="quantity" type="number" min={1} max={1000} required defaultValue={r?.quantity ?? ""} className={inputClass} />
          </Field>
        </div>
      </>
    )
  }

  return (
    <>
      <input type="hidden" name="kind" value="deliverable" />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Field label="Right">
          <input name="title" required defaultValue={r?.title} placeholder="e.g. LED rotation 2 × 30 seconds" className={inputClass} />
        </Field>
        <Field label="Placement">
          <select name="placement" defaultValue={r?.placement ?? "led"} className={selectClass}>
            {Object.entries(PLACEMENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Field label="How often">
          <select name="cadence" defaultValue={r?.cadence ?? "per_home_match"} className={selectClass}>
            {(Object.keys(CADENCE_LABELS) as Cadence[]).map((k) => (
              <option key={k} value={k}>
                {CADENCE_LABELS[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="How many each time">
          <input name="quantity" type="number" min={1} max={1000} defaultValue={r?.quantity ?? 1} className={inputClass} />
        </Field>
        <Field label="Only this competition" hint="Optional, e.g. League">
          <input name="competition" defaultValue={r?.competition ?? ""} className={inputClass} />
        </Field>
        <Field label="Date (for a one-off)">
          <input name="due_date" type="date" defaultValue={r?.due_date ?? ""} className={inputClass} />
        </Field>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Uses inventory" hint="So you can see what's left to sell">
          <select name="inventory_item_id" defaultValue={r?.inventory_item_id ?? ""} className={selectClass}>
            <option value="">None</option>
            {inventory.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Amount used each time">
          <input name="units" type="number" min={1} defaultValue={r?.units ?? ""} placeholder="1" className={inputClass} />
        </Field>
        <Field label="From">
          <select name="source" defaultValue={r?.source ?? "contract"} className={selectClass}>
            <option value="contract">Partner contract</option>
            <option value="league">League requirement</option>
          </select>
        </Field>
        <Field label="Value each time" hint="Optional. Overrides the rate card for this right">
          <input name="unit_value" inputMode="decimal" defaultValue={r?.unit_value ?? ""} className={inputClass} />
        </Field>
        <label className="flex h-8 items-center gap-2 text-sm">
          <input type="checkbox" name="requires_asset" defaultChecked={r?.requires_asset ?? true} />
          Needs artwork
        </label>
      </div>
    </>
  )
}
