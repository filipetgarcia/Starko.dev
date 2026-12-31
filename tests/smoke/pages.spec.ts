import { expect, test, type Page } from "@playwright/test"

// Only opens pages; never presses a button or submits a form, so the demo data is left as it is.
// Pages that record a visit (partner hubs, shared proposals, upload links) are left out for that reason.

const PAGES = [
  "/overview", "/inbox", "/partners", "/contracts", "/obligations", "/fixtures", "/matchday-packs", "/hospitality",
  "/activations", "/assets", "/proof", "/compliance", "/inventory", "/pipeline", "/proposals", "/clauses",
  "/payments", "/reports", "/intelligence", "/activity", "/notifications", "/upload-links", "/import",
  "/team", "/settings", "/account", "/site", "/site/privacy",
]

// For each list page, open the first item it links to.
const DETAILS: [string, RegExp][] = [
  ["/partners", /^\/partners\/[0-9a-f-]{36}$/],
  ["/contracts", /^\/contracts\/[0-9a-f-]{36}$/],
  ["/fixtures", /^\/fixtures\/[0-9a-f-]{36}$/],
  ["/pipeline", /^\/pipeline\/[0-9a-f-]{36}$/],
  ["/proposals", /^\/proposals\/[0-9a-f-]{36}$/],
  ["/activations", /^\/activations\/[0-9a-f-]{36}$/],
]

async function opensCleanly(page: Page, path: string) {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  const res = await page.goto(path, { waitUntil: "domcontentloaded" })
  expect(res, `${path} gave no response`).not.toBeNull()
  expect(res!.status(), `${path} answered ${res!.status()}`).toBeLessThan(400)
  await expect(page.getByText(/Application error|server-side exception|This page couldn.t load/i)).toHaveCount(0)
  await expect(page.locator("h1").first()).toBeVisible()
  expect(errors, `${path} threw in the browser`).toEqual([])
}

for (const path of PAGES) test(`opens ${path}`, ({ page }) => opensCleanly(page, path))

for (const [list, pattern] of DETAILS) {
  test(`opens the first item from ${list}`, async ({ page }) => {
    await page.goto(list, { waitUntil: "domcontentloaded" })
    const hrefs = await page.locator("a[href]").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))
    const href = hrefs.find((h) => pattern.test(h))
    test.skip(!href, `${list} has nothing to open`)
    await opensCleanly(page, href!)
    if (list === "/contracts") await opensCleanly(page, href!.replace("/contracts/", "/print/contract/"))
  })
}
