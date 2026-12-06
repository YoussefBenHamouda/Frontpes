import { DEFAULT_ROUTE, ROUTES, expect, expectNoBoundary, loginAs, openRoute, switchTo, test, type RoleId } from './fixtures';

const ROLES: readonly RoleId[] = ['client', 'supervisor', 'admin'];

test.describe('a) every permitted route loads cleanly', () => {
  for (const role of ROLES) {
    test(`${role}: all routes`, async ({ page }) => {
      await loginAs(page, role);
      await expect(page).toHaveURL(new RegExp(`#/${DEFAULT_ROUTE[role]}`));
      for (const route of ROUTES[role]) {
        await openRoute(page, route);
        await page.waitForTimeout(700);
        await expectNoBoundary(page);
      }
    });
  }
});

test.describe('b) role guards', () => {
  test('client opening #/pipeline lands on #/home', async ({ page }) => {
    await loginAs(page, 'client');
    await page.evaluate(() => (window.location.hash = '#/pipeline'));
    await expect(page).toHaveURL(/#\/home/);
  });

  test('supervisor opening #/simulation lands on #/grid', async ({ page }) => {
    await loginAs(page, 'supervisor');
    await page.evaluate(() => (window.location.hash = '#/simulation'));
    await expect(page).toHaveURL(/#\/grid/);
  });
});

test.describe('c) malformed hash', () => {
  test('#/%E0%A4%A recovers to the default section, signed in and signed out', async ({ page }) => {
    await loginAs(page, 'supervisor');
    await page.goto('/#/%E0%A4%A');
    await expect(page).toHaveURL(/#\/grid/);
    await expect(page.locator('#root > *')).not.toHaveCount(0);
    await expectNoBoundary(page);

    await page.evaluate(() => window.localStorage.clear());
    await page.goto('/#/%E0%A4%A');
    await page.reload();
    await expect(page.locator('button[data-role="client"]').first()).toBeVisible();
  });
});

test.describe('d) live loop: client report → supervisor decision → client sees it', () => {
  test('report, dispatch with a note, resolve with a note', async ({ page }) => {
    const marker = `E2E-${Date.now()}`;
    const dispatchNote = `Crew on the way ${marker}`;
    const resolveNote = `Fuse replaced ${marker}`;

    await loginAs(page, 'client');
    await openRoute(page, 'assistance');
    await page.getByRole('textbox', { name: /Description/ }).fill(`Lights flicker in the whole house. ${marker}`);
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByText(/Report .* sent/).first()).toBeVisible();

    await switchTo(page, 'supervisor');
    await openRoute(page, 'incidents');
    await page.getByPlaceholder('Search by ID, place or description').fill(marker);
    await page.locator('main li button').filter({ hasText: /Awaiting decision/ }).first().click();
    await expect(page).toHaveURL(/#\/incidents\/INC-/);

    const decide = async (action: string, confirm: string, note: string) => {
      await page.getByRole('radio', { name: action }).click();
      await page.getByRole('textbox', { name: /Comment/ }).fill(note);
      await page.getByRole('button', { name: confirm }).click();
    };
    const clientSees = async (status: string, note: string) => {
      await switchTo(page, 'client');
      await openRoute(page, 'assistance');
      await page.locator('main').getByText(marker).first().click();
      await expect(page.getByText(status).first()).toBeVisible();
      await expect(page.getByText(note).first()).toBeVisible();
    };

    await decide('Dispatch field inspection', 'Dispatch inspection', dispatchNote);
    await expect(page.getByText('Field inspection dispatched').first()).toBeVisible();
    await clientSees('Technician dispatched', dispatchNote);

    await switchTo(page, 'supervisor');
    await openRoute(page, 'incidents');
    await page.getByPlaceholder('Search by ID, place or description').fill(marker);
    await page.locator('main li button').filter({ hasText: /Inspection dispatched/ }).first().click();
    await decide('Mark as resolved', 'Mark resolved', resolveNote);
    await expect(page.getByText('Marked as resolved').first()).toBeVisible();
    // The client request keeps one supervisor note: the latest one.
    await clientSees('Resolved', resolveNote);
  });
});

test.describe('e) one source for active incidents', () => {
  test('map HUD count equals the Incidents page count', async ({ page }) => {
    await loginAs(page, 'supervisor');
    await expect(page).toHaveURL(/#\/grid/);
    const hud = page.getByText(/^\d+ active incidents?$/).first();
    await expect(hud).toBeVisible({ timeout: 30_000 });
    const hudCount = Number((await hud.innerText()).match(/\d+/)?.[0]);

    await openRoute(page, 'incidents');
    const activeTile = page.locator('dt', { hasText: /^Active$/ }).locator('xpath=following-sibling::dd[1]');
    await expect(activeTile).toBeVisible();
    expect(Number(await activeTile.innerText())).toBe(hudCount);
  });
});
