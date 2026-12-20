import { expect, test, type Page } from "@playwright/test";

// Phones and tablets (900px wide or less) get a top bar with a menu drawer, a theme button and the account
// controls; desktops keep the sidebar. Runs under each device project from playwright.config.ts.
test.use({ colorScheme: "light" });

const narrow = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 900;

test("the menu drawer opens, navigates and closes", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  const spikes = page.locator("#sidebar").getByRole("link", { name: "Spikes" });
  const openMenu = page.getByRole("button", { name: "Open menu" });
  await expect(spikes).toBeHidden();

  await openMenu.click();
  await expect(spikes).toBeVisible();
  await expect(page.getByRole("button", { name: "Close menu" })).toBeFocused();
  await spikes.click();
  await expect(page).toHaveURL(/\/anomalies/);
  await expect(page.getByRole("heading", { level: 1, name: "Spikes" })).toBeVisible();
  await expect(spikes).toBeHidden();

  await openMenu.click();
  await expect(spikes).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(spikes).toBeHidden();
  await expect(openMenu).toBeFocused();

  await openMenu.click();
  await page.getByRole("button", { name: "Close menu" }).click();
  await expect(spikes).toBeHidden();
});

test("the theme button switches between light and dark and remembers it", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Switch to light theme" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
});

test("the top bar offers Sign in when signed out", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/explore");
  await expect(page.locator(".topbar").getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?next=%2Fexplore");
});

test("desktops keep the sidebar and no top bar", async ({ page }) => {
  test.skip(narrow(page), "desktop only");
  await page.goto("/");
  await expect(page.locator("#sidebar").getByRole("link", { name: "Spikes" })).toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
});

test("no page scrolls sideways", async ({ page }) => {
  for (const path of ["/", "/explore", "/anomalies", "/recommendations", "/budgets", "/import", "/settings"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll, path).toBeLessThanOrEqual(client);
  }
});
