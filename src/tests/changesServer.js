import objects from "./fixtures/serverObjects.json";
import stepsAnswer from "./fixtures/stepsAnswer.json";

// For tests of pages that keep up with the server: a server with operations and agents, whose /api/v2/changes tells what has
// changed as changes_api_manager.py of core does. The tests of core have the same page in Python: tests/api/v2/changes_page.py.
// It needs vi.useFakeTimers(), because every answer takes time.

// What a page asks to hear of changes
export const CHANGES = "/api/v2/changes";
// All in ms
const WAY = 10; // from the page to the server, and back
const LOOK = 500;
export const WAIT = 20000; // unless `wait` of the server says something else
const PAUSE = 5000;
const MOST = 100; // changes in one answer
const LINK_ID = /\/links\/([^/]+)/;
// What an answer about changes has apart, only for the open operation, and the field with its id: as in changes_schemas.py
const PARTS = { adversary: ["adversaries", "adversary_id"], source: ["sources", "id"] };
export function takeApart(operation) {
  const parts = Object.entries(PARTS).filter(([part]) => operation?.[part]);
  return {
    brief: { ...operation, ...Object.fromEntries(parts.map(([part, [, key]]) => [part, { [key]: operation[part][key], name: operation[part].name }])) },
    apart: Object.fromEntries(Object.entries(PARTS).map(([part, [list]]) => [list, operation?.[part] ? [operation[part]] : []])),
  };
}

// An answer with everything that there is. The page gets the steps of the operation that it has open.
export function tellEverything({ operations, agents }, opened) {
  const operation = operations.find(({ id }) => id === opened);
  const { chain = [], host_group = [] } = operation ?? {};
  return {
    cursor: "next", reset: false, more: false, pause: 0, agents, links: chain, host_group, ...takeApart(operation).apart,
    operations: operations.map((operation) => {
      const { chain, host_group, ...brief } = takeApart(operation).brief;
      return { ...brief, links_total: chain?.length ?? 0 };
    }),
    ids: { operations: operations.map(({ id }) => id), agents: agents.map(({ paw }) => paw), host_group: host_group.map(({ paw }) => paw) },
  };
}

const wait = (time) => new Promise((resolve) => { setTimeout(resolve, time); });
export const makeError = (status, error = `Error ${status}`) => Object.assign(new Error(error), { response: { status, data: { error } } });
const noAnswer = () => Object.assign(new Error("Network Error"), { request: {} });

// serverObjects.json has each kind of object once, with every field
const { ability, adversary, agent, link, objective, operation, planner, source } = objects;
export const makeAgent = (paw) => ({ ...structuredClone(agent), paw, host: `host-${paw}` });
export const makeLink = (id, paw) => ({ ...structuredClone({ ...link, ability, executor: ability.executors[0] }), id, unique: id, paw, host: `host-${paw}` });
// The agents are the same objects as in the list of the server
export const makeOperation = (id, agents, links, name = `Name of ${id}`) => ({
  ...structuredClone({ ...operation, adversary, planner, source, objective }), id, name, host_group: agents,
  chain: Array.from({ length: links }, (_, index) => makeLink(`${id}-${index}`, agents[index % agents.length].paw)),
});

