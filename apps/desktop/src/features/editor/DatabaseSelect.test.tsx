import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Namespace } from "../../ipc";
import * as ipc from "../../ipc";
import { DatabaseSelect } from "./DatabaseSelect";
import { useEditor } from "./editorStore";

vi.mock("../../ipc", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../ipc")>();
  return { ...actual, schemaNamespaces: vi.fn() };
});

const schemaNamespaces = vi.mocked(ipc.schemaNamespaces);

const database = (name: string, system = false): Namespace => ({
  namespace: { catalog: null, schema: name },
  name,
  system,
});

beforeEach(() => {
  schemaNamespaces.mockReset();
  schemaNamespaces.mockResolvedValue([
    database("audit"),
    database("shop"),
    database("mysql", true),
  ]);
});

describe("DatabaseSelect", () => {
  it("asks for a database when the connection has none", async () => {
    // Arrange / Act
    render(<DatabaseSelect tabId="t1" sessionId="s1" current={null} disabled={false} />);

    // Assert
    const select = screen.getByLabelText("Database");
    await waitFor(() => {
      expect(select).toBeEnabled();
    });
    expect(select).toHaveValue("");
    expect(screen.getByRole("option", { name: "Choose…" })).toBeDisabled();
    expect(screen.getByRole("group", { name: "System" })).toHaveTextContent("mysql");
  });

  it("makes the chosen database the tab's", async () => {
    // Arrange
    const setNamespace = vi.spyOn(useEditor.getState(), "setNamespace").mockResolvedValue();
    render(
      <DatabaseSelect
        tabId="t1"
        sessionId="s1"
        current={{ catalog: null, schema: "audit" }}
        disabled={false}
      />,
    );
    await waitFor(() => {
      expect(screen.getByLabelText("Database")).toBeEnabled();
    });

    // Act
    await userEvent.selectOptions(screen.getByLabelText("Database"), "shop");

    // Assert
    expect(setNamespace).toHaveBeenCalledWith("t1", { catalog: null, schema: "shop" });
  });

  it("shows why the database could not be used", async () => {
    // Arrange
    vi.spyOn(useEditor.getState(), "setNamespace").mockRejectedValue({
      code: "permission",
      message: "Access denied",
    });
    render(<DatabaseSelect tabId="t1" sessionId="s1" current={null} disabled={false} />);
    await waitFor(() => {
      expect(screen.getByLabelText("Database")).toBeEnabled();
    });

    // Act
    await userEvent.selectOptions(screen.getByLabelText("Database"), "shop");

    // Assert
    expect(await screen.findByRole("alert")).toHaveTextContent("Access denied");
  });

  it("keeps a current database the list does not have, and reports a failed list", async () => {
    // Arrange
    schemaNamespaces.mockRejectedValue({ code: "permission", message: "denied" });

    // Act
    render(
      <DatabaseSelect
        tabId="t1"
        sessionId="s1"
        current={{ catalog: null, schema: "hidden" }}
        disabled={false}
      />,
    );

    // Assert
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't list databases: denied");
    expect(screen.getByLabelText("Database")).toHaveValue("hidden");
  });

  it("cannot be changed while disabled", async () => {
    render(<DatabaseSelect tabId="t1" sessionId="s1" current={null} disabled />);

    await waitFor(() => {
      expect(schemaNamespaces).toHaveBeenCalled();
    });
    expect(screen.getByLabelText("Database")).toBeDisabled();
  });
});
