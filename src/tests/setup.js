import { config } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { routeLocationKey, routerKey } from "vue-router";
import { vi } from "vitest";

import { pressable } from "../utils/pressable";

// The charts draw on a canvas, which the test browser does not have.
vi.mock("echarts", () => ({
  init: () => ({
    showLoading: vi.fn(),
    hideLoading: vi.fn(),
    setOption: vi.fn(),
    resize: vi.fn(),
  }),
}));

// The test browser places nothing, so no box gets another size there
globalThis.ResizeObserver = class {
  observe() {}

  disconnect() {}
};

// What main.js gives to every component. The stores do not call a server.
config.global.plugins = [createTestingPinia({ createSpy: vi.fn })];
config.global.provide = {
  $api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  [routerKey]: { push: vi.fn(), replace: vi.fn() },
  // Every page of the router has a name
  [routeLocationKey]: { name: "home", query: {} },
};
config.global.stubs = { "font-awesome-icon": true, "router-link": true };
config.global.directives = { tooltip: {}, pressable };
