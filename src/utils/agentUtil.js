// See c_agent.py of the server: only an agent that makes its first contact with this group belongs to the blue team
const BLUE_GROUP = "blue";

export {
    explainTeam,
    getAgentStatus,
    getAgentTooltipText
};

// Why somebody of the blue team can miss agents that run. `team` as the server names it, see authStore.js
function explainTeam(team) {
    if (team !== "BLUE") return "";
    return `You see the agents of the blue team only. An agent belongs to it when it was started with the group "${BLUE_GROUP}", for example with "-group ${BLUE_GROUP}" in the command of Sandcat. An agent that was started with another group, or with none, belongs to the red team, and changing its group later does not move it.`;
}

function getAgentStatus(agent) {
    return agent.status;
}

function getAgentTooltipText(agent) {
    return `Privilege: ${agent.privilege}, status: ${getAgentStatus(agent)}, ${agent.trusted ? 'trusted' : 'untrusted'}`;
}
