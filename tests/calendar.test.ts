import { describe, expect, it } from "vitest";
import { dateFromElapsedMinutes, formatShortDate, MINUTES_PER_DAY } from "../src/sim/calendar";

describe("calendar", () => {
  it("starts on 1 Jan 2027 at 08:00", () => {
    const date = dateFromElapsedMinutes(0);
    expect(formatShortDate(date)).toBe("1 Jan 2027");
    expect(date.hour).toBe(8);
  });

  it("rolls over months and years", () => {
    expect(formatShortDate(dateFromElapsedMinutes(31 * MINUTES_PER_DAY))).toBe("1 Feb 2027");
    expect(formatShortDate(dateFromElapsedMinutes(365 * MINUTES_PER_DAY))).toBe("1 Jan 2028");
    expect(dateFromElapsedMinutes(59 * MINUTES_PER_DAY).absoluteMonth).toBe(2);
  });
});
