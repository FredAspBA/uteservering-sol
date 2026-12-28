// Kartan: Malmö rakt uppifrån, med riktiga skuggor som följer tidsreglaget.
//
// Underlaget målas i tre lager, lite större än skärmen: marken, skuggorna och
// husen. När man panorerar flyttas bara de färdiga bilderna. När man drar i
// tiden räknas skuggorna om direkt för det som syns, och först när reglaget
// vilar målas skugglagret om, så att nästa panorering åter är gratis.
//
// Panelen och tidsdockan ligger ovanpå kartan. setInsets() talar om hur mycket
// de täcker, och allt som ska "mitt på kartan" hamnar mitt i det som syns.

import { buildGrid } from "./geo.js";
import { createSurface, prefersReducedMotion, readTheme, shadowOffset, shadowSlope, solidRings, traceRings, traceShadow } from "./shadowShapes.js";

const START = { x: 1420, y: 1000, radius: 1000 }; // Gamla staden–Möllevången
const MIN_RADIUS_M = 25; // ett kvarter, så att prickar bredvid varandra går att skilja åt
const MAX_RADIUS_M = 6000;

// Vid den här skalan (bildpunkter per meter) börjar skuggorna synas.
const SHADOW_FROM = 0.1;
const SHADOW_FULL = 0.14;
const NAMES_FROM = 0.42;
// Under den här skalan syns det att underlaget tar slut utanför stan.
const OVERVIEW = 0.12;

const LAYER_MARGIN = 1.4; // lagrens storlek mot skärmens
const PAINT_BUDGET_MS = 4; // så länge får underlaget målas per bildruta
const FIRST_PAINT_BUDGET_MS = 100; // innan det finns något underlag att visa
const SUN_REST_MS = 160;
const MOVE_MS = 380;
const DOUBLE_TAP_MS = 280;
const TAP_SLOP_PX = 8;
const SETTLED_MS = 120;
const AIM_MS = 1200;
const PIN_R = 16;

const TALL_M = 25;
const LOW_REACH_M = 500;
const SHADOW_ALPHA = 0.9;

// Så många hus per fyllning. En enda jättelik form för hela stan tar tio
// gånger så lång tid att rita som samma hus i små omgångar.
const PATH_BATCH = 12;
const BATCHES_PER_STEP = 8;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   onSelect?: (id: string | null) => void,
 *   onZoom?: (limits: { canZoomIn: boolean, canZoomOut: boolean }) => void,
 *   onMove?: (byUser: boolean) => void,
 * }} callbacks onMove kommer när kartan har stannat på ett nytt ställe
 */
