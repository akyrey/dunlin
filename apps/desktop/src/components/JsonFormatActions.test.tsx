import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";

import { JsonFormatActions } from "./JsonFormatActions";

function Harness({ initial, onChange }: { initial: string; onChange?: (text: string) => void }) {
  const [text, setText] = useState(initial);
  return (
    <>
      <output aria-label="text">{text}</output>
      <JsonFormatActions
        text={text}
        onChange={(next) => {
          setText(next);
          onChange?.(next);
        }}
      />
    </>
  );
}

const shown = () => screen.getByLabelText("text").textContent;

describe("JsonFormatActions", () => {
  it("reformats valid JSON with indentation", async () => {
    const onChange = vi.fn();
    render(<Harness initial='{"a":[1,2]}' onChange={onChange} />);

    await userEvent.click(screen.getByRole("button", { name: "Format" }));

    expect(shown()).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("minifies valid JSON", async () => {
    render(<Harness initial={'{\n  "a": 1\n}'} />);

    await userEvent.click(screen.getByRole("button", { name: "Minify" }));

    expect(shown()).toBe('{"a":1}');
  });

  it("shows an error and leaves invalid JSON unchanged", async () => {
    const onChange = vi.fn();
    render(<Harness initial="{oops" onChange={onChange} />);

    await userEvent.click(screen.getByRole("button", { name: "Format" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Not valid JSON");
    expect(shown()).toBe("{oops");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("clears the error once the text changes", async () => {
    const { rerender } = render(<JsonFormatActions text="{oops" onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Minify" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();

    rerender(<JsonFormatActions text="{}" onChange={vi.fn()} />);

    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("disables both actions when disabled", () => {
    render(<JsonFormatActions text="{}" onChange={vi.fn()} disabled />);

    expect(screen.getByRole("button", { name: "Format" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Minify" })).toBeDisabled();
  });
});
