// Service worker för sol-appen (index.html). taggning.html påverkas inte.
//
// Allt appen består av (sidan, CSS, JS, data/app/*.json) sparas som en
// "ögonblicksbild": en egen cache som antingen skrivs komplett eller inte alls.
// En öppen sida får hela tiden filer ur samma ögonblicksbild, så kod och data
// kan aldrig komma från olika deployer. Vid varje sidladdning kontrolleras alla
// filer mot servern (ETag, oftast 304). Tar det mer än en sekund, eller saknas nät,
// visas förra bilden och den nya hämtas klart i bakgrunden.
//
// Ingen fillista att underhålla: filerna hittas genom att följa index.html,
// import-satserna och "data/app/….json"-strängarna. En vanlig deploy kräver
// därför ingen ändring här. Höj VERSION bara om en font eller ikon byts ut.

const VERSION = "v2";
const PREFIX = "uteservering-"; // cachelagret delas av hela github.io-domänen
const META = `${PREFIX}meta`;
const STATIC = `${PREFIX}static-${VERSION}`;
const SNAP = `${PREFIX}snap-`;
const TIMEOUT_MS = 1000;

const ROOT = new URL("./", self.location.href).href;
const CURRENT = `${ROOT}__sw/current`;
const clientKey = (id) => `${ROOT}__sw/client/${id}`;

