import { expect, test as base, type Page } from '@playwright/test';

export type RoleId = 'client' | 'supervisor' | 'admin';

/** Routes each role may open (mirrors CLIENT/SUPERVISOR/ADMIN sections in src/app/navigation.ts). */
export const ROUTES: Readonly<Record<RoleId, readonly string[]>> = {
  client: ['home', 'consumption', 'advisor', 'assistance', 'report'],
  supervisor: ['grid', 'capacity', 'incidents'],
  admin: ['pipeline', 'monitoring', 'audit', 'simulation'],
};

export const DEFAULT_ROUTE: Readonly<Record<RoleId, string>> = { client: 'home', supervisor: 'grid', admin: 'pipeline' };

const ROLE_NAME: Readonly<Record<RoleId, RegExp>> = {
  client: /Youssef/,
  supervisor: /Amine/,
  admin: /Sarra/,
};

/**
 * Every test fails on console "error" messages and uncaught page errors.
 * WebGL driver chatter arrives as warnings and is intentionally ignored.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console.error: ${message.text()}`);
      });
      page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
      await use(errors);
      expect(errors, 'no console errors or page errors').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Fresh browser state, then the one-click demo sign-in for the role. */
export async function loginAs(page: Page, role: RoleId): Promise<void> {
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.goto('/');
  await page.locator(`button[data-role="${role}"]`).first().click();
  await expect(page.locator('main')).toBeVisible();
}

/** Switch account from the top-bar menu (keeps the persisted demo data). */
export async function switchTo(page: Page, role: RoleId): Promise<void> {
  await page.locator('button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitemradio', { name: ROLE_NAME[role] }).click();
  await expect(page.locator('main')).toBeVisible();
}

export async function openRoute(page: Page, route: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `#/${route}`);
  await expect(page).toHaveURL(new RegExp(`#/${route}`));
  await expect(page.locator('main')).toBeVisible();
}

/** The app's error boundary fallback must never show. */
export async function expectNoBoundary(page: Page): Promise<void> {
  await expect(page.getByText('This page hit a problem')).toHaveCount(0);
}