export function createMapView(canvas, { onSelect = () => {}, onZoom = () => {}, onMove = () => {} } = {}) {
  const theme = readTheme();
  const surface = createSurface(canvas, draw);
  let hidden = false; // panelen täcker hela kartan
  const requestRender = () => hidden || surface.request();

  let city = null;
  let venues = [];
  let sun = null;
  let focusId = null;
  let sides = []; // {x, y, status} för varje sida av huset där serveringen kan ligga
  let blocker = null; // {from, x, y}: från sidan i skugga till huset som skymmer
  let pins = []; // id på dem som har nummer, etta först
  let user = null;

  // Kartans läge: mittpunkt i meter och skala i bildpunkter per meter.
  const view = { x: START.x, y: START.y, s: 0 };
  let motion = null; // pågående mjuk förflyttning
  let glide = null; // efterrullning när man släpper ett svep
  let whenSized = null; // flytt som begärdes innan kartan hade en storlek
  let insets = { top: 0, right: 0, bottom: 0, left: 0 }; // det som täcks, i px
  let covered = 0; // så mycket nerifrån syns inte alls, i px
  // Vart kartan är på väg, som funktion: panelen växer ofta klart strax efter att
  // kartan har börjat röra sig, och då räknas målet om. null när någon tar i kartan.
  let aim = { target: startView, until: Infinity };

  // ---------- Läge ----------

  /** Mitten av det som syns, räknat från mitten av hela kartan. */
  const offset = () => [(insets.left - insets.right) / 2, (insets.top - insets.bottom) / 2];

  /** Kartans mittpunkt när `p` ska ligga mitt i det som syns. */
  function centred(p, s) {
    const [ox, oy] = offset();
    return { x: p.x - ox / s, y: p.y + oy / s };
  }

  const scaleFor = (radius) => Math.min(surface.w, surface.h) / 2 / radius;

  function setView(x, y, s) {
    const b = city?.bounds;
    const [min, max] = [scaleFor(MAX_RADIUS_M), scaleFor(MIN_RADIUS_M)];
    view.s = clamp(s, min, max);
    onZoom({ canZoomIn: view.s < max * 0.999, canZoomOut: view.s > min * 1.001 });
    view.x = b ? clamp(x, b[0], b[2]) : x;
    view.y = b ? clamp(y, b[1], b[3]) : y;
    requestRender();
  }

  /** Zooma kring en punkt på skärmen: det som ligger under fingret stannar där. */
  function zoomAt(px, py, factor) {
    const dx = px - surface.w / 2;
    const dy = py - surface.h / 2;
    const s = clamp(view.s * factor, scaleFor(MAX_RADIUS_M), scaleFor(MIN_RADIUS_M));
    setView(view.x + dx / view.s - dx / s, view.y - dy / view.s + dy / s, s);
  }

  function moveTo(x, y, s) {
    glide = null;
    if (prefersReducedMotion()) {
      motion = null;
      setView(x, y, s);
      return;
    }
    motion = { from: { ...view }, to: { x, y, s }, start: 0 };
    requestRender();
  }

  function startView() {
    const s = scaleFor(START.radius);
    return { ...centred(START, s), s };
  }

  /** Kör nu, eller så fort kartan syns och har en storlek. */
  function sized(fn) {
    if (view.s && surface.w) fn();
    else whenSized = fn;
  }

  /** @param {() => {x: number, y: number, s: number}} target */
  function aimAt(target) {
    aim = { target, until: performance.now() + AIM_MS };
    const { x, y, s } = target();
    moveTo(x, y, s);
  }

  /** Syns punkten, med så här många px till godo mot kanterna? */
  function isVisible(p, { side = 0, top = 0, bottom = 0 } = {}) {
    const x = screenX(p.x);
    const y = screenY(p.y);
    return x >= insets.left + side && x <= surface.w - insets.right - side && y >= insets.top + top && y <= surface.h - insets.bottom - bottom;
  }

  /** Flyttar bara mittpunkten, och bara om det behövs. Zoomen är den som användaren har valt. */
  const showPoint = (p) =>
    sized(() => {
      const s = motion?.to.s ?? view.s;
      if (motion || !isVisible(p, { side: 40, top: 40, bottom: 64 })) aimAt(() => ({ ...centred(p, s), s }));
    });

  function stopMotion() {
    aim = null;
    motion = null;
    glide = null;
  }

  function stepMotion(now) {
    if (motion) {
      motion.start ||= now;
      const t = Math.min(1, (now - motion.start) / MOVE_MS);
      const e = 1 - (1 - t) ** 3;
      const { from, to } = motion;
      const s = from.s * (to.s / from.s) ** e;
      // Följer skalan, annars tycks målet fara i väg när man zoomar in.
      const k = Math.abs(to.s / from.s - 1) < 1e-3 ? e : (1 / from.s - 1 / s) / (1 / from.s - 1 / to.s);
      if (t >= 1) motion = null;
      setView(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k, s);
    } else if (glide) {
      const dt = glide.last ? Math.min(50, now - glide.last) : 16;
      glide.last = now;
      setView(view.x - (glide.vx * dt) / view.s, view.y + (glide.vy * dt) / view.s, view.s);
      const keep = Math.exp(-dt / 180);
      glide.vx *= keep;
      glide.vy *= keep;
      if (Math.hypot(glide.vx, glide.vy) < 0.02) glide = null;
    }
  }

  // ---------- Underlaget ----------

  let layer = null; // det som visas
  let spare = null; // förra lagret, vars canvasar återanvänds
  let job = null; // { sun, steps, fresh } det som målas just nu; fresh = helt nytt lager
  let sunMovedAt = -Infinity;
  let restTimer = 0;

  /**
   * Bara det som sticker upp ovanför panelen behöver målas. Höjden rundas uppåt,
   * så att en panel som växer en rad inte kostar ett nytt underlag.
   */
  function frame() {
    const h = Math.min(surface.h, Math.ceil((surface.h - covered) / 64) * 64);
    return { x: view.x, y: view.y + (surface.h - h) / 2 / view.s, s: view.s, w: surface.w, h };
  }

  function layerFits(l) {
    if (!l || Math.abs(l.s / view.s - 1) > 1e-6) return false;
    // Nytt lager börjar målas innan kanten av det gamla kommer in i bild.
    const usable = 0.6 / 2 / l.s;
    const f = frame();
    return Math.abs(f.x - l.x) <= (l.w - f.w) * usable && Math.abs(f.y - l.y) <= (l.h - f.h) * usable;
  }

  function newLayer(dpr) {
    const f = frame();
    const w = Math.round(f.w * LAYER_MARGIN);
    const h = Math.round(f.h * LAYER_MARGIN);
    const old = job?.fresh ?? spare;
    spare = null;
    const make = () => newCanvas(w * dpr, h * dpr);
    const canvases = old?.w === w && old.h === h && old.dpr === dpr ? old : { ground: make(), shade: make(), top: make() };
    return { x: f.x, y: f.y, s: f.s, w, h, dpr, ground: canvases.ground, shade: canvases.shade, top: canvases.top, shadeSun: null, textBoxes: [], areaNames: [] };
  }

  /**
   * Målar underlaget en bit i taget, så att fingret aldrig behöver vänta.
   * Tills det är klart visas det gamla lagret, flyttat och skalat.
   */
  function updateLayer(dpr) {
    if (!city) return;
    if (!layerFits(layer)) {
      const useless = !job?.fresh || Math.abs(Math.log2(job.fresh.s / view.s)) > 1;
      if (useless) {
        const fresh = newLayer(dpr);
        job = { fresh, steps: paintLayer(fresh, city, venues, sun, theme) };
      }
    } else if (!job && layer.shadeSun !== sun && performance.now() - sunMovedAt >= SUN_REST_MS) {
      job = { steps: paintShade(layer, city, sun, theme) };
    }
    if (!job) return;
    const until = performance.now() + (layer ? PAINT_BUDGET_MS : FIRST_PAINT_BUDGET_MS);
    while (!job.steps.next().done) {
      if (performance.now() > until) {
        requestRender();
        return;
      }
    }
    if (job.fresh) {
      spare = layer;
      layer = job.fresh;
    }
    job = null;
    if (!layerFits(layer)) requestRender();
  }

  function blit(ctx, image, dpr) {
    const k = view.s / layer.s;
    let x = (surface.w - layer.w * k) / 2 + (layer.x - view.x) * view.s;
    let y = (surface.h - layer.h * k) / 2 - (layer.y - view.y) * view.s;
    if (Math.abs(k - 1) < 1e-6) {
      // Hela bildpunkter, annars blir linjerna suddiga.
      x = Math.round(x * dpr) / dpr;
      y = Math.round(y * dpr) / dpr;
    }
    ctx.drawImage(image, x, y, layer.w * k, layer.h * k);
  }

  // ---------- En bildruta ----------

  function draw(ctx, w, h, dpr, now) {
    if (!view.s) {
      const { x, y, s } = startView();
      setView(x, y, s);
    }
    if (whenSized) {
      whenSized();
      whenSized = null;
      // Ingen såg var kartan stod innan, så hoppa direkt.
      if (motion) setView(motion.to.x, motion.to.y, motion.to.s);
      motion = null;
    }
    stepMotion(now);
    updateLayer(dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    const overview = view.s < OVERVIEW;
    ctx.fillStyle = city && !overview ? theme.land : theme.bg;
    ctx.fillRect(0, 0, w, h);
    if (layer) {
      blit(ctx, layer.ground, dpr);
      drawLowSun(ctx, w, h);
      drawShadows(ctx, w, h, dpr);
      blit(ctx, layer.top, dpr);
    }
    drawVenues(ctx, w, h, dpr);
    drawScaleBar(ctx, h);
    if (motion || glide) requestRender();
    else reportMove();
  }

  let reported = "";
  let moveTimer = 0;
  let movedByUser = false;
  function reportMove() {
    const at = `${view.x},${view.y},${view.s}`;
    if (gesture || at === reported) return;
    reported = at;
    clearTimeout(moveTimer);
    moveTimer = setTimeout(() => {
      const byUser = movedByUser;
      movedByUser = false;
      onMove(byUser);
    }, SETTLED_MS);
  }

  const screenX = (x) => surface.w / 2 + (x - view.x) * view.s;
  const screenY = (y) => surface.h / 2 - (y - view.y) * view.s;

  /** Låg sol färgar marken varmare. */
  function drawLowSun(ctx, w, h) {
    if (!sun) return;
    const strength = clamp((20 - sun.altitudeDeg) / 20, 0, 1);
    if (!strength) return;
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = strength * 0.85;
    ctx.fillStyle = sun.bearingDeg < 180 ? theme.dawn : theme.dusk;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  const live = { canvas: null, sun: null, x: 0, y: 0, s: 0, h: 0, at: 0, cost: 0 }; // skuggorna medan tiden ändras

  function drawLive(dpr, slope) {
    const now = performance.now();
    const { x, y, s, w, h } = frame();
    const still = live.x === x && live.y === y && live.s === s && live.h === h && live.canvas?.width;
    if (still && live.sun === sun) return;
    // På en långsam telefon får skuggorna hoppa över bildrutor, så att
    // reglaget och prickarna ändå följer fingret.
    if (still && now - live.at < live.cost * 2) {
      requestRender();
      return;
    }
    // Många hus: hellre lite mjukare kanter än ett hackigt reglage.
    const scale = view.s < 0.35 ? 1 : dpr;
    live.canvas ??= newCanvas(0, 0);
    const pw = Math.round(w * scale);
    const ph = Math.round(h * scale);
    if (live.canvas.width !== pw) live.canvas.width = pw;
    if (live.canvas.height !== ph) live.canvas.height = ph;
    const area = { x, y, s, w, h, dpr: scale };
    const ctx = beginLayer(live.canvas, area);
    ctx.fillStyle = theme.shadow;
    const list = shadowsIn(area, city, slope);
    for (let i = 0; i < list.length; i += PATH_BATCH) fillShadows(ctx, list.slice(i, i + PATH_BATCH));
    flush(live.canvas);
    const at = performance.now();
    Object.assign(live, { sun, x, y, s, h, at, cost: at - now });
  }

  function drawShadows(ctx, w, h, dpr) {
    if (!sun) return;
    const slope = shadowSlope(sun);
    if (!slope) {
      // Solen är nere: hela marken ligger i skugga.
      ctx.globalAlpha = SHADOW_ALPHA;
      ctx.fillStyle = theme.shadow;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
      return;
    }
    const strength = clamp((view.s - SHADOW_FROM) / (SHADOW_FULL - SHADOW_FROM), 0, 1);
    if (!strength) return;
    // Skuggorna läggs ihop täckande på en egen canvas och målas ut en gång,
    // annars blir det mörkare där två skuggor möts.
    ctx.globalAlpha = SHADOW_ALPHA * strength;
    if (layer.shadeSun === sun) {
      blit(ctx, layer.shade, dpr);
    } else {
      drawLive(dpr, slope);
      ctx.drawImage(live.canvas, 0, 0, w, live.h);
    }
    ctx.globalAlpha = 1;
  }

  function drawUser(ctx) {
    const x = screenX(user.x);
    const y = screenY(user.y);
    ctx.fillStyle = theme.position;
    const r = (user.accuracy ?? 0) * view.s;
    if (r > 10) {
      ctx.globalAlpha = 0.16;
      circle(ctx, x, y, r);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    circle(ctx, x, y, 11);
    ctx.fill();
    circle(ctx, x, y, 9);
    ctx.fillStyle = theme.surface;
    ctx.fill();
    circle(ctx, x, y, 5);
    ctx.fillStyle = theme.position;
    ctx.fill();
  }

  // ---------- Ställena ----------

  const sprites = new Map();

  /** Färdigritade prickar: tusen drawImage är mycket billigare än tusen cirklar. */
  function sprite(item, r, dpr) {
    const key = `${item.status}${item.uncertain ? "?" : ""}${r}@${dpr}`;
    let img = sprites.get(key);
    if (!img) {
      if (sprites.size > 60) sprites.clear();
      const half = Math.ceil(r + 2.5);
      img = newCanvas(half * 2 * dpr, half * 2 * dpr);
      const c = img.getContext("2d");
      c.scale(dpr, dpr);
      const color = item.status === "part" ? halves(c, half, r) : (theme[item.status] ?? theme.night);
      // Mörk kant, så att prickar som överlappar går att räkna.
      circle(c, half, half, r + 1.3);
      c.fillStyle = theme.ink;
      c.fill();
      circle(c, half, half, r);
      c.fillStyle = color;
      c.fill();
      if (item.uncertain) {
        circle(c, half, half, r * 0.52);
        c.fillStyle = theme.surface;
        c.fill();
      }
      sprites.set(key, img);
    }
    return img;
  }

  /** Sol på någon sida av huset: halva pricken gul, halva blå. */
  function halves(ctx, x, r) {
    const paint = ctx.createLinearGradient(x - r, 0, x + r, 0);
    paint.addColorStop(0.5, theme.sun);
    paint.addColorStop(0.5, theme.shade);
    return paint;
  }

  const dotRadius = () => clamp(5.4 + 1.4 * Math.log2(view.s * 2), 2, 7.5);
  const focusRadius = () => clamp(16 + 3 * Math.log2(view.s * 2), 13, 22);

  function drawVenues(ctx, w, h, dpr) {
    const r = Math.round(dotRadius() * 4) / 4;
    const drawDot = (item, x, y, radius) => {
      const half = Math.ceil(radius + 2.5);
      ctx.drawImage(sprite(item, radius, dpr), x - half, y - half, half * 2, half * 2);
    };
    const bottom = frame().h;
    const visible = [];
    const numbered = [];
    let focus = null;
    for (const item of venues) {
      const x = screenX(item.x);
      const y = screenY(item.y);
      const pin = pins.indexOf(item.id);
      if (item.id === focusId) focus = { item, x, y };
      else if (pin >= 0) numbered[pin] = { item, x, y };
      else if (x > -r && x < w + r && y > -r && y < bottom + r) visible.push({ item, x, y });
    }
    // Sol ovanpå skugga, och inom varje grupp de viktigaste överst.
    const levels = { sun: 2, part: 1 };
    for (const level of [0, 1, 2]) {
      for (let i = visible.length - 1; i >= 0; i--) {
        const { item, x, y } = visible[i];
        if ((levels[item.status] ?? 0) !== level) continue;
        ctx.globalAlpha = item.dim ? 0.3 : 1;
        drawDot(item, x, y, r);
      }
    }
    ctx.globalAlpha = 1;
    if (focus) {
      if (blocker) drawBlockerLine(ctx);
      // De andra sidorna. Långt utzoomat ligger de under den stora pricken.
      for (const s of sides.slice(1)) drawDot(s, screenX(s.x), screenY(s.y), 8);
      circle(ctx, focus.x, focus.y, focusRadius());
      ctx.fillStyle = theme.ink;
      ctx.fill();
      circle(ctx, focus.x, focus.y, focusRadius() - 4);
      ctx.fillStyle = focus.item.status === "part" ? halves(ctx, focus.x, focusRadius() - 4) : theme[focus.item.status];
      ctx.fill();
    }
    if (user) drawUser(ctx);
    pinSpots = numbered.map((n, i) => ({ ...n, number: i + 1 })).filter(Boolean);
    drawPins(ctx, pinSpots);
    drawNames(ctx, visible, focus, r, w, h);
  }

  /** Streckad linje från det valda stället till huset som tar solen. */
  function drawBlockerLine(ctx) {
    const [x, y] = [screenX(blocker.from.x), screenY(blocker.from.y)];
    const [bx, by] = [screenX(blocker.x), screenY(blocker.y)];
    if (Math.hypot(bx - x, by - y) < focusRadius() + 4) return;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bx, by);
    ctx.lineCap = "round";
    ctx.setLineDash([2, 7]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = ctx.fillStyle = theme.ink;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = "butt";
    circle(ctx, bx, by, 6);
    ctx.fill();
  }

  let pinSpots = [];

  /** De numrerade nålarna. Ligger två för tätt knuffas de isär en bit. */
  function drawPins(ctx, spots) {
    const GAP = PIN_R * 2 + 1;
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          const [a, b] = [spots[i], spots[j]];
          const d = Math.hypot(b.x - a.x, b.y - a.y);
          if (d >= GAP) continue;
          const [ux, uy] = d > 0.01 ? [(b.x - a.x) / d, (b.y - a.y) / d] : [1, 0];
          const push = (GAP - d) / 2;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }
    }
    ctx.font = `700 17px ${theme.sans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const { x, y, number, item } of spots) {
      const [px, py] = [screenX(item.x), screenY(item.y)];
      if (Math.hypot(px - x, py - y) > PIN_R) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.lineWidth = 2;
        ctx.strokeStyle = theme.ink;
        ctx.stroke();
      }
      circle(ctx, x, y, PIN_R);
      ctx.fillStyle = theme.ink;
      ctx.fill();
      circle(ctx, x, y, PIN_R - 3);
      // Alla med nummer har sol. En halv prick skulle göra siffran svår att läsa.
      ctx.fillStyle = theme.sun;
      ctx.fill();
      ctx.fillStyle = theme.ink;
      ctx.fillText(String(number), x, y + 1);
    }
  }

  function drawAreaNames(ctx, names) {
    const boxes = new Boxes();
    for (const { box } of names.values()) boxes.add(box);
    ctx.font = AREA_FONT(theme);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.surface;
    ctx.fillStyle = theme.ink;
    spaced(ctx, "0.3px");
    for (const { text, x, y, half } of layer.areaNames) {
      const [sx, sy] = [screenX(x), screenY(y)];
      const box = [sx - half, sy - 7, sx + half, sy + 7];
      if (boxes.hits(box)) continue;
      ctx.globalAlpha = 0.8;
      ctx.strokeText(text, sx, sy);
      ctx.globalAlpha = 1;
      ctx.fillText(text, sx, sy);
    }
    spaced(ctx, "0px");
  }

  const measured = new Map();
  const NAME_PX = 13;
  let shownNames = new Map(); // id → var namnet stod senast
  let shownScale = 0;

  function nameOf(ctx, item) {
    let m = measured.get(item.name);
    if (!m) {
      const text = item.name.length > 24 ? `${item.name.slice(0, 22).trimEnd()}…` : item.name;
      m = { text, width: ctx.measureText(text).width };
      measured.set(item.name, m);
    }
    return m;
  }

  function drawNames(ctx, visible, focus, r, w, h) {
    const showAll = view.s >= NAMES_FROM;
    ctx.font = `500 ${NAME_PX}px ${theme.sans}`;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.5;

    const boxes = new Boxes();
    const placed = new Map();
    const place = (v, radius, mustShow) => {
      const { text, width } = nameOf(ctx, v.item);
      const gap = radius + 4;
      const sides = {
        right: [v.x + gap, v.y],
        left: [v.x - gap - width, v.y],
        below: [v.x - width / 2, v.y + gap + 5],
        above: [v.x - width / 2, v.y - gap - 5],
      };
      const before = shownNames.get(v.item.id);
      for (const side of before ? [before, ...Object.keys(sides)] : Object.keys(sides)) {
        const [x, y] = sides[side];
        const box = [x - 2, y - 8, x + width + 2, y + 8];
        const outside = box[0] < 0 || box[2] > w || box[1] < 0 || box[3] > h;
        if (outside || boxes.hits(box)) continue;
        boxes.add(box);
        placed.set(v.item.id, { side, text, x, y, box, item: v.item });
        return;
      }
      if (mustShow) {
        const [x, y] = sides.right;
        const box = [x, y - 8, x + width, y + 8];
        boxes.add(box);
        placed.set(v.item.id, { side: "right", text, x, y, box, item: v.item });
      }
    };

    for (const { x, y } of visible) boxes.add([x - r, y - r, x + r, y + r]);
    for (const { x, y } of pinSpots) boxes.add([x - PIN_R, y - PIN_R, x + PIN_R, y + PIN_R]);
    if (focus) place(focus, focusRadius(), true);
    if (showAll) {
      boxes.add([0, h - insets.bottom - 56, 124, h]); // skalstrecket och källan
      if (layer && Math.abs(layer.s / view.s - 1) < 1e-6) {
        const ox = screenX(layer.x);
        const oy = screenY(layer.y);
        for (const b of layer.textBoxes) boxes.add([b[0] + ox, b[1] + oy, b[2] + ox, b[3] + oy]);
      }
      // Namn som redan syns behåller sin plats medan man panorerar eller drar
      // i tiden, annars blinkar de.
      const steady = shownScale === view.s ? (v) => shownNames.has(v.item.id) : () => false;
      const free = visible.filter((v) => !v.item.dim);
      for (const v of free) if (steady(v)) place(v, r, false);
      for (const v of free) if (!steady(v)) place(v, r, false);
    }
    ctx.strokeStyle = theme.surface;
    for (const { text, x, y, item } of placed.values()) {
      ctx.globalAlpha = 0.9;
      ctx.strokeText(text, x, y);
      ctx.globalAlpha = 1;
      ctx.fillStyle = item.id === focusId || item.status === "sun" || item.status === "part" ? theme.ink : theme.muted;
      ctx.fillText(text, x, y);
    }
    if (layer?.areaNames.length) drawAreaNames(ctx, placed);
    shownNames = new Map([...placed].map(([id, p]) => [id, p.side]));
    shownScale = view.s;
  }

  function drawScaleBar(ctx, h) {
    const meters = [5, 10, 20, 50, 100, 200, 500, 1000, 2000].findLast((m) => m * view.s <= 90) ?? 5;
    const width = meters * view.s;
    const x = 12;
    const y = h - insets.bottom - 30.5; // ovanför källhänvisningen
    const label = meters >= 1000 ? `${meters / 1000} km` : `${meters} m`;
    ctx.beginPath();
    ctx.moveTo(x, y - 5);
    ctx.lineTo(x, y);
    ctx.lineTo(x + width, y);
    ctx.lineTo(x + width, y - 5);
    ctx.lineJoin = "miter";
    ctx.lineWidth = 4;
    ctx.strokeStyle = theme.surface;
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.ink;
    ctx.stroke();
    ctx.font = `600 13px ${theme.sans}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.lineWidth = 3;
    ctx.strokeStyle = theme.surface;
    ctx.strokeText(label, x + 5, y - 5);
    ctx.fillStyle = theme.ink;
    ctx.fillText(label, x + 5, y - 5);
  }

  // ---------- Fingrar, mus och tangentbord ----------

  function venueAt(px, py, reach) {
    const pin = pinSpots.find((p) => Math.hypot(p.x - px, p.y - py) <= Math.max(PIN_R, reach - 2));
    if (pin) return pin.item;
    let best = null;
    let bestDist = reach;
    const stacked = [];
    for (const item of venues) {
      const d = Math.hypot(screenX(item.x) - px, screenY(item.y) - py);
      if (d < bestDist - 0.5) {
        best = item;
        bestDist = d;
        stacked.length = 0;
      }
      if (d <= reach && Math.abs(d - bestDist) <= 0.5) stacked.push(item);
    }
    // Flera ställen på exakt samma punkt: nytt tryck visar nästa.
    const at = stacked.findIndex((v) => v.id === focusId);
    return at >= 0 ? stacked[(at + 1) % stacked.length] : best;
  }

  const pointers = new Map();
  let gesture = null;
  let lastTap = null;
  let pendingDeselect = 0;

  const middle = () => {
    const [a, b] = [...pointers.values()];
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, d: 0 };
  };

  function tap(x, y, touch) {
    const now = performance.now();
    clearTimeout(pendingDeselect);
    if (lastTap && now - lastTap.time < DOUBLE_TAP_MS && Math.hypot(x - lastTap.x, y - lastTap.y) < 30) {
      lastTap = null;
      zoomSmoothly(x, y, 2);
      return;
    }
    lastTap = { x, y, time: now };
    const hit = venueAt(x, y, touch ? 24 : 12);
    if (hit) onSelect(hit.id);
    // Ett tryck i tomma intet kan vara början på ett dubbeltryck.
    else pendingDeselect = setTimeout(() => onSelect(null), DOUBLE_TAP_MS);
  }

  function zoomSmoothly(px, py, factor) {
    movedByUser = true;
    aim = null;
    const to = motion?.to.s ?? view.s;
    const s = clamp(to * factor, scaleFor(MAX_RADIUS_M), scaleFor(MIN_RADIUS_M));
    const dx = px - surface.w / 2;
    const dy = py - surface.h / 2;
    moveTo(view.x + dx / view.s - dx / s, view.y - dy / view.s + dy / s, s);
  }

  canvas.style.touchAction = "none";

  canvas.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Döljs kartan mitt i en gest kommer aldrig något pointerup.
    if (e.isPrimary) pointers.clear();
    canvas.setPointerCapture(e.pointerId);
    stopMotion();
    requestRender(); // stannar kartan mitt i en rullning ska det märkas
    pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    const m = middle();
    gesture = { ...m, startX: m.x, startY: m.y, moved: pointers.size > 1, track: [] };
  });

  canvas.addEventListener("pointermove", (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === "mouse") canvas.style.cursor = venueAt(e.offsetX, e.offsetY, 12) ? "pointer" : "";
      return;
    }
    p.x = e.offsetX;
    p.y = e.offsetY;
    const m = middle();
    if (!gesture.moved) {
      if (Math.hypot(m.x - gesture.startX, m.y - gesture.startY) < TAP_SLOP_PX) return;
      gesture.moved = true;
      movedByUser = true;
    }
    if (gesture.d && m.d) zoomAt(gesture.x, gesture.y, m.d / gesture.d);
    setView(view.x - (m.x - gesture.x) / view.s, view.y + (m.y - gesture.y) / view.s, view.s);
    Object.assign(gesture, m);
    gesture.track.push({ x: m.x, y: m.y, t: e.timeStamp });
    if (gesture.track.length > 5) gesture.track.shift();
  });

  function release(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (pointers.size) {
      // Ett finger kvar efter ett nyp: fortsätt panorera därifrån.
      Object.assign(gesture, middle(), { track: [] });
      return;
    }
    const { moved, track } = gesture;
    gesture = null;
    requestRender();
    if (e.type === "pointercancel") return;
    if (!moved) {
      tap(e.offsetX, e.offsetY, e.pointerType !== "mouse");
      return;
    }
    const first = track[0];
    const last = track.at(-1);
    const dt = last ? last.t - first.t : 0;
    if (dt > 0 && e.timeStamp - last.t < 40 && !prefersReducedMotion()) {
      glide = { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt, last: 0 };
      requestRender();
    }
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      stopMotion();
      movedByUser = true;
      const lines = e.deltaMode === 1 ? 16 : 1;
      // Nyp på en styrplatta kommer som ctrl+hjul, med mycket mindre steg.
      const speed = e.ctrlKey ? 0.01 : 0.0018;
      zoomAt(e.offsetX, e.offsetY, Math.exp(-clamp(e.deltaY * lines, -240, 240) * speed));
    },
    { passive: false }
  );

  canvas.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 80 / view.s;
    const from = motion?.to ?? view;
    const go = (dx, dy) => moveTo(from.x + dx * step, from.y + dy * step, from.s);
    const keys = {
      ArrowLeft: () => go(-1, 0),
      ArrowRight: () => go(1, 0),
      ArrowUp: () => go(0, 1),
      ArrowDown: () => go(0, -1),
      "+": () => api.zoomBy(1.5),
      "=": () => api.zoomBy(1.5),
      "-": () => api.zoomBy(1 / 1.5),
    };
    if (!keys[e.key] || !view.s) return;
    e.preventDefault();
    movedByUser = true;
    aim = null;
    keys[e.key]();
  });

  // Webbtypsnittet kan komma efter första bilden, och då stämmer inga mått.
  document.fonts?.addEventListener("loadingdone", () => {
    measured.clear();
    layer = null;
    job = null;
    requestRender();
  });

  const api = {
    setCity(next) {
      city = next && prepareCity(next);
      layer = null;
      job = null;
      requestRender();
    },
    setVenues(items) {
      venues = items;
      requestRender();
    },
    setSun(next) {
      if (sun && next.altitudeDeg === sun.altitudeDeg && next.bearingDeg === sun.bearingDeg) return;
      sun = next;
      if (job && !job.fresh) job = null;
      sunMovedAt = performance.now();
      clearTimeout(restTimer);
      restTimer = setTimeout(requestRender, SUN_REST_MS);
      requestRender();
    },
    /** @param {{ id: string, x: number, y: number } | null} venue */
    setFocus(venue) {
      focusId = venue?.id ?? null;
      blocker = null;
      sides = [];
      if (venue) showPoint(venue);
      requestRender();
    },
    /**
     * Det kartan visar om det valda stället.
     * @param {{sides: {x, y, status}[], blocker: {from: {x, y}, x: number, y: number}|null}} next
     */
    setPlace(next) {
      ({ sides, blocker } = next);
      requestRender();
    },
    /** @param {string[]} ids */
    setPins(ids) {
      pins = ids;
      requestRender();
    },
    setUser(next) {
      user = next;
      requestRender();
    },
    /**
     * Hur mycket av kartan som ligger bakom panelen och sökfältet, i px.
     * @param {number} hiddenBelow - så mycket nerifrån syns inte alls
     */
    setInsets(next, hiddenBelow = 0) {
      if (covered === hiddenBelow && Object.keys(insets).every((k) => insets[k] === next[k])) return;
      insets = next;
      covered = hiddenBelow;
      if (!view.s) return;
      const now = performance.now();
      if (aim?.until === Infinity) aim.until = now + AIM_MS; // startvyn: panelen har fått sin första storlek
      if (aim && now < aim.until) {
        const to = aim.target();
        if (motion) motion.to = to;
        else setView(to.x, to.y, to.s);
      } else if (focusId && !motion) {
        const venue = venues.find((v) => v.id === focusId);
        if (venue) showPoint(venue);
      }
      requestRender();
    },
    /** En karta som ingen ser behöver inte ritas. */
    setHidden(next) {
      hidden = next;
      requestRender();
    },
    isVisible: (p, room) => Boolean(view.s) && isVisible(p, room),
    metersPer: (px) => (view.s ? px / view.s : 0),
    zoomBy(factor) {
      const [ox, oy] = offset();
      if (view.s) zoomSmoothly(surface.w / 2 + ox, surface.h / 2 + oy, factor);
    },
    /** Flyttar och zoomar så att alla punkterna syns. */
    fitTo(items) {
      if (!items.length) return;
      const target = () => {
        const xs = items.map((v) => v.x);
        const ys = items.map((v) => v.y);
        const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const room = [surface.w - insets.left - insets.right - 96, surface.h - insets.top - insets.bottom - 96].map((px) => Math.max(60, px));
        const s = Math.min(room[0] / (x1 - x0 || 1), room[1] / (y1 - y0 || 1), scaleFor(120));
        const fit = clamp(s, scaleFor(MAX_RADIUS_M), scaleFor(MIN_RADIUS_M));
        return { ...centred({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, fit), s: fit };
      };
      sized(() => aimAt(target));
    },
    requestRender,
  };
  return api;
}

