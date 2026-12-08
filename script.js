// The page. One Page object owns the desk. The buttons and forms below and the
// assistant's actions (site-actions.js) call the same methods, so both follow one set
// of rules.
import { DeskCore } from "./js/desk-core.js";
import { DeskStore } from "./js/desk-store.js";

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) {
      continue;
    }
    if (k === "class") {
      el.className = v;
    } else if (k.startsWith("on")) {
      el.addEventListener(k.slice(2), v);
    } else {
      el.setAttribute(k, v === true ? "" : String(v));
    }
  }
  for (const kid of kids.flat()) {
    if (kid !== null && kid !== undefined && kid !== false) {
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
  }
  return el;
}

export class Page {
  constructor(storage, hasDom) {
    this.storage = storage;
    this.hasDom = hasDom;
    this.desk = DeskStore.load(storage);
    this.pending = null; // a plan preview the visitor has not applied yet
    this.notice = "";
    this.saveFailed = false;
  }

  // ---- clock (read each time, because a tab can stay open past midnight) ----------

  now() {
    const d = new Date();
    return { today: DeskCore.dateKey(d), minutes: d.getHours() * 60 + d.getMinutes() };
  }

  // ---- persistence -------------------------------------------------------------------

  /** Pick up changes another tab made, before acting on stale state. */
  sync() {
    const fresh = DeskStore.peek(this.storage);
    if (fresh && (fresh.version !== this.desk.version || fresh.nextId !== this.desk.nextId)) {
      this.desk = fresh;
      this.pending = null;
    }
  }

  commit(result) {
    if (result.ok) {
      this.pending = null;
      this.saveFailed = !DeskStore.save(this.storage, this.desk);
      this.render();
    }
    return result;
  }

  // ---- state and operations ----------------------------------------------------------

  getState() {
    this.sync();
    const { today, minutes } = this.now();
    return DeskCore.snapshot(this.desk, today, minutes);
  }

  addTask(args) {
    this.sync();
    return this.commit(DeskCore.addTask(this.desk, args));
  }

  addCommitment(args) {
    this.sync();
    return this.commit(DeskCore.addCommitment(this.desk, args));
  }

  updateTask(args) {
    this.sync();
    const { id, ...patch } = args;
    return this.commit(DeskCore.updateTask(this.desk, id, patch));
  }

  setSettings(args) {
    this.sync();
    return this.commit(DeskCore.setSettings(this.desk, args));
  }

  /** Read-only: is a time range free? */
  checkFree(args) {
    this.sync();
    return DeskCore.isFree(this.desk, args.date, args.start, args.end);
  }

  /** Read-only: what a plan would do. Changes nothing, not even the on-page preview. */
  previewPlan() {
    this.sync();
    const { today, minutes } = this.now();
    return { ok: true, version: this.desk.version, ...DeskCore.preview(this.desk, today, minutes) };
  }

  /** Shows the plan on the page without saving it. */
  showPlan() {
    const result = this.previewPlan();
    this.pending = result;
    this.render();
    return result;
  }

  applyPlan(args = {}) {
    this.sync();
    if (args.expectedVersion !== undefined && args.expectedVersion !== this.desk.version) {
      return DeskCore.refuse("The desk changed since the plan was read. Read it again.", "expectedVersion");
    }
    const { today, minutes } = this.now();
    return this.commit(DeskCore.applyPlan(this.desk, today, minutes));
  }

  clearPlan() {
    this.sync();
    return this.commit(DeskCore.clearPlan(this.desk, this.now().today));
  }

  checkRemove(args) {
    this.sync();
    return DeskCore.checkRemove(this.desk, args.kind, args.id);
  }

  remove(args) {
    this.sync();
    return this.commit(DeskCore.remove(this.desk, args.kind, args.id));
  }

  loadSample() {
    this.desk = DeskCore.sample(this.now().today);
    this.desk.version += 1;
    return this.commit({ ok: true });
  }

