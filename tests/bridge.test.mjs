import test from "node:test";
import assert from "node:assert/strict";
import { BridgeActions } from "../bridge/bridge-actions.js";

test("the bridge does not guess free when it can see no saved desk", () => {
  const result = BridgeActions.run({ date: "2026-12-09", start: "18:00", end: "19:00" });
  assert.equal(result.ok, false);
  assert.match(result.reason, /cannot see a saved desk/);
});

test("only the Board origin may ask", () => {
  assert.deepEqual(BridgeActions.CALLERS, ["https://campus-events-board.surge.sh"]);
});