const newCanvas = (width, height) => Object.assign(document.createElement("canvas"), { width, height });

function circle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
}

const overlap = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Upptagna rutor på skärmen, i ett grovt rutnät så att hundratals namn går att pröva. */
class Boxes {
  cells = new Map();
  *#keys([x0, y0, x1, y1]) {
    for (let c = Math.floor(x0 / 64); c <= Math.floor(x1 / 64); c++) for (let r = Math.floor(y0 / 32); r <= Math.floor(y1 / 32); r++) yield c * 4096 + r;
  }
  add(box) {
    for (const k of this.#keys(box)) {
      const cell = this.cells.get(k);
      if (cell) cell.push(box);
      else this.cells.set(k, [box]);
    }
  }
  hits(box) {
    for (const k of this.#keys(box)) if (this.cells.get(k)?.some((b) => overlap(b, box))) return true;
    return false;
  }
  count(box) {
    const found = new Set();
    for (const k of this.#keys(box)) for (const b of this.cells.get(k) ?? []) if (overlap(b, box)) found.add(b);
    return found.size;
  }
}

// ---------- Stadens data, en gång ----------

function prepareCity(city) {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { bbox } of city.buildings.list) {
    bounds[0] = Math.min(bounds[0], bbox[0]);
    bounds[1] = Math.min(bounds[1], bbox[1]);
    bounds[2] = Math.max(bounds[2], bbox[2]);
    bounds[3] = Math.max(bounds[3], bbox[3]);
  }
  // Havet är avklippt mitt i Lommabukten: första och sista punkten är en rak
  // kant norrut. Den flyttas ut dit där kartan ändå har tonat bort.
  const coast = city.sea[0].slice();
  coast[0] += 6000;
  coast[coast.length - 2] += 6000;
  const sea = [coast, ...city.sea.slice(1)];
  return { ...city, sea, bounds, tall: city.buildings.list.filter((b) => b.height >= TALL_M), namedStreets: joinStreets(city.streets.list) };
}