  reset() {
    this.desk = DeskCore.blank();
    DeskStore.clear(this.storage);
    this.pending = null;
    this.render();
  }

  exportJson() {
    return JSON.stringify(this.desk, null, 2);
  }

  // ---- rendering ---------------------------------------------------------------------

  say(text) {
    this.notice = text;
    const el = document.getElementById("notice");
    if (el) {
      el.textContent = text;
    }
  }

  render() {
    if (!this.hasDom) {
      return;
    }
    const { today, minutes } = this.now();
    const snap = DeskCore.snapshot(this.desk, today, minutes);
    this.renderHeader(snap);
    this.renderWeek(today);
    this.renderPlan(snap);
    this.renderTasks(snap);
    this.renderCommitments(snap);
    this.renderSettings();
    const warn = document.getElementById("storage-warning");
    if (warn) {
      warn.hidden = !this.saveFailed;
    }
  }

  fill(id, ...kids) {
    const el = document.getElementById(id);
    if (el) {
      el.replaceChildren(...kids.flat().filter(Boolean));
    }
  }

  renderHeader(snap) {
    const open = snap.tasks.filter((t) => !t.done);
    const hours = open.reduce((n, t) => n + t.hours, 0);
    this.fill(
      "today",
      h("span", { class: "today-day" }, snap.today.weekday),
      h("span", { class: "today-date" }, snap.today.label.slice(5)),
    );
    this.fill(
      "summary",
      h("li", {}, h("b", {}, open.length), " open deadlines"),
      h("li", {}, h("b", {}, hours % 1 ? hours.toFixed(1) : hours), " hours of work left"),
      h("li", {}, h("b", {}, snap.sessions.filter((s) => s.date >= snap.today.date).length), " sessions planned"),
    );
  }

  renderWeek(today) {
    const cap = this.desk.settings.maxHoursPerDay;
    const days = [];
    for (let i = 0; i < 7; i += 1) {
      const date = DeskCore.addDays(today, i);
      const items = [];
      for (const c of DeskCore.commitmentsOn(this.desk, date)) {
        items.push({ start: c.start, end: c.end, title: c.title, kind: "fixed" });
      }
      const studyMinutes = this.desk.blocks.filter((b) => b.date === date);
      for (const b of studyMinutes) {
        const task = this.desk.tasks.find((t) => t.id === b.taskId);
        items.push({ start: b.start, end: b.end, title: task ? task.title : "Study", kind: "study" });
      }
      items.sort((a, b) => a.start - b.start);
      const due = this.desk.tasks.filter((t) => !t.done && t.due === date);
      const studied = studyMinutes.reduce((n, b) => n + (b.end - b.start), 0) / 60;
      days.push(
        h(
          "li",
          { class: `day${i === 0 ? " is-today" : ""}` },
          h("header", {}, h("span", { class: "dow" }, DeskCore.weekday(date)), h("span", { class: "dom" }, Number(date.slice(8)))),
          h("div", { class: "load", title: `${studied} of ${cap} study hours` }, h("i", { style: `width:${Math.min(100, (studied / cap) * 100)}%` })),
          h(
            "ul",
            { class: "events" },
            due.map((t) => h("li", { class: "flag" }, h("span", {}, "Due"), t.title)),
            items.map((e) =>
              h(
                "li",
                { class: `ev ${e.kind}` },
                h("time", {}, `${DeskCore.formatTime(e.start)}`),
                h("span", {}, e.title),
              ),
            ),
          ),
        ),
      );
    }
    this.fill("week", days);
  }

