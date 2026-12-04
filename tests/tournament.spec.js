import { test, expect } from '@playwright/test';

// NOTE on `force: true`:
// This headless container stops producing compositor animation frames when the
// page is idle (~1 rAF/4s), so Playwright's frame-based "stable" actionability
// wait would hang on every click. The elements are verified visible and static,
// so we dispatch events with force:true. assertions (toBeVisible / toHaveText)
// poll the DOM and do not depend on frames.

const click = (loc) => loc.click({ force: true });

// Writes (create / edit / delete) require unlocking with the password.
// The test server sets KUNDO_DELETE_PASSWORD=tajne (see playwright.config.js).
async function unlock(page) {
  page.once('dialog', d => d.accept('tajne'));
  await click(page.locator('#lockToggle'));
  await expect(page.locator('#lockToggle')).toContainText('odemčené');
}

// End-to-end flow:
//  - home starts (list renders)
//  - unlock editing with the password, then create a new tournament
//  - groups render (4 groups of 4 => 6 matches each)
//  - entering a score awards points and updates the ranking
//  - the result PERSISTS across a reload (F5) -> proves DB persistence
//  - a second browser context (LOCKED) sees it read-only -> shared + gated
//  - picking a bracket winner + cup works
//  - delete removes it

test('create, score, persist across reload, and it is shared', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();

  // Unlock editing, then create a new tournament.
  await unlock(page);
  await click(page.locator('#view-home a[href="#/new"]'));
  await expect(page.locator('#view-new')).toBeVisible();

  const name = 'E2E Turnaj ' + Date.now();
  await page.locator('#tName').fill(name, { force: true });

  // Pick Puklíř and confirm the 4 group blocks prefilled & changed with discipline.
  // (textarea .value, not textContent -> use toHaveValue.)
  await page.locator('input[name="discipline"][value="puklir"]').check({ force: true });
  await expect(page.locator('#tGroups textarea')).toHaveCount(4);
  // Apollinaire is the 16th puklíř name -> lands in group 4 (data-group="3").
  await expect(page.locator('#tGroups textarea[data-group="3"]')).toHaveValue(/Apollinaire/);

  await click(page.locator('#newForm button[type="submit"]'));

  // Now on the tournament view, full-width single discipline.
  await expect(page.locator('#view-tournament')).toBeVisible();
  await expect(page.locator('#disciplineTitle')).toContainText(name);
  await expect(page.locator('#disciplineTitle')).toContainText('Puklíř');

  // URL carries the tournament id (shareable "get").
  const url = page.url();
  expect(url).toMatch(/#\/t\//);
  const id = url.split('#/t/')[1].split('-')[0];
  expect(id).toBeTruthy();

  // 4 groups, each a table with 6 match rows.
  await expect(page.locator('#disciplineGroups .group')).toHaveCount(4);
  const firstGroupRows = page.locator('#disciplineGroups .group').first().locator('tbody tr');
  await expect(firstGroupRows).toHaveCount(6);

  // Enter a score in the first match of the first group: 5 : 2 -> 3 body : 0.
  const inputs = () => page.locator('#disciplineGroups .group').first().locator('tbody tr').first().locator('.score-cell input');
  await inputs().nth(0).fill('5', { force: true });
  await inputs().nth(0).dispatchEvent('change');
  await inputs().nth(1).fill('2', { force: true });
  await inputs().nth(1).dispatchEvent('change');

  // Points cell (Body 1) should become 3.
  const body1 = () => page.locator('#disciplineGroups .group').first().locator('tbody tr').first().locator('.result-cell').first();
  await expect(body1()).toHaveText('3');

  // Ranking should now show a player with "3 bodů".
  await expect(page.locator('#rankingContent')).toContainText('3 bodů');

  // Wait for the debounced save to flush.
  await page.waitForTimeout(700);

  // --- F5: reload and confirm the score survived (loaded from the DB) ---
  await page.reload();
  await expect(page.locator('#view-tournament')).toBeVisible();
  await expect(page.locator('#disciplineTitle')).toContainText(name);
  await expect(body1()).toHaveText('3');

  // --- Shared + gated: a brand-new context (LOCKED) sees it read-only ---
  const ctx2 = await page.context().browser().newContext();
  const page2 = await ctx2.newPage();
  await page2.goto('/#/t/' + id);
  await expect(page2.locator('#disciplineTitle')).toContainText(name);
  // Read-only: the score is shown as plain text, no editable inputs.
  await expect(page2.locator('#readOnlyBanner')).toBeVisible();
  await expect(page2.locator('#disciplineGroups .score-cell input')).toHaveCount(0);
  await expect(page2.locator('#disciplineGroups .group').first().locator('tbody tr').first().locator('.result-cell').first()).toHaveText('3');
  await ctx2.close();

  // --- Bracket: place a player into the final and crown a winner ---
  const finalPlayer1 = () => page.locator('.bracket-round').last().locator('.match-player').first();
  await click(finalPlayer1());
  const selectorInput = finalPlayer1().locator('input[type="text"]');
  await expect(selectorInput).toBeVisible();
  await click(finalPlayer1().locator('[data-player-id]').first());
  await expect(finalPlayer1()).not.toHaveText('-');

  // Crown with the cup.
  await click(finalPlayer1().getByText('🏆'));
  await expect(page.locator('#winnersDisplay')).toContainText('Vítěz');

  await page.waitForTimeout(700);

  // --- Delete (unlocked): confirm dialog removes it ---
  page.once('dialog', d => d.accept());
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#tournamentList')).not.toContainText(name);
});

