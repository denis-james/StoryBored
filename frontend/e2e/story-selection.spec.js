import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Keep external fonts, logos and poster availability out of offline assertions.
  await page.route(
    /https:\/\/(fonts\.(googleapis|gstatic)\.com|www\.themoviedb\.org|image\.tmdb\.org)\//,
    (route) => route.abort(),
  );
});

test('search Dar, select Dark S2 E3, save, reload, and restore the progress editor', async ({
  page,
}, testInfo) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('searchbox', { name: 'Search movies and TV series' }).fill('Dar');
  await page.getByRole('button', { name: 'TV series', exact: true }).click();
  await page
    .getByRole('button', { name: /Dark.*2017.*TV series/ })
    .first()
    .click();
  await page.getByLabel('Your progress', { exact: true }).selectOption('in_progress');
  await page.getByLabel('Season', { exact: true }).selectOption('2');
  await expect(page.getByLabel('Last completed episode')).toBeEnabled();
  await page.getByLabel('Last completed episode').selectOption('3');
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved Dark' })).toContainText(
    'Season 2 · Episode 3 completed',
  );
  await expect(page.locator('#your-stories')).toContainText('Season 2 · Episode 3 completed');
  await expect(page.locator('body')).not.toContainText('SPOILER');
  await page.screenshot({
    path: `../.local/screenshots/selection-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.reload();
  await page.locator('#your-stories').getByRole('button', { name: /Dark/ }).click();
  await expect(page.getByLabel('Season', { exact: true })).toHaveValue('2');
  await expect(page.getByLabel('Last completed episode')).toHaveValue('3');
  await page.getByLabel('Season', { exact: true }).selectOption('0');
  await expect(page.getByLabel('Last completed episode')).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Save my place' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  expect(errors).toEqual([]);
});

test('movie progress, complete state, and duplicate saves update the shelf', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox').fill('Example');
  await page.getByRole('button', { name: 'Movies', exact: true }).click();
  await page
    .getByRole('button', { name: /Example Movie.*2020.*Movie/ })
    .first()
    .click();
  await page.getByLabel('Your progress', { exact: true }).selectOption('in_progress');
  await page.getByLabel('Minutes watched').fill('45');
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(page.locator('#your-stories')).toContainText('45 minutes watched');
  await page.getByLabel('Minutes watched').fill('120');
  await expect(page.getByRole('button', { name: 'Save my place' })).toBeDisabled();
  await page.getByLabel('Your progress', { exact: true }).selectOption('completed');
  await page.getByRole('button', { name: 'Save my place' }).click();
  await expect(
    page.locator('#your-stories').getByRole('button', { name: /Example Movie/ }),
  ).toHaveCount(1);
  await expect(page.locator('#your-stories')).toContainText('Completed');
});

test('empty results, provider failure, retry and recovery', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('searchbox').fill('no-such-title');
  await expect(page.getByRole('heading', { name: 'No stories found' })).toBeVisible();
  await page.getByRole('searchbox').fill('error');
  await expect(page.getByRole('alert')).toContainText('too many requests');
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('too many requests');
  await page.getByRole('searchbox').fill('Dar');
  await expect(page.locator('.results-list')).toContainText('Dark');
  await page.getByRole('searchbox').fill('');
  await expect(page.getByRole('heading', { name: 'So, what are you watching?' })).toBeVisible();
});

test('missing token keeps the app available and explains setup', async ({ page }, testInfo) => {
  await page.goto('http://127.0.0.1:8001');
  await expect(page.getByRole('status').filter({ hasText: 'One small setup step' })).toBeVisible();
  await expect(page.locator('#your-stories')).toContainText('Your shelf is a blank page');
  await page.screenshot({
    path: `../.local/screenshots/missing-token-${testInfo.project.name}.png`,
    fullPage: true,
  });
  await page.getByRole('searchbox').fill('Dar');
  await expect(page.getByRole('alert')).toContainText('TMDB_READ_ACCESS_TOKEN');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
