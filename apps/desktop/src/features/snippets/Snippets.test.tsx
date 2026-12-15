import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createMockBackend } from "../../test/mockBackend";
import { useConnections } from "../connections/connectionsStore";
import { Snippets } from "./Snippets";
import { useSnippets } from "./snippetsStore";

beforeEach(() => {
  const backend = createMockBackend();
  mockIPC((cmd, payload) => backend(cmd, payload));
  useSnippets.setState({ snippets: [], error: null });
  useConnections.setState({ profiles: [] });
});

afterEach(() => {
  clearMocks();
});

async function create(name: string, prefix: string) {
  await userEvent.click(screen.getByRole("button", { name: "New snippet" }));
  const dialog = screen.getByRole("dialog", { name: "New snippet" });
  await userEvent.type(within(dialog).getByLabelText("Name"), name);
  await userEvent.type(within(dialog).getByLabelText("Prefix"), prefix);
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => {
    expect(screen.queryByRole("dialog")).toBeNull();
  });
}

describe("Snippets", () => {
  it("creates, searches, duplicates and deletes snippets", async () => {
    render(<Snippets activeConnectionId={null} />);
    expect(screen.getByText(/Type a snippet's prefix/)).toBeInTheDocument();

    await create("Select from", "sel");
    await create("Count rows", "cnt");
    const list = () => within(screen.getByRole("list"));
    expect(list().getAllByRole("listitem")).toHaveLength(2);

    await userEvent.type(screen.getByLabelText("Search snippets"), "count");
    expect(list().getAllByRole("listitem")).toHaveLength(1);
    await userEvent.clear(screen.getByLabelText("Search snippets"));

    await userEvent.click(screen.getByRole("button", { name: "Duplicate Select from" }));
    expect(await screen.findByText("Select from copy")).toBeInTheDocument();
    expect(useSnippets.getState().snippets.map((s) => s.prefix)).toContain("sel2");

    await userEvent.click(screen.getByRole("button", { name: "Delete Count rows" }));
    await userEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }),
    );
    await waitFor(() => {
      expect(screen.queryByText("Count rows")).toBeNull();
    });
  });

  it("edits a snippet and refuses a prefix with spaces", async () => {
    render(<Snippets activeConnectionId={null} />);
    await create("Select from", "sel");

    await userEvent.click(screen.getByRole("button", { name: "Edit Select from (sel)" }));
    const dialog = screen.getByRole("dialog", { name: "Edit snippet" });
    const prefix = within(dialog).getByLabelText("Prefix");
    await userEvent.clear(prefix);
    await userEvent.type(prefix, "two words");
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.clear(prefix);
    await userEvent.type(prefix, "sf");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(useSnippets.getState().snippets.map((s) => s.prefix)).toEqual(["sf"]);
    });
  });
});
