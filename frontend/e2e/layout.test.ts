import { expect, test, type Page } from "@playwright/test";

// The refined table (some columns under the job title, column choices) and the details pane on
// the right. Uses Playwright's own `test`: the shared fixture shows every column.

const job = (id: string, extra: Record<string, unknown> = {}) => ({
  job_id: id,
  company: `Layout Co ${id}`,
  position: `Layout Role ${id}`,
  published: "2 hours ago",
  applicant_count: "47 applicants",
  employees_on_linkedin: 1234,
  headcount_growth_pct: 42,
  match_score: 80,
  location: "Haifa",
  work_type: "Hybrid",
  url: `https://www.linkedin.com/jobs/view/${id}/`,
  progress_stage: "applied",
  status_changed_at: null,
  interviews: [],
  description: "First paragraph.\n\n\n\n\nSecond paragraph.\n\n… more\nSet alert for similar jobs\n\nChart noise",
  ...extra,
});

async function openHistory(page: Page, jobs = [job("a"), job("b", { location: "" })]) {
  await page.route(/\/api\/v1\/pipeline$/, (route) => route.fulfill({ json: jobs }));
  await page.route(/\/api\/v1\/pipeline\/[^/]+$/, (route) =>
    route.fulfill({ json: jobs.find((j) => route.request().url().endsWith(`/${j.job_id}`)) })
  );
  await page.goto("/pipeline");
  await expect(page.locator("tbody tr")).toHaveCount(jobs.length);
}

const headers = (page: Page) =>
  page.locator("thead th").evaluateAll((ths) => ths.map((th) => th.getAttribute("data-testid")));

test("company, location and work type sit under the title until they get their own column", async ({ page }) => {
  await openHistory(page);
  expect(await headers(page)).toEqual([
    "col-row_number",
    "col-position",
    "col-published",
    "col-applicant_count",
    "col-headcount_growth_pct",
    "col-match_score",
    "col-progress_stage",
    "col-status_changed_at",
  ]);
  await expect(page.locator(".job-sub")).toHaveText(["Layout Co aHaifaHybrid", "Layout Co bHybrid"]);

  await page.getByTestId("columns-button").click();
  const list = page.getByTestId("columns-list");
  await expect(list.getByLabel("Position")).toHaveCount(0); // always shown
  await list.getByLabel("Company").check();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(page.getByTestId("col-company")).toBeVisible();
  await expect(page.locator(".job-sub")).toHaveText(["HaifaHybrid", "Hybrid"]);

  await page.reload(); // the choice is remembered
  await expect(page.getByTestId("col-company")).toBeVisible();
});

test("hiding a column drops its filter and sort", async ({ page }) => {
  await openHistory(page, [job("a", { match_score: 10 }), job("b", { match_score: 90 })]);
  await page.getByTestId("col-match_score").click();
  await page.getByTestId("filter-btn-match_score").click();
  await page.getByTestId("filter-op").selectOption("gte");
  await page.getByTestId("filter-value").fill("50");
  await page.getByTestId("filter-done").click();
  await expect(page.locator("tbody tr")).toHaveCount(1);

  await page.getByTestId("columns-button").click();
  await page.getByTestId("columns-list").getByLabel("Score").uncheck();
  await expect(page.getByTestId("col-match_score")).toHaveCount(0);
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByTestId("clear-sort")).toHaveCount(0);
});

test("a row click opens the details on the right, with the job description", async ({ page }) => {
  await openHistory(page);
  await page.locator("tbody tr").nth(1).getByText("2 hours ago").click();
  const panel = page.getByTestId("details-panel");
  await expect(panel.getByRole("heading", { level: 2 })).toHaveText("Layout Role b");
  await expect(page.locator("tbody tr.selected")).toContainText("Layout Role b");
  await expect(panel.getByTestId("details-open")).toHaveAttribute("href", "https://www.linkedin.com/jobs/view/b/");
  expect(await panel.getByTestId("details-description").textContent()).toBe("First paragraph.\n\nSecond paragraph.");

  const [table, pane] = [await page.locator(".main-pane").boundingBox(), await panel.boundingBox()];
  expect(pane!.x).toBeGreaterThanOrEqual(table!.x + table!.width - 1);
  expect(pane!.y).toBe(table!.y);

  await page.setViewportSize({ width: 800, height: 800 }); // narrow: under the table
  await expect.poll(async () => (await panel.boundingBox())!.x).toBe(0);
});

test("opening a posting marks a job without a status as viewed and leaves other statuses alone", async ({
  page,
  context,
}) => {
  await context.route(/www\.linkedin\.com/, (route) => route.fulfill({ contentType: "text/html", body: "stub" }));
  const viewed: string[] = [];
  await page.route(/\/pipeline\/[^/]+\/viewed$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-2)!;
    viewed.push(id);
    return route.fulfill({ json: job(id, { progress_stage: "viewed" }) });
  });
  const jobs = [job("n1", { progress_stage: null }), job("n2", { progress_stage: null }), job("n3")];
  await page.route(/\/api\/v1\/pipeline\/[^/]+$/, (route) =>
    route.fulfill({ json: jobs.find((j) => route.request().url().endsWith(`/${j.job_id}`)) })
  );
  await page.route(/\/api\/v1\/search\/$/, (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: [{ type: "start", total: 3 }, { type: "chunk", jobs, processed: 3, total: 3 }, { type: "done", total: 3 }]
        .map((l) => JSON.stringify(l) + "\n")
        .join(""),
    })
  );
  await page.goto("/");
  await page.getByTestId("search-button").click();
  const row = (id: string) => page.locator("tbody tr").filter({ hasText: `Layout Role ${id}` });
  const status = (id: string) => row(id).getByTestId("status-button");
  const opens = async (click: () => Promise<void>) => {
    const popup = context.waitForEvent("page");
    await click();
    await (await popup).close();
  };

  await opens(() => row("n1").getByTestId("position-link").click());
  await expect(status("n1")).toHaveText("Viewed");

  await status("n2").click();
  await opens(() => page.getByTestId("details-open").click());
  await expect(status("n2")).toHaveText("Viewed");
  await expect(page.getByTestId("details-progress")).toHaveValue("viewed");

  await opens(() => row("n3").getByTestId("position-link").click());
  await expect(status("n3")).toHaveText("Applied");
  expect(viewed).toEqual(["n1", "n2"]);
});

test("Top applicant only keeps just the tagged jobs, until it is switched off or filters are cleared", async ({
  page,
}) => {
  await openHistory(page, [
    job("a", { top_applicant: true }),
    job("b", { top_applicant: false }),
    job("c", { top_applicant: null }),
  ]);
  const only = page.getByLabel("Top applicant only");
  await only.check();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("Layout Role a");
  await expect(page.getByTestId("filtered-count")).toHaveText("Showing 1 of 3");
  await only.uncheck();
  await expect(page.locator("tbody tr")).toHaveCount(3);

  await only.check();
  await page.getByTestId("clear-filters").click();
  await expect(only).not.toBeChecked();
  await expect(page.locator("tbody tr")).toHaveCount(3);
});
