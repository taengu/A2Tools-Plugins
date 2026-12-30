import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const browser = process.env.PARTY_REQUEST_TEST_BROWSER;
const plugin = new URL("../plugins/party-request-manager/", import.meta.url);
const mock = `
  let update;
  let serverNow = 1798569540000;
  window.a2 = {
    on(event, fn) {
      if (event !== "partyRequests") throw new Error("unexpected SDK event");
      update = fn;
    },
    now: () => serverNow,
    ready() {
      if (location.search !== "?legacy") update([]);
    },
  };

  addEventListener("DOMContentLoaded", () => {
    const status = document.getElementById("status");
    const list = document.getElementById("requests");
    const sort = document.getElementById("sort");
    const select = (id, value) => {
      const control = document.getElementById(id);
      control.value = value;
      control.dispatchEvent(new Event("change"));
    };
    const check = (condition, message) => {
      if (!condition) throw new Error(message);
    };
    const report = async (verify) => {
      try {
        await verify();
        document.body.dataset.smoke = "passed";
      } catch (error) {
        document.body.dataset.smoke = error.message;
      }
    };

    if (location.search === "?legacy") {
      setTimeout(() => report(() => {
        check(status.textContent.includes("SDK support"), "missing compatibility message");
        check(document.getElementById("filters").hidden, "legacy filters visible");
        update([]);
        check(status.textContent === "No pending applications.", "late snapshot did not recover");
      }), 3200);
      return;
    }

    report(async () => {
      check(status.textContent === "No pending applications.", "initial snapshot missing");
      update([
        { characterId: "9007199254740993", name: null, class: "chanter", level: 45, combatPower: 220000, deadline: serverNow + 24000 },
        { characterId: "9007199254740994", name: "<img src=x>", class: "cleric", level: 45, combatPower: 310000 },
        { characterId: "9007199254740995", name: "Guard", class: "templar", level: 45 },
      ]);
      check(list.children.length === 3, "missing concurrent applicants");
      check(list.textContent.includes("Name hidden"), "masked name missing");
      const masked = list.firstElementChild;
      check(masked.textContent.includes("Chanter") && masked.textContent.includes("Lv. 45"), "missing class or level");
      check(masked.textContent.includes(new Intl.NumberFormat().format(220000) + " CP"), "missing Combat Power");
      check(masked.textContent.includes("24s left"), "countdown did not use SDK time");
      serverNow += 24000;
      await new Promise((resolve) => setTimeout(resolve, 350));
      check(masked.textContent.includes("0s left"), "countdown did not reach zero");
      check(list.children.length === 3, "countdown removed an SDK-owned row");
      check(!list.querySelector("img"), "name interpreted as markup");
      check(!list.innerHTML.includes("9007199254740993"), "applicant ID reached the DOM");
      select("sort", "desc");
      check(list.firstElementChild.textContent.includes("<img src=x>"), "CP sorting failed");
      select("role", "support");
      check(list.children.length === 2, "role filtering failed");
      select("class", "chanter");
      check(list.children.length === 1, "class filtering failed");
      update([{ name: null, class: "chanter", level: 46 }]);
      check(list.children.length === 1 && list.textContent.includes("46"), "updated snapshot missing");
      check(sort.disabled, "sorting enabled without CP");
      update([]);
      check(list.children.length === 0, "empty snapshot retained applicants");
      check(document.documentElement.scrollWidth <= innerWidth, "panel overflows horizontally");
    });
  });
`;

async function waitFor(read) {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = await read();
    if (result) return result;
    await delay(100);
  }
  throw new Error("Browser smoke check timed out");
}

async function openBrowser(profile) {
  const process = spawn(browser, [
    "--headless", "--disable-gpu", "--disable-background-networking", "--no-first-run",
    "--disable-extensions", "--window-size=360,360", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });
  const closed = once(process, "close");
  let socket;
  const close = async () => {
    socket?.close();
    process.kill();
    await closed;
  };
  try {
    const port = await Promise.race([
      waitFor(async () => {
        const endpoint = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
        return endpoint.split(/\r?\n/)[0];
      }),
      closed.then(() => { throw new Error("Browser closed before opening the test page"); }),
    ]);
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(pages.find((page) => page.type === "page").webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", reject, { once: true });
    });
    let id = 0;
    const call = (method, params) => new Promise((resolve, reject) => {
      const requestId = ++id;
      const receive = ({ data }) => {
        const response = JSON.parse(data);
        if (response.id !== requestId) return;
        socket.removeEventListener("message", receive);
        if (response.error) reject(new Error(response.error.message));
        else resolve(response.result);
      };
      socket.addEventListener("message", receive);
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
    return { call, close };
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}

test("browser renders mocked snapshots and recovers from a legacy SDK", { skip: !browser }, async () => {
  const assets = new Map([
    ["/", ["text/html", await readFile(new URL("index.html", plugin))]],
    ["/_sdk/a2.js", ["text/javascript", mock]],
    ["/logic.js", ["text/javascript", await readFile(new URL("logic.js", plugin))]],
    ["/plugin.js", ["text/javascript", await readFile(new URL("plugin.js", plugin))]],
    ["/style.css", ["text/css", await readFile(new URL("style.css", plugin))]],
  ]);
  const server = createServer((request, response) => {
    const asset = assets.get(new URL(request.url, "http://localhost").pathname);
    if (!asset) return response.writeHead(404).end();
    response.writeHead(200, {
      "Content-Type": asset[0] + "; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'",
    }).end(asset[1]);
  });
  const profile = await mkdtemp(join(tmpdir(), "party-request-browser-"));
  try {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}/`;
    const tab = await openBrowser(profile);
    try {
      for (const query of ["", "?legacy"]) {
        const url = base + query;
        await tab.call("Page.navigate", { url });
        const result = await waitFor(async () => {
          const response = await tab.call("Runtime.evaluate", {
            expression: `location.href === ${JSON.stringify(url)} && document.body?.dataset.smoke`,
            returnByValue: true,
          });
          return response.result.value;
        });
        assert.equal(result, "passed");
      }
    } finally {
      await tab.close();
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
