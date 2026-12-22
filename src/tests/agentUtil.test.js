import { getAgentTooltipText } from "../utils/agentUtil";

describe("getAgentTooltipText", () => {
  it.each([
    ["User", "alive", true, "Privilege: User, status: alive, trusted"],
    ["Elevated", "dead", false, "Privilege: Elevated, status: dead, untrusted"],
  ])("describes an agent: %s, %s, %s", (privilege, status, trusted, text) => {
    expect(getAgentTooltipText({ privilege, status, trusted })).toBe(text);
  });
});