/** OSM delar gator i korta bitar. Namnet får plats först när de hänger ihop. */
function joinStreets(streets) {
  const byName = new Map();
  for (const s of streets) {
    if (!s.name) continue;
    if (!byName.has(s.name)) byName.set(s.name, []);
    byName.get(s.name).push(s);
  }
  const joined = [];
  const key = (x, y) => `${x.toFixed(1)},${y.toFixed(1)}`;
  for (const [name, parts] of byName) {
    const starts = new Map();
    for (const p of parts) {
      const c = p.coords;
      for (const [at, flip] of [[0, false], [c.length - 2, true]]) {
        const k = key(c[at], c[at + 1]);
        if (!starts.has(k)) starts.set(k, []);
        starts.get(k).push({ part: p, flip });
      }
    }
    const used = new Set();
    const extend = (line) => {
      for (;;) {
        const next = starts.get(key(line.at(-2), line.at(-1)))?.find((o) => !used.has(o.part));
        if (!next) return line;
        used.add(next.part);
        const c = next.part.coords;
        for (let i = 2; i < c.length; i += 2) {
          const at = next.flip ? c.length - 2 - i : i;
          line.push(c[at], c[at + 1]);
        }
      }
    };
    const flipped = (line) => {
      const out = [];
      for (let i = line.length - 2; i >= 0; i -= 2) out.push(line[i], line[i + 1]);
      return out;
    };
    for (const p of parts) {
      if (used.has(p)) continue;
      used.add(p);
      const coords = extend(flipped(extend([...p.coords])));
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
      for (let i = 0; i < coords.length; i += 2) {
        x0 = Math.min(x0, coords[i]);
        x1 = Math.max(x1, coords[i]);
        y0 = Math.min(y0, coords[i + 1]);
        y1 = Math.max(y1, coords[i + 1]);
      }
      joined.push({ name, class: p.class, coords, bbox: [x0, y0, x1, y1] });
    }
  }
  joined.sort((a, b) => a.class - b.class);
  return buildGrid(joined, 400);
}

