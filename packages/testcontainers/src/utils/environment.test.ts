import { toEnvironment } from "./environment";

describe("toEnvironment", () => {
  it("should convert numbers and booleans to strings", () => {
    expect(toEnvironment({ number: 0, boolean: false, string: "value" })).toEqual({
      number: "0",
      boolean: "false",
      string: "value",
    });
  });

  it("should skip undefined values and keep empty strings", () => {
    expect(Object.entries(toEnvironment({ skipped: undefined, empty: "" }))).toEqual([["empty", ""]]);
  });
});