export function makeServer() {
  const agents = ["a1", "a2", "a3"].map(makeAgent);
  const server = {
    agents,
    operations: [makeOperation("op-1", agents.slice(0, 2), 4), makeOperation("op-2", agents.slice(1), 2)],
    // Everything that was asked for: { method, url, at, size }, and `end` when the answer was there
    requests: [],
    isDown: false,
    isLoggedIn: true,
    access: ["RED", "APP"],
    hasPlace: true,
    // Why a step has no command, by the id of the operation. Only the report shows it.
    reasons: {},
    wait: WAIT,
    // Can throw an error, or return the ms that the question and the answer need: [10, 3000]
    onRequest: () => undefined,
  };
  let start = 1;
  let moment = 0;
  let changes = new Map();
  const connections = new Set();

  const find = (kind, id) => server[kind].find((item) => (item.id ?? item.paw) === id);
  const note = (item, isNew) => {
    moment += 1;
    changes.set(item, { moment, chained: isNew ? moment : changes.get(item)?.chained });
  };

  // An operation changes with its profile, its fact source and its objective
  const getMoment = (item) => Math.max(...[item, item.objective, ...Object.keys(PARTS).map((part) => item[part])].map((one) => changes.get(one)?.moment ?? 0));

  Object.assign(server, {
    find,
    change(item, fields) {
      Object.assign(item, fields);
      Object.keys(PARTS).filter((part) => fields[part]).forEach((part) => note(fields[part]));
      // The progress has the facts that meet the goals of the objective
      if (fields.progress || fields.objective) note(item.objective);
      note(item);
    },
    giveReason(operation, text) {
      server.reasons[operation.id] = text;
      note(operation);
    },
    add(kind, item) {
      server[kind].push(item);
      note(item);
    },
    remove(kind, id) {
      server[kind] = server[kind].filter((item) => (item.id ?? item.paw) !== id);
    },
    addLink(operation, link) {
      operation.chain.push(link);
      note(link, true);
      note(operation);
    },
    setGroup(operation, group) {
      group.filter((agent) => !operation.host_group.includes(agent)).forEach((agent) => note(agent));
      operation.host_group = group;
      note(operation);
    },
    // A proxy, or a network that is away for a moment
    breakConnections: () => [...connections].forEach((end) => end(noAnswer())),
    restart() {
      start += 1;
      changes = new Map();
      server.breakConnections();
    },
  });

  function look({ since, kinds, operation }) {
    const [startOf, at, tie, known] = JSON.parse(since ?? "[]");
    const opened = operation && find("operations", operation);
    const found = { ...Object.fromEntries(kinds.map((kind) => [kind, server[kind]])), ...(opened && { host_group: opened.host_group }) };
    const ids = Object.fromEntries(Object.entries(found).map(([kind, items]) => [kind, items.map((item) => item.id ?? item.paw)]));
    const now = JSON.stringify(ids);
    // Without the ids, so that the next answer has them
    if (startOf !== start) return { cursor: JSON.stringify([start, moment, "", ""]), reset: true, more: false, changed: {}, hasNews: true };
    if (opened) Object.assign(found, { links: opened.chain, objectives: [opened.objective] }, takeApart(opened).apart);
    const isAfter = (one, name) => one > at || (one === at && tie !== "" && name > tie);
    const all = Object.entries(found).flatMap(([kind, items]) => items.flatMap((item) => {
      const chained = changes.get(item)?.chained;
      const last = getMoment(item);
      const name = `${kind}.${item.id ?? item.paw}`;
      return last && isAfter(last, name) ? [{ kind, item, name, moment: chained > at ? chained : last }] : [];
    })).sort((one, other) => one.moment - other.moment || (one.name < other.name ? -1 : 1));
    const more = all.length > MOST;
    const last = all[MOST - 1];
    const changed = Object.fromEntries(Object.entries(found).map(([kind, items]) => {
      const sent = new Set(all.slice(0, MOST).filter((change) => change.kind === kind).map(({ item }) => item));
      return [kind, items.filter((item) => sent.has(item))];
    }));
    return {
      cursor: JSON.stringify([start, more ? last.moment : moment, more ? last.name : "", now]), reset: false, more, changed, opened,
      hasNews: all.length > 0 || now !== known, ids: now !== known || (operation && !opened) ? ids : undefined,
    };
  }
  function describe({ cursor, reset, more, changed, opened, ids }, hasPlace) {
    const operations = [...new Set([...(changed.operations ?? []), ...(opened ? [opened] : [])])];
    const withoutLinks = (list = []) => list.map(({ links, ...agent }) => agent);
    return {
      cursor, reset, more, pause: hasPlace || more || reset ? 0 : PAUSE / 1000, access: server.access,
      operations: operations.map((operation) => {
        const { chain, host_group, progress: { goals, ...progress }, ...brief } = takeApart(operation).brief;
        if (operation === opened && changed.objectives?.length) progress.goals = goals;
        return { ...brief, progress, links_total: chain.length, changed_at: getMoment(operation) };
      }),
      adversaries: changed.adversaries ?? [], sources: changed.sources ?? [], links: changed.links ?? [], host_group: withoutLinks(changed.host_group), agents: withoutLinks(changed.agents), ...(ids && { ids }),
    };
  }
  async function answerChanges(question, isGone) {
    const { hasPlace } = server;
    const end = Date.now() + server.wait;
    let found = look(question);
    while (hasPlace && !found.hasNews && Date.now() < end && !isGone()) {
      await wait(LOOK);
      if (!server.isLoggedIn) throw makeError(401);
      found = look(question);
    }
    return describe(found, hasPlace);
  }

  function getHosts({ host_group, chain }) {
    const hosts = Object.fromEntries(host_group.map(({ host, platform, host_ip_addrs }) => [host, { host, platform, host_ip_addrs, reachable_hosts: [] }]));
    // Each fact once, however many steps have found it
    Object.values(hosts).forEach((one) => { one.reachable_hosts = [...new Set(chain.filter(({ host }) => host === one.host).flatMap(({ facts }) => facts.map(({ value }) => value)))]; });
    return { hosts, agents: Object.fromEntries(host_group.map(({ links, ...agent }) => [agent.paw, agent])) };
  }
  function answerQuestion(path) {
    const [kind, id, part] = path.split("/");
    if (kind === "health") return { access: "RED", version: "1", plugins: [] };
    if (!server[kind]) return kind === "config" ? { plugins: [], reports_dir: "/tmp" } : [];
    if (!id) return server[kind];
    const item = find(kind, decodeURIComponent(id));
    if (!item) throw makeError(404);
    if (part === "hosts") return getHosts(item);
    if (part === "steps") {
      // Worked out from everything that the operation has
      const text = [server.reasons[id] ?? "No reason", item.state, ...item.chain.map(({ status }) => status)].join(" ");
      const [first, ...others] = stepsAnswer.steps;
      return { ...stepsAnswer, operation: { ...stepsAnswer.operation, id }, steps: [{ ...first, not_run: [{ paw: "a1", host: "host-a1", code: "value_missing", text }] }, ...others] };
    }
    if (part === "links") {
      const link = item.chain.find((link) => link.id === path.match(LINK_ID)[1]);
      return path.endsWith("/result") ? { link, result: btoa(JSON.stringify({ stdout: `Output of ${link.id}`, stderr: "" })) } : link;
    }
    return item;
  }
  function makeChange(method, path, body) {
    const [kind, id, part] = path.split("/");
    if (method === "POST" && path === "operations") {
      const operation = makeOperation(`op-${server.operations.length + 1}-new`, agents, 0, body.name);
      server.add("operations", operation);
      return operation;
    }
    const item = find(kind, id === "kill" ? part : id);
    if (!item) throw makeError(404);
    if (id === "kill") return server.change(item, { status: "pending kill" });
    if (method === "DELETE") return server.remove(kind, id);
    if (part === "potential-links") {
      const link = makeLink(`${id}-${item.chain.length}`, body.paw);
      server.addLink(item, link);
      return link;
    }
    const target = part === "links" ? item.chain.find((link) => link.id === path.match(LINK_ID)[1]) : item;
    server.change(target, body);
    return target;
  }

  function ask(method, url, body, { signal, timeout } = {}) {
    const request = { method, url, body, at: Date.now(), size: 0 };
    server.requests.push(request);
    let finish;
    async function answer() {
      const [question = WAY, back = WAY] = (await server.onRequest(method, url)) ?? [];
      await wait(question);
      if (server.isDown) throw noAnswer();
      if (!server.isLoggedIn) throw makeError(401);
      const path = url.replace(/^\/(api\/v2\/)?/, "");
      const data = JSON.stringify((path === "changes" ? await answerChanges(body, () => request.end) : method === "GET" ? answerQuestion(path) : makeChange(method, path, body)) ?? null);
      await wait(back);
      request.size = data.length;
      return { status: 200, data: JSON.parse(data) };
    }
    return new Promise((resolve, reject) => {
      const end = (error) => { finish(); reject(error); };
      const timer = timeout && setTimeout(() => end(Object.assign(new Error("timeout"), { code: "ECONNABORTED", request: {} })), timeout);
      finish = () => {
        clearTimeout(timer);
        connections.delete(end);
        request.end ??= Date.now();
      };
      connections.add(end);
      signal?.addEventListener("abort", () => end(new Error("canceled")));
      if (signal?.aborted) end(new Error("canceled"));
      answer().then((data) => { finish(); resolve(data); }, end);
    });
  }
  server.$api = {
    get: (url, options) => ask("GET", url, undefined, options),
    delete: (url, options) => ask("DELETE", url, undefined, options),
    ...Object.fromEntries(["post", "put", "patch"].map((name) => [name, (url, body, options) => ask(name.toUpperCase(), url, body, options)])),
  };
  return server;
}

