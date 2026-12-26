export {
    getAbilityFacts,
    getAbilityPlatforms,
};

function getAbilityFacts(ability) {
    let factTraits = [];
    if (ability.executors) {
        ability.executors.forEach((exec) => {
            if (exec.command) {
                // Find all abilities where an executor has a command with a #{} fact variable
                const match = [ ...exec.command.matchAll(/#{(.*?)}/gm) ];
                if (match && match.length > 0) {
                    factTraits = factTraits.concat(match.map((variable) => variable[1])); 
                }
            }
        });
    }
    return [ ...new Set(factTraits) ];
}
function getAbilityPlatforms(ability, withName = false) {
    return [...new Set(ability.executors.map((exec) => withName ? `${exec.platform} (${exec.name})` : exec.platform))];
}

// In the order in which the values of a step are listed. Lists of abilities and commands have their own order.
const SYSTEMS = {
    linux: { name: "Linux", icon: "fab fa-linux" },
    darwin: { name: "macOS", icon: "fab fa-apple" },
    windows: { name: "Windows", icon: "fab fa-windows" },
};
export function getSystemName(platform) {
    return Object.hasOwn(SYSTEMS, platform) ? SYSTEMS[platform].name : platform;
}

// The server also puts its own names into sentences: "The step has no value for demo.zone on darwin".
// The words after "value for" are names of facts and stay as they are.
const PARTS_OF_SENTENCE = /values? for (?:\S+, )*\S+|[^\s,;()]+?(?=\.?(?:[\s,;()]|$))/g;
export function nameSystems(sentence) {
    return sentence.replace(PARTS_OF_SENTENCE, (part) => getSystemName(part));
}

// The server lists the systems of a step in the order in which somebody changed them
export function sortSystems(platforms) {
    const order = Object.keys(SYSTEMS);
    const place = (platform) => (order.includes(platform) ? order.indexOf(platform) : order.length);
    return [...platforms].sort((a, b) => place(a) - place(b) || a.localeCompare(b));
}
export function getSystemIcon(platform) {
    return SYSTEMS[platform]?.icon ?? "fas fa-cog";
}