// ---------- Måla underlaget ----------

// Gatuklass → [bredd i meter, minsta bredd i px, syns från skala].
const STREETS = {
  1: [15, 1.6, 0],
  2: [10, 1, 0],
  3: [6.5, 0.6, 0.045],
  4: [5, 0.6, 0.1],
  5: [2.5, 0.6, 0.35],
};
const STREET_NAMES_FROM = { 1: 0.22, 2: 0.3, 3: 0.55, 4: 0.45, 5: 1.1 };

const areaOf = ({ x, y, s, w, h }) => [x - w / 2 / s, y - h / 2 / s, x + w / 2 / s, y + h / 2 / s];

/** Tömmer en canvas och ställer in den på meter, med norr uppåt. */
function beginLayer(canvas, { x, y, s, w, h, dpr }) {
  const ctx = canvas.getContext("2d");
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s * dpr, 0, 0, -s * dpr, (w / 2 - x * s) * dpr, (h / 2 + y * s) * dpr);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  return ctx;
}

/** Husen vars skugga når in i rutan, med skuggans förskjutning. */
function shadowsIn(frame, city, slope) {
  const [x0, y0, x1, y1] = areaOf(frame);
  const pixel = 1 / frame.s; // kortare skuggor och skjul på ett par punkter syns inte
  const out = [];
  const add = (b) => {
    const [dx, dy] = shadowOffset(b.height, slope);
    const [bx0, by0, bx1, by1] = b.bbox;
    if (Math.hypot(dx, dy) < pixel || Math.max(bx1 - bx0, by1 - by0) < 2 * pixel) return;
    if (Math.max(bx1, bx1 + dx) < x0 || Math.min(bx0, bx0 + dx) > x1 || Math.max(by1, by1 + dy) < y0 || Math.min(by0, by0 + dy) > y1) return;
    out.push({ rings: solidRings(b), dx, dy });
  };
  // Hus utanför bilden når också in. Låga hus söks nära kanten; de få höga
  // prövas allihop, för deras skuggor kan komma långt bortifrån.
  const [rx, ry] = shadowOffset(TALL_M, slope);
  const cut = Math.min(1, LOW_REACH_M / Math.hypot(rx, ry));
  const [ox, oy] = [-rx * cut, -ry * cut];
  const near = city.buildings.query(x0 + Math.min(0, ox), y0 + Math.min(0, oy), x1 + Math.max(0, ox), y1 + Math.max(0, oy));
  for (const b of near) if (b.height < TALL_M) add(b);
  for (const b of city.tall) add(b);
  return out;
}

