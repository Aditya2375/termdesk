# Termdesk

A semester planner that is also an open agentic website. Your deadlines, classes and
study sessions live in your browser. Ask the built-in assistant to add deadlines from
pasted text, check whether a time is free, or plan your week, and it uses the same
buttons you can see on the page.

Built for the Open Agentic Web Challenge.

## What it does

- Week view of fixed times, study sessions and due dates.
- Deadlines with hours of work left. Classes and meetings, one-off or weekly.
- "Plan my week" fills free time before each deadline, earliest deadline first, inside
  your working hours and daily cap. You see the preview before it is saved, and it says
  what does not fit instead of hiding it.
- An assistant that works through the agent network in `termdesk.network.json`.
  Deleting something or saving a plan asks you first, with the exact details.

## Open agentic web parts

| Requirement | Where |
| --- | --- |
| Public agent-network file | `termdesk.network.json` (from `termdesk.hocon`), listed in `agent-manifest.json` |
| Browser runtime | `runtime/` (unchanged copy from the spec repo) |
| UI | `index.html`, `styles.css`, `script.js` |
| Bring your own key panel | "AI model settings" on the page. The key stays in your browser. |
| Page actions the agent can call | `site-actions.js` |
| Shared read for partner sites | `bridge/bridge-actions.js` (free or busy check, only for the Campus Events Board origin) |

No server code. Data is saved in `localStorage` under `termdesk.v1`.

## Run it

    node path/to/agentic-web/skills/agentify-website/scripts/serve_site.mjs . --port 8080

Then open http://127.0.0.1:8080/. Add `?sample` to the URL to start with a sample
semester. Run the tests with `node --test "tests/*.test.mjs"`.

## Privacy

Nothing leaves your device until you add a key and send a message. Then your message and
the parts of your desk the assistant reads go to the model provider you chose.

## Layout

    js/desk-core.js    rules: validation, free time, planning (no DOM)
    js/desk-store.js   save and load from localStorage
    script.js          the page
    site.js            assistant wiring and confirmation dialogs
    site-actions.js    the actions the assistant may call
    tests/             rules, attack cases and agent-site checks

## Licence

MIT. See LICENSE.
