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

async function stubSearch(page: Page, jobs: ReturnType<typeof job>[]) {
  const total = jobs.length;
  const events = [{ type: "start", total }, { type: "chunk", jobs, processed: total, total }, { type: "done", total }];
  await page.route(/\/api\/v1\/search\/$/, (route) =>
    route.fulfill({
      contentType: "application/x-ndjson",
      body: events.map((e) => JSON.stringify(e) + "\n").join(""),
    })
  );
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
  await stubSearch(page, jobs);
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

test("Top applicant only sits before Hybrid on Search, keeps just the tagged jobs, and is not on History", async ({
  page,
}) => {
  const jobs = [
    job("a", { top_applicant: true }),
    job("b", { top_applicant: false }),
    job("c", { top_applicant: null }),
  ];
  await openHistory(page, jobs);
  await expect(page.getByTestId("top-applicant-only")).toHaveCount(0);

  await stubSearch(page, jobs);
  await page.goto("/");
  await expect(page.locator(".chips .chip")).toHaveText([
    /Max age/,
    /Min match score/,
    /Pages/,
    "On-site",
    "Top applicant only",
    "Hybrid",
  ]);
  await page.getByTestId("search-button").click();
  await expect(page.locator("tbody tr")).toHaveCount(3);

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

test.describe("interview date", () => {
  test.use({ timezoneId: "Asia/Jerusalem" });

  test("an event is saved with the chosen local date and time; the timeline is in date order", async ({ page }) => {
    const interviews = [
      { id: "2", datetime: "2027-02-01T08:00:00Z", with_whom: "Later", interview_type: "video", notes: "" },
      { id: "1", datetime: "2027-01-05T08:00:00Z", with_whom: "Sooner", interview_type: "phone", notes: "" },
    ];
    await openHistory(page, [job("a", { interviews })]);
    let body: Record<string, unknown> = {};
    await page.route(/\/interviews$/, (route) => {
      body = route.request().postDataJSON();
      return route.fulfill({ json: job("a") });
    });
    await page.getByTestId("status-button").click();
    await expect(page.locator(".timeline li")).toHaveText([/Sooner/, /Later/]);

    const date = page.getByTestId("interview-date");
    await expect(date).toHaveValue(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/); // starts at now
    await date.fill("");
    await expect(page.getByRole("button", { name: "Add event" })).toBeDisabled();
    await date.fill("2027-01-15T14:30");
    await page.getByLabel("With whom").fill("Dana");
    await page.getByRole("button", { name: "Add event" }).click();
    await expect.poll(() => body).toMatchObject({ datetime: "2027-01-15T12:30:00.000Z", with_whom: "Dana" });
  });
});

test("the Excluded companies window lists the hidden companies; Escape closes only the window", async ({ page }) => {
  const list = [
    { company: "Hidden Two", excluded_at: "2026-12-30T10:00:00Z" },
    { company: "Hidden One", excluded_at: "2026-12-01T10:00:00Z" },
  ];
  await page.route(/\/exclusions\/companies$/, (route) => route.fulfill({ json: list }));
  await stubSearch(page, [job("a")]);
  await page.route(/\/api\/v1\/pipeline\/a$/, (route) => route.fulfill({ json: job("a") }));
  await page.goto("/");
  await page.getByTestId("search-button").click();
  await page.getByTestId("status-button").click();
  await page.getByTestId("excluded-companies-button").click();
  const win = page.getByRole("dialog", { name: "Excluded companies" });
  await expect(win.getByRole("heading")).toHaveText("Excluded companies (2)");
  await expect(win.locator("li")).toHaveText(["Hidden Two30 Dec 2026", "Hidden One1 Dec 2026"]);
  await page.keyboard.press("Escape");
  await expect(win).toHaveCount(0);
  await expect(page.getByTestId("details-panel")).toBeVisible();

  list.length = 0; // opened again: read again
  await page.getByTestId("excluded-companies-button").click();
  await expect(win).toContainText("None yet");
  await win.getByRole("button", { name: "Close excluded companies" }).click();
  await expect(win).toHaveCount(0);
});

test("all text is at least 12pt", async ({ page }) => {
  await openHistory(page, [job("a", { top_applicant: true, fast_growing: true })]);
  await page.getByTestId("status-button").click();
  await expect(page.getByTestId("details-panel")).toBeVisible();
  const small = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim()))
        .filter((el) => !el.matches("script, style, option, .sort-arrow, .sort-rank, .x-btn"))
        .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
        .map((el) => `${el.tagName}.${el.className}: ${el.textContent}`)
    );
  expect(await small()).toEqual([]);
  await page.getByTestId("filter-btn-published").click();
  expect(await small()).toEqual([]);
  await page.goto("/");
  await page.getByTestId("excluded-companies-button").click();
  await expect(page.getByTestId("excluded-companies")).toBeVisible();
  expect(await small()).toEqual([]);
});
