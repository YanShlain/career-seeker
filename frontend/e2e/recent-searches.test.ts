import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Keywords and Location have a dropdown with the last 5 unique values searched (GET /search/recent).

const options = (page: Page, id: string) => page.getByTestId(`${id}-list`).getByRole("option");

async function search(page: Page, keywords: string, location: string) {
  await page.getByTestId("search-keywords").fill(keywords);
  await page.getByTestId("search-location").fill(location);
  const done = page.waitForResponse((r) => r.request().method() === "POST" && /\/search\/$/.test(r.url()));
  await page.getByTestId("search-button").click();
  await (await done).finished();
  await expect(page.getByTestId("search-button")).toBeEnabled();
}

test("the dropdowns list the last 5 unique values; picking one only fills the box", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Career hunter");
  await expect(page.locator("header strong")).toHaveText("Career hunter");
  for (const n of [1, 2, 3, 4, 5, 6]) await search(page, `recent ${n}`, `City ${n}`);
  await search(page, "recent 4", "City 6");

  await page.getByTestId("search-keywords-toggle").click();
  await expect(options(page, "search-keywords")).toHaveText([
    "recent 4",
    "recent 6",
    "recent 5",
    "recent 3",
    "recent 2",
  ]);
  let searches = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/search\/$/.test(r.url())) searches += 1;
  });
  await options(page, "search-keywords").nth(2).click();
  await expect(page.getByTestId("search-keywords")).toHaveValue("recent 5");
  await expect(page.getByTestId("search-keywords-list")).toHaveCount(0);

  // Keyboard: ArrowDown opens the list and moves, Enter picks
  await page.getByTestId("search-location").focus();
  await page.keyboard.press("ArrowDown");
  await expect(options(page, "search-location")).toHaveText(["City 6", "City 5", "City 4", "City 3", "City 2"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("search-location")).toHaveValue("City 5");
  expect(searches).toBe(0);

  // The list survives a reload
  await page.reload();
  await page.getByTestId("search-location-toggle").click();
  await expect(options(page, "search-location").first()).toHaveText("City 6");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("search-location-list")).toHaveCount(0);
});

test("without earlier searches the dropdown says so, and a click elsewhere closes it", async ({ page }) => {
  await page.route(/\/search\/recent$/, (route) => route.fulfill({ json: { keywords: [], locations: [] } }));
  await page.goto("/");
  await page.getByTestId("search-keywords-toggle").click();
  await expect(page.getByTestId("search-keywords-list")).toHaveText("No recent searches yet");
  await page.getByRole("heading", { name: "Search" }).click();
  await expect(page.getByTestId("search-keywords-list")).toHaveCount(0);
});
