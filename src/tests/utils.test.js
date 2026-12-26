import { cartesian, getReadableTime, getShortTime } from '../utils/utils';

describe('cartesian function', () => {
  it('should return an empty array when input is empty', () => {
    expect(cartesian([])).toEqual([]);
  });

  it('should return the correct cartesian product for non-empty arrays', () => {
    const input = [[1, 2], [3, 4]];
    const expectedOutput = [
      [1, 3],
      [1, 4],
      [2, 3],
      [2, 4]
    ];
    expect(cartesian(input)).toEqual(expectedOutput);
  });

  it('should allow arrays with empty sub-arrays', () => {
    const input = [[1, 2], [], [3, 4]];
    const expectedOutput = [
      [1, 3],
      [1, 4],
      [2, 3],
      [2, 4]
    ];
    expect(cartesian(input)).toEqual(expectedOutput);
  });

  it('should handle arrays with single elements', () => {
    const input = [[1], [2], [3]];
    const expectedOutput = [
      [1, 2, 3]
    ];
    expect(cartesian(input)).toEqual(expectedOutput);
  });
});

describe("getShortTime", () => {
  const start = "2026-12-23T12:00:00Z";
  const words = (...times) => getShortTime(...times).short.replace(/\s/g, " ");

  test.each([
    [0, "0 s"], [2, "2 s"], [59, "59 s"], [60, "1 min"], [184, "3 min 4 s"], [3600, "1 h"], [3660, "1 h 1 min"], [90000, "25 h"],
  ])("%s seconds are %s", (seconds, expected) => {
    const until = new Date(Date.parse(start) + seconds * 1000).toISOString().replace(".000", "");
    expect(words(start, until, start)).toMatch(new RegExp(`^\\d+:00:00 [AP]M · ${expected}$`));
  });

  test("the day only if it is another one than at the start, the rest in full", () => {
    expect(words("2026-12-23T12:00:09Z", "", start)).toMatch(/^\d+:\d\d:09 [AP]M$/);
    expect(words("2026-12-26T12:00:09Z", "", start)).toMatch(/^12\/2[67], \d+:\d\d:09 [AP]M$/);
    expect(words("2026-12-23 12:00:09")).toMatch(/^12\/2[34], /);
    const { full } = getShortTime(start, "2026-12-23T12:00:02Z", start);
    expect(full).toBe(`${getReadableTime(start)} to ${getReadableTime("2026-12-23T12:00:02Z")}`);
    expect(getReadableTime(start)).toMatch(/2026.+[A-Z]/);
  });

  test("no time, and an end before the start", () => {
    expect(getShortTime(null)).toEqual({ short: "", full: "" });
    expect(words(start, "2026-12-23T11:59:59Z", start)).not.toContain("·");
  });
});
