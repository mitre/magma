export {
    getAgentStatus,
    getAgentTooltipText
};

function getAgentStatus(agent) {
    return agent.status;
}

function getAgentTooltipText(agent) {
    return `Privilege: ${agent.privilege}, status: ${getAgentStatus(agent)}, ${agent.trusted ? 'trusted' : 'untrusted'}`;
}
