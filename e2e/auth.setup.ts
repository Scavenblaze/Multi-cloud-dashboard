import { expect, test as setup } from "@playwright/test";
import { ADMIN, USER } from "./accounts";

// Signs each test account in through the real sign-in page and saves its session for the specs.
for (const account of [ADMIN, USER]) {
  setup(`sign in as ${account.name}`, async ({ page }) => {
    // The form submits through React, so wait until the page is hydrated before using it.
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password").fill(account.password);
    await page.locator("form").getByRole("button", { name: /sign in/i }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.context().storageState({ path: account.file });
  });
}