  renderPlan(snap) {
    const box = document.getElementById("plan-result");
    if (!box) {
      return;
    }
    const p = this.pending;
    if (!p) {
      box.replaceChildren(
        h("p", { class: "muted" }, "Plan fills your free time before each deadline, earliest deadline first, inside your working hours and daily cap. You see it here before it is saved."),
      );
      return;
    }
    const lines = p.sessions.map((s) => h("li", {}, h("b", {}, `${s.weekday} ${s.date.slice(5)}`), ` ${s.start} to ${s.end}  `, s.task));
    const short = p.short.map((s) =>
      h("li", { class: "short" }, `${s.title}: ${s.missingHours} h will not fit${s.overdue ? " (already overdue)" : ` before ${DeskCore.label(s.due)}`}.`),
    );
    box.replaceChildren(
      ...[
        h("p", {}, p.sessions.length ? `${p.sessions.length} sessions. Applying replaces ${p.replaces} planned ones from today on.` : "Nothing to schedule."),
        short.length ? h("ul", { class: "shortlist" }, short) : null,
        lines.length ? h("ul", { class: "sessions" }, lines) : null,
        h(
        "div",
        { class: "row" },
        h("button", { class: "btn primary", type: "button", disabled: !p.sessions.length, onclick: () => this.onApply() }, "Save this plan"),
        h("button", { class: "btn", type: "button", onclick: () => { this.pending = null; this.render(); } }, "Discard"),
      ),
      ].filter(Boolean),
    );
  }

