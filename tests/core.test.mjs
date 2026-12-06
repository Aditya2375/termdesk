import test from "node:test";
import assert from "node:assert/strict";
import { DeskCore } from "../js/desk-core.js";

const TODAY = "2026-12-07"; // a Monday

function desk() {
  return DeskCore.blank();
}

test("dates: real calendar dates only, weekday is computed", () => {
  assert.equal(DeskCore.parseDate("2026-02-29"), null);
  assert.equal(DeskCore.parseDate("2026-13-01"), null);
  assert.equal(DeskCore.parseDate("2026-1-1"), null);
  assert.ok(DeskCore.parseDate("2028-02-29"));
  assert.equal(DeskCore.weekday(TODAY), "Mon");
  assert.equal(DeskCore.label("2026-12-08"), "Tue, Dec 8, 2026");
  assert.equal(DeskCore.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(DeskCore.daysBetween("2026-12-07", "2026-12-14"), 7);
});

test("addTask validates and does not change state when refused", () => {
  const d = desk();
  for (const bad of [
    { title: "", due: TODAY, hours: 1 },
    { title: "x", due: "2026-02-30", hours: 1 },
    { title: "x", due: TODAY, hours: 0.25 },
    { title: "x", due: TODAY, hours: 61 },
    { title: "x", due: TODAY, hours: 1.3 },
    { title: "x".repeat(81), due: TODAY, hours: 1 },
  ]) {
    const r = DeskCore.addTask(d, bad);
    assert.equal(r.ok, false);
    assert.ok(r.field);
  }
  assert.equal(d.tasks.length, 0);
  assert.equal(d.version, 0);
  const ok = DeskCore.addTask(d, { title: "  Essay\n draft ", course: "English", due: TODAY, hours: 2.5 });
  assert.equal(ok.ok, true);
  assert.equal(ok.task.title, "Essay draft");
  assert.equal(d.version, 1);
  // exactly at limits
  assert.equal(DeskCore.addTask(d, { title: "y".repeat(80), course: "c".repeat(80), due: TODAY, hours: 60 }).ok, true);
  assert.equal(DeskCore.addTask(d, { title: "z", due: TODAY, hours: 0.5 }).ok, true);
});

test("commitments: weekly repeats expand only after their start date", () => {
  const d = desk();
  assert.equal(DeskCore.addCommitment(d, { title: "Lecture", date: "2026-12-07", start: "10:00", end: "11:30", repeat: "weekly" }).ok, true);
  assert.equal(DeskCore.commitmentsOn(d, "2026-12-14").length, 1);
  assert.equal(DeskCore.commitmentsOn(d, "2026-12-08").length, 0);
  assert.equal(DeskCore.commitmentsOn(d, "2026-11-30").length, 0);
  assert.equal(DeskCore.addCommitment(d, { title: "x", date: TODAY, start: "11:00", end: "10:00" }).ok, false);
  assert.equal(DeskCore.addCommitment(d, { title: "x", date: TODAY, start: "24:00", end: "25:00" }).ok, false);
  assert.equal(DeskCore.addCommitment(d, { title: "x", date: TODAY, start: "10:00", end: "11:00", repeat: "daily" }).ok, false);
});

test("free slots and isFree agree and never name an event", () => {
  const d = desk();
  DeskCore.addCommitment(d, { title: "Secret appointment", date: TODAY, start: "10:00", end: "11:00" });
  const slots = DeskCore.freeSlots(d, TODAY);
  assert.deepEqual(slots.map((s) => [s.start, s.end]), [["09:00", "10:00"], ["11:00", "22:00"]]);
  assert.ok(!JSON.stringify(slots).includes("Secret"));
  assert.equal(DeskCore.isFree(d, TODAY, "10:30", "10:45").free, false);
  assert.equal(DeskCore.isFree(d, TODAY, "09:00", "10:00").free, true);
  assert.equal(DeskCore.isFree(d, TODAY, "11:00", "12:00").free, true);
  assert.equal(DeskCore.isFree(d, TODAY, "09:30", "10:01").free, false);
  assert.ok(!JSON.stringify(DeskCore.isFree(d, TODAY, "10:30", "10:45")).includes("Secret"));
  assert.equal(DeskCore.isFree(d, "nope", "10:30", "10:45").ok, false);
});

test("plan: earliest deadline first, inside working hours, inside the daily cap", () => {
  const d = desk();
  DeskCore.setSettings(d, { maxHoursPerDay: 4 });
  DeskCore.addTask(d, { title: "Late", due: "2026-12-10", hours: 3 });
  DeskCore.addTask(d, { title: "Soon", due: "2026-12-07", hours: 2 });
  const { blocks, short } = DeskCore.plan(d, TODAY, 0);
  assert.equal(short.length, 0);
  const byDay = {};
  for (const b of blocks) {
    assert.ok(b.start >= 9 * 60 && b.end <= 22 * 60);
    assert.ok(b.date <= (b.taskId === "t2" ? "2026-12-07" : "2026-12-10"));
    byDay[b.date] = (byDay[b.date] || 0) + (b.end - b.start);
  }
  for (const m of Object.values(byDay)) {
    assert.ok(m <= 240);
  }
  // Soon is placed first on the day of its deadline
  assert.equal(blocks[0].taskId, "t2");
  assert.equal(blocks.reduce((n, b) => n + (b.end - b.start), 0), 5 * 60);
});

test("plan: sessions never overlap commitments or each other", () => {
  const d = DeskCore.sample(TODAY);
  const { blocks } = DeskCore.plan(d, TODAY, 8 * 60 + 10);
  for (const b of blocks) {
    const fixed = DeskCore.commitmentsOn(d, b.date);
    for (const c of fixed) {
      assert.ok(b.end <= c.start || b.start >= c.end, `${b.date} ${b.start} overlaps ${c.title}`);
    }
    for (const o of blocks) {
      if (o !== b && o.date === b.date) {
        assert.ok(b.end <= o.start || b.start >= o.end);
      }
    }
    if (b.date === TODAY) {
      assert.ok(b.start >= 8 * 60 + 30, "today's sessions start after now");
    }
  }
});

test("plan: reports hours it cannot fit instead of hiding them", () => {
  const d = desk();
  DeskCore.setSettings(d, { maxHoursPerDay: 2 });
  DeskCore.addTask(d, { title: "Too much", due: TODAY, hours: 5 });
  const { short, blocks } = DeskCore.plan(d, TODAY, 0);
  assert.equal(blocks.reduce((n, b) => n + (b.end - b.start), 0), 120);
  assert.deepEqual(short.map((s) => s.missingHours), [3]);
});

test("plan: overdue tasks are planned from today and flagged when short", () => {
  const d = desk();
  DeskCore.addTask(d, { title: "Old", due: "2026-12-01", hours: 1 });
  const { blocks, short } = DeskCore.plan(d, TODAY, 0);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].date, TODAY);
  assert.equal(short.length, 0);
});

