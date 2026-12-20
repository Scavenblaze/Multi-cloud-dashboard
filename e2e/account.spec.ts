import { expect, test, type Page } from "@playwright/test";
import { ADMIN, USER } from "./accounts";

// The account controls once signed in: the avatar menu in the phone top bar, the account card in the menu drawer
// or desktop sidebar, and admin pages on small screens. Sessions come from e2e/auth.setup.ts.
// CSS locators use :visible because, while a page streams in, React briefly keeps a hidden copy of the new content.
test.use({ colorScheme: "light" });

const narrow = (page: Page) => (page.viewportSize()?.width ?? 1280) <= 900;
const avatar = (page: Page, name: string) => page.getByRole("button", { name: `Account menu for ${name}` });

test.describe("signed in as an admin", () => {
  test.use({ storageState: ADMIN.file });

  test("the avatar menu shows who you are and closes on Escape or a tap outside", async ({ page }) => {
    test.skip(!narrow(page), "phones and tablets only");
    await page.goto("/");
    const button = avatar(page, ADMIN.name);
    const menu = page.locator("#account-menu");
    await expect(button).toHaveText(ADMIN.name[0]);
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(menu).toHaveCount(0);

    await button.click();
    await expect(button).toHaveAttribute("aria-expanded", "true");
    await expect(menu).toContainText(ADMIN.name);
    await expect(menu).toContainText(ADMIN.email);
    await expect(menu.locator(".pill")).toHaveText("Admin");
    await expect(menu.getByRole("link", { name: "Your account" })).toBeVisible();
    await expect(menu.getByRole("button", { name: "Sign out" })).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);

    // Tap the bottom-left corner, well away from the menu, which covers much of a phone screen.
    await button.click();
    await expect(menu).toBeVisible();
    const box = (await menu.boundingBox())!;
    const size = page.viewportSize()!;
    expect(box.x).toBeGreaterThan(10);
    expect(box.y + box.height).toBeLessThan(size.height - 10);
    await page.mouse.click(5, size.height - 5);
    await expect(menu).toHaveCount(0);

    await button.click();
    await button.click();
    await expect(menu).toHaveCount(0);
  });

  test("Your account opens Settings at your account card, below the top bar", async ({ page }) => {
    test.skip(!narrow(page), "phones and tablets only");
    await page.goto("/");
    await avatar(page, ADMIN.name).click();
    await page.locator("#account-menu").getByRole("link", { name: "Your account" }).click();
    await expect(page).toHaveURL(/\/settings#your-account$/);
    await expect(page.locator("#account-menu")).toHaveCount(0);
    const card = page.locator("#your-account:visible");
    await expect(card).toBeInViewport();
    await expect
      .poll(async () => {
        const [cardTop, barBottom] = await Promise.all([
          card.evaluate((el) => el.getBoundingClientRect().top),
          page.locator(".topbar").evaluate((el) => el.getBoundingClientRect().bottom),
        ]);
        return cardTop >= barBottom && cardTop < barBottom + 60;
      })
      .toBe(true);
  });

  test("the menu drawer shows your account card", async ({ page }) => {
    test.skip(!narrow(page), "phones and tablets only");
    await page.goto("/");
    await page.getByRole("button", { name: "Open menu" }).click();
    const account = page.locator("#sidebar:visible .account");
    await expect(account).toBeVisible();
    await expect(account).toContainText(ADMIN.name);
    await expect(account).toContainText("Admin");
    await expect(account.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("signing out from the avatar menu leaves you signed out", async ({ page }) => {
    test.skip(!narrow(page), "phones and tablets only");
    await page.goto("/explore");
    await avatar(page, ADMIN.name).click();
    await page.locator("#account-menu").getByRole("button", { name: "Sign out" }).click();
    const signIn = page.locator(".topbar").getByRole("link", { name: "Sign in" });
    await expect(signIn).toBeVisible();
    await expect(avatar(page, ADMIN.name)).toHaveCount(0);
    await page.reload();
    await expect(signIn).toBeVisible();
  });

  test("desktops show the account card in the sidebar and no avatar menu", async ({ page }) => {
    test.skip(narrow(page), "desktop only");
    await page.goto("/");
    const account = page.locator("#sidebar:visible .account");
    await expect(account).toBeVisible();
    await expect(account).toContainText(ADMIN.name);
    await expect(avatar(page, ADMIN.name)).toBeHidden();
  });

  test("admin pages don't scroll sideways", async ({ page }) => {
    const pages = [
      { path: "/budgets", admin: page.getByRole("heading", { name: "Add a budget" }) },
      { path: "/settings", admin: page.getByRole("button", { name: "Check for alerts now" }) },
      { path: "/import", admin: page.getByRole("heading", { level: 1 }) },
    ];
    for (const p of pages) {
      await page.goto(p.path);
      await expect(p.admin, p.path).toBeVisible();
      const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(scroll, p.path).toBeLessThanOrEqual(client);
    }
  });
});

test.describe("signed in as an admin, on a phone", () => {
  test.use({ storageState: ADMIN.file });

  test("the budget form stacks into one column", async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1280) > 560, "phones only");
    await page.goto("/budgets");
    const fields = page.locator("form .form-row:visible > label.field");
    await expect(fields.first()).toBeVisible();
    const lefts = await fields.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    expect(lefts.length).toBeGreaterThan(2);
    expect(new Set(lefts).size).toBe(1);
  });
});

test.describe("signed in as a user", () => {
  test.use({ storageState: USER.file });

  test("the avatar menu and drawer say you're a user", async ({ page }) => {
    test.skip(!narrow(page), "phones and tablets only");
    await page.goto("/");
    await avatar(page, USER.name).click();
    await expect(page.locator("#account-menu .pill")).toHaveText("User");
    await expect(page.locator("#account-menu")).toContainText(USER.email);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator("#sidebar:visible .account")).toContainText("User");
  });

  test("users see the budgets page without the admin form, and it fits the screen", async ({ page }) => {
    await page.goto("/budgets");
    await expect(page.getByText("Only admins can add or remove budgets.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Add a budget" })).toHaveCount(0);
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll).toBeLessThanOrEqual(client);
  });
});
