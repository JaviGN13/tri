import { test } from "node:test";
import assert from "node:assert/strict";
import { toCsv } from "../js/core/csv.js";

const cell = (v) => toCsv([{ key: "a", label: "a" }], [{ a: v }]).split("\r\n")[1];

test("text from other sites never becomes an Excel formula", () => {
  assert.equal(cell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(cell("@seller"), "'@seller");
  assert.equal(cell("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
});

test("numbers keep their sign", () => {
  assert.equal(cell(-12.5), "-12,5");
  assert.equal(cell("-12,5 %"), "-12,5 %");
  assert.equal(cell("Tapo C200"), "Tapo C200");
});
