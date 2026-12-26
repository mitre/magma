import { createTestingPinia } from "@pinia/testing";
import { flushPromises, mount } from "@vue/test-utils";
import { STATUS_CODES } from "node:http";
import { vi } from "vitest";

import LoginView from "../views/LoginView.vue";

// Whoever signs in has to see what came of it. Only somebody whom the server knows then gets another page. For anybody else
// the login page stays, keeps the name and says what is wrong, and it blames the password only when that is the reason.
// The page asks the server twice, because a wrong password gets the same first answer as a right one. The test tries every
// answer there is to each question. Without the network there is none.

const NONE = "no answer";
const answers = [...Object.keys(STATUS_CODES).map(Number).filter((status) => status >= 200), NONE];
const isGood = (answer) => answer >= 200 && answer < 300;

// What axios makes of an answer. The browser follows a redirect by itself, so the page gets the answer of the next address.
async function send(answer) {
  if (answer === NONE) throw new Error("Network Error");
  const response = { status: answer, data: "" };
  if (!isGood(answer)) throw Object.assign(new Error(`Error ${answer}`), { response });
  return response;
}

const open = vi.fn();
beforeEach(() => {
  open.mockClear();
  vi.stubGlobal("location", { origin: "http://caldera", replace: open });
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function signIn(toPassword, toSession) {
  const wrapper = mount(LoginView, {
    global: {
      plugins: [createTestingPinia({ createSpy: vi.fn, stubActions: false })],
      provide: { $api: { post: () => send(toPassword), head: () => send(toSession) } },
      directives: { focus: {} },
    },
  });
  const [name, password] = wrapper.findAll("input");
  await name.setValue("red");
  await password.setValue("typed");
  await wrapper.find("button").trigger("click");
  await flushPromises();
  return {
    opened: open.mock.calls.flat(),
    name: name.element.value,
    password: password.element.value,
    message: wrapper.find(".has-text-danger").text(),
  };
}

const cases = [...answers.map((answer) => [answer, 200]), ...answers.map((answer) => [200, answer])];
test.each(cases)("the page shows what came of signing in: %s, then %s", async (toPassword, toSession) => {
  const reason = isGood(toPassword) ? toSession : toPassword;
  const { message, ...page } = await signIn(toPassword, toSession);
  if (isGood(reason)) {
    expect(page.opened).toEqual(["http://caldera/"]);
    expect(message).toBe("");
    return;
  }
  const isWrong = reason === 401;
  expect(page).toEqual({ opened: [], name: "red", password: isWrong ? "" : "typed" });
  expect(message).not.toBe("");
  expect(message === "Incorrect username or password").toBe(isWrong);
});

test("the answers are found", () => {
  // As many as today. Lower it only with a reason.
  expect(answers.length).toBeGreaterThanOrEqual(60);
});

test("a server with too many logins says to try again", async () => {
  expect((await signIn(503, 200)).message).toMatch("Try again");
});
