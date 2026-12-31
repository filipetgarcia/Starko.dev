import { NextResponse, type NextRequest } from "next/server"
import { createServerClient } from "@supabase/ssr"

// Pages anyone can open: sign-in, partner hubs (protected by their own long token) and the cron job.
const PUBLIC = ["/site", "/login", "/signup", "/auth", "/hub", "/u", "/p", "/api/cron"]

// The public website. On a marketing domain (MARKETING_HOSTS, e.g. "starko.com,www.starko.com")
// "/" and "/privacy" show the site; anything else goes to the app (NEXT_PUBLIC_APP_URL).
function marketing(request: NextRequest) {
  const hosts = (process.env.MARKETING_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase()
  if (!hosts.includes(host)) return null
  const path = request.nextUrl.pathname
  const url = request.nextUrl.clone()
  if (path === "/" || path === "/privacy") {
    url.pathname = path === "/" ? "/site" : "/site/privacy"
    return NextResponse.rewrite(url)
  }
  if (path === "/site" || path.startsWith("/site/")) return NextResponse.next()
  const app = process.env.NEXT_PUBLIC_APP_URL
  return app ? NextResponse.redirect(new URL(path + request.nextUrl.search, app)) : NextResponse.next()
}

export async function proxy(request: NextRequest) {
  const site = marketing(request)
  if (site) return site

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
