import { render, screen } from "@testing-library/react";

import { DEFAULT_SETTINGS } from "../features/settings/defaults";
import { useSettings } from "../features/settings/settingsStore";
import { sessionFor, sqliteProfile } from "../test/fixtures";
import { ConnectionColorBar } from "./ConnectionColorBar";

const bar = () => screen.queryByTestId("connection-color-bar");
const withBar = (on: boolean) => {
  useSettings.setState({ settings: { ...DEFAULT_SETTINGS, connectionColorBar: on } });
};

afterEach(() => {
  withBar(false);
});

describe("ConnectionColorBar", () => {
  it("is off by default", () => {
    const profile = sqliteProfile({ color: "#ef4444" });
    render(<ConnectionColorBar profile={profile} session={sessionFor(profile)} />);
    expect(bar()).toBeNull();
  });

  it("shows the active connection's colour when on", () => {
    withBar(true);
    const profile = sqliteProfile({ color: "#ef4444" });
    render(<ConnectionColorBar profile={profile} session={sessionFor(profile)} />);
    expect(bar()).toHaveStyle({ backgroundColor: "#ef4444" });
    expect(bar()).not.toHaveClass("color-bar-pulse");
  });

  it("shows nothing for a connection without a colour", () => {
    withBar(true);
    const profile = sqliteProfile({ color: null });
    render(<ConnectionColorBar profile={profile} session={null} />);
    expect(bar()).toBeNull();
  });

  it("pulses when writes are unlocked on a read-only connection", () => {
    withBar(true);
    const profile = sqliteProfile({ color: "#ef4444", readOnly: true });
    render(
      <ConnectionColorBar
        profile={profile}
        session={{ ...sessionFor(profile), readOnly: false }}
      />,
    );
    expect(bar()).toHaveClass("color-bar-pulse");
  });
});
