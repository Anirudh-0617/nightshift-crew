import { expect, test } from "vitest";
import { runSocietyTree } from "../src/index.js";

test("runSocietyTree is a function", () => {
  expect(typeof runSocietyTree).toBe("function");
});