function fillShadows(ctx, batch) {
  ctx.beginPath();
  for (const { rings, dx, dy } of batch) traceShadow(ctx, rings, dx, dy);
  ctx.fill();
}

function* paintShade(layer, city, sun, theme) {
  layer.shadeSun = null;
  const slope = shadowSlope(sun);
  if (slope && layer.s > SHADOW_FROM) {
    const ctx = beginLayer(layer.shade, layer);
    ctx.fillStyle = theme.shadow;
    const list = shadowsIn(layer, city, slope);
    yield* inBatches(ctx, list, (batch) => fillShadows(ctx, batch));
  }
  layer.shadeSun = sun;
}

/** Målar ett helt lager. Pausar efter varje bit, se updateLayer(). */
function* paintLayer(layer, city, venues, sun, theme) {
  const { s, w, h, dpr } = layer;
  const area = areaOf(layer);
  const inView = ({ bbox: b }) => b[0] <= area[2] && b[2] >= area[0] && b[1] <= area[3] && b[3] >= area[1];

  const ground = beginLayer(layer.ground, layer);
  ground.fillStyle = theme.land;
  ground.fillRect(area[0], area[1], area[2] - area[0], area[3] - area[1]);
  const fillAreas = (list, color) => {
    ground.fillStyle = color;
    for (const a of list) {
      if (!inView(a)) continue;
      ground.beginPath();
      traceRings(ground, a.rings);
      ground.fill("evenodd");
    }
  };
  fillAreas(city.parks, theme.park);
  fillAreas(city.beaches, theme.beach);
  ground.beginPath();
  traceRings(ground, city.sea);
  ground.fillStyle = theme.sea;
  ground.fill("evenodd");
  fillAreas(city.water, theme.sea);
  fillAreas(city.squares, theme.square);
  flush(layer.ground);
  yield;

  const streets = city.streets.query(...area);
  for (const cls of [5, 4, 3, 2, 1]) {
    const [meters, minPx, from] = STREETS[cls];
    if (s < from) continue;
    ground.strokeStyle = cls <= 2 ? theme.streetMajor : theme.street;
    ground.lineWidth = Math.max(meters, minPx / s);
    yield* inBatches(ground, streets.filter((st) => st.class === cls), (batch) => {
      ground.beginPath();
      for (const { coords: c } of batch) {
        ground.moveTo(c[0], c[1]);
        for (let i = 2; i < c.length; i += 2) ground.lineTo(c[i], c[i + 1]);
      }
      ground.stroke();
    });
  }

  // De ritade uteserveringarna: tunn ram på marken.
  if (s > 0.6) {
    ground.beginPath();
    for (const a of city.seatings) if (inView(a)) traceRings(ground, a.rings);
    ground.strokeStyle = theme.muted;
    ground.lineWidth = 1 / s;
    ground.setLineDash([3 / s, 3 / s]);
    ground.stroke();
    ground.setLineDash([]);
  }

  if (s < OVERVIEW) fadeOutside(ground, city.bounds, area);
  yield* paintShade(layer, city, sun, theme);

  const top = beginLayer(layer.top, layer);
  // Små skjul är mindre än en bildpunkt på håll.
  const minSize = 1.2 / s;
  const houses = city.buildings.query(...area).filter(({ bbox: b }) => b[2] - b[0] > minSize || b[3] - b[1] > minSize);
  top.fillStyle = theme.building;
  top.strokeStyle = theme.buildingLine;
  top.lineWidth = Math.min(0.9, 0.35 + s) / s;
  yield* inBatches(top, houses, (batch) => {
    top.beginPath();
    for (const b of batch) traceRings(top, solidRings(b));
    top.fill();
    if (s > 0.12) top.stroke();
  });

  if (s > 0.9) {
    top.beginPath();
    for (let i = 0; i < city.trees.length; i += 2) {
      const tx = city.trees[i];
      const ty = city.trees[i + 1];
      if (tx < area[0] || tx > area[2] || ty < area[1] || ty > area[3]) continue;
      top.moveTo(tx + 1.8, ty);
      top.arc(tx, ty, 1.8, 0, Math.PI * 2);
    }
    top.strokeStyle = theme.muted;
    top.globalAlpha = 0.45;
    top.lineWidth = 0.8 / s;
    top.stroke();
    top.globalAlpha = 1;
  }
  yield;

  // Text i skärmkoordinater, med lagrets mitt som nollpunkt.
  top.setTransform(dpr, 0, 0, dpr, (w / 2) * dpr, (h / 2) * dpr);
  const taken = new Boxes();
  const dots = new Boxes();
  for (const v of venues) {
    const [vx, vy] = [(v.x - layer.x) * s, (layer.y - v.y) * s];
    if (Math.abs(vx) < w && Math.abs(vy) < h) dots.add([vx - 4, vy - 4, vx + 4, vy + 4]);
  }
  if (s < 0.4) placeAreaNames(top, layer, city, theme, taken, dots);
  yield* paintStreetNames(top, layer, city.namedStreets.query(...area), theme, taken, dots);
}

