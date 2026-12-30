import { expect, test, type Page } from '@playwright/test';
import { boot, SHOTS } from './helpers';

/** Shoots, and plays time forward to the next turn (or the end). */
async function hit(page: Page, power: number): Promise<void> {
  await page.evaluate((p) => {
    const b = window.__bendy;
    b.manual(true);
    b.skipSpin();
    b.untilPhase('plan', 10);
    const n = b.state().shots + 1;
    b.shoot(p);
    for (let i = 0; i < 6000; i++) {
      b.tick(1 / 60);
      const s = b.state();
      if (s.phase === 'over' || (s.phase === 'plan' && s.shots === n)) break;
    }
    b.tick(1 / 60, 120);
    b.manual(false);
  }, power);
}

test('the daily: three hits, one try, kept through a reload, then a score to share', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date(2027, 0, 5, 15, 0));
  await boot(page, '?mute=1', errors);
  await expect(page.getByRole('button', { name: 'The Daily' })).toContainText('#9');
  await page.screenshot({ path: `${SHOTS}/15-home.png` });
  await page.getByRole('button', { name: 'The Daily' }).click();
  await expect(page.locator('.intro-card')).toContainText('TUE 5 JAN');
  await page.screenshot({ path: `${SHOTS}/16-daily-intro.png` });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await hit(page, 0.8);
  await expect(page.locator('.score .value')).toHaveText('1/3');
  await expect(page.locator('.next-angle')).toHaveClass(/show/);
  // No second go, and no link that would give the table away.
  await expect(page.getByRole('button', { name: 'New game' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'SHARE', exact: true })).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/17-daily-play.png` });
  const before = await page.evaluate(() => window.__bendy.state());

  // A reload picks up on the same table with the same hits left.
  await page.reload();
  await page.waitForFunction(() => window.__bendy?.ready === true);
  await expect(page.getByRole('button', { name: 'The Daily' })).toContainText('2 of your 3 hits');
  await page.getByRole('button', { name: 'The Daily' }).click();
  const after = await page.evaluate(() => window.__bendy.state());
  expect(after.shots).toBe(1);
  expect(after.balls).toEqual(before.balls);
  expect(after.aim).toBe(before.aim);

  await hit(page, 1);
  // Leaving during the last hit does not take it back.
  await page.evaluate(() => {
    window.__bendy.manual(true);
    window.__bendy.skipSpin();
    window.__bendy.untilPhase('plan', 10);
    window.__bendy.shoot(0.6);
    window.__bendy.untilPhase('sim', 10);
  });
  await page.reload();
  await page.waitForFunction(() => window.__bendy?.ready === true);
  await expect(page.getByRole('button', { name: 'The Daily' })).toContainText('Today: ');
  await page.getByRole('button', { name: 'The Daily' }).click();
  const card = page.locator('.daily-card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('9:00:00');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/18-daily-over.png` });

  // The keyboard's "again" gets nowhere, and the score goes to the clipboard.
  await page.keyboard.press('Space');
  expect(await page.evaluate(() => window.__bendy.phase())).toBe('over');
  await page.getByRole('button', { name: 'Share your score' }).click();
  await expect(page.locator('.toast')).toContainText('COPIED');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Bendy Billiards #9 · \d+\/10.*\n(.+\n){3}http:\/\/127\.0\.0\.1:4173\/$/);

  // Now that it is over, the shot can be sent; someone yet to play is told to play first.
  const url: string = await page.evaluate(() => window.__bendy.shareLink());
  await page.goto('about:blank');
  await page.goto(url);
  await page.waitForFunction(() => window.__bendy?.game.rules.mode === 'viewer');
  await page.evaluate(() => localStorage.clear());
  await page.goto('about:blank');
  await page.goto(url);
  await expect(page.locator('.toast')).toContainText('PLAY TODAY');
  expect(await page.evaluate(() => window.__bendy.game.rules.mode)).toBe('free');
  expect(errors).toEqual([]);
});
