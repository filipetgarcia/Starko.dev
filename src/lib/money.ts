// Money in the club's own currency. Clubs pick it in Settings.

export const CURRENCIES = ["GBP", "EUR", "CZK", "PLN", "SEK", "CHF", "DKK", "NOK", "HUF", "USD"] as const
export type Currency = (typeof CURRENCIES)[number]

export const CURRENCY_LABELS: Record<Currency, string> = {
  GBP: "British pound (£)",
  EUR: "Euro (€)",
  CZK: "Czech koruna (Kč)",
  PLN: "Polish złoty (zł)",
  SEK: "Swedish krona (kr)",
  CHF: "Swiss franc (CHF)",
  DKK: "Danish krone (kr)",
  NOK: "Norwegian krone (kr)",
  HUF: "Hungarian forint (Ft)",
  USD: "US dollar ($)",
}

// Each currency is shown the way people in that country expect: "£8,000", "8 000 Kč", "8.000 €".
const LOCALE: Record<Currency, string> = {
  GBP: "en-GB",
  EUR: "de-DE",
  CZK: "cs-CZ",
  PLN: "pl-PL",
  SEK: "sv-SE",
  CHF: "de-CH",
  DKK: "da-DK",
  NOK: "nb-NO",
  HUF: "hu-HU",
  USD: "en-US",
}

export const asCurrency = (c: string | null | undefined): Currency => (CURRENCIES as readonly string[]).includes(c ?? "") ? (c as Currency) : "GBP"

export function formatMoney(n: number | string | null | undefined, currency: string = "GBP") {
  if (n === null || n === undefined || n === "") return "–"
  const cur = asCurrency(currency)
  return new Intl.NumberFormat(LOCALE[cur], { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(Number(n))
}

export function currencySymbol(currency: string = "GBP") {
  const cur = asCurrency(currency)
  return new Intl.NumberFormat(LOCALE[cur], { style: "currency", currency: cur }).formatToParts(0).find((p) => p.type === "currency")?.value ?? cur
}

// "£15,000", "15 000 Kč", "15.000,50 €" or "15k" → a number. Null when empty, NaN when unreadable.
export function parseMoney(raw: string): number | null {
  const lower = raw.trim().toLowerCase()
  // "15k" means thousands, but the k in "Kč" or "kr" doesn't.
  const mult = /\d\s*k$/.test(lower) ? 1000 : 1
  const s = lower.replace(/[^\d.,]/g, "")
  if (!s) return null
  // A comma or dot followed by exactly 1–2 digits at the end is a decimal mark; any others separate thousands.
  const dec = s.match(/[.,](\d{1,2})$/)
  const whole = (dec ? s.slice(0, -dec[0].length) : s).replace(/[.,]/g, "")
  const n = Number(`${whole || "0"}${dec ? `.${dec[1]}` : ""}`) * mult
  return Number.isFinite(n) && n >= 0 && /\d/.test(s) ? n : NaN
}
