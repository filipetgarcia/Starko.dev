import { createAdminClient } from "@/lib/supabase/admin"

// All file storage goes through this module, so the backend can move from Supabase Storage
// to an S3-compatible store (e.g. Cloudflare R2) later by changing only this file.
const BUCKET = "assets"

export async function signedReadUrls(paths: (string | null | undefined)[], seconds = 60 * 60) {
  const list = paths.filter((p): p is string => Boolean(p))
  if (!list.length) return new Map<string, string>()
  const { data } = await createAdminClient().storage.from(BUCKET).createSignedUrls(list, seconds)
  return new Map((data ?? []).filter((s) => s.signedUrl).map((s) => [s.path as string, s.signedUrl]))
}

export async function signedUploadUrl(path: string) {
  const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) return null
  return { path, token: data.token }
}

// Reads the real size and type of an uploaded object rather than trusting the browser.
export async function statObject(path: string) {
  const folder = path.slice(0, path.lastIndexOf("/"))
  const name = path.slice(path.lastIndexOf("/") + 1)
  const { data } = await createAdminClient().storage.from(BUCKET).list(folder, { search: name, limit: 1 })
  const found = data?.find((o) => o.name === name)
  if (!found) return null
  return {
    mimeType: (found.metadata?.mimetype as string | undefined) ?? "application/octet-stream",
    sizeBytes: (found.metadata?.size as number | undefined) ?? 0,
  }
}

export function safeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(-100) || "upload"
}

export const STORAGE_BUCKET = BUCKET

// Adds a viewable url to proof rows: the link itself, or a short-lived signed url for an uploaded file.
export async function withProofUrls<T extends { file_path?: string | null; external_url?: string | null }>(rows: T[]) {
  const urls = await signedReadUrls(rows.map((r) => (r.external_url ? null : r.file_path)))
  return rows.map((r) => ({ ...r, url: r.external_url ?? (r.file_path ? urls.get(r.file_path) : undefined) ?? null }))
}
