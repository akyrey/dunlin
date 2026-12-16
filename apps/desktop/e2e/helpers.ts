import { type Page, expect } from "@playwright/test";

export interface ConnectionOptions {
  readOnly?: boolean;
  timeoutSecs?: number;
}

/** Saves a SQLite connection to the mock database, from the current page. */
export async function addConnection(page: Page, name: string, options: ConnectionOptions = {}) {
  await page.getByRole("button", { name: "New connection" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Database type").selectOption("sqlite");
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByRole("button", { name: "Browse…" }).click();
  if (options.readOnly) await dialog.getByLabel("Read-only").check();
  if (options.timeoutSecs !== undefined) {
    await dialog.getByText("Advanced").click();
    await dialog.getByLabel("Query timeout in seconds").fill(String(options.timeoutSecs));
  }
  await expect(dialog.getByLabel("Database file")).toHaveValue("/mock/people.db");
  await dialog.getByRole("button", { name: "Test connection" }).click();
  await expect(dialog.getByText("Connected: SQLite 3 (mock)")).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
}

export async function openConnection(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
}

export async function addAndOpenConnection(
  page: Page,
  name: string,
  options: boolean | ConnectionOptions = {},
) {
  await page.goto("/");
  await addConnection(page, name, typeof options === "boolean" ? { readOnly: options } : options);
  await openConnection(page, name);
}

export async function runInEditor(page: Page, sql: string) {
  const editor = page.getByLabel("SQL editor");
  await editor.click();
  await editor.pressSequentially(sql);
  await page.keyboard.press("ControlOrMeta+Enter");
}
