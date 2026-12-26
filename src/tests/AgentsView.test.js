import { mount } from "@vue/test-utils";
import { axe, toHaveNoViolations } from "jest-axe";
import AgentsView from "../views/AgentsView.vue";

expect.extend(toHaveNoViolations);
const wrapper = mount(AgentsView);
// Known faults of the page: form fields without a label, and the bulk actions menu.
// Change test.fails to test when they are fixed.
test.fails("AgentsView should have no accessibility violations", async () => {
  const results = await axe(wrapper.element, {
    // Set axe rules: https://github.com/dequelabs/axe-core/blob/develop/doc/rule-descriptions.md
    rules: {
      region: { enabled: false },
    },
  });
  expect(results).toHaveNoViolations();
});
