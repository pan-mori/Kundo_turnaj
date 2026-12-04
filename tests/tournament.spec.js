import { test, expect } from '@playwright/test';

// NOTE on `force: true`:
// This headless container stops producing compositor animation frames when the
// page is idle (~1 rAF/4s), so Playwright's frame-based "stable" actionability
// wait would hang on every click. The elements are verified visible and static,
// so we dispatch events with force:true. assertions (toBeVisible / toHaveText)
// poll the DOM and do not depend on frames.

const click = (loc) => loc.click({ force: true });

// End-to-end flow:
//  - home starts (list renders)
//  - create a new tournament (prefilled roster, discipline choice)
//  - groups render (4 groups of 4 => 6 matches each)
//  - entering a score awards points and updates the ranking
//  - the result PERSISTS across a reload (F5) -> proves DB persistence
//  - a second browser context sees the same tournament -> proves it's shared
//  - picking a bracket winner + cup works
//  - delete removes it

test('create, score, persist across reload, and it is shared', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();

  // Create a new tournament.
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

  // --- Shared: a brand-new context (different "browser") sees it too ---
  const ctx2 = await page.context().browser().newContext();
  const page2 = await ctx2.newPage();
  await page2.goto('/#/t/' + id);
  await expect(page2.locator('#disciplineTitle')).toContainText(name);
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

  // --- Delete requires the password: wrong password must NOT delete ---
  page.once('dialog', d => d.accept('spatne-heslo'));
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-tournament')).toBeVisible();
  await expect(page.locator('#disciplineTitle')).toContainText(name);

  // --- Correct password deletes ---
  page.once('dialog', d => d.accept('tajne'));
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#tournamentList')).not.toContainText(name);
});

test('groups can have 3 or 4 players (variable group sizes)', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();

  await click(page.locator('#view-home a[href="#/new"]'));
  await expect(page.locator('#view-new')).toBeVisible();

  const name = 'E2E Variabilní ' + Date.now();
  await page.locator('#tName').fill(name, { force: true });

  // Group 1: 4 players, group 2: 3 players, groups 3 & 4: 3 players each.
  await page.locator('#tGroups textarea[data-group="0"]').fill('A1\nA2\nA3\nA4', { force: true });
  await page.locator('#tGroups textarea[data-group="1"]').fill('B1\nB2\nB3', { force: true });
  await page.locator('#tGroups textarea[data-group="2"]').fill('C1\nC2\nC3', { force: true });
  await page.locator('#tGroups textarea[data-group="3"]').fill('D1\nD2\nD3', { force: true });

  await click(page.locator('#newForm button[type="submit"]'));
  await expect(page.locator('#view-tournament')).toBeVisible();

  // Still 4 groups.
  await expect(page.locator('#disciplineGroups .group')).toHaveCount(4);

  // Group 1 (4 players) -> 6 matches; group 2 (3 players) -> 3 matches.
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

  // Clean up: delete it (test password from playwright.config.js).
  await page.waitForTimeout(700);
  page.once('dialog', d => d.accept('tajne'));
  await click(page.getByRole('button', { name: /Smazat turnaj/ }));
  await expect(page.locator('#view-home')).toBeVisible();
});

test('home list renders', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.locator('#view-home')).toBeVisible();
  await expect(page.locator('#tournamentList')).toBeVisible();
});
