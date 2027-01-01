import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Public routes that render without signing in and without a record id.
const PUBLIC_ROUTES = [
  '/',
  '/announcements',
  '/directory',
  '/documents',
  '/emergency',
  '/events',
  '/map',
  '/officials',
  '/privacy',
  '/terms',
  '/track',
  '/login',
  '/auth/sign-in',
  '/auth/sign-up',
  '/auth/reset-password',
  '/auth/update-password',
];

const SCHEMES = ['light', 'dark'] as const;

for (const scheme of SCHEMES) {
  test.describe(`public smoke (${scheme})`, () => {
    test.use({ colorScheme: scheme });

    for (const route of PUBLIC_ROUTES) {
      test(`${route} loads without console errors or axe violations`, async ({ page }) => {
        const consoleErrors: string[] = [];
        page.on('console', (msg) => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', (err) => consoleErrors.push(`pageerror: ${err.message}`));

        const response = await page.goto(route, { waitUntil: 'load' });
        expect(response?.status(), `${route} should respond 200`).toBe(200);
        await page.waitForLoadState('networkidle').catch(() => {});
        await expect(page.locator('main')).toHaveCount(1);

        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'])
          .analyze();
        const summary = results.violations.map(
          (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        );
        expect(summary, `axe violations on ${route} (${scheme})`).toEqual([]);
        expect(consoleErrors, `console errors on ${route} (${scheme})`).toEqual([]);
      });
    }
  });
}
