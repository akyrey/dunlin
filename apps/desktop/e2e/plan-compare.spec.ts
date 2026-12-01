import { expect, test } from "@playwright/test";

import { addAndOpenConnection } from "./helpers";

test("a pinned plan is compared with the next one, step by step", async ({ page }) => {
  await addAndOpenConnection(page, "People");
  const editor = page.getByLabel("SQL editor");
  await editor.click();
  await editor.pressSequentially("SELECT * FROM people p JOIN orders o ON o.person = p.id");
  await page.getByRole("button", { name: "Explain", exact: true }).click();
  await expect(page.getByRole("tree", { name: "Query plan" })).toBeVisible();

  await page.getByRole("button", { name: "Pin for comparison" }).click();
  await expect(page.getByText(/Pinned as A/)).toBeVisible();

  await editor.press("ControlOrMeta+a");
  await editor.pressSequentially(
    "SELECT * FROM people p JOIN orders o ON o.person = p.id WHERE p.id = 1",
  );
  await page.getByRole("button", { name: "Explain", exact: true }).click();

  const summary = page.getByRole("table", { name: "Plan comparison" });
  await expect(summary).toBeVisible();
  await expect(summary.getByRole("row", { name: /^Full scans/ })).toContainText("−1");
  await expect(page.getByRole("table", { name: "Tables read" })).toContainText("Index Scan");
  const current = page.getByRole("tree", { name: "Current plan (B)" });
  await expect(current.getByText("was Seq Scan")).toBeVisible();

  await page.getByRole("button", { name: "Plan only" }).click();
  await expect(page.getByRole("tree", { name: "Query plan" })).toBeVisible();
  await page.getByRole("button", { name: "Unpin" }).click();
  await expect(page.getByRole("button", { name: "Pin for comparison" })).toBeVisible();
});