const ICONS = ["favicon.svg", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
const isStatic = (path) => path.startsWith("fonts/") || ICONS.includes(path) || path === "icon-maskable-512.png";

// --- Ögonblicksbilder -------------------------------------------------------

// GitHub Pages skickar max-age=600. Följer den med kan webbläsarens minnescache
// återanvända en gammal modul utan att fråga service workern, så byt ut den.
function revalidating(res, body) {
  const headers = new Headers(res.headers);
  headers.set("cache-control", "no-cache");
  return new Response(body, { headers });
}

const tagOf = (res) => res && (res.headers.get("etag") || res.headers.get("last-modified"));

async function currentName() {
  const res = await (await caches.open(META)).match(CURRENT);
  const name = res && (await res.text());
  return name && (await caches.has(name)) ? name : null;
}

async function download(url) {
  const res = await fetch(url, { cache: "no-cache", signal: AbortSignal.timeout(60000) });
  if (res.status === 404) return null; // t.ex. en sökväg i en kommentar, eller en borttagen fil
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  // Läs hela kroppen nu, så att ett avbrott fäller hela bilden.
  return revalidating(res, await res.blob());
}

function references(url, text) {
  const found = [];
  const add = (pattern, base) => {
    for (const match of text.matchAll(pattern)) found.push(new URL(match[1], base).href);
  };
  if (url === ROOT) {
    add(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/g, ROOT);
  } else if (url.endsWith(".js")) {
    add(/(?:\bfrom\s*|\bimport\s*\(?\s*|\bnew URL\(\s*)["'](\.{1,2}\/[^"']+)["']/g, url);
    add(/\bnew Worker\(\s*["']([^"']+)["']/g, ROOT);
    add(/["'`](?:\.\/)?(data\/app\/[\w.-]+\.json)["'`]/g, ROOT);
  } else if (url.endsWith(".css")) {
    add(/@import\s+(?:url\()?["']([^"']+)["']/g, url);
  }
  return found.filter((u) => u.startsWith(ROOT) && u !== self.location.href && /\.(js|css|json)$/.test(u));
}

async function collect(known) {
  const downloads = new Map();
  const get = (url) => {
    if (!downloads.has(url)) downloads.set(url, download(url));
    return downloads.get(url);
  };
  // Starta allt vi redan känner till parallellt, i stället för nivå för nivå.
  for (const url of [ROOT, ...known]) get(url).catch(() => {});

  const files = new Map();
  const seen = new Set();
  async function visit(url) {
    if (seen.has(url)) return;
    seen.add(url);
    const res = await get(url);
    if (!res) return;
    files.set(url, res);
    if (url === ROOT || /\.(js|css)$/.test(url)) {
      await Promise.all(references(url, await res.clone().text()).map(visit));
    }
  }
  await Promise.all([ROOT, ...known].map(visit));
  if (!files.has(ROOT)) throw new Error("index.html saknas");
  return files;
}

async function build() {
  const prevName = await currentName();
  const prev = prevName && (await caches.open(prevName));
  const known = prev ? (await prev.keys()).map((r) => r.url) : [];

  let files = await collect(known);
  // GitHub Pages ger alla filer i en deploy samma Last-Modified. Skiljer de
  // sig kan en deploy ha skett mitt i hämtningen: hämta om en gång.
  const stamps = new Set([...files.values()].map((r) => r.headers.get("last-modified")));
  if (stamps.size > 1) files = await collect(known);

  if (prev && files.size === known.length) {
    const same = await Promise.all(
      [...files].map(async ([url, res]) => {
        const tag = tagOf(res);
        return tag !== null && tag === tagOf(await prev.match(url, { ignoreVary: true }));
      })
    );
    if (same.every(Boolean)) return prevName;
  }

  const name = `${SNAP}${Date.now()}`;
  const cache = await caches.open(name);
  try {
    await Promise.all([...files].map(([url, res]) => cache.put(url, res)));
  } catch (err) {
    await caches.delete(name); // t.ex. fullt lagringsutrymme
    throw err;
  }
  await (await caches.open(META)).put(CURRENT, new Response(name));
  await cleanup(name);
  return name;
}

let building = null;
function refresh() {
  building ??= build().finally(() => (building = null));
  return building;
}

/** Tar bort gamla bilder som ingen öppen flik längre använder. */
async function cleanup(current) {
  const meta = await caches.open(META);
  const live = new Set((await self.clients.matchAll({ type: "all" })).map((c) => clientKey(c.id)));
  const used = new Set([current]);
  for (const request of await meta.keys()) {
    if (request.url === CURRENT) continue;
    const { snap, at } = await (await meta.match(request)).json();
    // En sida som just laddas syns inte alltid i matchAll() ännu.
    if (live.has(request.url) || Date.now() - at < 60000) used.add(snap);
    else await meta.delete(request);
  }
  for (const name of await caches.keys()) {
    if (name.startsWith(SNAP) && !used.has(name) && name < current) await caches.delete(name);
  }
}

async function remember(clientId, snap) {
  if (!clientId) return;
  const meta = await caches.open(META);
  await meta.put(clientKey(clientId), new Response(JSON.stringify({ snap, at: Date.now() })));
}

async function snapshotOf(clientId) {
  const res = clientId && (await (await caches.open(META)).match(clientKey(clientId)));
  return res ? (await res.json()).snap : null;
}

// --- Händelser --------------------------------------------------------------

async function precacheStatic() {
  const css = await (await fetch(`${ROOT}fonts.css`, { cache: "no-cache" })).text();
  // latin-ext hämtas först när någon sida faktiskt behöver den.
  const fonts = [...css.matchAll(/url\("(fonts\/[^"]+)"\)/g)].map((m) => m[1]).filter((f) => !f.includes("latin-ext"));
  const cache = await caches.open(STATIC);
  await cache.addAll([...fonts, ...ICONS].map((path) => new Request(ROOT + path, { cache: "no-cache" })));
}

self.addEventListener("install", (event) => {
  // Ingen skipWaiting(): en ny service worker tar över först när flikarna stängts.
  event.waitUntil(Promise.all([refresh(), precacheStatic()]));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names.filter((n) => n.startsWith(`${PREFIX}static-`) && n !== STATIC).map((n) => caches.delete(n))
      )
    )
  );
});

async function openApp(event) {
  const job = refresh();
  event.waitUntil(job.catch(() => {}));
  const fresh = job.catch(() => null);
  const prevName = await currentName();
  const timeout = new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS, null));
  const name = prevName ? (await Promise.race([fresh, timeout])) || prevName : await fresh;
  if (name) {
    const page = await (await caches.open(name)).match(ROOT, { ignoreVary: true });
    if (page) {
      await remember(event.resultingClientId, name);
      return page;
    }
  }
  return fetch(event.request);
}

async function fromSnapshot(event) {
  const { request } = event;
  const snap = await snapshotOf(event.clientId);
  if (!snap) return fetch(request); // t.ex. taggning.html
  if (request.destination === "worker") await remember(event.resultingClientId, snap);
  const cache = await caches.open(snap);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  let res = await fetch(request, { cache: "no-cache" });
  if (res.status !== 200) return res;
  res = revalidating(res, res.body);
  event.waitUntil(cache.put(request, res.clone()));
  return res;
}

async function cacheFirst(event) {
  const cache = await caches.open(STATIC);
  const hit = await cache.match(event.request, { ignoreVary: true, ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.status === 200) event.waitUntil(cache.put(event.request, res.clone()));
  return res;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  // Bara egna GET-anrop under appens mapp. SMHI, Firebase m.fl. rörs aldrig.
  if (request.method !== "GET" || !request.url.startsWith(ROOT)) return;
  const path = request.url.slice(ROOT.length).split(/[?#]/)[0];

  if (request.mode === "navigate") {
    if (path === "" || path === "index.html") event.respondWith(openApp(event));
    return;
  }
  event.respondWith(isStatic(path) ? cacheFirst(event) : fromSnapshot(event));
});
