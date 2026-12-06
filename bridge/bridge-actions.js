// The one read Termdesk shares with other agent sites, through its action bridge.
// When another site's assistant calls this site's network, the bridge loads this file in
// a hidden frame on this site's origin, which has no page. It can read the desk saved in
// this browser, because that is the same origin, and it answers one narrow question: is a
// time range free? It never returns a title, a course or a count.
import { DeskCore } from "../js/desk-core.js";
import { DeskStore } from "../js/desk-store.js";

export class BridgeActions {
  /**
   * The sites allowed to ask. Exact origins with the port, never "*", because a free or
   * busy answer is about the visitor's own week.
   */
  static CALLERS = ["https://campus-events-board.surge.sh"];
  // Add a partner site's exact origin here (for example "https://board.example") to share the
  // free or busy answer with it. Until then no other site is allowed to ask.

  static registerActions(actions) {
    actions.register(BridgeActions.checkFree());
  }

  static checkFree() {
    return {
      name: "check_free",
      description: "Check whether a time range on one date is free in the visitor's own week. Answers only free true or false, never what is on it. Changes nothing. Use 24-hour HH:MM times and a YYYY-MM-DD date.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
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
      execute: BridgeActions.run,
    };
  }

  /** Answer from the saved desk, with the same rule the page's own check uses. */
  static run(args) {
    const storage = typeof localStorage === "undefined" ? null : localStorage;
    const desk = DeskStore.peek(storage);
    if (!desk) {
      // Browsers keep a site's saved data apart when the site runs inside another site's page,
      // so the bridge can see an empty desk even when the visitor has one. Saying "free" then
      // would be a guess. Say what is true instead.
      return { ok: false, reason: "Termdesk cannot see a saved desk from this page, so it cannot say whether the time is free. Open Termdesk and check there." };
    }
    const result = DeskCore.isFree(desk, args.date, args.start, args.end);
    if (!result.ok) {
      return { ok: false, reason: result.reason };
    }
    return { ok: true, date: result.date, start: result.start, end: result.end, free: result.free };
  }
}

export const registerActions = BridgeActions.registerActions;
