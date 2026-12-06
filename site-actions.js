// Registers Termdesk's operations with the agent runtime. agent-manifest.json loads this
// module through "actions.module". Only the names in "actions.agentTools" become model
// tools, called website_<name>. Each action wraps a method of the page object, so the
// assistant and the buttons share one set of rules.
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.readState());
    actions.register(SiteActions.addTask());
    actions.register(SiteActions.addCommitment());
    actions.register(SiteActions.updateTask());
    actions.register(SiteActions.checkFree());
    actions.register(SiteActions.previewPlan());
    actions.register(SiteActions.applyPlan());
    actions.register(SiteActions.removeItem());
  }

  static readState() {
    return {
      name: "get_desk_state",
      description: "Read the visitor's whole desk: today's date and weekday, working hours, every deadline (id, due date, hours of work left, done, sessions planned), fixed commitments and planned study sessions, plus the desk version. Call it before answering about the desk and again in each turn that needs it, because the visitor can also edit the page. Work out dates like 'Friday' from today.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static addTask() {
    return {
      name: "add_task",
      description: "Add one deadline to the desk. Call it once per deadline, only when the visitor asks or pastes deadlines to add. Needs a real due date and the hours of work still needed; ask the visitor for any they did not give rather than guessing. Returns the new task with its id, or ok false with a reason. Does not plan sessions.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title", "due", "hours"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 80, description: "What is due, in the visitor's words." },
          course: { type: "string", maxLength: 80, description: "Course or club name, if the visitor gave one." },
          due: { type: "string", format: "date", description: "Due date as YYYY-MM-DD." },
          hours: { type: "number", minimum: 0.5, maximum: 60, description: "Hours of work still needed, in steps of 0.5." },
        },
      },
      execute: (args) => App.page.addTask(args),
    };
  }

  static addCommitment() {
    return {
      name: "add_commitment",
      description: "Add a fixed class, meeting or other commitment that plans must work around. Call it only when the visitor asks. A weekly repeat starts on the date given. Times are 24-hour HH:MM on one day. Returns the item, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["title", "date", "start", "end"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 80, description: "Name of the commitment." },
          date: { type: "string", format: "date", description: "First date, YYYY-MM-DD." },
          start: { type: "string", description: "Start time, 24-hour HH:MM." },
          end: { type: "string", description: "End time, 24-hour HH:MM, after start." },
          repeat: { type: "string", enum: ["none", "weekly"], description: "weekly repeats on the same weekday. Default none." },
        },
      },
      execute: (args) => App.page.addCommitment(args),
    };
  }

  static updateTask() {
    return {
      name: "update_task",
      description: "Change a deadline: mark it done or not done, move its due date, or change its title, course or hours left. Call it only when the visitor asks. Use an id from website_get_desk_state. Marking done drops its planned sessions. Returns the task, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: { type: "string", minLength: 2, maxLength: 12, description: "Task id such as t3, from website_get_desk_state." },
          title: { type: "string", minLength: 1, maxLength: 80, description: "New title." },
          course: { type: "string", maxLength: 80, description: "New course." },
          due: { type: "string", format: "date", description: "New due date, YYYY-MM-DD." },
          hours: { type: "number", minimum: 0.5, maximum: 60, description: "New hours of work left." },
          done: { type: "boolean", description: "true when finished." },
        },
      },
      execute: (args) => App.page.updateTask(args),
    };
  }

  static checkFree() {
    return {
      name: "check_free",
      description: "Check whether a time range on one date is free of fixed commitments and planned study. Changes nothing. Returns free true or false and, when asked for a day, use get_desk_state for the details. Use 24-hour HH:MM times.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["date", "start", "end"],
        properties: {
          date: { type: "string", format: "date", description: "YYYY-MM-DD." },
          start: { type: "string", description: "Start, 24-hour HH:MM." },
          end: { type: "string", description: "End, 24-hour HH:MM, after start." },
        },
      },
      execute: (args) => App.page.checkFree(args),
    };
  }

  static previewPlan() {
    return {
      name: "preview_plan",
      description: "Work out a study plan for every unfinished deadline without saving it: sessions by day, hours that will not fit before a deadline, and the desk version. Changes nothing. Call it when the visitor asks to plan, to check what is at risk, or before website_apply_plan in the same turn.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.previewPlan(),
    };
  }

  static applyPlan() {
    return {
      name: "apply_plan",
      description: "Save a study plan: replaces every planned session from today on with a fresh one, keeping past sessions. In the turn you call it, first call website_preview_plan and tell the visitor what will not fit; pass its version as expectedVersion. The browser asks the visitor to confirm. Returns how many sessions were scheduled and what did not fit.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: { type: "integer", minimum: 0, description: "The version from website_preview_plan or website_get_desk_state read in this turn." },
        },
      },
      execute: (args) => App.page.applyPlan(args),
    };
  }

  static removeItem() {
    return {
      name: "remove_item",
      description: "Permanently delete one deadline (with its planned sessions) or one commitment. Only when the visitor clearly asks to delete it. To mark work finished use website_update_task instead. Use an id from website_get_desk_state. The browser asks the visitor to confirm.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "id"],
        properties: {
          kind: { type: "string", enum: ["task", "commitment"], description: "task for a deadline, commitment for a fixed time." },
          id: { type: "string", minLength: 2, maxLength: 12, description: "Id such as t3 or c2, from website_get_desk_state." },
        },
      },
      execute: (args) => App.page.remove(args),
    };
  }
}

export const registerActions = SiteActions.registerActions;