test('groups can have 3 or 4 players (variable group sizes)', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();

  await unlock(page);
  await click(page.locator('#view-home a[href="#/new"]'));
  await expect(page.locator('#view-new')).toBeVisible();

  const name = 'E2E Variabilní ' + Date.now();
  await page.locator('#tName').fill(name, { force: true });

  // Group 1: 4 players, groups 2–4: 3 players each.
  await page.locator('#tGroups textarea[data-group="0"]').fill('A1\nA2\nA3\nA4', { force: true });
  await page.locator('#tGroups textarea[data-group="1"]').fill('B1\nB2\nB3', { force: true });
  await page.locator('#tGroups textarea[data-group="2"]').fill('C1\nC2\nC3', { force: true });
  await page.locator('#tGroups textarea[data-group="3"]').fill('D1\nD2\nD3', { force: true });

  await click(page.locator('#newForm button[type="submit"]'));
  await expect(page.locator('#view-tournament')).toBeVisible();

  // Still 4 groups.
  await expect(page.locator('#disciplineGroups .group')).toHaveCount(4);

  // Group 1 (4 players) -> 6 matches; groups 2–4 (3 players) -> 3 matches each.
  const groups = page.locator('#disciplineGroups .group');
  await expect(groups.nth(0).locator('tbody tr')).toHaveCount(6);
  await expect(groups.nth(1).locator('tbody tr')).toHaveCount(3);
  await expect(groups.nth(2).locator('tbody tr')).toHaveCount(3);
  await expect(groups.nth(3).locator('tbody tr')).toHaveCount(3);

  // Score a match in the 3-player group and confirm points land.
  const inputs = groups.nth(1).locator('tbody tr').first().locator('.score-cell input');
  await inputs.nth(0).fill('5', { force: true });
  await inputs.nth(0).dispatchEvent('change');
  await inputs.nth(1).fill('3', { force: true });
  await inputs.nth(1).dispatchEvent('change');
  await expect(groups.nth(1).locator('tbody tr').first().locator('.result-cell').first()).toHaveText('3');
  await expect(page.locator('#rankingContent')).toContainText('3 bodů');

  // Clean up.
  await page.waitForTimeout(700);
  page.once('dialog', d => d.accept());
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-home')).toBeVisible();
});

test('locked viewers are read-only and auto-refresh within 10s', async ({ page }) => {
  // Editor creates a tournament (default roster).
  await page.goto('/#/');
  await unlock(page);
  await click(page.locator('#view-home a[href="#/new"]'));
  await expect(page.locator('#view-new')).toBeVisible();
  const name = 'E2E Live ' + Date.now();
  await page.locator('#tName').fill(name, { force: true });
  await click(page.locator('#newForm button[type="submit"]'));
  await expect(page.locator('#view-tournament')).toBeVisible();
  const id = page.url().split('#/t/')[1].split('-')[0];

  // A separate, LOCKED context is a plain viewer.
  const ctx2 = await page.context().browser().newContext();
  const viewer = await ctx2.newPage();
  await viewer.goto('/#/t/' + id);
  await expect(viewer.locator('#readOnlyBanner')).toBeVisible();
  await expect(viewer.locator('#disciplineGroups .score-cell input')).toHaveCount(0);
  const viewerResult = viewer.locator('#disciplineGroups .group').first().locator('tbody tr').first().locator('.result-cell').first();
  await expect(viewerResult).toHaveText('0');

  // Editor enters a score (5:2 -> 3 points) and it saves.
  const inputs = page.locator('#disciplineGroups .group').first().locator('tbody tr').first().locator('.score-cell input');
  await inputs.nth(0).fill('5', { force: true });
  await inputs.nth(0).dispatchEvent('change');
  await inputs.nth(1).fill('2', { force: true });
  await inputs.nth(1).dispatchEvent('change');
  await page.waitForTimeout(700);

  // The viewer picks it up automatically (10s poll), WITHOUT a reload.
  await expect(viewerResult).toHaveText('3', { timeout: 15000 });
  await ctx2.close();

  // Clean up.
  page.once('dialog', d => d.accept());
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-home')).toBeVisible();
});

test('home list renders', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#tournamentList')).toBeVisible();
});
