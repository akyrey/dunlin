import { connectionAtDigit, neighbourOf, openOrder, stepConnection } from "./order";

const order = ["a", "b", "c"];

describe("connection order", () => {
  it("keeps the order the sessions were opened in", () => {
    expect(openOrder({ b: 1, a: 2, c: 3 })).toEqual(["b", "a", "c"]);
  });

  it("steps forward and back, wrapping at both ends", () => {
    expect(stepConnection(order, "a", 1)).toBe("b");
    expect(stepConnection(order, "c", 1)).toBe("a");
    expect(stepConnection(order, "a", -1)).toBe("c");
    expect(stepConnection(order, null, 1)).toBe("a");
    expect(stepConnection(order, null, -1)).toBe("c");
    expect(stepConnection([], null, 1)).toBeNull();
  });

  it("maps 1 to 9 onto the first nine connections", () => {
    expect(connectionAtDigit(order, "1")).toBe("a");
    expect(connectionAtDigit(order, "3")).toBe("c");
    expect(connectionAtDigit(order, "4")).toBeNull();
    expect(connectionAtDigit(order, "0")).toBeNull();
    expect(connectionAtDigit(order, "x")).toBeNull();
  });

  it("picks the next connection when one closes, the previous one at the end, none when alone", () => {
    expect(neighbourOf(order, "a")).toBe("b");
    expect(neighbourOf(order, "b")).toBe("c");
    expect(neighbourOf(order, "c")).toBe("b");
    expect(neighbourOf(["a"], "a")).toBeNull();
    expect(neighbourOf(order, "x")).toBeNull();
  });
});
