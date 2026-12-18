import { type Page, expect, test } from "@playwright/test";

import { addAndOpenConnection, addConnection, openConnection, runInEditor } from "./helpers";

/** Phase 11 end to end (task 11.30). */

const schemaTree = (page: Page) => page.getByRole("tree", { name: "Schema tree" });

test("filter a table by a cell's value and remove the condition", async ({ page }) => {
  await addAndOpenConnection(page, "Data");
  await schemaTree(page).getByRole("button", { name: "people", exact: true }).click();
  await page.getByRole("gridcell", { name: "Ada" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Filter: name = 'Ada'" }).click();

  await expect(page.getByRole("button", { name: "Remove name = 'Ada'" })).toBeVisible();
  await expect(page.getByRole("gridcell", { name: "Grace" })).toBeHidden();
  await page.getByRole("button", { name: "Remove name = 'Ada'" }).click();
  await expect(page.getByRole("gridcell", { name: "Grace" })).toBeVisible();
});

test("hide a column, close the table and find the layout kept", async ({ page }) => {
  await addAndOpenConnection(page, "Layout");
  const openPeople = () =>
    schemaTree(page).getByRole("button", { name: "people", exact: true }).click();
  await openPeople();
  const header = page.getByRole("columnheader", { name: /^balance/ });
  await expect(header).toBeVisible();

  await page.getByRole("button", { name: "Columns" }).click();
  await page
    .getByRole("dialog", { name: "Columns" })
    .getByRole("checkbox", { name: /balance/ })
    .uncheck();
  await expect(header).toBeHidden();
  await page.keyboard.press("Escape");

  await page
    .getByRole("tablist")
    .first()
    .getByRole("button", { name: /^Close .*people/ })
    .click();
  await openPeople();
  await expect(page.getByRole("columnheader", { name: /^name/ })).toBeVisible();
  await expect(header).toBeHidden();
  await expect(page.getByRole("button", { name: "Columns (1 hidden)" })).toBeVisible();
});

test("run a statement from its gutter marker", async ({ page }) => {
  await addAndOpenConnection(page, "People");
  const editor = page.getByLabel("SQL editor");
  await editor.click();
  await editor.pressSequentially("SELECT 1;\nSELECT * FROM people;");

  // CodeMirror hides its gutters from assistive tech; the marker still carries a label.
  await page.locator('[aria-label="Run the statement on line 2"]').click();

  await expect(page.getByRole("grid").getByRole("gridcell", { name: "Ada" })).toBeVisible();
});

test("a slow query stops at the connection's timeout", async ({ page }) => {
  await addAndOpenConnection(page, "Slow", { timeoutSecs: 1 });

  await runInEditor(page, "SELECT pg_sleep(60)");

  await expect(page.getByRole("alert")).toContainText(
    "The query was cancelled after 1 second, the connection's query timeout",
  );
});

test("unlock and relock writes on a read-only connection", async ({ page }) => {
  await addAndOpenConnection(page, "Guarded", { readOnly: true });
  await runInEditor(page, "INSERT INTO people VALUES (9)");
  await expect(page.getByRole("alert")).toContainText("read-only");

  await page.getByRole("button", { name: "read-only" }).click();
  await page.getByRole("button", { name: "Unlock writes" }).click();
  await expect(page.getByText("writes unlocked")).toBeVisible();
  await page.getByLabel("SQL editor").click();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText(/^2 rows affected/)).toBeVisible();

  await page.getByRole("button", { name: "Lock" }).click();
  await expect(page.getByRole("button", { name: "read-only" })).toBeVisible();
  await expect(page.getByText("writes unlocked")).toBeHidden();
});

test("switch between two connections with the bar and the open tabs list", async ({ page }) => {
  await page.goto("/");
  await addConnection(page, "First");
  await addConnection(page, "Second");
  await openConnection(page, "First");
  await schemaTree(page).getByRole("button", { name: "people", exact: true }).click();
  await openConnection(page, "Second");
  // Both connections' trees list `orders`; the second one's comes last.
  await schemaTree(page).getByRole("button", { name: "orders", exact: true }).last().click();

  const bar = page.getByRole("navigation", { name: "Open connections" });
  const editorTabs = page.getByRole("tablist").first();
  await bar.getByRole("button", { name: "First" }).click();
  await expect(bar.getByRole("button", { name: "First" })).toHaveAttribute("aria-pressed", "true");
  await expect(editorTabs.getByRole("tab", { selected: true })).toContainText("people");

  await page.getByRole("button", { name: /^Open tabs: / }).click();
  const list = page.getByRole("dialog", { name: "Open tabs" });
  await list.getByLabel("Find a tab").fill("orders");
  await page.keyboard.press("Enter");

  await expect(bar.getByRole("button", { name: "Second" })).toHaveAttribute("aria-pressed", "true");
  await expect(editorTabs.getByRole("tab", { selected: true })).toContainText("orders");

  await page.keyboard.press("ControlOrMeta+e");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();

  // Closing the active connection shows the one left, not the empty screen.
  await bar.getByRole("button", { name: "Second" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Close connection" }).click();
  await expect(bar).toBeHidden();
  await expect(editorTabs.getByRole("tab", { selected: true })).toContainText("people");
});
