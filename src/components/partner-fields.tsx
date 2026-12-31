import { Field } from "@/components/action-form"
import { inputClass, selectClass } from "@/components/page-header"
import { LANGUAGES } from "@/lib/tz"

export function PartnerFields({
  p,
}: {
  p?: { name: string; tier: string | null; category?: string | null; language?: string | null; contact_name: string | null; contact_email: string | null; contract_end: string | null }
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="Name">
        <input name="name" required defaultValue={p?.name} placeholder="e.g. Harbour Bank" className={inputClass} />
      </Field>
      <Field label="Tier">
        <input name="tier" defaultValue={p?.tier ?? ""} placeholder="e.g. Principal partner" className={inputClass} />
      </Field>
      <Field label="Business category" hint="Used to warn you before selling to a competitor of an exclusive partner">
        <input name="category" defaultValue={p?.category ?? ""} placeholder="e.g. Banking, Car dealer, Energy" className={inputClass} />
      </Field>
      <Field label="Partner hub language" hint="The language of their partner hub. Your screens stay in English.">
        <select name="language" defaultValue={p?.language ?? "en"} className={selectClass}>
          {Object.entries(LANGUAGES).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Contact name">
        <input name="contact_name" defaultValue={p?.contact_name ?? ""} className={inputClass} />
      </Field>
      <Field label="Contact email">
        <input name="contact_email" type="email" defaultValue={p?.contact_email ?? ""} className={inputClass} />
      </Field>
      <Field label="Contract ends">
        <input name="contract_end" type="date" defaultValue={p?.contract_end ?? ""} className={inputClass} />
      </Field>
    </div>
  )
}
