"use client"

import { useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle2, CircleAlert, Loader2, Upload } from "lucide-react"

import { Button } from "@/components/ui/button"
import { createClient } from "@/lib/supabase/client"

export type PrepareResult = { ok: true; path: string; uploadToken: string } | { ok: false; error: string }
export type ConfirmInput = {
  path: string
  fileName: string
  width?: number | null
  height?: number | null
  note?: string
  title?: string
  kind?: string
}
export type ConfirmResult = { ok: true; message?: string } | { ok: false; error: string }

type Props = {
  prepare: (file: { name: string; type: string; size: number }) => Promise<PrepareResult>
  confirm: (input: ConfirmInput) => Promise<ConfirmResult>
  accept?: string
  askTitle?: boolean
  askKind?: boolean
  defaultTitle?: string
  notePlaceholder?: string
  buttonLabel?: string
}

const KINDS = [
  ["artwork", "Artwork"],
  ["logo", "Logo"],
  ["video", "Video"],
  ["social", "Social"],
  ["guidelines", "Brand guidelines"],
  ["copy", "Copy"],
  ["other", "Other"],
]

// Reads width and height from an image or video in the browser, so spec checks can use them.
async function measure(file: File): Promise<{ width?: number; height?: number }> {
  try {
    if (file.type.startsWith("image/") && file.type !== "image/svg+xml") {
      const bitmap = await createImageBitmap(file)
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return size
    }
    if (file.type.startsWith("video/")) {
      const url = URL.createObjectURL(file)
      try {
        return await new Promise((resolve) => {
          const video = document.createElement("video")
          video.preload = "metadata"
          video.onloadedmetadata = () => resolve({ width: video.videoWidth, height: video.videoHeight })
          video.onerror = () => resolve({})
          video.src = url
        })
      } finally {
        URL.revokeObjectURL(url)
      }
    }
  } catch {
    // Unreadable: the server records the file without dimensions
  }
  return {}
}

const inputClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"

export function FileUploader({
  prepare,
  confirm,
  accept,
  askTitle,
  askKind,
  defaultTitle = "",
  notePlaceholder = "Optional note",
  buttonLabel = "Upload",
}: Props) {
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState(defaultTitle)
  const [kind, setKind] = useState("artwork")
  const [note, setNote] = useState("")
  const [state, setState] = useState<
    { kind: "idle" } | { kind: "busy"; step: string } | { kind: "done"; message: string } | { kind: "error"; message: string }
  >({ kind: "idle" })

  async function upload() {
    if (!file) return
    setState({ kind: "busy", step: "Preparing…" })
    const prepared = await prepare({ name: file.name, type: file.type, size: file.size })
    if (!prepared.ok) return setState({ kind: "error", message: prepared.error })

    setState({ kind: "busy", step: "Uploading…" })
    const [dimensions, uploaded] = await Promise.all([
      measure(file),
      createClient().storage.from("assets").uploadToSignedUrl(prepared.path, prepared.uploadToken, file, {
        contentType: file.type,
      }),
    ])
    if (uploaded.error) return setState({ kind: "error", message: "Upload failed. Please try again." })

    setState({ kind: "busy", step: "Saving…" })
    const result = await confirm({
      path: prepared.path,
      fileName: file.name,
      width: dimensions.width,
      height: dimensions.height,
      note,
      title: askTitle ? title : undefined,
      kind: askKind ? kind : undefined,
    })
    if (!result.ok) return setState({ kind: "error", message: result.error })

    setState({ kind: "done", message: result.message ?? "Uploaded." })
    setFile(null)
    setNote("")
    if (inputRef.current) inputRef.current.value = ""
    router.refresh()
  }

  const busy = state.kind === "busy"

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={busy}
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null)
          setState({ kind: "idle" })
        }}
        className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-muted"
      />
      {file && (askTitle || askKind) && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {askTitle && (
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Name, e.g. Christmas LED loop"
              className={inputClass}
              disabled={busy}
            />
          )}
          {askKind && (
            <select value={kind} onChange={(e) => setKind(e.target.value)} className={`${inputClass} sm:max-w-44`} disabled={busy}>
              {KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {file && (
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          disabled={busy}
          rows={2}
          placeholder={notePlaceholder}
          className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={upload} disabled={!file || busy} size="sm">
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          {busy ? state.step : buttonLabel}
        </Button>
        {state.kind === "error" && (
          <p className="flex items-center gap-1.5 text-sm text-destructive">
            <CircleAlert className="size-4" />
            {state.message}
          </p>
        )}
        {state.kind === "done" && (
          <p className="flex items-center gap-1.5 text-sm text-emerald-700">
            <CheckCircle2 className="size-4" />
            {state.message}
          </p>
        )}
      </div>
    </div>
  )
}
