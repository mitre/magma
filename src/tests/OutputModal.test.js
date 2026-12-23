import { mount, flushPromises } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import OutputModal from "../components/operations/OutputModal.vue";

const encode = (stdout) =>
  Buffer.from(JSON.stringify({ stdout, stderr: "" })).toString("base64");

const link = (id) => ({ id, output: "True", facts: [] });

// An $api whose GET for each link's result resolves or fails only when the test says so.
function controlledApi() {
  const pending = {};
  const api = {
    get: jest.fn(
      (url) =>
        new Promise((resolve, reject) => {
          const id = url.match(/links\/([^/]+)\/result/)[1];
          pending[id] = {
            reply: (stdout) => resolve({ data: { result: encode(stdout) } }),
            fail: () => reject(new Error("network error")),
          };
        })
    ),
  };
  return { api, pending };
}

function mountModal(api, firstLink) {
  const pinia = createPinia();
  setActivePinia(pinia);
  return mount(OutputModal, {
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
  consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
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