test("applyPlan replaces future sessions only, and preview changes nothing", () => {
  const d = DeskCore.sample(TODAY);
  const before = JSON.stringify(d);
  DeskCore.preview(d, TODAY, 0);
  assert.equal(JSON.stringify(d), before);
  d.blocks.push({ id: "b900", taskId: "t1", date: "2026-12-01", start: 600, end: 660 });
  const r = DeskCore.applyPlan(d, TODAY, 0);
  assert.equal(r.ok, true);
  assert.ok(d.blocks.some((b) => b.id === "b900"));
  const v = d.version;
  DeskCore.applyPlan(d, TODAY, 0);
  assert.equal(d.version, v + 1);
  assert.equal(d.blocks.filter((b) => b.date >= TODAY).length, r.scheduled);
});

test("finishing a task drops its sessions; removing deletes them with it", () => {
  const d = DeskCore.sample(TODAY);
  DeskCore.applyPlan(d, TODAY, 0);
  const n = d.blocks.filter((b) => b.taskId === "t1").length;
  assert.ok(n > 0);
  const check = DeskCore.checkRemove(d, "task", "t2");
  assert.equal(check.ok, true);
  assert.equal(d.tasks.length, 6);
  DeskCore.updateTask(d, "t1", { done: true });
  assert.equal(d.blocks.filter((b) => b.taskId === "t1").length, 0);
  assert.equal(DeskCore.remove(d, "task", "t2").ok, true);
  assert.equal(d.blocks.filter((b) => b.taskId === "t2").length, 0);
  assert.equal(DeskCore.remove(d, "task", "t2").ok, false);
  assert.equal(DeskCore.remove(d, "other", "t2").ok, false);
});

test("settings are bounded", () => {
  const d = desk();
  assert.equal(DeskCore.setSettings(d, { dayStart: 22, dayEnd: 9 }).ok, false);
  assert.equal(DeskCore.setSettings(d, { maxHoursPerDay: 0 }).ok, false);
  assert.equal(DeskCore.setSettings(d, { maxHoursPerDay: 2.5 }).ok, false);
  assert.equal(d.settings.dayStart, 9);
  assert.equal(DeskCore.setSettings(d, { dayStart: 0, dayEnd: 24, maxHoursPerDay: 12 }).ok, true);
});

test("restore survives hostile stored data", () => {
  assert.equal(DeskCore.restore("not json"), null);
  assert.equal(DeskCore.restore("null"), null);
  const evil = JSON.stringify({
    version: "x",
    tasks: [{ id: "t1", title: "<img src=x onerror=alert(1)>", due: "2026-12-09", hours: 1 }, { id: "../..", title: "bad", due: "2026-12-09", hours: 1 }, 5, null],
    commitments: [{ id: "c1", title: "x", date: "2026-12-09", start: 600, end: 500 }],
    blocks: [{ id: "b1", taskId: "nope", date: "2026-12-09", start: 1, end: 2 }],
    settings: { dayStart: 30 },
  });
  const d = DeskCore.restore(evil);
  assert.equal(d.tasks.length, 1);
  assert.equal(d.commitments.length, 0);
  assert.equal(d.blocks.length, 0);
  assert.equal(d.settings.dayStart, 9);
});

test("snapshot carries weekday, labels and days left", () => {
  const d = DeskCore.sample(TODAY);
  const s = DeskCore.snapshot(d, TODAY, 600);
  assert.equal(s.today.weekday, "Mon");
  assert.equal(s.tasks[0].daysLeft, 3);
  assert.equal(s.tasks[0].dueLabel, "Thu, Dec 10, 2026");
});
