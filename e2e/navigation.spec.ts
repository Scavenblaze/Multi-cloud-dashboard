import { expect, test, type Page } from "@playwright/test";

// Phones and tablets (900px wide or less) get a top bar with a menu drawer, a theme button and the account
// controls; desktops keep the sidebar. Runs under each device project from playwright.config.ts.
test.use({ colorScheme: "light" });

const narrow = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 900;
const scrollLocked = (page: Page) => page.evaluate(() => document.documentElement.style.overflow === "hidden");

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
  await expect(page.getByRole("button", { name: /^Account menu/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.locator("#sidebar").getByRole("link", { name: /Sign in/ })).toHaveAttribute("href", "/login?next=%2Fexplore");
});

test("the menu button says whether the menu is open", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  const openMenu = page.getByRole("button", { name: "Open menu" });
  await expect(openMenu).toHaveAttribute("aria-expanded", "false");
  await expect(openMenu).toHaveAttribute("aria-controls", "sidebar");
  await openMenu.click();
  await expect(openMenu).toHaveAttribute("aria-expanded", "true");
});

test("tapping outside the menu closes it, and the page can't scroll while it's open", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  // While the page streams in, React briefly keeps a hidden second copy of the sidebar; measure the visible one.
  const drawer = page.locator("#sidebar:visible");
  expect(await scrollLocked(page)).toBe(false);
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(drawer.getByRole("link", { name: "Overview" })).toBeVisible();
  expect(await scrollLocked(page)).toBe(true);

  // Tap the dimmed page to the right of the drawer.
  const box = (await drawer.boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x + box.width).toBeLessThan(size.width - 20);
  await page.mouse.click(size.width - 10, size.height / 2);
  await expect(drawer.getByRole("link", { name: "Overview" })).toBeHidden();
  expect(await scrollLocked(page)).toBe(false);
});

test("the menu marks the page you're on", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/budgets");
  await page.getByRole("button", { name: "Open menu" }).click();
  const drawer = page.locator("#sidebar:visible");
  await expect(drawer.getByRole("link", { name: "Budgets & alerts" })).toHaveAttribute("aria-current", "page");
  await expect(drawer.locator('[aria-current="page"]')).toHaveCount(1);
});

test("the closed menu can't be reached with the keyboard", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Open menu" })).toBeVisible();
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#sidebar"))), `tab ${i + 1}`).toBe(false);
  }
});

test("the theme picker in the menu and the top bar button stay in step", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  const html = page.locator("html");
  await page.getByRole("button", { name: "Open menu" }).click();
  const picker = page.locator("#sidebar").getByRole("radiogroup", { name: "Theme" });
  await picker.getByRole("radio", { name: "Dark" }).click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("button", { name: "Switch to light theme" })).toBeAttached();
  await picker.getByRole("radio", { name: "System" }).click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("button", { name: "Switch to dark theme" })).toBeAttached();

  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Switch to dark theme" }).click();
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(picker.getByRole("radio", { name: "Dark" })).toBeChecked();
});

test("widening the window to desktop size closes the menu and lets the page scroll", async ({ page }) => {
  test.skip(!narrow(page), "phones and tablets only");
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  expect(await scrollLocked(page)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator(".shell")).not.toHaveAttribute("data-drawer-open");
  expect(await scrollLocked(page)).toBe(false);
  await expect(page.locator("#sidebar").getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Open menu" })).toBeHidden();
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