// `$api` of a test, with a page that keeps up with the server: `changes` answers its question for changes, which is no change by a
// person. Without `changes` it is a server that does not know the question.
export const addChanges = ($api, changes) => ({
  ...$api,
  post: (url, ...given) => (url !== CHANGES ? $api.post(url, ...given) : changes ? changes.answer(...given) : Promise.reject(makeError(404))),
});

// For a test with an $api of its own. `answer` answers the question for changes: at first the page loads everything, and then it
// hears of what `tell` is called with, an operation as the lists hold it and its new steps, or `tellAll` with all operations and agents.
export function makeChanges() {
  let resolve = () => {};
  let opened;
  return {
    answer: ({ since, operation }, { signal }) => (since ? new Promise((accept, reject) => {
      resolve = accept;
      opened = operation;
      signal.addEventListener("abort", () => reject(new Error("canceled")));
    }) : Promise.resolve({ data: { cursor: "first", reset: true } })),
    tell(operation, links = []) {
      const { brief: { chain, host_group, ...changed }, apart } = takeApart(operation);
      const operations = [{ ...changed, links_total: chain.length + links.length }];
      resolve({ data: { cursor: "next", more: false, pause: 0, operations, links, host_group: [], agents: [], ...apart } });
    },
    tellAll: (lists) => resolve({ data: tellEverything(structuredClone(lists), opened) }),
  };
}