/** Tvingar fram det som hittills ritats, se updateLayer(). */
const probe = newCanvas(1, 1).getContext("2d");
function flush(canvas) {
  probe.drawImage(canvas, 0, 0, 1, 1, 0, 0, 1, 1);
}

/** Utanför stan saknas underlag. Där tonar kartan bort så att papperet syns. */
function fadeOutside(ctx, [bx0, by0, bx1, by1], [x0, y0, x1, y1]) {
  const FADE_M = 1600;
  const erase = (gradient, ...rect) => {
    gradient.addColorStop(0, "rgba(0,0,0,0)");
    gradient.addColorStop(1, "#000");
    ctx.fillStyle = gradient;
    ctx.fillRect(...rect);
  };
  const [w, h] = [x1 - x0, y1 - y0];
  ctx.globalCompositeOperation = "destination-out";
  if (x0 < bx0) erase(ctx.createLinearGradient(bx0, 0, bx0 - FADE_M, 0), x0, y0, bx0 - x0, h);
  if (x1 > bx1) erase(ctx.createLinearGradient(bx1, 0, bx1 + FADE_M, 0), bx1, y0, x1 - bx1, h);
  if (y0 < by0) erase(ctx.createLinearGradient(0, by0, 0, by0 - FADE_M), x0, y0, w, by0 - y0);
  if (y1 > by1) erase(ctx.createLinearGradient(0, by1, 0, by1 + FADE_M), x0, by1, w, y1 - by1);
  ctx.globalCompositeOperation = "source-over";
}

