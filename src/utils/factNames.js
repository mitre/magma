// Everyday names for the facts that Caldera's abilities use most. Every name can take a plural.
const NAMES = {
  "directory.sensitive.path": "sensitive folder",
  "domain.ad.name": "Active Directory domain",
  "domain.smb.share": "shared folder in the domain",
  "domain.user.name": "domain user name",
  "domain.user.password": "domain user password",
  "file.sensitive.extension": "sensitive file type",
  "file.sensitive.path": "sensitive file",
  "host.current.time": "computer time",
  "host.dir.compress": "compressed folder",
  "host.dir.staged": "folder with collected files",
  "host.file.path": "file",
  "host.firewall.profile": "firewall profile",
  "host.installed.av": "antivirus program",
  "host.print.file": "printed file",
  "host.print.size": "size of a printed file",
  "host.process.guid": "process id (GUID)",
  "host.process.id": "process number",
  "host.system.path": "file path",
  "host.user.name": "user name",
  "host.user.password": "user password",
  "hypervisor.vm.name": "virtual machine",
  "local.host.fqdn": "full name of this computer",
  "network.domain.name": "network domain",
  "remote.host.fqdn": "remote computer name",
  "remote.host.ip": "remote computer address",
  "remote.host.share": "shared folder on a remote computer",
  "server.malicious.url": "test server address",
  "wifi.network.ssid": "Wi-Fi network",
};

// A fact without an everyday name is read as words: "lab.door.code" becomes "lab door code"
export function factName(trait) {
  return NAMES[trait] ?? (String(trait ?? "").split(/[._]/).filter(Boolean).join(" ") || "fact with no name");
}

export function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "1 user name", "3 user names", "2 sizes of a printed file"
export function countFacts(count, trait) {
  const name = factName(trait);
  if (count === 1) return `1 ${name}`;
  const end = name.search(/ (?:of|on|in|with) | \(/);
  const [noun, rest] = end < 0 ? [name, ""] : [name.slice(0, end), name.slice(end)];
  const plural = /[^aeiou]y$/.test(noun) ? `${noun.slice(0, -1)}ies` : `${noun}${/(s|x|ch|sh)$/.test(noun) ? "es" : "s"}`;
  return `${count} ${plural}${rest}`;
}

/*
 * The facts to choose from: those that the output of an ability can give, with the names of these abilities,
 * and those of the fact sources. Facts that nothing can find come last.
 */
export function listFacts(abilities, sources) {
  const foundBy = new Map();
  for (const { name, executors } of abilities) {
    for (const { source, target } of (executors ?? []).flatMap(({ parsers }) => parsers ?? []).flatMap((parser) => parser.parserconfigs ?? [])) {
      for (const trait of [source, target].filter(Boolean)) foundBy.set(trait, (foundBy.get(trait) ?? new Set()).add(name));
    }
  }
  for (const { trait } of sources.flatMap(({ facts }) => facts ?? [])) {
    if (trait && !foundBy.has(trait)) foundBy.set(trait, new Set());
  }
  return [...foundBy]
    .map(([trait, names]) => ({ trait, name: capitalize(factName(trait)), foundBy: [...names].sort() }))
    .sort((a, b) => !a.foundBy.length - !b.foundBy.length || a.name.localeCompare(b.name));
}
