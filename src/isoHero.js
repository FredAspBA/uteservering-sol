// Husvyn: de riktiga husen runt ett ställe, snett uppifrån, med sina skuggor.
//
// Kameran är ortografisk och kan vridas. Skärmens högerled är alltid 90°
// medurs från dit kameran tittar, som när man själv står på platsen: tittar
// man norrut ligger öster till höger.

import { pointInRings, segmentsCross } from "./geo.js";
import { createSurface, readTheme, shadowOffset, shadowSlope, solidRings, traceRings, traceShadow } from "./shadowShapes.js";

const RADIUS_M = 125; // så långt från stället syns staden på kortaste ledden
const TILT = (43 * Math.PI) / 180; // kamerans vinkel ner mot marken
const RINGS_M = [50, 100];
const SEARCH_M = 700; // hus utanför bilden kan ändå skugga den
const DRAG_DEG_PER_PX = 0.6;
const PATH_BATCH = 12;
const SHADOW_ALPHA = 0.72;

const RAD = Math.PI / 180;
const FLAT = Math.sin(TILT); // hur mycket marken trycks ihop på höjden
const TALL = Math.cos(TILT); // hur mycket en meter hus höjer sig på skärmen

/** @param {HTMLCanvasElement} canvas */
export function createIsoHero(canvas) {
  const theme = readTheme();
  const surface = createSurface(canvas, draw);

  let venue = null;
  let city = null;
  let frame = { sun: null, statuses: ["night"], blocker: null }; // ett läge per sida, se Venue.sides
  let heading = 0; // bäringen kameran tittar åt
  let scene = null; // husen i ritordning för den här vridningen

  /** Rakt framifrån mot fasaden, annars döljs stället av sitt eget hus. */
  const homeHeading = () => (venue?.facing == null ? 0 : (venue.facing + 180) % 360);

  // ---------- Projektion ----------

  function camera(w, h) {
    // Samma skala hela dagen: den beror på fönstret, aldrig på skuggorna.
    const s = Math.min(w / 2 / RADIUS_M, h / 2 / (RADIUS_M * FLAT));
    const [cos, sin] = [Math.cos(heading * RAD), Math.sin(heading * RAD)];
    const cx = w / 2;
    const cy = h * 0.54;
    return {
      s,
      right: [cos, -sin],
      ahead: [sin, cos],
      /** Meter från stället (öster, norr, upp) → skärm. */
      point: (e, n, up = 0) => [cx + (e * cos - n * sin) * s, cy - (e * sin + n * cos) * s * FLAT - up * s * TALL],
      /** Samma sak för marken, som transform. Tar kartans meter direkt. */
      ground: (dpr) => [
        cos * s * dpr,
        -sin * FLAT * s * dpr,
        -sin * s * dpr,
        -cos * FLAT * s * dpr,
        (cx + (-venue.x * cos + venue.y * sin) * s) * dpr,
        (cy + (venue.x * sin + venue.y * cos) * FLAT * s) * dpr,
      ],
    };
  }

  // ---------- Vilka hus, och i vilken ordning ----------

  function buildScene(w, h, cam) {
    const reach = Math.hypot(w / 2, h / 2 / FLAT) / cam.s + 20;
    const near = city.buildings.query(venue.x - reach, venue.y - reach, venue.x + reach, venue.y + reach);
    const houses = [];
    for (const b of near) {
      const house = toHouse(b, cam);
      const [x0, x1, y0, y1] = house.screen;
      if (x1 > 0 && x0 < w && y1 > 0 && y0 < h) houses.push(house);
    }
    return { heading, w, h, houses: backToFront(houses) };
  }

  function toHouse(b, cam) {
    const rings = solidRings(b).map((r) => r.map((v, i) => v - (i % 2 ? venue.y : venue.x)));
    const walls = [];
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    let [left, right] = [Infinity, -Infinity];
    const flat = rings.map((r) => {
      const out = new Float32Array(r.length); // [åt höger, framåt] i meter
      for (let i = 0; i < r.length; i += 2) {
        out[i] = r[i] * cam.right[0] + r[i + 1] * cam.right[1];
        out[i + 1] = r[i] * cam.ahead[0] + r[i + 1] * cam.ahead[1];
        const [x, y] = cam.point(r[i], r[i + 1]);
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y - b.height * cam.s * TALL);
        y1 = Math.max(y1, y);
        left = Math.min(left, out[i]);
        right = Math.max(right, out[i]);
      }
      return out;
    });
    flat.forEach((r, k) => {
      const e = rings[k];
      for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
        // Huset ligger till vänster om väggen. Går den åt höger på skärmen
        // vetter utsidan alltså mot kameran.
        if (r[i] <= r[j]) continue;
        const [ex, ey] = [e[i] - e[j], e[i + 1] - e[j + 1]];
        const len = Math.hypot(ex, ey);
        walls.push({ a: [e[j], e[j + 1]], b: [e[i], e[i + 1]], depth: r[i + 1] + r[j + 1], normal: [ey / len, -ex / len] });
      }
    });
    walls.sort((p, q) => q.depth - p.depth);
    return { building: b, rings, flat, walls, left, right, screen: [x0, x1, y0, y1], hides: hidesVenue(b) };
  }

  /** Skymmer huset stället från kameran? Då ritas det genomskinligt. */
  function hidesVenue(b) {
    const reach = b.height / Math.tan(TILT);
    const [sin, cos] = [Math.sin(heading * RAD), Math.cos(heading * RAD)];
    return [-5, 0, 5].some((side) => {
      const x = venue.x + cos * side;
      const y = venue.y - sin * side;
      const [tx, ty] = [x - sin * reach, y - cos * reach];
      if (pointInRings(tx, ty, b.rings)) return true;
      return b.rings.some((r) => {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (segmentsCross(x, y, tx, ty, r[j], r[j + 1], r[i], r[i + 1])) return true;
        return false;
      });
    });
  }

  // ---------- En bild ----------

  function draw(ctx, w, h, dpr) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, w, h);
    if (!venue) return;
    const cam = camera(w, h);
    const up = frame.sun && frame.sun.altitudeDeg > 0;
    if (city) {
      if (scene?.heading !== heading || scene.w !== w || scene.h !== h) scene = buildScene(w, h, cam);
      drawGround(ctx, w, h, dpr, cam);
      if (up) drawShadows(ctx, w, h, dpr, cam);
      else dim(ctx, w, h, SHADOW_ALPHA);
    }
    ctx.lineJoin = "round";
    drawRings(ctx, cam);
    const ray = up && sunRay(cam, w, h);
    if (ray) drawRay(ctx, ray, 1);
    if (city) {
      const toSun = up && [Math.sin(frame.sun.bearingDeg * RAD), Math.cos(frame.sun.bearingDeg * RAD)];
      for (const house of scene.houses) if (!house.hides) drawHouse(ctx, cam, house, toSun);
      if (ray) drawRay(ctx, ray, 0.3); // anas genom husen
      drawMarker(ctx, cam);
      for (const house of scene.houses) if (house.hides) drawGhost(ctx, cam, house);
    } else {
      drawMarker(ctx, cam);
    }
    drawRingLabels(ctx, cam);
    if (ray) drawSun(ctx, ray);
    drawName(ctx, cam, w);
    drawCompass(ctx, w);
  }

  function dim(ctx, w, h, alpha) {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = theme.shadow;
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  function drawGround(ctx, w, h, dpr, cam) {
    ctx.fillStyle = theme.land;
    ctx.fillRect(0, 0, w, h);
    const reach = Math.hypot(w / 2, h / 2 / FLAT) / cam.s + 20;
    const area = [venue.x - reach, venue.y - reach, venue.x + reach, venue.y + reach];
    const inView = ({ bbox: b }) => b[0] <= area[2] && b[2] >= area[0] && b[1] <= area[3] && b[3] >= area[1];
    ctx.setTransform(...cam.ground(dpr));
    const fill = (list, color) => {
      ctx.fillStyle = color;
      for (const a of list) {
        if (!inView(a)) continue;
        ctx.beginPath();
        traceRings(ctx, a.rings);
        ctx.fill("evenodd");
      }
    };
    fill(city.parks, theme.park);
    ctx.beginPath();
    traceRings(ctx, city.sea);
    ctx.fillStyle = theme.sea;
    ctx.fill("evenodd");
    fill(city.water, theme.sea);
    fill(city.squares, theme.square);
    ctx.lineCap = "round";
    ctx.strokeStyle = theme.street;
    for (const st of city.streets.query(...area)) {
      const c = st.coords;
      ctx.beginPath();
      ctx.moveTo(c[0], c[1]);
      for (let i = 2; i < c.length; i += 2) ctx.lineTo(c[i], c[i + 1]);
      ctx.lineWidth = [0, 14, 10, 6.5, 5, 2][st.class];
      ctx.stroke();
    }
    ctx.beginPath();
    for (const a of city.seatings) if (inView(a)) traceRings(ctx, a.rings);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.muted;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  let shade = null;

  /** Alla skuggor täckande på en egen canvas, sedan ut på marken i ett svep. */
  function drawShadows(ctx, w, h, dpr, cam) {
    const slope = shadowSlope(frame.sun);
    shade ??= document.createElement("canvas");
    if (shade.width !== canvas.width) shade.width = canvas.width;
    if (shade.height !== canvas.height) shade.height = canvas.height;
    const c = shade.getContext("2d");
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, shade.width, shade.height);
    c.setTransform(...cam.ground(dpr));
    c.fillStyle = theme.shadow;
    const reach = Math.hypot(w / 2, h / 2 / FLAT) / cam.s + 20;
    const away = Math.hypot(...slope);
    const pull = Math.min(SEARCH_M, 40 * away) / away;
    const [ox, oy] = [-slope[0] * pull, -slope[1] * pull];
    const near = city.buildings.query(venue.x - reach + Math.min(0, ox), venue.y - reach + Math.min(0, oy), venue.x + reach + Math.max(0, ox), venue.y + reach + Math.max(0, oy));
    for (let i = 0; i < near.length; i += PATH_BATCH) {
      c.beginPath();
      for (const b of near.slice(i, i + PATH_BATCH)) traceShadow(c, solidRings(b), ...shadowOffset(b.height, slope));
      c.fill();
    }
    ctx.globalAlpha = SHADOW_ALPHA;
    ctx.drawImage(shade, 0, 0, w, h);
    ctx.globalAlpha = 1;
  }

  function wallPath(ctx, cam, { a, b }, height) {
    const p = cam.point(a[0], a[1]);
    const q = cam.point(b[0], b[1]);
    const rise = height * cam.s * TALL;
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    ctx.lineTo(q[0], q[1]);
    ctx.lineTo(q[0], q[1] - rise);
    ctx.lineTo(p[0], p[1] - rise);
    ctx.closePath();
  }

  function roofPath(ctx, cam, { rings, building }) {
    ctx.beginPath();
    for (const r of rings) {
      for (let i = 0; i < r.length; i += 2) {
        const [x, y] = cam.point(r[i], r[i + 1], building.height);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
    }
  }

  function drawHouse(ctx, cam, house, toSun) {
    const gold = house.building === frame.blocker;
    const line = gold ? theme.sunStrong : theme.buildingLine;
    ctx.lineWidth = gold ? 1.2 : 0.7;
    ctx.strokeStyle = line;
    for (const wall of house.walls) {
      wallPath(ctx, cam, wall, house.building.height);
      ctx.fillStyle = gold ? theme.sun : theme.building;
      ctx.fill();
      // Mörkare ju mer väggen vänder sig från solen.
      const facing = toSun ? wall.normal[0] * toSun[0] + wall.normal[1] * toSun[1] : -1;
      ctx.globalAlpha = 0.12 + 0.6 * (0.5 - facing / 2);
      ctx.fillStyle = theme.shadow;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    }
    roofPath(ctx, cam, house);
    ctx.fillStyle = theme.building;
    ctx.fill();
    if (gold) {
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = theme.sun;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (!toSun) {
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = theme.shadow;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  }

  function drawGhost(ctx, cam, house) {
    const gold = house.building === frame.blocker;
    ctx.fillStyle = gold ? theme.sun : theme.building;
    ctx.strokeStyle = gold ? theme.sunStrong : theme.buildingLine;
    ctx.lineWidth = gold ? 1.2 : 0.8;
    ctx.globalAlpha = 0.1;
    roofPath(ctx, cam, house);
    ctx.fill();
    ctx.globalAlpha = 0.8;
    ctx.stroke();
    ctx.globalAlpha = 0.45;
    for (const wall of house.walls) {
      wallPath(ctx, cam, wall, house.building.height);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawRings(ctx, cam) {
    const [x, y] = cam.point(0, 0);
    ctx.setLineDash([4, 5]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.muted;
    ctx.globalAlpha = 0.5;
    for (const r of RINGS_M) {
      ctx.beginPath();
      ctx.ellipse(x, y, r * cam.s, r * cam.s * FLAT, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

  function drawRingLabels(ctx, cam) {
    const [x, y] = cam.point(0, 0);
    ctx.font = `500 10.5px ${theme.mono}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const r of RINGS_M) text(ctx, `${r} m`, x + r * cam.s * Math.SQRT1_2, y + r * cam.s * FLAT * Math.SQRT1_2, theme.muted);
  }

  /** Linjen på marken rakt mot solen, så långt den ryms i bilden. */
  function sunRay(cam, w, h) {
    const b = frame.sun.bearingDeg * RAD;
    const [x, y] = cam.point(0, 0);
    const [px, py] = cam.point(Math.sin(b), Math.cos(b));
    const [ux, uy] = [px - x, py - y];
    const EDGE = 20;
    const reach = Math.min((ux > 0 ? w - EDGE - x : x - EDGE) / Math.abs(ux), (uy > 0 ? h - EDGE - y : y - EDGE) / Math.abs(uy));
    return [x, y, x + ux * reach, y + uy * reach];
  }

  function drawRay(ctx, [x0, y0, x1, y1], alpha) {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.sun;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function drawSun(ctx, [, , x, y]) {
    ctx.beginPath();
    ctx.arc(x, y, 12, 0, Math.PI * 2);
    ctx.fillStyle = theme.bg;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = theme.sun;
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const [dx, dy] = [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)];
      ctx.moveTo(x + dx * 6.5, y + dy * 6.5);
      ctx.lineTo(x + dx * 9, y + dy * 9);
    }
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.sun;
    ctx.stroke();
  }

  function drawMarker(ctx, cam) {
    const dot = (x, y, r, status) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = theme[status] ?? theme.night;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = theme.bg;
      ctx.stroke();
    };
    // De andra sidorna som serveringen kan ligga på.
    venue.sides.slice(1).forEach((s, i) => dot(...cam.point(s.x - venue.x, s.y - venue.y), 5, frame.statuses[i + 1]));
    const [x, y] = cam.point(0, 0);
    ctx.beginPath();
    ctx.ellipse(x, y, 13, 13 * FLAT, 0, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.sun;
    ctx.stroke();
    dot(x, y, 6, frame.statuses[0]);
  }

  function text(ctx, string, x, y, color) {
    ctx.lineJoin = "round";
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = theme.bg;
    ctx.globalAlpha = 0.85;
    ctx.strokeText(string, x, y);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.fillText(string, x, y);
  }

  function drawName(ctx, cam, w) {
    const [x, y] = cam.point(0, 0);
    ctx.font = `600 13px ${theme.sans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const half = ctx.measureText(venue.name).width / 2 + 6;
    text(ctx, venue.name, Math.max(half, Math.min(w - half, x)), y + 13 * FLAT + 13, theme.ink);
  }

  function drawCompass(ctx, w) {
    const r = 15;
    const [x, y] = [w - r - 14, r * FLAT + 20];
    const north = -heading * RAD;
    const tip = (angle, radius) => [x + Math.sin(angle) * radius, y - Math.cos(angle) * radius * FLAT];
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * FLAT, 0, 0, Math.PI * 2);
    ctx.fillStyle = theme.bg;
    ctx.globalAlpha = 0.8;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
    ctx.strokeStyle = theme.muted;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(...tip(north, r - 1));
    ctx.lineTo(...tip(north + 2.5, 6));
    ctx.lineTo(...tip(north - 2.5, 6));
    ctx.closePath();
    ctx.fillStyle = theme.ink;
    ctx.fill();
    ctx.font = `600 11px ${theme.sans}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const [nx, ny] = tip(north, r + 9);
    text(ctx, "N", nx, ny, theme.ink);
  }

  // ---------- Vrid ----------

  function turnTo(deg) {
    heading = ((deg % 360) + 360) % 360;
    surface.request();
  }

  // Bara vågräta drag är våra: svep upp och ner ska rulla sidan.
  canvas.style.touchAction = "pan-y";
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (drag || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, heading };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (drag?.id === e.pointerId && venue) turnTo(drag.heading + (e.clientX - drag.x) * DRAG_DEG_PER_PX);
  });
  const release = (e) => {
    if (drag?.id === e.pointerId) drag = null;
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("dblclick", () => turnTo(homeHeading()));
  canvas.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -15, ArrowRight: 15 }[e.key];
    if (!step || !venue) return;
    e.preventDefault();
    turnTo(heading + step);
  });

  document.fonts?.addEventListener("loadingdone", surface.request);

  return {
    setFocus(nextVenue, nextCity) {
      const moved = nextVenue?.id !== venue?.id;
      venue = nextVenue;
      city = nextCity;
      scene = null;
      if (moved) heading = homeHeading();
      surface.request();
    },
    render(next) {
      frame = next;
      surface.request();
    },
    clear() {
      venue = null;
      scene = null;
      surface.request();
    },
  };
}

/**
 * Bakifrån och fram. Ett hus ligger bakom ett annat om det är längre bort där
 * de delar samma lodräta strimma av skärmen; mittpunkter räcker inte för ett
 * långt hus bredvid ett litet.
 */
function backToFront(houses) {
  const far = (h) => Math.max(...h.flat[0].filter((_, i) => i % 2));
  const order = houses.map((h) => ({ h, far: far(h) })).sort((a, b) => b.far - a.far).map((o) => o.h);
  const behind = new Map(order.map((h) => [h, []]));
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const [a, b] = [order[i], order[j]];
      if (a.right <= b.left || b.right <= a.left) continue;
      const [sa, sb] = [a.screen, b.screen];
      if (sa[3] < sb[2] || sb[3] < sa[2]) continue;
      const side = compareDepth(a, b);
      if (side > 0) behind.get(b).push(a);
      else if (side < 0) behind.get(a).push(b);
    }
  }
  const out = [];
  const seen = new Set();
  const visit = (h) => {
    if (seen.has(h)) return;
    seen.add(h);
    behind.get(h).forEach(visit);
    out.push(h);
  };
  order.forEach(visit);
  return out;
}

/** > 0 om a ligger bakom b, < 0 om framför, 0 om de aldrig möts. */
function compareDepth(a, b) {
  const from = Math.max(a.left, b.left);
  const to = Math.min(a.right, b.right);
  for (const t of [0.5, 0.2, 0.8]) {
    const at = from + (to - from) * t;
    const da = depthAt(a.flat, at);
    const db = depthAt(b.flat, at);
    if (da !== null && db !== null) return da - db;
  }
  return 0;
}

/** Husets mitt på djupet längs en lodrät strimma. */
function depthAt(flat, x) {
  let near = Infinity;
  let far = -Infinity;
  for (const r of flat) {
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (r[i] > x === r[j] > x) continue;
      const d = r[j + 1] + ((r[i + 1] - r[j + 1]) * (x - r[j])) / (r[i] - r[j]);
      near = Math.min(near, d);
      far = Math.max(far, d);
    }
  }
  return near > far ? null : (near + far) / 2;
}
