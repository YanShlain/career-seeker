import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// "Load more": runs the last search again with more LinkedIn pages and adds the new jobs.
// Every search is answered by a route; ids "lm-*" are never in mock data.

const stubRow = (n: number, extra: Record<string, unknown> = {}) => ({
  job_id: `lm-${n}`,
  company: `More Co ${n}`,
  position: `More Role ${n}`,
  published: `${n} days ago`,
  applicant_count: null,
  employees_on_linkedin: 100,
  headcount_growth_pct: null,
  fast_growing: false,
  match_score: 80,
  location: "Tel Aviv",
  work_type: "Hybrid",
  salary: "—",
  url: `https://www.linkedin.com/jobs/view/lm-${n}/`,
  progress_stage: null,
  already_applied: null,
  top_applicant: null,
  ...extra,
});

interface Answer {
  ids?: number[];
  start?: Record<string, unknown>;
  status?: number;
}

/** Answers searches in order; the returned list records each request. */
async function stubSearches(page: Page, answers: Answer[]) {
  const calls: { loadMore: boolean; body: Record<string, unknown> }[] = [];
  await page.route(/\/api\/v1\/search\/(\?.*)?$/, (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const { ids = [], start = {}, status = 200 } = answers[calls.length];
    calls.push({
      loadMore: new URL(route.request().url()).searchParams.get("load_more") === "true",
      body: route.request().postDataJSON(),
    });
    if (status !== 200) {
      return route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify({ detail: { error: "mcp_unavailable", message: "LinkedIn is down" } }),
      });
    }
    const total = ids.length;
    const events = [
      { type: "start", total, ...start },
      { type: "chunk", jobs: ids.map((n) => stubRow(n)), processed: total, total },
      { type: "done", total },
    ];
    return route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body: events.map((e) => JSON.stringify(e)).join("\n") + "\n",
    });
  });
  return calls;
}

const rows = (page: Page) => page.getByTestId("results-table").locator("tbody tr");
const positions = (page: Page) => rows(page).getByTestId("position-link").allTextContents();
const numbers = (page: Page) => rows(page).getByTestId("row-number").allTextContents();
const button = (page: Page) => page.getByTestId("load-more-button");
const search = (page: Page) => page.getByTestId("search-button").click();

test.beforeEach(async ({ page }) => {
  await page.goto("/");
});

test("Load more asks for two more pages, adds the new jobs in order and shows no job twice", async ({
  page,
}) => {
  const calls = await stubSearches(page, [
    { ids: [1, 3], start: { has_more: true } },
    { ids: [1, 3, 2, 4], start: { has_more: true } },
  ]);
  await expect(button(page)).toHaveCount(0);
  await search(page);
  await expect(rows(page)).toHaveCount(2);

  await button(page).click();
  await expect(rows(page)).toHaveCount(4);
  expect(await positions(page)).toEqual(["More Role 1", "More Role 2", "More Role 3", "More Role 4"]);
  expect(await numbers(page)).toEqual(["1", "2", "3", "4"]);
  expect(calls.map((c) => [c.loadMore, c.body.max_pages])).toEqual([
    [false, 3],
    [true, 5],
  ]);
  await expect(page.getByTestId("max-pages")).toHaveValue("3");
});

test("Load more keeps the filters of the last search when the form was edited", async ({ page }) => {
  const calls = await stubSearches(page, [{ ids: [1] }, { ids: [1, 2] }]);
  await page.getByTestId("search-keywords").fill("golang");
  await search(page);
  await expect(rows(page)).toHaveCount(1);
  await page.getByTestId("search-keywords").fill("something else");
  await button(page).click();
  await expect(rows(page)).toHaveCount(2);
  expect(calls[1].body).toEqual({ ...calls[0].body, max_pages: 5 });
});

test("the button gives way to a note when LinkedIn has no more pages", async ({ page }) => {
  await stubSearches(page, [{ ids: [1], start: { has_more: false } }]);
  await search(page);
  await expect(page.getByTestId("load-more-end")).toHaveText("LinkedIn has no more results for this search");
  await expect(button(page)).toHaveCount(0);
});

test("Load more stops at 10 pages", async ({ page }) => {
  const calls = await stubSearches(page, [
    { ids: [1], start: { has_more: true } },
    { ids: [1, 2], start: { has_more: true } },
  ]);
  await page.getByTestId("max-pages").fill("9");
  await search(page);
  await button(page).click();
  await expect(page.getByTestId("load-more-end")).toHaveText("Reached the limit of 10 pages");
  expect(calls[1].body.max_pages).toBe(10);
});

test("a failed Load more keeps the rows and can be tried again", async ({ page }) => {
  const calls = await stubSearches(page, [{ ids: [1] }, { status: 503 }, { ids: [1, 2] }]);
  await search(page);
  await expect(rows(page)).toHaveCount(1);
  await button(page).click();
  await expect(page.getByText("LinkedIn is down")).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await button(page).click();
  await expect(rows(page)).toHaveCount(2);
  expect(calls[2].body.max_pages).toBe(5);
});

test("a new search replaces the rows and starts again from the form's pages", async ({ page }) => {
  const calls = await stubSearches(page, [{ ids: [1] }, { ids: [1, 2] }, { ids: [5] }, { ids: [5, 6] }]);
  await search(page);
  await button(page).click();
  await expect(rows(page)).toHaveCount(2);
  await search(page);
  await expect(rows(page)).toHaveCount(1);
  expect(await positions(page)).toEqual(["More Role 5"]);
  await button(page).click();
  await expect(rows(page)).toHaveCount(2);
  expect(calls.map((c) => c.body.max_pages)).toEqual([3, 5, 3, 5]);
});
