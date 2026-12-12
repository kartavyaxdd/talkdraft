const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { createRoot } = require("react-dom/client");
const { createRendererServer, installBrowserGlobals } = require("../lib/rendererTestHarness");

test("calendar review UI saves settings, approves and dismisses through the preload bridge", async (t) => {
  let root;
  t.after(async () => {
    if (root) await React.act(async () => root.unmount());
  });
  const { Window } = await import("happy-dom");
  const domWindow = new Window();
  t.after(() => domWindow.happyDOM.close());
  installBrowserGlobals(t, {
    windowInstance: domWindow,
    window: { electronAPI: {} },
    globals: {
      document: domWindow.document,
      Node: domWindow.Node,
      HTMLElement: domWindow.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    },
  });
  const container = domWindow.document.createElement("div");
  domWindow.document.body.appendChild(container);
  const state = {
    userName: "Ann",
    calendarSync: { mode: "review" },
    jobs: ["one", "two"].map((key) => ({
      key,
      email: "ann@test",
      status: "pending",
      event: { summary: `Action ${key}`, description: "Planning", start: { date: "2026-12-13" } },
    })),
  };
  const reviews = [],
    settings = [];
  Object.assign(globalThis.window.electronAPI, {
    gcalActionsGet: async () => structuredClone(state),
    gcalActionsSettings: async (value) => {
      settings.push(value);
      return structuredClone(state);
    },
    gcalActionsReview: async (key, approve) => {
      reviews.push([key, approve]);
      if (approve) state.jobs.find((job) => job.key === key).status = "approved";
      else state.jobs = state.jobs.filter((job) => job.key !== key);
      return structuredClone(state);
    },
  });
  const vite = await createRendererServer(t, {
    cachePrefix: "openwhispr-calendar-actions-test-",
    noExternal: ["react-i18next"],
    mockModules: {
      "react-i18next": "const t = (key) => key; export const useTranslation = () => ({ t });",
    },
  });
  const { CalendarActions } = await vite.ssrLoadModule(
    "/components/integrations/CalendarActions.tsx"
  );
  root = createRoot(container);
  await React.act(async () => root.render(React.createElement(CalendarActions)));
  const click = async (label) => {
    const button = [...container.querySelectorAll("button")].find(
      (el) => el.textContent.trim() === label
    );
    assert.ok(button, label);
    await React.act(async () =>
      button.dispatchEvent(new domWindow.MouseEvent("click", { bubbles: true }))
    );
  };
  assert.equal(container.querySelector("input").value, "Ann");
  await click("calendarActions.save");
  assert.deepEqual(settings, [{ userName: "Ann", calendarSync: { mode: "review" } }]);
  await click("calendarActions.approve");
  await click("calendarActions.dismiss");
  assert.deepEqual(reviews, [
    ["one", true],
    ["two", false],
  ]);
  assert.ok(container.textContent.includes("calendarActions.queued"));
  assert.ok(!container.textContent.includes("Action two"));
});