function* inBatches(ctx, list, paint) {
  for (let i = 0, n = 1; i < list.length; i += PATH_BATCH, n++) {
    paint(list.slice(i, i + PATH_BATCH));
    if (n % BATCHES_PER_STEP) continue;
    // Webbläsaren samlar ihop ritandet tills bilden används. Utan den här
    // läsningen skulle allt arbete komma på en gång när lagret byts in.
    flush(ctx.canvas);
    yield;
  }
  flush(ctx.canvas);
  yield;
}

const AREA_FONT = (theme) => `700 14px ${theme.sans}`;
const spaced = (ctx, px) => {
  if ("letterSpacing" in ctx) ctx.letterSpacing = px;
};

/** Var stadsdelarnas namn ska stå. De ritas ovanpå prickarna, se drawAreaNames(). */
function placeAreaNames(ctx, layer, city, theme, taken, dots) {
  ctx.font = AREA_FONT(theme);
  spaced(ctx, "0.3px");
  for (const label of city.labels) {
    const text = label.name;
    const x = (label.x - layer.x) * layer.s;
    const half = ctx.measureText(text).width / 2;
    // Flyttas en bit upp eller ner till raden med minst prickar i vägen, men
    // aldrig så långt att namnet hamnar på en annan stadsdel.
    const spots = [0, 14, -14, 28, -28, 42, -42].filter((dy) => Math.abs(dy) < 300 * layer.s).map((dy) => {
      const y = (layer.y - label.y) * layer.s + dy;
      const box = [x - half - 3, y - 8, x + half + 3, y + 8];
      return { y, box, cost: dots.count(box) + Math.abs(dy) / 20 };
    });
    const { y, box, cost } = spots.reduce((a, b) => (b.cost < a.cost ? b : a));
    if (cost > 12 || taken.hits(box)) continue;
    taken.add(box);
    layer.areaNames.push({ text, x: label.x, y: layer.y - y / layer.s, half });
  }
  spaced(ctx, "0px");
}

function* paintStreetNames(ctx, layer, streets, theme, taken, dots) {
  const { s, x: cx, y: cy, w, h } = layer;
  const SAME_NAME_PX = 260;
  const seen = new Map();
  ctx.font = `500 12px ${theme.sans}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.strokeStyle = theme.streetMajor;
  ctx.fillStyle = theme.muted;
  const widths = new Map();
  let count = 0;
  for (const street of streets) {
    if (s < STREET_NAMES_FROM[street.class]) continue;
    if (++count % 40 === 0) yield;
    if (!widths.has(street.name)) widths.set(street.name, ctx.measureText(street.name).width);
    const width = widths.get(street.name);
    const spots = [];
    for (const run of straightRuns(street.coords, (width + 12) / s)) {
      const x = (run.x - cx) * s;
      const y = (cy - run.y) * s;
      if (Math.abs(x) > w / 2 || Math.abs(y) > h / 2) continue;
      // Texten ska alltid gå att läsa utan att vrida på huvudet.
      let angle = -run.angle;
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle <= -Math.PI / 2) angle += Math.PI;
      const boxes = [];
      for (let d = -width / 2; d <= width / 2 + 1; d += 9) {
        const bx = x + Math.cos(angle) * d;
        const by = y + Math.sin(angle) * d;
        boxes.push([bx - 6, by - 6, bx + 6, by + 6]);
      }
      if (boxes.some((b) => taken.hits(b))) continue;
      spots.push({ x, y, angle, boxes, cost: boxes.filter((b) => dots.hits(b)).length });
    }
    // Helst där inga ställen ligger ovanpå.
    spots.sort((a, b) => a.cost - b.cost);
    const others = seen.get(street.name) ?? [];
    seen.set(street.name, others);
    for (const { x, y, angle, boxes } of spots) {
      if (others.some((o) => Math.hypot(o.x - x, o.y - y) < SAME_NAME_PX)) continue;
      others.push({ x, y });
      boxes.forEach((b) => taken.add(b));
      layer.textBoxes.push(...boxes);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.strokeText(street.name, 0, 0);
      ctx.fillText(street.name, 0, 0);
      ctx.restore();
    }
  }
}

/** Raka sträckor där ett namn av given längd får plats, med flera lägen i varje. */
function* straightRuns(c, need) {
  const MAX_BEND = 0.14; // radianer
  let from = 0;
  while (from < c.length - 2) {
    const angle = Math.atan2(c[from + 3] - c[from + 1], c[from + 2] - c[from]);
    let to = from + 2;
    while (to < c.length - 2) {
      const turn = Math.atan2(c[to + 3] - c[to + 1], c[to + 2] - c[to]) - angle;
      if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > MAX_BEND) break;
      to += 2;
    }
    const dx = c[to] - c[from];
    const dy = c[to + 1] - c[from + 1];
    const slack = Math.hypot(dx, dy) - need;
    if (slack >= 0) {
      const steps = Math.ceil(slack / (need / 2));
      for (let i = 0; i <= steps; i++) {
        const t = 0.5 + ((steps ? i / steps : 0.5) - 0.5) * (slack / (slack + need));
        yield { x: c[from] + dx * t, y: c[from + 1] + dy * t, angle: Math.atan2(dy, dx) };
      }
    }
    from = to;
  }
}
