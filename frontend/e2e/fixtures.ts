import { test as base, expect } from "@playwright/test";

/**
 * Shared Playwright fixture (docs/jobs-table-sqlite/design.md, Trap 36).
 *
 * The backend keeps one DATA_DIR for the whole `npm test` run, so a search in one spec would
 * pre-fill the Search form in the next one. Every spec except last-search.test.ts imports `test`
 * from here: `GET /api/v1/search/last` always answers `null`, so the form starts with defaults.
 *
 * Every column is shown (the app hides some by default, see layout.test.ts), so the specs can
 * sort, filter and read all of them.
 */
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => {
      const key = "rr.jobTable.hiddenColumns";
      if (localStorage.getItem(key) === null) localStorage.setItem(key, "[]");
    });
    await page.route(/\/api\/v1\/search\/last$/, (route) =>
      route.request().method() === "GET"
        ? route.fulfill({ status: 200, contentType: "application/json", body: "null" })
        : route.fallback()
    );
    await use(page);
  },
});

export { expect };
