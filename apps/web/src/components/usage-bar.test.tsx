import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { UsageBar, type UsageBarProps } from "./usage-bar.js";

afterEach(cleanup);

const limit = { tokens: 1000, period: "day" } as const;

function show(props: Partial<UsageBarProps> & { used: number }) {
  return render(
    <UsageBar
      limit={limit}
      resetAt="2026-12-23T00:00:00.000Z"
      now={new Date("2026-12-22T19:30:00Z")}
      {...props}
    />,
  ).container.textContent;
}

describe("UsageBar", () => {
  it("shows what was used and no meter when there is no limit", () => {
    const text = show({ used: 12_400, limit: null, resetAt: null });

    expect(text).toContain("12,400 tokens this month");
    expect(text).toContain("No limit");
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("shows used against the limit and when it resets", () => {
    const text = show({ used: 250 });

    expect(text).toContain("250 of 1,000");
    expect(text).toContain("25%");
    expect(text).toContain("Daily, resets in 4 h 30 min");
    expect(text).not.toMatch(/Near limit|Limit reached/);
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("250");
  });

  it("warns from 80% of the limit", () => {
    expect(show({ used: 799 })).not.toContain("Near limit");
    cleanup();
    expect(show({ used: 800 })).toContain("Near limit");
  });

  it("says the limit is reached at the limit", () => {
    const text = show({ used: 1000 });

    expect(text).toContain("Limit reached");
    expect(text).toContain("100%");
  });

  it("keeps the real total over the limit, with the meter full", () => {
    const text = show({ used: 1500 });

    expect(text).toContain("1,500 of 1,000");
    expect(text).toContain("150%");
    expect(text).toContain("Limit reached");
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe(
      "1000",
    );
  });
});
