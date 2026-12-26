import { mount, flushPromises } from "@vue/test-utils";
import { h, ref } from "vue";
import { createPinia, setActivePinia } from "pinia";
import OutputModal from "../components/operations/OutputModal.vue";
import OutputPopup from "../components/operations/OutputPopup.vue";
import { useCoreDisplayStore } from "../stores/coreDisplayStore";

const encode = (stdout) =>
  Buffer.from(JSON.stringify({ stdout, stderr: "" })).toString("base64");

const link = (id) => ({ id, output: "True", facts: [] });

// An $api whose GET for each link's result resolves or fails only when the test says so.
function controlledApi() {
  const pending = {};
  const api = {
    get: vi.fn(
      (url) =>
        new Promise((resolve, reject) => {
          const [, id, part] = url.match(/links\/([^/]+)(\/result)?/);
          // The facts of the link are asked for apart
          if (!part) return resolve({ data: link(id) });
          pending[id] = {
            reply: (stdout) => resolve({ data: { result: encode(stdout) } }),
            fail: () => reject(new Error("network error")),
          };
        })
    ),
  };
  return { api, pending };
}

function mountModal(api, firstLink, component = OutputModal) {
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(component, {
    props: { link: firstLink },
    global: { plugins: [pinia], provide: { $api: api } },
  });
}

const shownOutput = (wrapper) => {
  const pre = wrapper.findAll("pre")[0];
  return pre ? pre.text() : "";
};

// The text shown in place of the output, under Standard Output and Standard Error.
const emptyTexts = (wrapper) =>
  wrapper
    .findAll("span.is-family-monospace")
    .map((span) => span.text())
    .filter((text) => text !== "No facts collected");

let consoleError;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => consoleError.mockRestore());

test("opening another link does not show the previous link's output while it loads", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  pending.whoami.reply("zain");
  await flushPromises();
  expect(shownOutput(wrapper)).toBe("zain");

  await wrapper.setProps({ link: link("ipconfig") });
  await flushPromises();
  expect(shownOutput(wrapper)).toBe("");

  pending.ipconfig.reply("Windows IP Configuration");
  await flushPromises();
  expect(shownOutput(wrapper)).toBe("Windows IP Configuration");
});

test("a late reply for a previous link does not overwrite the open link's output", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  await wrapper.setProps({ link: link("ipconfig") });

  pending.ipconfig.reply("Windows IP Configuration");
  await flushPromises();
  pending.whoami.reply("zain");
  await flushPromises();

  expect(shownOutput(wrapper)).toBe("Windows IP Configuration");
});

test("a failed load does not leave the previous link's output on screen", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  pending.whoami.reply("zain");
  await flushPromises();

  await wrapper.setProps({ link: link("ipconfig") });
  pending.ipconfig.fail();
  await flushPromises();

  expect(shownOutput(wrapper)).toBe("");
});

test("the window says when output is loading, and when the command printed nothing", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual(["Loading…", "Loading…"]);

  pending.whoami.reply("");
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual(["Nothing to show", "Nothing to show"]);
});

test("the window says when output could not be loaded, until another link is opened", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  pending.whoami.fail();
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual([
    "Could not be loaded",
    "Could not be loaded",
  ]);

  await wrapper.setProps({ link: { ...link("ipconfig"), output: "False" } });
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual(["Nothing to show", "Nothing to show"]);
});

test("a late failure for a previous link does not change the open link's text", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"));
  await wrapper.setProps({ link: link("ipconfig") });

  pending.whoami.fail();
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual(["Loading…", "Loading…"]);
});

// The window as the operations page uses it: opening a link sets the link and
// shows the window together, and closing it leaves the window mounted.
function mountPage(api) {
  const pinia = createPinia();
  setActivePinia(pinia);
  const modals = useCoreDisplayStore().modals;
  const selected = ref(null);
  const wrapper = mount(
    {
      render: () => selected.value && h(OutputModal, { link: selected.value }),
    },
    { global: { plugins: [pinia], provide: { $api: api } } }
  );
  return {
    wrapper,
    open: async (nextLink) => {
      selected.value = nextLink;
      modals.operations.showOutput = true;
      await flushPromises();
    },
    close: async () => {
      modals.operations.showOutput = false;
      await flushPromises();
    },
  };
}

const requestedLinks = (api) =>
  api.get.mock.calls.flatMap(([url]) => url.match(/links\/([^/]+)\/result/)?.[1] ?? []);

test("opening the same link again after a failed load asks again", async () => {
  const { api, pending } = controlledApi();
  const { wrapper, open, close } = mountPage(api);
  const whoami = link("whoami");
  await open(whoami);
  pending.whoami.fail();
  await close();

  await open(whoami);
  expect(requestedLinks(api)).toEqual(["whoami", "whoami"]);
  expect(emptyTexts(wrapper)).toEqual(["Loading…", "Loading…"]);

  pending.whoami.reply("zain");
  await flushPromises();
  expect(shownOutput(wrapper)).toBe("zain");

  await close();
  await open(whoami);
  expect(requestedLinks(api)).toEqual(["whoami", "whoami"]);
});

test("opening another link after a failed load asks once, for the new link only", async () => {
  const { api, pending } = controlledApi();
  const { open, close } = mountPage(api);
  await open(link("whoami"));
  pending.whoami.fail();
  await close();

  await open(link("ipconfig"));
  expect(requestedLinks(api)).toEqual(["whoami", "ipconfig"]);
});

test("opening the same link again after the list was refreshed keeps its output", async () => {
  const { api, pending } = controlledApi();
  const { wrapper, open, close } = mountPage(api);
  await open(link("whoami"));
  pending.whoami.reply("zain");
  await close();

  // A refresh replaces every link with a new object that has the same id.
  await open(link("whoami"));
  expect(shownOutput(wrapper)).toBe("zain");
  expect(requestedLinks(api)).toEqual(["whoami"]);
});

test("the popup says when output could not be loaded, and asks again when it opens again", async () => {
  const { api, pending } = controlledApi();
  const wrapper = mountModal(api, link("whoami"), OutputPopup);
  pending.whoami.fail();
  await flushPromises();
  expect(emptyTexts(wrapper)).toEqual([
    "Could not be loaded",
    "Could not be loaded",
  ]);

  await wrapper.setProps({ isShown: true });
  pending.whoami.reply("zain");
  await flushPromises();
  expect(shownOutput(wrapper)).toBe("zain");

  await wrapper.setProps({ isShown: false });
  await wrapper.setProps({ isShown: true });
  expect(requestedLinks(api)).toEqual(["whoami", "whoami"]);
});
