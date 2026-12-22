import { test } from "node:test";
import assert from "node:assert/strict";
import { parseHash } from "../js/core/router.js";
import { toCsv } from "../js/core/csv.js";

test("a malformed address opens the default section instead of failing", () => {
  assert.equal(parseHash("#/%E0%A4%A").route, "");
  assert.deepEqual(parseHash("#/products?q=c200"), { route: "products", params: { q: "c200" } });
});

test("CSV numbers use a decimal comma and at most 4 decimals; texts are not touched", () => {
  const csv = toCsv([{ label: "a", key: "a" }, { label: "b", key: "b" }, { label: "c", key: "c" }],
    [{ a: 7366.090000000001, b: 12, c: "1.5 m" }]);
  assert.equal(csv.split("\r\n")[1], "7366,09;12;1.5 m");
});
