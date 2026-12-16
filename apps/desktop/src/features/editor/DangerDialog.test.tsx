import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DangerDialog } from "./DangerDialog";
import { type StatementRun, toStatements } from "./run";

function write(sql: string, start: number, preview: boolean): StatementRun {
  const [base] = toStatements(sql, [
    {
      start: 0,
      end: sql.length,
      danger: "DELETE without WHERE affects every row",
      affected: preview
        ? { kind: "select", rows: "SELECT * FROM t", count: "SELECT COUNT(*) FROM t" }
        : null,
    },
  ]);
  if (!base) throw new Error("no statement");
  return { ...base, start, end: start + sql.length };
}

const show = (statements: StatementRun[], onPreview = vi.fn()) => {
  render(
    <DangerDialog
      confirmation={{ statements }}
      connectionName="prod"
      connectionColor={null}
      onConfirm={() => undefined}
      onPreview={onPreview}
      onCancel={() => undefined}
    />,
  );
  return onPreview;
};

describe("DangerDialog", () => {
  it("offers to preview the rows of a single write", async () => {
    const onPreview = show([write("DELETE FROM t", 10, true)]);

    await userEvent.click(screen.getByRole("button", { name: "Preview affected rows" }));

    expect(onPreview).toHaveBeenCalledWith(10);
  });

  it("offers no preview for a script of several statements", () => {
    show([write("DELETE FROM t", 0, true), write("DELETE FROM t", 20, true)]);
    expect(screen.queryByRole("button", { name: "Preview affected rows" })).toBeNull();
  });

  it("offers no preview for a write it can't rewrite", () => {
    show([write("DELETE FROM t", 0, false)]);
    expect(screen.queryByRole("button", { name: "Preview affected rows" })).toBeNull();
  });
});
