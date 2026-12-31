"use client"

import { useMemo, useState, useTransition } from "react"
import { CheckCircle2, CircleAlert, Download, FileSpreadsheet, Loader2 } from "lucide-react"

import { runImport, type ImportResult } from "@/app/(dashboard)/import/actions"
import { selectClass } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import {
  guessMapping,
  IMPORT_SPECS,
  MAX_IMPORT_ROWS,
  parseCsv,
  templateCsv,
  type ImportKind,
} from "@/lib/import-spec"

type Sheet = { name: string; rows: string[][] }

const pad = (n: number) => String(n).padStart(2, "0")

// Spreadsheet dates come back as wall-clock times in UTC; keep them as typed.
function cellText(v: unknown): string {
  if (v === null || v === undefined) return ""
  if (v instanceof Date) {
    const date = `${pad(v.getUTCDate())}/${pad(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`
    const hasTime = v.getUTCHours() || v.getUTCMinutes()
    return hasTime ? `${date} ${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : date
  }
  if (typeof v === "boolean") return v ? "yes" : "no"
  return String(v)
}

// The header is the first row with at least two filled cells (title rows above it are skipped).
function headerIndex(rows: string[][]) {
  const i = rows.findIndex((r) => r.filter((c) => c.trim()).length >= 2)
  return i < 0 ? 0 : i
}

export function ImportWizard({ initialKind = "partners" }: { initialKind?: ImportKind }) {
  const [kind, setKind] = useState<ImportKind>(initialKind)
  const [fileName, setFileName] = useState("")
  const [sheets, setSheets] = useState<Sheet[]>([])
  const [sheetIndex, setSheetIndex] = useState(0)
  const [mapping, setMapping] = useState<string[]>([])
  const [update, setUpdate] = useState(false)
  const [createPartners, setCreatePartners] = useState(false)
  const [readError, setReadError] = useState("")
  const [result, setResult] = useState<(ImportResult & { committed: boolean }) | null>(null)
  const [pending, start] = useTransition()
  const [reading, setReading] = useState(false)
  const [pasted, setPasted] = useState("")

  const spec = IMPORT_SPECS[kind]
  const sheet = sheets[sheetIndex]
  const hIdx = sheet ? headerIndex(sheet.rows) : 0
  const headers = sheet?.rows[hIdx] ?? []
  const body = useMemo(
    () => (sheet ? sheet.rows.slice(hIdx + 1).filter((r) => r.some((c) => c.trim())) : []),
    [sheet, hIdx]
  )
  const rowNumbers = useMemo(() => {
    if (!sheet) return []
    const nums: number[] = []
    sheet.rows.forEach((r, i) => {
      if (i > hIdx && r.some((c) => c.trim())) nums.push(i + 1)
    })
    return nums
  }, [sheet, hIdx])

  const missing = spec.fields.filter((f) => f.required && !mapping.includes(f.key))

  function remap(nextSheets: Sheet[], index: number, nextKind: ImportKind) {
    const s = nextSheets[index]
    const h = s ? s.rows[headerIndex(s.rows)] ?? [] : []
    setMapping(guessMapping(h, IMPORT_SPECS[nextKind]))
    setResult(null)
  }

  async function onFile(file: File | undefined) {
    setReadError("")
    setResult(null)
    if (!file) return
    setReading(true)
    try {
      let parsed: Sheet[]
      if (/\.(xlsx|xlsm)$/i.test(file.name)) {
        const { default: readXlsxFile } = await import("read-excel-file/browser")
        const all = await readXlsxFile(file)
        parsed = all.map((s) => ({ name: s.sheet, rows: s.data.map((r) => r.map(cellText)) }))
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        parsed = [{ name: file.name, rows: parseCsv(await file.text()) }]
      } else {
        throw new Error("Use an Excel file (.xlsx) or a CSV. For an older .xls file, open it and save it as .xlsx first.")
      }
      parsed = parsed.filter((s) => s.rows.some((r) => r.some((c) => c.trim())))
      if (!parsed.length) throw new Error("That file looks empty.")
      // Start on the sheet whose columns best match what's being imported.
      const scores = parsed.map((s) => guessMapping(s.rows[headerIndex(s.rows)] ?? [], spec).filter(Boolean).length)
      const best = scores.indexOf(Math.max(...scores))
      setFileName(file.name)
      setSheets(parsed)
      setSheetIndex(best)
      remap(parsed, best, kind)
    } catch (e) {
      setSheets([])
      setReadError(e instanceof Error ? e.message : "Couldn't read that file.")
    } finally {
      setReading(false)
    }
  }

  function onPaste() {
    setReadError("")
    const rows = parseCsv(pasted.trim())
    if (rows.length < 2) return setReadError("Paste the headings row and at least one row under it.")
    const parsed = [{ name: "Pasted cells", rows }]
    setFileName("Pasted from a spreadsheet")
    setSheets(parsed)
    setSheetIndex(0)
    remap(parsed, 0, kind)
  }

  function payload(commit: boolean) {
    const rows = body.map((r) => {
      const out: Record<string, string> = {}
      mapping.forEach((field, col) => {
        if (field) out[field] = r[col] ?? ""
      })
      return out
    })
    return { kind, fileName, rows, rowNumbers, update, createPartners, commit }
  }

  function go(commit: boolean) {
    start(async () => {
      try {
        const res = await runImport(payload(commit))
        setResult({ ...res, committed: commit })
      } catch {
        setResult({
          ok: false,
          committed: commit,
          message: "Something went wrong, or your role can't import. Nothing was changed.",
          total: 0,
          ready: 0,
          skipped: 0,
          imported: 0,
          newPartners: [],
          problems: [],
        })
      }
    })
  }

  function downloadTemplate() {
    const blob = new Blob(["\uFEFF" + templateCsv(spec)], { type: "text/csv;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `starko-${kind}-template.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const needsPartners = kind === "obligations" || kind === "allocations" || kind === "contracts"
  const done = result?.committed && result.ok

  return (
    <div className="flex flex-col gap-6">
      {/* 1. What */}
      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">1. What are you importing?</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-4">
          {(Object.keys(IMPORT_SPECS) as ImportKind[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k)
                setUpdate(false)
                setCreatePartners(false)
                remap(sheets, sheetIndex, k)
              }}
              className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                k === kind ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted"
              }`}
            >
              {IMPORT_SPECS[k].title}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{spec.description}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>
            Columns: {spec.fields.map((f) => `${f.label}${f.required ? " (required)" : ""}`).join(", ")}
          </span>
          <button type="button" onClick={downloadTemplate} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <Download className="size-3.5" />
            Download a template
          </button>
        </div>
      </section>

      {/* 2. File */}
      <section className="rounded-xl border bg-card p-4">
        <h2 className="text-sm font-semibold">2. Choose your spreadsheet</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Excel (.xlsx) or CSV, up to {MAX_IMPORT_ROWS} rows. Your existing sheet is fine: the columns don&apos;t need to be in any
          order, and title rows above the headings are skipped. The file is read in your browser and not stored.
        </p>
        <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-lg border border-dashed px-4 py-3 text-sm hover:bg-muted/50">
          {reading ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4 text-muted-foreground" />}
          <span className="flex-1 truncate">{fileName || "Choose a file…"}</span>
          <input
            type="file"
            accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted-foreground">Or paste cells straight from Excel</summary>
          <div className="mt-2 flex flex-col items-start gap-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={6}
              aria-label="Pasted cells"
              placeholder="Select the cells in Excel, including the headings row, copy, and paste them here."
              className="w-full rounded-lg border bg-background p-2 font-mono text-xs"
            />
            <Button type="button" size="sm" variant="outline" disabled={!pasted.trim()} onClick={onPaste}>
              Use these cells
            </Button>
          </div>
        </details>
        {readError && <p className="mt-2 text-sm text-destructive">{readError}</p>}
        {sheets.length > 1 && (
          <label className="mt-3 flex items-center gap-2 text-sm">
            Sheet
            <select
              className={`${selectClass} w-auto`}
              value={sheetIndex}
              onChange={(e) => {
                setSheetIndex(+e.target.value)
                remap(sheets, +e.target.value, kind)
              }}
            >
              {sheets.map((s, i) => (
                <option key={s.name + i} value={i}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      {/* 3. Columns */}
      {sheet && (
        <section className="rounded-xl border bg-card">
          <div className="p-4">
            <h2 className="text-sm font-semibold">3. Check the columns</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              We&apos;ve matched what we could. Change any that are wrong, and set columns you don&apos;t need to &quot;Ignore&quot;.{" "}
              {body.length === 1 ? "1 row found." : `${body.length} rows found.`}
            </p>
            {missing.length > 0 && (
              <p className="mt-2 text-sm text-destructive">Still needed: {missing.map((f) => f.label).join(", ")}.</p>
            )}
          </div>
          <div className="overflow-x-auto border-t">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/40">
                  {headers.map((h, col) => (
                    <th key={col} className="min-w-40 p-2 text-left align-top font-normal">
                      <p className="mb-1 truncate text-xs text-muted-foreground" title={h}>
                        {h || `Column ${col + 1}`}
                      </p>
                      <select
                        aria-label={`What "${h}" holds`}
                        className={selectClass}
                        value={mapping[col] ?? ""}
                        onChange={(e) => {
                          const next = [...mapping]
                          // One column per field.
                          const prev = next.indexOf(e.target.value)
                          if (e.target.value && prev >= 0) next[prev] = ""
                          next[col] = e.target.value
                          setMapping(next)
                          setResult(null)
                        }}
                      >
                        <option value="">Ignore</option>
                        {spec.fields.map((f) => (
                          <option key={f.key} value={f.key}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.slice(0, 8).map((r, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {headers.map((_, col) => (
                      <td key={col} className={`max-w-56 truncate p-2 ${mapping[col] ? "" : "text-muted-foreground/60"}`}>
                        {r[col]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {body.length > 8 && <p className="border-t px-4 py-2 text-xs text-muted-foreground">…and {body.length - 8} more rows.</p>}
        </section>
      )}

      {/* 4. Import */}
      {sheet && (
        <section className="rounded-xl border bg-card p-4">
          <h2 className="text-sm font-semibold">4. Import</h2>
          <div className="mt-3 flex flex-col gap-2 text-sm">
            {spec.updateOption && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={update} onChange={(e) => (setUpdate(e.target.checked), setResult(null))} />
                {spec.updateOption}
              </label>
            )}
            {needsPartners && (
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={createPartners}
                  onChange={(e) => (setCreatePartners(e.target.checked), setResult(null))}
                />
                Add partners that don&apos;t exist yet
              </label>
            )}
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={pending || missing.length > 0 || !!done} onClick={() => go(false)}>
              {pending && !result?.committed && <Loader2 className="animate-spin" />}
              Check first
            </Button>
            <Button type="button" size="sm" disabled={pending || missing.length > 0 || !!done} onClick={() => go(true)}>
              {pending && <Loader2 className="animate-spin" />}
              {body.length === 1 ? "Import 1 row" : `Import ${body.length} rows`}
            </Button>
          </div>

          {result && (
            <div className="mt-4 flex flex-col gap-2">
              <p className={`flex items-center gap-1.5 text-sm ${result.ok ? "text-emerald-700" : "text-destructive"}`}>
                {result.ok ? <CheckCircle2 className="size-4" /> : <CircleAlert className="size-4" />}
                {result.message}
              </p>
              {result.newPartners.length > 0 && (
                <p className="text-sm text-muted-foreground">
                  {result.committed ? "New partners added" : "Will add these new partners"}: {result.newPartners.join(", ")}.
                </p>
              )}
              {result.problems.length > 0 && (
                <div className="rounded-lg border">
                  <p className="border-b bg-muted/40 px-3 py-2 text-xs font-medium">
                    {result.skipped} {result.skipped === 1 ? "row" : "rows"} {result.committed ? "skipped" : "will be skipped"}
                  </p>
                  <ul className="max-h-64 divide-y overflow-y-auto text-sm">
                    {result.problems.map((p, i) => (
                      <li key={i} className="flex gap-3 px-3 py-1.5">
                        <span className="w-14 shrink-0 text-muted-foreground">Row {p.row}</span>
                        <span>{p.message}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {done && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => {
                    setSheets([])
                    setFileName("")
                    setPasted("")
                    setResult(null)
                  }}
                >
                  Import another file
                </Button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
