import { expect, test } from "@playwright/test";

// With sample data loaded and sign-in not required, every main page is viewable anonymously.
// This file runs under each device project (desktop / tablet / mobile) from playwright.config.ts.
const PAGES = [
  { path: "/", heading: "Overview" },
  { path: "/explore", heading: "Explore costs" },
  { path: "/anomalies", heading: "Spikes" },
  { path: "/recommendations", heading: "Recommendations" },
  { path: "/budgets", heading: "Budgets & alerts" },
  { path: "/import", heading: "Import data" },
  { path: "/settings", heading: "Settings" },
];

for (const p of PAGES) {
  test(`${p.heading} page renders`, async ({ page }) => {
    // Any console error fails the test, which includes the browser reporting a Content-Security-Policy violation.
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(p.path);
    await expect(page.getByRole("heading", { level: 1, name: p.heading })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("overview shows spend tiles and the daily cost chart", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Spent in the last/i)).toBeVisible();
  await expect(page.getByText("Daily cost")).toBeVisible();
});

test("recommendations lists savings from the sample inventory", async ({ page }) => {
  await page.goto("/recommendations");
  // The sample data plants idle/oversized/unattached findings.
  await expect(page.getByText(/\/mo/).first()).toBeVisible();
});

test("explore can switch the grouping dimension", async ({ page }) => {
  await page.goto("/explore");
  await page.getByRole("link", { name: "Team tag" }).click();
  await expect(page).toHaveURL(/by=team/);
});
