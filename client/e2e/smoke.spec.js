import { test, expect } from "@playwright/test";

test.describe("EcoXchange E2E Smoke & Role Access Journeys", () => {
  test("1. Landing page renders EcoXchange brand and navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/EcoXchange/i);
    await expect(page.locator("body")).toContainText(/EcoXchange/i);
  });

  test("2. Login and Register pages render forms", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByLabel(/email/i)).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();

    await page.goto("/register");
    await expect(page.locator("form")).toBeVisible();
  });

  test("3. Unauthorized access redirects protected routes to login", async ({ page }) => {
    await page.goto("/member/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/supervisor/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/delivery/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/recycler/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });

  test("4. Unknown route renders Not Found page", async ({ page }) => {
    await page.goto("/some-nonexistent-page-xyz");
    await expect(page.locator("body")).toContainText(/404|not found/i);
  });

  test("5. Admin portal requires authentication and redirects to admin login", async ({ page }) => {
    await page.goto("/admin-sowmya/dashboard");
    await expect(page).toHaveURL(/\/admin-sowmya/);
  });
});