  renderTasks(snap) {
    const rows = snap.tasks.map((t) =>
      h(
        "li",
        { class: `task${t.done ? " done" : ""}${!t.done && t.daysLeft < 0 ? " overdue" : ""}` },
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: t.done, "aria-label": `Mark ${t.title} done`, onchange: (e) => this.report(this.updateTask({ id: t.id, done: e.target.checked })) }), h("span", {})),
        h("div", { class: "what" }, h("b", {}, t.title), h("small", {}, [t.course, `${t.hours} h`, t.plannedSessions ? `${t.plannedSessions} sessions` : "unplanned"].filter(Boolean).join("  ·  "))),
        h("div", { class: "when" }, h("span", {}, t.done ? "Done" : t.daysLeft < 0 ? `${-t.daysLeft}d late` : t.daysLeft === 0 ? "Today" : `${t.daysLeft}d`), h("small", {}, t.dueLabel.slice(0, t.dueLabel.lastIndexOf(",")))),
        h("button", { class: "icon", type: "button", "aria-label": `Delete ${t.title}`, title: "Delete", onclick: () => this.onRemove("task", t.id) }, "×"),
      ),
    );
    this.fill("tasks", rows.length ? rows : h("li", { class: "empty" }, "No deadlines yet. Add one, or load the sample semester."));
  }

  renderCommitments(snap) {
    const rows = snap.commitments.map((c) =>
      h(
        "li",
        { class: "fixed" },
        h("div", { class: "what" }, h("b", {}, c.title), h("small", {}, `${c.weekday} ${c.start} to ${c.end}${c.repeat === "weekly" ? "  ·  every week" : `  ·  ${c.date.slice(5)}`}`)),
        h("button", { class: "icon", type: "button", "aria-label": `Delete ${c.title}`, title: "Delete", onclick: () => this.onRemove("commitment", c.id) }, "×"),
      ),
    );
    this.fill("commitments", rows.length ? rows : h("li", { class: "empty" }, "Nothing fixed yet. Classes and meetings go here so plans work around them."));
  }

  renderSettings() {
    const s = this.desk.settings;
    for (const [id, value] of [["set-start", s.dayStart], ["set-end", s.dayEnd], ["set-cap", s.maxHoursPerDay]]) {
      const el = document.getElementById(id);
      if (el && document.activeElement !== el) {
        el.value = String(value);
      }
    }
  }

  // ---- handlers (they call the same methods the assistant does) -----------------------

  report(result, okText) {
    this.say(result.ok ? okText || "Saved." : result.reason);
    return result;
  }

  onApply() {
    const r = this.applyPlan({ expectedVersion: this.desk.version });
    this.report(r, `Plan saved: ${r.scheduled} sessions.${r.short?.length ? ` ${r.short.length} task(s) do not fit.` : ""}`);
  }

  onRemove(kind, id) {
    const check = this.checkRemove({ kind, id });
    if (!check.ok) {
      this.say(check.reason);
      return;
    }
    if (window.confirm(`Delete "${check.title}"? ${check.detail}`)) {
      this.report(this.remove({ kind, id }), "Deleted.");
    }
  }

  bind() {
    const hours = (id, from, to, clock) => {
      const el = document.getElementById(id);
      for (let i = from; i <= to && el && !el.options.length; i += 1) {
        el.append(h("option", { value: i }, clock ? `${DeskCore.pad(i % 24)}:00` : `${i} h`));
      }
    };
    hours("set-start", 0, 23, true);
    hours("set-end", 1, 24, true);
    hours("set-cap", 1, 12, false);
    this.renderSettings();
    const form = (id, handler) => {
      const el = document.getElementById(id);
      el?.addEventListener("submit", (e) => {
        e.preventDefault();
        handler(el);
      });
    };
    form("task-form", (f) => {
      const r = this.addTask({ title: f.title.value, course: f.course.value, due: f.due.value, hours: Number(f.hours.value) });
      this.report(r, "Deadline added.");
      if (r.ok) {
        f.title.value = "";
        f.title.focus();
      } else if (r.field && f[r.field]) {
        f[r.field].setCustomValidity(r.reason);
        f[r.field].reportValidity();
        f[r.field].setCustomValidity("");
      }
    });
    form("commit-form", (f) => {
      const r = this.addCommitment({ title: f.title.value, date: f.date.value, start: f.start.value, end: f.end.value, repeat: f.repeat.checked ? "weekly" : "none" });
      this.report(r, "Added.");
      if (r.ok) {
        f.title.value = "";
        f.title.focus();
      } else if (r.field && f[r.field]) {
        f[r.field].setCustomValidity(r.reason);
        f[r.field].reportValidity();
        f[r.field].setCustomValidity("");
      }
    });
    const on = (id, handler) => document.getElementById(id)?.addEventListener("click", handler);
    on("plan-btn", () => {
      this.showPlan();
      this.say("Plan ready below. Nothing is saved until you press Save this plan.");
    });
    on("clear-plan-btn", () => this.report(this.clearPlan(), "Planned sessions cleared."));
    on("sample-btn", () => {
      this.loadSample();
      this.say("Sample semester loaded.");
    });
    on("export-btn", () => this.download());
    on("reset-btn", () => {
      if (window.confirm("Erase everything saved in this browser for Termdesk?")) {
        this.reset();
        this.say("Everything erased.");
      }
    });
    const settings = () =>
      this.report(
        this.setSettings({
          dayStart: Number(document.getElementById("set-start").value),
          dayEnd: Number(document.getElementById("set-end").value),
          maxHoursPerDay: Number(document.getElementById("set-cap").value),
        }),
        "Settings saved.",
      );
    for (const id of ["set-start", "set-end", "set-cap"]) {
      document.getElementById(id)?.addEventListener("change", settings);
    }
    // Lets a link open the site with the sample semester already in place.
    if (new URLSearchParams(window.location.search).has("sample") && !this.desk.tasks.length) {
      this.loadSample();
    }
    window.addEventListener("storage", () => {
      this.sync();
      this.render();
    });
    const dueInput = document.querySelector("#task-form [name=due]");
    const dateInput = document.querySelector("#commit-form [name=date]");
    const today = this.now().today;
    if (dueInput && !dueInput.value) {
      dueInput.value = DeskCore.addDays(today, 7);
    }
    if (dateInput && !dateInput.value) {
      dateInput.value = today;
    }
  }

  download() {
    const blob = new Blob([this.exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = h("a", { href: url, download: "termdesk.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export class App {
  /** The one page object. The assistant's actions import this same instance. */
  static page = new Page(
    typeof localStorage === "undefined" ? null : localStorage,
    typeof window !== "undefined" && typeof document !== "undefined" && !!document.getElementById("week"),
  );
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.getElementById("week")) {
  App.page.bind();
  App.page.render();
}
