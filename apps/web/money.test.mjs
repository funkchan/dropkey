import test from "node:test";
import assert from "node:assert/strict";
import { quote, display } from "./money.ts";

test("stroop precision across slots", () => {
  assert.equal(display(quote("0.0000001", "3").total), "0.0000003");
  assert.equal(display(quote("9007199254740993.10", "2").total), "18,014,398,509,481,986.20");
});
test("reject invalid amounts and counts", () => {
  for (const x of ["", "0", "-1", "1e7", "0.00000001", "2."]) assert.equal(quote(x,"1"), null);
  for (const x of ["0","1.5","4294967296"]) assert.equal(quote("1",x), null);
});
test("signed 128-bit funding limit", () => {
  const limit = "17014118346046923173168730371588.4105727";
  assert.equal(quote(limit,"1").total, (1n<<127n)-1n);
  assert.equal(quote(limit,"2"), null);
});
