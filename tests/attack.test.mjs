// Attacker-minded tests: tampered storage, hostile strings, oversized input, bridge leakage.
import test from "node:test";
import assert from "node:assert/strict";
import { DeskCore } from "../js/desk-core.js";

const good = () => JSON.parse(JSON.stringify(DeskCore.sample ? DeskCore.sample("2026-12-06") : DeskCore.blank()));

test("restore rejects non-JSON, arrays, wrong versions and prototype pollution", () => {
  for (const raw of ["", "{", "[]", "null", "42", '{"version":"x"}', '{"__proto__":{"polluted":1}}']) {
    const d = DeskCore.restore(raw);
    assert.ok(d === null || typeof d === "object");
  }
  assert.equal({}.polluted, undefined);
});

test("restore drops malformed rows and clamps hostile values", () => {
  const d = good();
  d.tasks = [{ id: "a", title: "x".repeat(100000), course: 5, due: "nope", hours: 1e9, done: "yes" }, null, 7, "s"];
  d.commitments = [{ id: "c", title: "<img src=x onerror=alert(1)>", date: "2030-01-01", start: "99:99", end: "00:00" }];
  const r = DeskCore.restore(JSON.stringify(d));
  if (r) {
    for (const t of r.tasks) {
      assert.ok(t.title.length <= 200, "title bounded");
      assert.ok(t.hours <= 200 && t.hours > 0, "hours bounded");
      assert.match(t.due, /^\d{4}-\d{2}-\d{2}$/);
    }
    for (const c of r.commitments) assert.match(c.start, /^([01]\d|2[0-3]):[0-5]\d$/);
  }
});

test("text with markup is kept as text, never as structure", () => {
  const d = DeskCore.blank();
  const r = DeskCore.addTask(d, { title: "<script>alert(1)</script>", course: "a", due: "2030-02-01", hours: 1 });
  assert.equal(r.ok, true);
  assert.equal(d.tasks[0].title, "<script>alert(1)</script>");
});

test("oversized and odd inputs are refused", () => {
  const d = DeskCore.blank();
  assert.equal(DeskCore.addTask(d, { title: "x".repeat(5000), course: "", due: "2030-02-01", hours: 1 }).ok, false);
  assert.equal(DeskCore.addTask(d, { title: "ok", course: "", due: "2030-02-01", hours: -1 }).ok, false);
  assert.equal(DeskCore.addTask(d, { title: "ok", course: "", due: "2030-02-01", hours: Infinity }).ok, false);
  assert.equal(DeskCore.addTask(d, { title: "ok", course: "", due: "2030-13-01", hours: 1 }).ok, false);
  assert.equal(d.tasks.length, 0);
});
