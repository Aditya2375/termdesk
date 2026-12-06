// Termdesk's rules. No DOM in this file, so the page, the assistant actions, the
// bridge frame and the tests all run the same code against a store they hand in.

export const SETTINGS_LIMITS = { dayStart: [0, 23], dayEnd: [1, 24], maxHoursPerDay: [1, 12] };
const MAX_TEXT = 80;
const MAX_TASKS = 200;
const MAX_COMMITMENTS = 100;
const MAX_BLOCKS = 600;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export class DeskCore {
  /** An empty desk with default working hours. */
  static blank() {
    return {
      version: 0,
      nextId: 1,
      settings: { dayStart: 9, dayEnd: 22, maxHoursPerDay: 5 },
      tasks: [],
      commitments: [],
      blocks: [],
    };
  }

  // ---- dates and times -------------------------------------------------------------

  static pad(n) {
    return String(n).padStart(2, "0");
  }

  /** "2026-12-06" for a Date in the visitor's own time zone. */
  static dateKey(date) {
    return `${date.getFullYear()}-${DeskCore.pad(date.getMonth() + 1)}-${DeskCore.pad(date.getDate())}`;
  }

  /** A real calendar date in YYYY-MM-DD form, or null. */
  static parseDate(text) {
    if (typeof text !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      return null;
    }
    const [y, m, d] = text.split("-").map(Number);
    const date = new Date(y, m - 1, d, 12, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
      return null;
    }
    return date;
  }

  static addDays(key, days) {
    const date = DeskCore.parseDate(key);
    date.setDate(date.getDate() + days);
    return DeskCore.dateKey(date);
  }

  static daysBetween(fromKey, toKey) {
    const a = DeskCore.parseDate(fromKey);
    const b = DeskCore.parseDate(toKey);
    return Math.round((b - a) / 86400000);
  }

  /** Minutes after midnight for "HH:MM" (24 hours), or null. */
  static parseTime(text) {
    if (typeof text !== "string") {
      return null;
    }
    const match = /^(\d{2}):(\d{2})$/.exec(text);
    if (!match) {
      return null;
    }
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (h > 23 || m > 59) {
      return null;
    }
    return h * 60 + m;
  }

  static formatTime(minutes) {
    return `${DeskCore.pad(Math.floor(minutes / 60))}:${DeskCore.pad(minutes % 60)}`;
  }

  /** "Tue, Dec 8, 2026" */
  static label(key) {
    const d = DeskCore.parseDate(key);
    return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  static weekday(key) {
    return WEEKDAYS[DeskCore.parseDate(key).getDay()];
  }

  // ---- input checks ----------------------------------------------------------------

  static refuse(reason, field) {
    return { ok: false, reason, field };
  }

  static cleanText(value, field, required) {
    if (typeof value !== "string") {
      return required ? DeskCore.refuse(`${field} is required.`, field) : { ok: true, value: "" };
    }
    // Collapse whitespace and drop control characters so stored text stays one line.
    const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    if (required && !text) {
      return DeskCore.refuse(`${field} is required.`, field);
    }
    if (text.length > MAX_TEXT) {
      return DeskCore.refuse(`${field} is too long (limit ${MAX_TEXT} characters).`, field);
    }
    return { ok: true, value: text };
  }

  static checkTask(desk, input) {
    const title = DeskCore.cleanText(input.title, "title", true);
    if (!title.ok) {
      return title;
    }
    const course = DeskCore.cleanText(input.course, "course", false);
    if (!course.ok) {
      return course;
    }
    if (!DeskCore.parseDate(input.due)) {
      return DeskCore.refuse("due must be a real date written YYYY-MM-DD.", "due");
    }
    const hours = Number(input.hours);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 60 || Math.round(hours * 2) !== hours * 2) {
      return DeskCore.refuse("hours must be between 0.5 and 60, in steps of half an hour.", "hours");
    }
    if (desk.tasks.length >= MAX_TASKS) {
      return DeskCore.refuse(`The desk holds at most ${MAX_TASKS} tasks.`, "title");
    }
    return { ok: true, task: { title: title.value, course: course.value, due: input.due, hours } };
  }

  static checkCommitment(desk, input) {
    const title = DeskCore.cleanText(input.title, "title", true);
    if (!title.ok) {
      return title;
    }
    if (!DeskCore.parseDate(input.date)) {
      return DeskCore.refuse("date must be a real date written YYYY-MM-DD.", "date");
    }
    const start = DeskCore.parseTime(input.start);
    const end = DeskCore.parseTime(input.end);
    if (start === null) {
      return DeskCore.refuse("start must be a 24-hour time written HH:MM.", "start");
    }
    if (end === null) {
      return DeskCore.refuse("end must be a 24-hour time written HH:MM.", "end");
    }
    if (end <= start) {
      return DeskCore.refuse("end must be after start, on the same day.", "end");
    }
    const repeat = input.repeat === "weekly" ? "weekly" : "none";
    if (input.repeat !== undefined && input.repeat !== "weekly" && input.repeat !== "none") {
      return DeskCore.refuse('repeat must be "none" or "weekly".', "repeat");
    }
    if (desk.commitments.length >= MAX_COMMITMENTS) {
      return DeskCore.refuse(`The desk holds at most ${MAX_COMMITMENTS} commitments.`, "title");
    }
    return { ok: true, commitment: { title: title.value, date: input.date, start, end, repeat } };
  }

  // ---- mutations (each returns {ok:true, ...} or a refusal and changes nothing) -----

  static touch(desk) {
    desk.version += 1;
  }

  static addTask(desk, input) {
    const check = DeskCore.checkTask(desk, input);
    if (!check.ok) {
      return check;
    }
    const task = { id: `t${desk.nextId++}`, done: false, ...check.task };
    desk.tasks.push(task);
    DeskCore.touch(desk);
    return { ok: true, task: { ...task } };
  }

  static addCommitment(desk, input) {
    const check = DeskCore.checkCommitment(desk, input);
    if (!check.ok) {
      return check;
    }
    const item = { id: `c${desk.nextId++}`, ...check.commitment };
    desk.commitments.push(item);
    DeskCore.touch(desk);
    return { ok: true, commitment: DeskCore.publicCommitment(item) };
  }

  static updateTask(desk, id, patch) {
    const task = desk.tasks.find((t) => t.id === id);
    if (!task) {
      return DeskCore.refuse(`There is no task ${id}.`, "id");
    }
    const next = { ...task };
    if (patch.title !== undefined) {
      const title = DeskCore.cleanText(patch.title, "title", true);
      if (!title.ok) {
        return title;
      }
      next.title = title.value;
    }
    if (patch.course !== undefined) {
      const course = DeskCore.cleanText(patch.course, "course", false);
      if (!course.ok) {
        return course;
      }
      next.course = course.value;
    }
    if (patch.due !== undefined) {
      if (!DeskCore.parseDate(patch.due)) {
        return DeskCore.refuse("due must be a real date written YYYY-MM-DD.", "due");
      }
      next.due = patch.due;
    }
    if (patch.hours !== undefined) {
      const hours = Number(patch.hours);
      if (!Number.isFinite(hours) || hours < 0.5 || hours > 60 || Math.round(hours * 2) !== hours * 2) {
        return DeskCore.refuse("hours must be between 0.5 and 60, in steps of half an hour.", "hours");
      }
      next.hours = hours;
    }
    if (patch.done !== undefined) {
      if (typeof patch.done !== "boolean") {
        return DeskCore.refuse("done must be true or false.", "done");
      }
      next.done = patch.done;
    }
    Object.assign(task, next);
    if (task.done) {
      // A finished task no longer needs its planned sessions.
      desk.blocks = desk.blocks.filter((b) => b.taskId !== task.id);
    }
    DeskCore.touch(desk);
    return { ok: true, task: { ...task } };
  }

  /** What removing an item would delete, without deleting it. */
  static checkRemove(desk, kind, id) {
    if (kind === "task") {
      const task = desk.tasks.find((t) => t.id === id);
      if (!task) {
        return DeskCore.refuse(`There is no task ${id}.`, "id");
      }
      const sessions = desk.blocks.filter((b) => b.taskId === id).length;
      return { ok: true, kind, title: task.title, detail: `Due ${DeskCore.label(task.due)}, ${task.hours} h, ${sessions} planned session(s) go with it.` };
    }
    if (kind === "commitment") {
      const item = desk.commitments.find((c) => c.id === id);
      if (!item) {
        return DeskCore.refuse(`There is no commitment ${id}.`, "id");
      }
      return {
        ok: true,
        kind,
        title: item.title,
        detail: `${DeskCore.label(item.date)}, ${DeskCore.formatTime(item.start)} to ${DeskCore.formatTime(item.end)}${item.repeat === "weekly" ? ", repeats weekly" : ""}.`,
      };
    }
    return DeskCore.refuse('kind must be "task" or "commitment".', "kind");
  }

  static remove(desk, kind, id) {
    const check = DeskCore.checkRemove(desk, kind, id);
    if (!check.ok) {
      return check;
    }
    if (kind === "task") {
      desk.tasks = desk.tasks.filter((t) => t.id !== id);
      desk.blocks = desk.blocks.filter((b) => b.taskId !== id);
    } else {
      desk.commitments = desk.commitments.filter((c) => c.id !== id);
    }
    DeskCore.touch(desk);
    return { ok: true, removed: { kind, id, title: check.title } };
  }

  static setSettings(desk, patch) {
    const next = { ...desk.settings };
    for (const key of Object.keys(SETTINGS_LIMITS)) {
      if (patch[key] === undefined) {
        continue;
      }
      const value = Number(patch[key]);
      const [lo, hi] = SETTINGS_LIMITS[key];
      if (!Number.isInteger(value) || value < lo || value > hi) {
        return DeskCore.refuse(`${key} must be a whole number from ${lo} to ${hi}.`, key);
      }
      next[key] = value;
    }
    if (next.dayEnd <= next.dayStart) {
      return DeskCore.refuse("dayEnd must be later than dayStart.", "dayEnd");
    }
    desk.settings = next;
    DeskCore.touch(desk);
    return { ok: true, settings: { ...next } };
  }

  static clearPlan(desk, today) {
    const before = desk.blocks.length;
    desk.blocks = desk.blocks.filter((b) => b.date < today);
    DeskCore.touch(desk);
    return { ok: true, cleared: before - desk.blocks.length };
  }

  // ---- calendar --------------------------------------------------------------------

  static publicCommitment(c) {
    return {
      id: c.id,
      title: c.title,
      date: c.date,
      weekday: DeskCore.weekday(c.date),
      start: DeskCore.formatTime(c.start),
      end: DeskCore.formatTime(c.end),
      repeat: c.repeat,
    };
  }

  /** Commitments that fall on one date, with repeats expanded. */
  static commitmentsOn(desk, date) {
    const day = DeskCore.parseDate(date).getDay();
    return desk.commitments.filter((c) => {
      if (c.date === date) {
        return true;
      }
      return c.repeat === "weekly" && c.date < date && DeskCore.parseDate(c.date).getDay() === day;
    });
  }

  /** Busy intervals on a date: commitments and planned sessions, as [start, end, kind]. */
  static busyOn(desk, date, skipBlocks = false) {
    const out = DeskCore.commitmentsOn(desk, date).map((c) => [c.start, c.end, "commitment"]);
    if (!skipBlocks) {
      for (const b of desk.blocks) {
        if (b.date === date) {
          out.push([b.start, b.end, "study"]);
        }
      }
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  /** Free intervals inside working hours, as [start, end] in minutes. */
  static freeOn(desk, date, skipBlocks = false) {
    const lo = desk.settings.dayStart * 60;
    const hi = desk.settings.dayEnd * 60;
    let cursor = lo;
    const free = [];
    for (const [s, e] of DeskCore.busyOn(desk, date, skipBlocks)) {
      if (s > cursor) {
        free.push([cursor, Math.min(s, hi)]);
      }
      cursor = Math.max(cursor, e);
      if (cursor >= hi) {
        break;
      }
    }
    if (cursor < hi) {
      free.push([cursor, hi]);
    }
    return free.filter(([s, e]) => e > s);
  }

  /** Free slots on a date, as readable "HH:MM" ranges with no event titles. */
  static freeSlots(desk, date, minMinutes = 30) {
    return DeskCore.freeOn(desk, date)
      .filter(([s, e]) => e - s >= minMinutes)
      .map(([s, e]) => ({ start: DeskCore.formatTime(s), end: DeskCore.formatTime(e), minutes: e - s }));
  }

  /** Whether a time range on a date is free. Names no event. */
  static isFree(desk, date, start, end) {
    const s = DeskCore.parseTime(start);
    const e = DeskCore.parseTime(end);
    if (!DeskCore.parseDate(date)) {
      return DeskCore.refuse("date must be a real date written YYYY-MM-DD.", "date");
    }
    if (s === null || e === null || e <= s) {
      return DeskCore.refuse("start and end must be HH:MM times with end after start.", "end");
    }
    const clash = DeskCore.busyOn(desk, date).some(([bs, be]) => bs < e && be > s);
    return { ok: true, date, start, end, free: !clash };
  }

  // ---- planning --------------------------------------------------------------------

  /**
   * Plan study sessions for every unfinished task, earliest deadline first, filling the
   * earliest free time inside working hours and the daily cap. Changes nothing.
   */
  static plan(desk, today, nowMinutes = 0) {
    const cap = desk.settings.maxHoursPerDay * 60;
    const lo = desk.settings.dayStart * 60;
    const planned = [];
    const load = new Map();
    const taken = new Map();
    const takenFor = (date) => {
      if (!taken.has(date)) {
        taken.set(date, DeskCore.freeOn(desk, date, true).map((s) => [...s]));
      }
      return taken.get(date);
    };
    // Sessions already done in the past do not count against the future cap.
    const tasks = desk.tasks
      .filter((t) => !t.done)
      .sort((a, b) => a.due.localeCompare(b.due) || b.hours - a.hours || a.id.localeCompare(b.id));
    const short = [];
    let counter = 0;
    for (const task of tasks) {
      let need = Math.round(task.hours * 60);
      const last = task.due < today ? today : task.due;
      const span = DeskCore.daysBetween(today, last);
      for (let i = 0; i <= span && need > 0; i += 1) {
        const date = DeskCore.addDays(today, i);
        const slots = takenFor(date);
        for (const slot of slots) {
          let s = slot[0];
          const e = slot[1];
          if (i === 0) {
            s = Math.max(s, Math.ceil(Math.max(nowMinutes, lo) / 30) * 30);
          }
          while (need > 0 && e - s >= 30 && (load.get(date) || 0) < cap) {
            const room = Math.min(e - s, cap - (load.get(date) || 0), 120, need);
            const len = Math.floor(room / 30) * 30;
            if (len < 30) {
              break;
            }
            planned.push({ id: `p${++counter}`, taskId: task.id, date, start: s, end: s + len });
            load.set(date, (load.get(date) || 0) + len);
            need -= len;
            s += len;
          }
          // Mark the used part of the slot as taken for the next task.
          slot[0] = Math.max(slot[0], s);
          if (need <= 0) {
            break;
          }
        }
      }
      if (need > 0) {
        short.push({ taskId: task.id, title: task.title, due: task.due, missingHours: need / 60, overdue: task.due < today });
      }
    }
    return { blocks: planned, short, load };
  }

  /** Plan and shape it for display, without changing the desk. */
  static preview(desk, today, nowMinutes) {
    const { blocks, short, load } = DeskCore.plan(desk, today, nowMinutes);
    const title = new Map(desk.tasks.map((t) => [t.id, t]));
    return {
      sessions: blocks.map((b) => ({
        taskId: b.taskId,
        task: title.get(b.taskId).title,
        date: b.date,
        weekday: DeskCore.weekday(b.date),
        start: DeskCore.formatTime(b.start),
        end: DeskCore.formatTime(b.end),
      })),
      short: short.map((s) => ({ ...s, due: s.due })),
      hoursByDay: [...load.entries()].sort().map(([date, minutes]) => ({ date, weekday: DeskCore.weekday(date), hours: minutes / 60 })),
      replaces: desk.blocks.filter((b) => b.date >= today).length,
    };
  }

  /** Replace every session from today on with a fresh plan. */
  static applyPlan(desk, today, nowMinutes) {
    const { blocks, short } = DeskCore.plan(desk, today, nowMinutes);
    const kept = desk.blocks.filter((b) => b.date < today);
    if (kept.length + blocks.length > MAX_BLOCKS) {
      return DeskCore.refuse("The plan would hold too many sessions. Finish or remove some tasks first.", "id");
    }
    desk.blocks = [...kept, ...blocks.map((b) => ({ ...b, id: `b${desk.nextId++}` }))];
    DeskCore.touch(desk);
    return { ok: true, scheduled: blocks.length, short: short.map((s) => ({ ...s })) };
  }

  // ---- views -----------------------------------------------------------------------

  /** A copy of everything the page shows, with dates the model can use directly. */
  static snapshot(desk, today, nowMinutes) {
    const titleOf = new Map(desk.tasks.map((t) => [t.id, t.title]));
    const sessionsFor = (id) => desk.blocks.filter((b) => b.taskId === id).length;
    return {
      version: desk.version,
      today: { date: today, label: DeskCore.label(today), weekday: DeskCore.weekday(today), now: DeskCore.formatTime(nowMinutes) },
      settings: {
        workingHours: `${DeskCore.pad(desk.settings.dayStart)}:00 to ${DeskCore.pad(desk.settings.dayEnd % 24)}:00`,
        dayStart: desk.settings.dayStart,
        dayEnd: desk.settings.dayEnd,
        maxHoursPerDay: desk.settings.maxHoursPerDay,
      },
      tasks: desk.tasks
        .slice()
        .sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
        .map((t) => ({
          id: t.id,
          title: t.title,
          course: t.course,
          due: t.due,
          dueLabel: DeskCore.label(t.due),
          daysLeft: DeskCore.daysBetween(today, t.due),
          hours: t.hours,
          done: t.done,
          plannedSessions: sessionsFor(t.id),
        })),
      commitments: desk.commitments.map(DeskCore.publicCommitment),
      sessions: desk.blocks
        .slice()
        .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start)
        .map((b) => ({
          taskId: b.taskId,
          task: titleOf.get(b.taskId) || "",
          date: b.date,
          weekday: DeskCore.weekday(b.date),
          start: DeskCore.formatTime(b.start),
          end: DeskCore.formatTime(b.end),
        })),
    };
  }

  /** A believable semester to try the site with. Dates are relative to today. */
  static sample(today) {
    const desk = DeskCore.blank();
    const d = (n) => DeskCore.addDays(today, n);
    const t = (title, course, due, hours) => DeskCore.addTask(desk, { title, course, due, hours });
    t("Linear Algebra assignment 2", "Linear Algebra", d(3), 4);
    t("Statistics quiz prep", "Statistics", d(5), 3);
    t("Web dev project milestone", "Web Dev", d(6), 6);
    t("Discrete maths problem set", "Discrete Maths", d(9), 4.5);
    t("English essay draft", "English", d(12), 5);
    t("Hackathon pitch deck", "Club", d(8), 2.5);
    const c = (title, offset, start, end, repeat) => DeskCore.addCommitment(desk, { title, date: d(offset), start, end, repeat });
    // One class series that starts today and repeats weekly, plus a few one-offs.
    c("Lecture: Linear Algebra", 0, "10:00", "11:30", "weekly");
    c("Lecture: Statistics", 1, "12:00", "13:30", "weekly");
    c("Web dev lab", 2, "14:00", "16:00", "weekly");
    c("Club meeting", 3, "18:00", "19:00", "none");
    c("Gym", 1, "07:00", "08:00", "weekly");
    desk.version = 1;
    return desk;
  }

  /** Read untrusted stored JSON back into a valid desk, or return null. */
  static restore(raw) {
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!data || typeof data !== "object") {
      return null;
    }
    const desk = DeskCore.blank();
    desk.version = Number.isInteger(data.version) && data.version >= 0 ? data.version : 0;
    desk.nextId = Number.isInteger(data.nextId) && data.nextId >= 1 ? data.nextId : 1;
    const s = data.settings || {};
    const settings = DeskCore.setSettings(DeskCore.blank(), s);
    if (settings.ok) {
      desk.settings = settings.settings;
    }
    const ids = new Set();
    for (const t of Array.isArray(data.tasks) ? data.tasks.slice(0, MAX_TASKS) : []) {
      const check = DeskCore.checkTask(DeskCore.blank(), t || {});
      if (check.ok && typeof t.id === "string" && /^t\d+$/.test(t.id) && !ids.has(t.id)) {
        ids.add(t.id);
        desk.tasks.push({ id: t.id, done: t.done === true, ...check.task });
      }
    }
    for (const c of Array.isArray(data.commitments) ? data.commitments.slice(0, MAX_COMMITMENTS) : []) {
      const check = DeskCore.checkCommitment(DeskCore.blank(), {
        ...c,
        start: typeof c?.start === "number" ? DeskCore.formatTime(c.start) : "",
        end: typeof c?.end === "number" ? DeskCore.formatTime(c.end) : "",
      });
      if (check.ok && typeof c.id === "string" && /^c\d+$/.test(c.id) && !ids.has(c.id)) {
        ids.add(c.id);
        desk.commitments.push({ id: c.id, ...check.commitment });
      }
    }
    for (const b of Array.isArray(data.blocks) ? data.blocks.slice(0, MAX_BLOCKS) : []) {
      if (b && ids.has(b.taskId) && DeskCore.parseDate(b.date) && Number.isInteger(b.start) && Number.isInteger(b.end)
        && b.start >= 0 && b.end <= 1440 && b.end > b.start && typeof b.id === "string" && /^[bp]\d+$/.test(b.id)) {
        desk.blocks.push({ id: b.id, taskId: b.taskId, date: b.date, start: b.start, end: b.end });
      }
    }
    return desk;
  }
}
