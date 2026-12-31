import { NextResponse, type NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"

// Pages anyone can open: sign-in, partner hubs (protected by their own long token) and the cron job.
const PUBLIC = ["/login", "/signup", "/auth", "/hub", "/u", "/p", "/api/cron"]

export async function proxy(request: NextRequest) {
  // Demo mode: no login, nothing to do.
  if (process.env.AUTH_MODE !== "required") return NextResponse.next()

  let response = NextResponse.next({ request })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  // Refreshes the session cookie if it has expired. Must run before any check.
  const { data } = await supabase.auth.getUser()
  const path = request.nextUrl.pathname
  if (PUBLIC.some((p) => path === p || path.startsWith(`${p}/`))) return response

  if (!data.user) {
    const url = request.nextUrl.clone()
    url.pathname = "/login"
    url.search = path === "/" ? "" : `?next=${encodeURIComponent(path)}`
    return NextResponse.redirect(url)
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    const url = request.nextUrl.clone()
    url.pathname = "/login/verify"
    url.search = ""
    return NextResponse.redirect(url)
  }
  return response
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
}
