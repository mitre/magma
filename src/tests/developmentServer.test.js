import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, request } from "node:http";
import { vi } from "vitest";

import readme from "../../README.md?raw";
import { scripts } from "../../package.json";
import router from "@/router.js";

// The pages of the development server ask their own address for everything. What is no page and no file of the pages has to
// come from Caldera, as it was asked for. The test runs the command that Caldera starts, on a free port, and a server that
// stands in for Caldera. It finds the pages in the router, the files by following the pages, and the other addresses in the sources.

let caldera;
let developmentServer;
let host;

// The first answers take longest: the development server prepares the packages for them
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });

// `asked` is what Caldera was asked for, if it has answered
const ask = (url, { method = "GET", headers = {}, body } = {}) => new Promise((resolve, reject) => {
  request(`http://${host}${url}`, { method, headers }, async (answer) => {
    const text = Buffer.concat(await answer.toArray()).toString();
    resolve({ url, status: answer.statusCode, type: answer.headers["content-type"], text, asked: answer.headers["x-caldera"] && JSON.parse(text) });
  }).on("error", reject).end(body);
});

beforeAll(async () => {
  caldera = createServer(async (question, answer) => {
    const { method, url, headers } = question;
    const body = Buffer.concat(await question.toArray()).toString();
    answer.setHeader("x-caldera", "yes").end(JSON.stringify({ method, url, host: headers.host, body }));
  }).listen(0, "127.0.0.1");
  await once(caldera, "listening");

  const [program, ...options] = scripts.dev.split(" ");
  const env = { ...process.env, NO_COLOR: "1", NODE_ENV: "development", CALDERA_URL: `http://127.0.0.1:${caldera.address().port}` };
  developmentServer = spawn(`node_modules/.bin/${program}`, [...options, "--port", "0"], { env });
  let output = "";
  for (const stream of [developmentServer.stdout, developmentServer.stderr]) stream.on("data", (text) => { output += text; });
  await vi.waitUntil(() => {
    if (developmentServer.exitCode !== null) throw new Error(output);
    return output.includes("Local:");
  }, 50000);
  host = output.match(/http:\/\/([\d.]+:\d+)/)[1];
});
afterAll(() => {
  developmentServer?.kill();
  caldera?.close();
});

// The last route shows a page for every other address, so it says nothing about one
const isShown = ({ components, path }) => components && !path.includes("*");
const pages = router.getRoutes().filter(isShown).map(({ path }) => path.replace(/:\w+/g, "word"));

test("every page comes from the development server", async () => {
  // As many as today. Lower it only with a reason.
  expect(pages.length).toBeGreaterThanOrEqual(16);
  const urls = pages.flatMap((page) => [page, `${page}?a=/b`, page.replace(/\/?$/, "/"), page.toUpperCase()]);
  const answers = await Promise.all(urls.map((url) => ask(url)));
  expect(answers.filter(({ asked, text }) => asked || !text.includes("/@vite/client")).map(({ url }) => url)).toEqual([]);
});

test("every file that the pages load comes from the development server", async () => {
  const found = new Set(["/"]);
  // A set also visits what is added on the way
  for (const url of found) {
    const { status, type, text, asked } = await ask(url);
    expect({ url, status, asked, isPage: /html/.test(type) }).toEqual({ url, status: 200, asked: undefined, isPage: url === "/" });
    if (/^\/(node_modules|@vite)\//.test(url)) continue;
    for (const [, file] of text.matchAll(/(?:\b(?:from|import|src=|href=)|import\()\s*"(\/[^"]+)"/g)) found.add(file);
  }
  // As many as today without other plugins, also below
  expect(found.size).toBeGreaterThanOrEqual(275);
});

const sources = import.meta.glob(["../**/*.{vue,js}", "!./**", "!../plugins/**", "../../../*/gui/**/*.{vue,js}"], { query: "?raw", import: "default", eager: true });
const written = Object.values(sources).flatMap((source) => [...source.matchAll(/(["'`])(\/(?:\$\{[^}]*\}|[\w./?=&:-])+)\1/g)].map(([, , url]) => url.replace(/\$\{[^}]*\}/g, "word")));
const isOwn = (url) => router.resolve(url).matched.some(isShown) || existsSync(`.${url}`);

test("everything else comes from Caldera, which can compare its address with that of the page", async () => {
  const urls = [...new Set(written)].filter((url) => !isOwn(url));
  expect(urls.length).toBeGreaterThanOrEqual(59);
  const answers = await Promise.all(urls.map((url) => ask(url)));
  expect(answers.map(({ asked }) => asked)).toEqual(urls.map((url) => ({ method: "GET", url, host, body: "" })));
});

test.each(["POST", "PUT", "PATCH", "DELETE"])("%s reaches Caldera with its body", async (method) => {
  const [url, body] = ["/api/v2/plugins/word", '{"enabled": true}'];
  const { asked } = await ask(url, { method, body, headers: { "content-type": "application/json", "content-length": body.length, origin: `http://${host}` } });
  expect(asked).toEqual({ method, url, host, body });
});

test("the README names the address of the development server", () => {
  const [, port] = scripts.dev.match(/--port (\d+) --strictPort$/);
  const named = [...readme.matchAll(/http:\/\/localhost:(\d+)/g)].map(([, number]) => number);
  expect(named.length).toBeGreaterThanOrEqual(1);
  expect(new Set(named)).toEqual(new Set([port]));
});
