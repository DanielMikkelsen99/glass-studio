/*
 * Glass Studio for Home Assistant
 * https://github.com/DanielMikkelsen99/glass-studio
 *
 * One file, two jobs:
 *  1. The applier runs on every page (loaded with add_extra_js_url). It reads the
 *     signed-in user's Glass Studio settings and writes --gs-* CSS variables that
 *     the "Glass Studio" theme uses for background, blur, tint and accent.
 *  2. <glass-studio-panel> is the "Glass" sidebar panel where the user picks a
 *     background, uploads their own and tunes the glass.
 */
const VERSION = "1.2.0";
const BASE = "/glass_studio";
const THEME_NAME = "Glass Studio";
const USER_KEY = "glass_studio";

const BUILTINS = [
  { id: "aurora", da: "Nordlys", en: "Aurora", lum: 0.297 },
  { id: "sunset", da: "Solnedgang", en: "Sunset", lum: 0.329 },
  { id: "ocean", da: "Hav", en: "Ocean", lum: 0.366 },
  { id: "midnight", da: "Midnat", en: "Midnight", lum: 0.166 },
  { id: "ember", da: "Glød", en: "Ember", lum: 0.209 },
  { id: "forest", da: "Skov", en: "Forest", lum: 0.324 },
  { id: "graphite", da: "Grafit", en: "Graphite", lum: 0.224 },
  { id: "lavender", da: "Lavendel", en: "Lavender", lum: 0.828 },
  { id: "nordic", da: "Fjord", en: "Fjord", lum: 0.834 },
  { id: "peach", da: "Fersken", en: "Peach", lum: 0.873 },
];

const DEFAULTS = {
  linked: false,
  light: { type: "builtin", id: "lavender" },
  dark: { type: "builtin", id: "aurora" },
  blur: 18,
  tint: 0.5,
  saturate: 1.6,
  autoDim: true,
  dim: 0,
  accent: "auto",
  uploads: [],
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clone = (o) => JSON.parse(JSON.stringify(o));
const merge = (s) => ({ ...clone(DEFAULTS), ...(s || {}) });

function bgUrl(sel, thumb = false) {
  if (!sel) return null;
  if (sel.type === "upload") return `/api/image/serve/${encodeURIComponent(sel.id)}/${thumb ? "256x256" : "original"}`;
  if (sel.type === "builtin") return `${BASE}/backgrounds/${sel.id}${thumb ? ".thumb" : ""}.webp?v=${VERSION}`;
  return null;
}

function knownLum(sel, settings) {
  if (!sel) return null;
  if (sel.type === "builtin") return BUILTINS.find((b) => b.id === sel.id)?.lum ?? null;
  return settings.uploads.find((u) => u.id === sel.id)?.lum ?? null;
}

/* ---------- Image analysis: brightness and an accent colour ---------- */

const analysisCache = new Map();

function analyseImage(url) {
  if (analysisCache.has(url)) return analysisCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 64;
        c.height = 36;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 64, 36);
        resolve(analysePixels(ctx.getImageData(0, 0, 64, 36).data));
      } catch (e) {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  analysisCache.set(url, p);
  return p;
}

function analysePixels(d) {
  let lum = 0;
  const px = [];
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const s = max === 0 ? 0 : (max - min) / max;
    let h = 0;
    if (max !== min) {
      if (max === r) h = ((g - b) / (max - min)) % 6;
      else if (max === g) h = (b - r) / (max - min) + 2;
      else h = (r - g) / (max - min) + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    px.push({ h, score: s * max });
  }
  lum /= d.length / 4;
  px.sort((a, b) => b.score - a.score);
  const top = px.slice(0, Math.max(8, Math.round(px.length * 0.12)));
  // Average hue on the circle so reds near 0/360 do not cancel out.
  let x = 0, y = 0, sc = 0;
  for (const p of top) {
    x += Math.cos((p.h * Math.PI) / 180) * p.score;
    y += Math.sin((p.h * Math.PI) / 180) * p.score;
    sc += p.score;
  }
  const hue = (Math.atan2(y, x) * 180) / Math.PI;
  return { lum, hue: (hue + 360) % 360, vivid: sc / top.length };
}

function hslToRgb(h, s, l) {
  s /= 100;
  l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/* ---------- Turning settings into CSS ---------- */

function dimFor(settings, lum, dark) {
  if (!settings.autoDim) return clamp(Number(settings.dim) || 0, -0.7, 0.7);
  if (lum == null) return 0;
  // Negative darkens, positive lightens. Aim for a backdrop the text can sit on.
  if (dark) return lum > 0.32 ? -clamp((lum - 0.32) * 1.15, 0, 0.6) : 0;
  return lum < 0.62 ? clamp((0.62 - lum) * 1.1, 0, 0.6) : 0;
}

function buildCss(settings, dark, analysis, options = {}) {
  const sel = settings.linked ? settings.light : dark ? settings.dark : settings.light;
  const url = bgUrl(sel);
  const lum = analysis?.lum ?? knownLum(sel, settings);
  const dim = dimFor(settings, lum, dark);
  const attach = options.fixed === false ? "" : " fixed";
  const vars = [];
  if (url) {
    const ov = dim < 0 ? `rgb(0 0 0 / ${(-dim).toFixed(3)})` : `rgb(255 255 255 / ${dim.toFixed(3)})`;
    vars.push(
      `--gs-background: linear-gradient(${ov}, ${ov})${attach}, center / cover no-repeat${attach} url("${url}")`
    );
  }
  vars.push(`--gs-blur: ${clamp(Number(settings.blur), 0, 60)}px`);
  vars.push(`--gs-tint: ${clamp(Number(settings.tint), 0, 1)}`);
  vars.push(`--gs-saturate: ${clamp(Number(settings.saturate), 1, 2.5)}`);

  let rgb = null, soft = null;
  if (settings.accent === "auto" && analysis && analysis.vivid > 0.12) {
    rgb = hslToRgb(analysis.hue, 64, dark ? 70 : 52);
    soft = hslToRgb(analysis.hue, 60, dark ? 28 : 86);
  } else if (settings.accent && settings.accent.startsWith("#")) {
    rgb = hexToRgb(settings.accent);
    if (rgb) soft = rgb.map((c) => Math.round(dark ? c * 0.4 : c + (255 - c) * 0.7));
  }
  if (rgb) {
    vars.push(`--gs-accent: rgb(${rgb.join(", ")})`);
    vars.push(`--gs-accent-soft: rgb(${soft.join(", ")})`);
  }
  return { vars, rgb, dim, lum };
}

/* ---------- The applier (runs once per window) ---------- */

class GlassApplier {
  constructor() {
    this.settings = merge();
    this.hass = null;
    this.dark = null;
    this.theme = null;
    this.listeners = new Set();
    this.loaded = false;
    this.style = document.createElement("style");
    this.style.id = "glass-studio-vars";
    document.head.appendChild(this.style);
    try {
      this.channel = new BroadcastChannel("glass-studio");
      this.channel.onmessage = (e) => this.setSettings(e.data, false);
    } catch (e) {
      this.channel = null;
    }
    this._waitForHass();
  }

  _root() {
    return document.querySelector("home-assistant");
  }

  _waitForHass(delay = 200) {
    const hass = this._root()?.hass;
    if (hass?.connection && hass.user) {
      this._attach(hass);
    } else {
      setTimeout(() => this._waitForHass(Math.min(delay * 1.5, 3000)), delay);
    }
  }

  async _attach(hass) {
    this.hass = hass;
    await this._load();
    // Theme / dark mode / reconnects replace the hass object; check cheaply.
    setInterval(() => this._tick(), 1200);
    this._tick(true);
  }

  async _load() {
    const conn = this.hass.connection;
    try {
      const r = await conn.sendMessagePromise({ type: "frontend/get_user_data", key: USER_KEY });
      this.settings = merge(r?.value);
    } catch (e) {
      this.settings = merge();
    }
    this.loaded = true;
    try {
      await conn.subscribeMessage((msg) => {
        if (msg && "value" in msg) this.setSettings(merge(msg.value), false);
      }, { type: "frontend/subscribe_user_data", key: USER_KEY });
    } catch (e) {
      /* Older cores: other devices pick up changes on next load. */
    }
    this._emit();
  }

  _tick(force = false) {
    const hass = this._root()?.hass;
    if (hass) this.hass = hass;
    if (!this.hass) return;
    const dark = !!this.hass.themes?.darkMode;
    const theme = this.activeTheme();
    if (force || dark !== this.dark || theme !== this.theme) {
      this.dark = dark;
      this.theme = theme;
      this.apply();
    }
  }

  activeTheme() {
    const h = this.hass;
    const sel = h?.selectedTheme?.theme;
    if (sel && sel !== "default") return sel;
    return h?.themes?.default_theme || "default";
  }

  isGlassActive() {
    return this.activeTheme() === THEME_NAME;
  }

  async apply() {
    const s = this.settings;
    const dark = !!this.dark;
    const sel = s.linked ? s.light : dark ? s.dark : s.light;
    const url = bgUrl(sel);
    const token = (this._applyToken = (this._applyToken || 0) + 1);
    // First paint straight away with what we know, then refine with analysis.
    this._write(buildCss(s, dark, null));
    const analysis = url ? await analyseImage(url) : null;
    if (token !== this._applyToken) return;
    this.lastAnalysis = analysis;
    this._write(buildCss(s, dark, analysis));
    this._emit();
  }

  _write({ vars, rgb }) {
    let css = `:root{${vars.join(";")}}`;
    // HA derives --rgb-primary-color from hex values only; ours come from variables.
    if (rgb && this.isGlassActive()) {
      css += `:root{--rgb-primary-color:${rgb.join(",")} !important;--rgb-accent-color:${rgb.join(",")} !important;--rgb-state-active-color:${rgb.join(",")} !important}`;
    }
    this.style.textContent = css;
  }

  setSettings(next, broadcast = true) {
    this.settings = merge(next);
    if (broadcast && this.channel) this.channel.postMessage(this.settings);
    this.apply();
    this._emit();
  }

  async save(next) {
    this.setSettings(next);
    clearTimeout(this._saveTimer);
    return new Promise((resolve) => {
      this._saveTimer = setTimeout(async () => {
        try {
          await this.hass.connection.sendMessagePromise({
            type: "frontend/set_user_data",
            key: USER_KEY,
            value: this.settings,
          });
          resolve(true);
        } catch (e) {
          console.error("Glass Studio: could not save settings", e);
          resolve(false);
        }
      }, 350);
    });
  }

  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _emit() {
    for (const fn of this.listeners) {
      try {
        fn(this);
      } catch (e) {
        console.error(e);
      }
    }
  }
}

/* ---------- Glass layer inside cards (what card-mod used to do for the theme) ----------
 * One shared stylesheet is adopted into the shadow root of every ha-card (and
 * Bubble Card). Every value comes from a --gs-* variable that only the Glass
 * Studio theme defines, so other themes fall back to Home Assistant's own look.
 * Rules have no !important: a card's own card_mod styles still win.
 */
const GLASS_LAYERS = {
  "ha-card": `
    :host {
      background: var(--gs-host-background, var(--ha-card-background, var(--card-background-color, white)));
      backdrop-filter: var(--gs-host-filter, var(--ha-card-backdrop-filter, none));
      -webkit-backdrop-filter: var(--gs-host-filter, var(--ha-card-backdrop-filter, none));
      isolation: var(--gs-isolation, auto);
    }
    :host::before {
      content: "";
      position: absolute;
      inset: 0;
      z-index: -1;
      border-radius: inherit;
      pointer-events: none;
      background: var(--gs-layer-background, transparent);
      backdrop-filter: var(--gs-layer-filter, none);
      -webkit-backdrop-filter: var(--gs-layer-filter, none);
    }
    :host(.text-only), :host(.gs-plain) {
      background: transparent;
      box-shadow: none;
      border-color: transparent;
    }
    :host(.text-only)::before, :host(.gs-plain)::before { content: none; }
  `,
  "bubble-card": `
    .bubble-container {
      backdrop-filter: var(--gs-layer-filter, none);
      -webkit-backdrop-filter: var(--gs-layer-filter, none);
    }
  `,
};
// Cards whose ha-card is a bare label, not a surface.
const PLAIN_HOSTS = new Set(["HUI-HEADING-CARD", "MUSHROOM-TITLE-CARD", "MUSHROOM-CHIPS-CARD", "BUBBLE-CARD"]);

function installGlassLayers() {
  if (window.__glassStudioLayers) return;
  window.__glassStudioLayers = true;
  let supported = true;
  try {
    new CSSStyleSheet().replaceSync("a{}");
  } catch (e) {
    supported = false; // very old browsers: the theme's native glass is used instead
  }
  if (!supported) return;
  for (const [tag, css] of Object.entries(GLASS_LAYERS)) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    const adopt = (el) => {
      const root = el.shadowRoot;
      if (!root || root.adoptedStyleSheets.includes(sheet)) return;
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      if (tag === "ha-card") {
        const host = el.getRootNode()?.host;
        if (host && PLAIN_HOSTS.has(host.tagName)) el.classList.add("gs-plain");
        // ha-card needs a positioned box for the layer; keep the card's own if it has one.
        if (getComputedStyle(el).position === "static") el.style.position = "relative";
      }
    };
    customElements.whenDefined(tag).then(() => {
      const cls = customElements.get(tag);
      const proto = cls.prototype;
      if (proto.__gsPatched) return;
      proto.__gsPatched = true;
      const orig = proto.connectedCallback;
      proto.connectedCallback = function (...args) {
        const r = orig ? orig.apply(this, args) : undefined;
        // Lit creates the shadow root in connectedCallback; render may finish a tick later.
        adopt(this);
        if (!this.shadowRoot) Promise.resolve().then(() => adopt(this));
        return r;
      };
      // Cards already on screen before the patch.
      const walk = (root) => {
        for (const el of root.querySelectorAll("*")) {
          if (el.localName === tag) adopt(el);
          if (el.shadowRoot) walk(el.shadowRoot);
        }
      };
      walk(document);
    });
  }
}

if (!window.__glassStudio) {
  window.__glassStudio = new GlassApplier();
  installGlassLayers();
  console.info(
    `%c GLASS STUDIO %c v${VERSION} `,
    "background:linear-gradient(90deg,#7b5cff,#1fb5c9);color:#fff;border-radius:4px 0 0 4px;padding:2px 4px",
    "background:#222;color:#fff;border-radius:0 4px 4px 0;padding:2px 4px"
  );
}

/* ---------- Text ---------- */

const T = {
  da: {
    title: "Glass",
    subtitle: "Vælg baggrund og finjustér glasset. Gælder kun for din bruger.",
    light: "Lys tilstand",
    dark: "Mørk tilstand",
    linked: "Samme baggrund i lys og mørk",
    backgrounds: "Baggrunde",
    yours: "Dine billeder",
    upload: "Upload billede",
    uploading: "Uploader…",
    uploadFailed: "Upload mislykkedes",
    remove: "Fjern",
    glass: "Glas",
    blur: "Sløring",
    tint: "Glassets tæthed",
    saturate: "Farvemætning bag glasset",
    readability: "Læsbarhed",
    autoDim: "Tilpas baggrunden automatisk, så teksten altid kan læses",
    dim: "Mørkere ← → Lysere",
    accent: "Accentfarve",
    accentAuto: "Følg baggrunden",
    accentTheme: "Temaets standard",
    accentCustom: "Vælg selv",
    themeOff: (t) => `Du bruger lige nu temaet “${t}”. Baggrund og glas her virker kun med temaet “${THEME_NAME}”.`,
    useTheme: "Brug Glass Studio på denne enhed",
    reset: "Nulstil",
    saved: "Gemt",
    preview: "Forhåndsvisning",
    living: "Stue",
    lights: "3 lys tændt",
    temp: "Temperatur",
    editing: "Redigerer",
    dashTitle: "Dashboards med egen baggrund",
    dashIntro: "Disse dashboards har deres egen baggrund, som skjuler din Glass-baggrund.",
    dashViews: (n) => (n === 1 ? "1 visning" : `${n} visninger`),
    dashWhole: "hele dashboardet",
    dashFix: "Brug Glass",
    dashFixAll: "Brug Glass på alle",
    dashUndo: "Fortryd",
    dashUndoText: "Glass-baggrunden bruges nu her. Den gamle baggrund er gemt.",
    dashAdmin: "Kun en administrator kan ændre dashboards. Bed en administrator om at åbne Glass og trykke “Brug Glass”.",
    dashError: "Kunne ikke gemme dashboardet",
  },
  en: {
    title: "Glass",
    subtitle: "Pick a background and fine-tune the glass. Applies to your user only.",
    light: "Light mode",
    dark: "Dark mode",
    linked: "Same background in light and dark",
    backgrounds: "Backgrounds",
    yours: "Your images",
    upload: "Upload image",
    uploading: "Uploading…",
    uploadFailed: "Upload failed",
    remove: "Remove",
    glass: "Glass",
    blur: "Blur",
    tint: "Glass density",
    saturate: "Colour boost behind glass",
    readability: "Readability",
    autoDim: "Adjust the background automatically so text stays readable",
    dim: "Darker ← → Lighter",
    accent: "Accent colour",
    accentAuto: "Follow background",
    accentTheme: "Theme default",
    accentCustom: "Custom",
    themeOff: (t) => `You are using the theme “${t}”. Background and glass here only work with the “${THEME_NAME}” theme.`,
    useTheme: "Use Glass Studio on this device",
    reset: "Reset",
    saved: "Saved",
    preview: "Preview",
    living: "Living room",
    lights: "3 lights on",
    temp: "Temperature",
    editing: "Editing",
    dashTitle: "Dashboards with their own background",
    dashIntro: "These dashboards set their own background, which hides your Glass background.",
    dashViews: (n) => (n === 1 ? "1 view" : `${n} views`),
    dashWhole: "whole dashboard",
    dashFix: "Use Glass",
    dashFixAll: "Use Glass on all",
    dashUndo: "Undo",
    dashUndoText: "The Glass background is used here now. The old background is saved.",
    dashAdmin: "Only an administrator can change dashboards. Ask an administrator to open Glass and tap “Use Glass”.",
    dashError: "Could not save the dashboard",
  },
};

/* ---------- Upload helpers ---------- */

async function prepareUpload(file) {
  // Downscale large photos before upload: faster dashboards and less storage.
  const bitmap = await createImageBitmap(file);
  const max = 2560;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale), h = Math.round(bitmap.height * scale);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.drawImage(bitmap, 0, 0, w, h);
  const small = document.createElement("canvas");
  small.width = 64;
  small.height = 36;
  small.getContext("2d").drawImage(c, 0, 0, 64, 36);
  const analysis = analysePixels(small.getContext("2d").getImageData(0, 0, 64, 36).data);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
  const name = (file.name || "background").replace(/\.[^.]+$/, "") + ".jpg";
  return { blob, name, analysis };
}

/* ---------- Dashboards that override the theme background ---------- */

const BACKUP_KEY = "glass_studio_backgrounds";
const viewKey = (v, i) => (v && v.path ? `path:${v.path}` : `index:${i}`);

async function scanDashboards(hass) {
  let list = [];
  try {
    list = await hass.callWS({ type: "lovelace/dashboards/list" });
  } catch (e) {
    list = [];
  }
  const targets = [{ url_path: null, title: hass.localize?.("panel.states") || "Overview", mode: "storage" }]
    .concat(list.filter((d) => d.mode !== "yaml"));
  const found = [];
  for (const d of targets) {
    let config;
    try {
      config = await hass.callWS({ type: "lovelace/config", url_path: d.url_path, force: false });
    } catch (e) {
      continue; // auto-generated or unreadable
    }
    if (!config || config.strategy || !Array.isArray(config.views)) continue;
    const views = config.views
      .map((v, i) => ({ i, title: v.title || v.path || `#${i + 1}`, has: v.background != null && v.background !== "" }))
      .filter((v) => v.has);
    const top = config.background != null && config.background !== "";
    if (views.length || top) found.push({ url_path: d.url_path, title: d.title || d.url_path || "Overview", views, top });
  }
  return found;
}

async function readBackups(hass) {
  try {
    const r = await hass.connection.sendMessagePromise({ type: "frontend/get_user_data", key: BACKUP_KEY });
    return r?.value || {};
  } catch (e) {
    return {};
  }
}

async function writeBackups(hass, value) {
  await hass.connection.sendMessagePromise({ type: "frontend/set_user_data", key: BACKUP_KEY, value });
}

async function useGlassOn(hass, url_path) {
  const config = await hass.callWS({ type: "lovelace/config", url_path, force: true });
  const saved = { top: config.background ?? null, views: {}, at: new Date().toISOString() };
  const next = { ...config, views: config.views.map((v, i) => {
    if (v.background == null) return v;
    saved.views[viewKey(v, i)] = v.background;
    const { background, ...rest } = v;
    return rest;
  }) };
  delete next.background;
  const backups = await readBackups(hass);
  backups[url_path ?? "_default"] = saved;
  await writeBackups(hass, backups);
  await hass.callWS({ type: "lovelace/config/save", url_path, config: next });
}

async function undoGlassOn(hass, url_path) {
  const backups = await readBackups(hass);
  const key = url_path ?? "_default";
  const saved = backups[key];
  if (!saved) return;
  const config = await hass.callWS({ type: "lovelace/config", url_path, force: true });
  const next = { ...config, views: config.views.map((v, i) => {
    const bg = saved.views[viewKey(v, i)];
    return bg != null ? { ...v, background: bg } : v;
  }) };
  if (saved.top != null) next.background = saved.top;
  await hass.callWS({ type: "lovelace/config/save", url_path, config: next });
  delete backups[key];
  await writeBackups(hass, backups);
}

/* ---------- The panel ---------- */

class GlassStudioPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._editing = null;
    this._busy = false;
    this._error = "";
    this._dash = null; // { items, backups, busy, error }
  }

  set hass(h) {
    const first = !this._hass;
    this._hass = h;
    if (first) this._render();
    else this._refreshHeader();
  }
  get hass() {
    return this._hass;
  }
  set narrow(n) {
    this._narrow = n;
    this._refreshHeader();
  }
  set panel(p) {
    this._panel = p;
  }

  connectedCallback() {
    this._off = window.__glassStudio.on(() => (this._dragging ? this._live() : this._render()));
    this._render();
    this._scan();
  }

  async _scan() {
    if (!this._hass) return setTimeout(() => this._scan(), 300);
    const [items, backups] = await Promise.all([scanDashboards(this._hass), readBackups(this._hass)]);
    this._dash = { items, backups, busy: null, error: "" };
    this._render();
  }

  async _dashAction(kind, url_path) {
    const t = this.t;
    this._dash.busy = url_path ?? "_default";
    this._dash.error = "";
    this._render();
    try {
      if (kind === "fix") await useGlassOn(this._hass, url_path);
      else if (kind === "undo") await undoGlassOn(this._hass, url_path);
      else if (kind === "all") for (const d of this._dash.items) await useGlassOn(this._hass, d.url_path);
    } catch (e) {
      console.error("Glass Studio dashboard", e);
      this._dash.error = `${t.dashError}: ${e.message || e.code || e}`;
    }
    await this._scan();
  }

  _dashCard() {
    const d = this._dash;
    if (!d) return "";
    const t = this.t;
    const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const keyOf = (u) => u ?? "_default";
    const undoKeys = Object.keys(d.backups || {}).filter((k) => !d.items.some((i) => keyOf(i.url_path) === k));
    if (!d.items.length && !undoKeys.length && !d.error) return "";
    const admin = !!this._hass.user?.is_admin;
    const rows = d.items.map((i) => {
      const parts = [];
      if (i.top) parts.push(t.dashWhole);
      if (i.views.length) parts.push(t.dashViews(i.views.length));
      const busy = d.busy === keyOf(i.url_path);
      return `<div class="drow"><div><b>${esc(i.title)}</b><span class="muted">${esc(parts.join(" · "))}</span></div>
        ${admin ? `<button data-dash="fix" data-url="${esc(keyOf(i.url_path))}" ${d.busy ? "disabled" : ""}>${busy ? "…" : t.dashFix}</button>` : ""}</div>`;
    }).join("");
    const undo = undoKeys.map((k) => `<div class="drow"><div><b>${esc(k === "_default" ? "Overview" : k)}</b><span class="muted">${t.dashUndoText}</span></div>
        ${admin ? `<button class="ghost" data-dash="undo" data-url="${esc(k)}" ${d.busy ? "disabled" : ""}>${d.busy === k ? "…" : t.dashUndo}</button>` : ""}</div>`).join("");
    return `<div class="card full">
      <h2>${t.dashTitle}</h2>
      ${d.items.length ? `<p class="sub">${t.dashIntro}</p>` : ""}
      ${!admin && d.items.length ? `<p class="sub" style="margin-top:6px">${t.dashAdmin}</p>` : ""}
      <div class="dlist">${rows}${undo}</div>
      ${admin && d.items.length > 1 ? `<div class="foot"><span></span><button data-dash="all" ${d.busy ? "disabled" : ""}>${t.dashFixAll}</button></div>` : ""}
      ${d.error ? `<div class="err">${esc(d.error)}</div>` : ""}
    </div>`;
  }
  disconnectedCallback() {
    this._off?.();
  }

  get t() {
    const lang = (this._hass?.locale?.language || this._hass?.language || "en").slice(0, 2);
    return T[lang] || T.en;
  }

  get app() {
    return window.__glassStudio;
  }

  _mode() {
    if (this._editing) return this._editing;
    return this.app.dark ? "dark" : "light";
  }

  _update(patch) {
    const next = { ...this.app.settings, ...patch };
    this.app.save(next);
  }

  _select(sel) {
    const s = this.app.settings;
    if (s.linked) this._update({ light: sel, dark: sel });
    else this._update({ [this._mode()]: sel });
  }

  async _upload(file) {
    if (!file) return;
    this._busy = true;
    this._error = "";
    this._render();
    try {
      const { blob, name, analysis } = await prepareUpload(file);
      const fd = new FormData();
      fd.append("file", blob, name);
      const res = await this._hass.fetchWithAuth("/api/image/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error(`${res.status}`);
      const item = await res.json();
      const uploads = [...this.app.settings.uploads, { id: item.id, name: item.name || name, lum: Number(analysis.lum.toFixed(3)) }];
      const sel = { type: "upload", id: item.id };
      const s = this.app.settings;
      this._update(s.linked ? { uploads, light: sel, dark: sel } : { uploads, [this._mode()]: sel });
    } catch (e) {
      console.error("Glass Studio upload", e);
      this._error = `${this.t.uploadFailed} (${e.message})`;
    }
    this._busy = false;
    this._render();
  }

  async _removeUpload(id) {
    const s = this.app.settings;
    const uploads = s.uploads.filter((u) => u.id !== id);
    const patch = { uploads };
    for (const m of ["light", "dark"]) {
      if (s[m]?.type === "upload" && s[m].id === id) patch[m] = clone(DEFAULTS[m]);
    }
    this._update(patch);
    try {
      await this._hass.callWS({ type: "image/delete", image_id: id });
    } catch (e) {
      /* Already gone, or not allowed for this user: the setting is removed anyway. */
    }
  }

  _useTheme() {
    const root = document.querySelector("home-assistant");
    (root || this).dispatchEvent(
      new CustomEvent("settheme", { detail: { theme: THEME_NAME }, bubbles: true, composed: true })
    );
    setTimeout(() => this.app._tick(true), 400);
  }

  _refreshHeader() {
    const btn = this.shadowRoot.querySelector("ha-menu-button");
    if (btn) {
      btn.hass = this._hass;
      btn.narrow = this._narrow;
    }
  }

  _css() {
    return `
      :host { display:block; min-height:100vh; background: var(--lovelace-background, var(--primary-background-color)); color: var(--primary-text-color); font-family: var(--ha-font-family-body, Roboto, sans-serif); }
      .top { position:sticky; top:0; z-index:3; display:flex; align-items:center; gap:8px; height:var(--header-height,56px); padding:0 12px; background: var(--app-header-background-color); backdrop-filter: var(--app-header-backdrop-filter, blur(14px)); -webkit-backdrop-filter: var(--app-header-backdrop-filter, blur(14px)); color: var(--app-header-text-color, var(--primary-text-color)); }
      .top h1 { font-size: 20px; font-weight: 500; margin:0; flex:1; }
      .wrap { max-width: 1100px; margin: 0 auto; padding: 16px; display:grid; gap:16px; grid-template-columns: minmax(0,1fr) minmax(0,1fr); align-items:start; }
      @media (max-width: 860px) { .wrap { grid-template-columns: 1fr; } }
      .card { position:relative; border-radius: var(--ha-card-border-radius, 20px); background: var(--ha-card-background, var(--card-background-color)); backdrop-filter: var(--ha-card-backdrop-filter, none); -webkit-backdrop-filter: var(--ha-card-backdrop-filter, none); border: var(--ha-card-border-width, 1px) solid var(--ha-card-border-color, var(--divider-color)); box-shadow: var(--ha-card-box-shadow, none); padding: 16px; }
      .full { grid-column: 1 / -1; }
      h2 { font-size: 15px; font-weight: 600; margin: 0 0 12px; letter-spacing: .01em; }
      p.sub { margin: 0; color: var(--secondary-text-color); font-size: 14px; }
      .banner { display:flex; gap:12px; align-items:center; flex-wrap:wrap; }
      .banner p { margin:0; flex:1; min-width: 220px; font-size:14px; }
      button { font: inherit; cursor:pointer; border:0; border-radius: 12px; padding: 9px 14px; background: var(--primary-color); color: var(--text-primary-color, #fff); font-weight: 500; }
      button.ghost { background: var(--gs-control, rgb(127 127 127 / 0.14)); color: var(--primary-text-color); }
      .seg { display:inline-flex; padding:3px; border-radius: 12px; background: rgb(127 127 127 / 0.16); gap:3px; }
      .seg button { background: transparent; color: var(--primary-text-color); padding: 7px 12px; border-radius: 9px; font-size: 14px; }
      .seg button.on { background: var(--ha-card-background, #fff); box-shadow: 0 1px 4px rgb(0 0 0 / .15); }
      .seg button:disabled { opacity:.45; cursor:default; }
      .row { display:flex; align-items:center; gap:12px; margin: 10px 0; flex-wrap: wrap; }
      .row label { flex:1; font-size:14px; min-width: 160px; }
      .grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 10px; }
      .tile { position:relative; aspect-ratio: 16/10; border-radius: 14px; overflow:hidden; cursor:pointer; background: rgb(127 127 127 / .2) center / cover no-repeat; outline: 2px solid transparent; outline-offset: 2px; transition: transform .15s ease, outline-color .15s ease; border:0; padding:0; }
      .tile:hover { transform: translateY(-1px); }
      .tile.sel { outline-color: var(--primary-color); }
      .tile span.name { position:absolute; left:6px; bottom:6px; font-size:12px; font-weight:600; color:#fff; text-shadow: 0 1px 3px rgb(0 0 0 / .6); }
      .tile .x { position:absolute; top:5px; right:5px; width:24px; height:24px; border-radius:50%; padding:0; background: rgb(0 0 0 / .55); color:#fff; font-size:14px; line-height:24px; }
      .tile.add { display:flex; align-items:center; justify-content:center; flex-direction:column; gap:4px; font-size:13px; color: var(--primary-text-color); background: rgb(127 127 127 / .12); border: 1.5px dashed rgb(127 127 127 / .5); }
      .tile.add .plus { font-size: 26px; line-height: 1; }
      .err { color: var(--error-color); font-size: 13px; margin-top: 8px; }
      .slider { margin: 12px 0 14px; }
      .sl-head { display:flex; justify-content:space-between; align-items:baseline; gap:12px; font-size:14px; margin-bottom: 4px; }
      input[type=range] { width: 100%; margin: 0; accent-color: var(--primary-color); }
      .val { font-variant-numeric: tabular-nums; color: var(--secondary-text-color); font-size: 13px; white-space: nowrap; }
      .row label { min-width: 0; }
      .dlist { display:grid; gap:8px; margin-top: 12px; }
      .drow { display:flex; align-items:center; justify-content:space-between; gap:12px; padding: 10px 12px; border-radius: 14px; background: rgb(127 127 127 / .1); }
      .drow b { display:block; font-size:14px; font-weight:600; }
      .drow .muted { display:block; margin-top:2px; }
      .drow button { flex:none; }
      button:disabled { opacity:.5; cursor:default; }
      .switch { position:relative; width:44px; height:26px; flex:none; }
      .switch input { opacity:0; width:100%; height:100%; margin:0; position:absolute; cursor:pointer; z-index:1; }
      .switch span { position:absolute; inset:0; border-radius: 13px; background: rgb(127 127 127 / .35); transition: background .15s; }
      .switch span::after { content:""; position:absolute; top:3px; left:3px; width:20px; height:20px; border-radius:50%; background:#fff; box-shadow: 0 1px 3px rgb(0 0 0 / .3); transition: transform .15s; }
      .switch input:checked + span { background: var(--primary-color); }
      .switch input:checked + span::after { transform: translateX(18px); }
      .preview { position:relative; border-radius: 16px; overflow:hidden; min-height: 220px; background: var(--pv-bg) ; display:grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 14px; align-content: start; }
      .pv { border-radius: 16px; padding: 12px; background: var(--pv-surface); backdrop-filter: blur(var(--pv-blur)) saturate(var(--pv-sat)); -webkit-backdrop-filter: blur(var(--pv-blur)) saturate(var(--pv-sat)); border: .5px solid var(--ha-card-border-color); box-shadow: var(--ha-card-box-shadow); color: var(--primary-text-color); font-size: 13px; }
      .pv b { display:block; font-size: 14px; margin-bottom: 2px; }
      .pv .big { font-size: 26px; font-weight: 600; }
      .pv .chip { display:inline-block; margin-top:8px; padding: 4px 10px; border-radius: 10px; background: var(--primary-color); color:#fff; font-size: 12px; }
      .pv.wide { grid-column: 1 / -1; display:flex; gap:10px; align-items:center; }
      .dot { width: 34px; height: 34px; border-radius: 50%; background: var(--primary-color); opacity:.9; flex:none; }
      .accentrow { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
      input[type=color] { width: 42px; height: 34px; border: 0; padding:0; background: none; cursor:pointer; }
      .foot { display:flex; justify-content: space-between; align-items:center; gap:8px; margin-top: 8px; }
      .muted { color: var(--secondary-text-color); font-size: 12px; }
    `;
  }

  _render() {
    if (!this._hass || !this.app) return;
    const t = this.t;
    const s = this.app.settings;
    const mode = this._mode();
    const darkNow = !!this.app.dark;
    const sel = s.linked ? s.light : s[mode];
    const isSel = (x) => sel && sel.type === x.type && sel.id === x.id;
    const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

    // Preview: same maths as the live page, but for the mode being edited.
    const pvAnalysis = mode === (darkNow ? "dark" : "light") ? this.app.lastAnalysis : null;
    const pv = buildCss({ ...s, linked: false, light: sel, dark: sel }, mode === "dark", pvAnalysis, { fixed: false });
    const pvBg = (pv.vars.find((v) => v.startsWith("--gs-background:")) || "").replace("--gs-background:", "").trim();
    const surface = mode === "dark"
      ? `rgb(22 24 36 / ${(0.12 + s.tint * 0.46).toFixed(3)})`
      : `rgb(255 255 255 / ${(0.16 + s.tint * 0.44).toFixed(3)})`;
    const pvText = mode === "dark" ? "rgb(255 255 255 / .95)" : "rgb(17 20 38 / .94)";
    const glassOn = this.app.isGlassActive();

    const builtinTiles = BUILTINS.map((b) => {
      const x = { type: "builtin", id: b.id };
      return `<button class="tile ${isSel(x) ? "sel" : ""}" data-builtin="${b.id}" style="background-image:url('${bgUrl(x, true)}')" title="${esc(b[t === T.da ? "da" : "en"])}"><span class="name">${esc(b[t === T.da ? "da" : "en"])}</span></button>`;
    }).join("");
    const uploadTiles = s.uploads.map((u) => {
      const x = { type: "upload", id: u.id };
      return `<div class="tile ${isSel(x) ? "sel" : ""}" data-upload="${esc(u.id)}" role="button" tabindex="0" style="background-image:url('${bgUrl(x, true)}')" title="${esc(u.name)}"><button class="x" data-remove="${esc(u.id)}" title="${t.remove}">✕</button></div>`;
    }).join("");

    const accentMode = s.accent === "auto" ? "auto" : s.accent === "theme" ? "theme" : "custom";
    const pct = (v) => `${Math.round(v * 100)}%`;

    this.shadowRoot.innerHTML = `
      <style>${this._css()}</style>
      <div class="top"><ha-menu-button></ha-menu-button><h1>${t.title}</h1><span class="muted">v${VERSION}</span></div>
      <div class="wrap">
        ${glassOn ? "" : `<div class="card full banner"><p>${esc(t.themeOff(this.app.activeTheme()))}</p><button id="useTheme">${t.useTheme}</button></div>`}
        ${this._dashCard()}
        <div class="card">
          <h2>${t.preview}</h2>
          <div class="preview" style="--pv-bg:${esc(pvBg || "var(--lovelace-background)")};--pv-surface:${surface};--pv-blur:${s.blur}px;--pv-sat:${s.saturate};--primary-text-color:${pvText};--secondary-text-color:${pvText}">
            <div class="pv"><b>${t.living}</b>${t.lights}<br><span class="chip">On</span></div>
            <div class="pv"><b>${t.temp}</b><span class="big">21,4°</span></div>
            <div class="pv wide"><div class="dot"></div><div><b>Glass Studio</b>${esc(t.subtitle)}</div></div>
          </div>
          <div class="foot">
            <div class="seg">
              <button data-mode="light" class="${mode === "light" ? "on" : ""}" ${s.linked ? "disabled" : ""}>☀ ${t.light}</button>
              <button data-mode="dark" class="${mode === "dark" ? "on" : ""}" ${s.linked ? "disabled" : ""}>☾ ${t.dark}</button>
            </div>
          </div>
          <div class="row"><label>${t.linked}</label><div class="switch"><input type="checkbox" id="linked" ${s.linked ? "checked" : ""}><span></span></div></div>
        </div>

        <div class="card">
          <h2>${t.glass}</h2>
          <div class="slider"><div class="sl-head"><label for="blur">${t.blur}</label><span class="val" data-val="blur">${s.blur}px</span></div><input type="range" id="blur" min="0" max="40" step="1" value="${s.blur}"></div>
          <div class="slider"><div class="sl-head"><label for="tint">${t.tint}</label><span class="val" data-val="tint">${pct(s.tint)}</span></div><input type="range" id="tint" min="0" max="1" step="0.01" value="${s.tint}"></div>
          <div class="slider"><div class="sl-head"><label for="saturate">${t.saturate}</label><span class="val" data-val="saturate">${pct(s.saturate)}</span></div><input type="range" id="saturate" min="1" max="2.5" step="0.05" value="${s.saturate}"></div>
          <h2 style="margin-top:18px">${t.readability}</h2>
          <div class="row"><label>${t.autoDim}</label><div class="switch"><input type="checkbox" id="autoDim" ${s.autoDim ? "checked" : ""}><span></span></div></div>
          ${s.autoDim ? "" : `<div class="slider"><div class="sl-head"><label for="dim">${t.dim}</label><span class="val" data-val="dim">${Math.round(s.dim * 100)}</span></div><input type="range" id="dim" min="-0.7" max="0.7" step="0.01" value="${s.dim}"></div>`}
          <h2 style="margin-top:18px">${t.accent}</h2>
          <div class="accentrow">
            <div class="seg">
              <button data-accent="auto" class="${accentMode === "auto" ? "on" : ""}">${t.accentAuto}</button>
              <button data-accent="theme" class="${accentMode === "theme" ? "on" : ""}">${t.accentTheme}</button>
              <button data-accent="custom" class="${accentMode === "custom" ? "on" : ""}">${t.accentCustom}</button>
            </div>
            ${accentMode === "custom" ? `<input type="color" id="accentColor" value="${esc(s.accent)}">` : ""}
          </div>
          <div class="foot"><span class="muted"></span><button class="ghost" id="reset">${t.reset}</button></div>
        </div>

        <div class="card full">
          <h2>${t.backgrounds}${s.linked ? "" : ` · ${t.editing}: ${mode === "dark" ? t.dark : t.light}`}</h2>
          <div class="grid">${builtinTiles}</div>
          <h2 style="margin-top:18px">${t.yours}</h2>
          <div class="grid">
            ${uploadTiles}
            <label class="tile add" ${this._busy ? 'aria-busy="true"' : ""}>
              <input type="file" id="file" accept="image/*" hidden>
              <span class="plus">${this._busy ? "…" : "+"}</span>${this._busy ? t.uploading : t.upload}
            </label>
          </div>
          ${this._error ? `<div class="err">${esc(this._error)}</div>` : ""}
        </div>
      </div>`;

    this._refreshHeader();
    this._bind();
  }

  /* While a slider is dragged, patch the preview and labels instead of re-rendering. */
  _live() {
    const s = this.app.settings;
    const pv = this.shadowRoot.querySelector(".preview");
    if (pv) {
      const dark = this._mode() === "dark";
      pv.style.setProperty("--pv-surface", dark
        ? `rgb(22 24 36 / ${(0.12 + s.tint * 0.46).toFixed(3)})`
        : `rgb(255 255 255 / ${(0.16 + s.tint * 0.44).toFixed(3)})`);
      pv.style.setProperty("--pv-blur", `${s.blur}px`);
      pv.style.setProperty("--pv-sat", s.saturate);
    }
    const label = { blur: `${s.blur}px`, tint: `${Math.round(s.tint * 100)}%`, saturate: `${Math.round(s.saturate * 100)}%`, dim: `${Math.round(s.dim * 100)}` };
    for (const [id, text] of Object.entries(label)) {
      const v = this.shadowRoot.querySelector(`[data-val="${id}"]`);
      if (v) v.textContent = text;
    }
  }

  _bind() {
    const $ = (q) => this.shadowRoot.querySelector(q);
    const $$ = (q) => this.shadowRoot.querySelectorAll(q);
    $$("[data-builtin]").forEach((el) => el.addEventListener("click", () => this._select({ type: "builtin", id: el.dataset.builtin })));
    $$("[data-upload]").forEach((el) => {
      const pick = () => this._select({ type: "upload", id: el.dataset.upload });
      el.addEventListener("click", pick);
      el.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && pick());
    });
    $$("[data-remove]").forEach((el) => el.addEventListener("click", (e) => {
      e.stopPropagation();
      this._removeUpload(el.dataset.remove);
    }));
    $$("[data-mode]").forEach((el) => el.addEventListener("click", () => {
      this._editing = el.dataset.mode;
      this._render();
    }));
    $$("[data-accent]").forEach((el) => el.addEventListener("click", () => {
      const a = el.dataset.accent;
      if (a === "custom") {
        const cur = window.getComputedStyle(document.documentElement).getPropertyValue("--gs-accent");
        const m = /rgb\((\d+),\s*(\d+),\s*(\d+)/.exec(cur);
        const hex = m ? "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("") : "#7b5cff";
        this._update({ accent: hex });
      } else this._update({ accent: a });
    }));
    $("#linked")?.addEventListener("change", (e) => {
      const on = e.target.checked;
      const s = this.app.settings;
      this._update(on ? { linked: true, dark: clone(s[this._mode()]), light: clone(s[this._mode()]) } : { linked: false });
    });
    $("#autoDim")?.addEventListener("change", (e) => this._update({ autoDim: e.target.checked }));
    $("#accentColor")?.addEventListener("input", (e) => this._update({ accent: e.target.value }));
    for (const id of ["blur", "tint", "saturate", "dim"]) {
      const el = $("#" + id);
      if (!el) continue;
      // Update live while dragging, re-render (and save) when released.
      el.addEventListener("input", () => {
        this._dragging = true;
        this.app.setSettings({ ...this.app.settings, [id]: Number(el.value) }, false);
      });
      el.addEventListener("change", () => {
        this._dragging = false;
        this._update({ [id]: Number(el.value) });
      });
    }
    $("#file")?.addEventListener("change", (e) => this._upload(e.target.files?.[0]));
    $("#useTheme")?.addEventListener("click", () => this._useTheme());
    $$("[data-dash]").forEach((el) => el.addEventListener("click", () => {
      const u = el.dataset.url;
      this._dashAction(el.dataset.dash, u === undefined || u === "_default" ? null : u);
    }));
    $("#reset")?.addEventListener("click", () => this._update({
      blur: DEFAULTS.blur, tint: DEFAULTS.tint, saturate: DEFAULTS.saturate, autoDim: true, dim: 0, accent: "auto",
    }));
  }
}

if (!customElements.get("glass-studio-panel")) {
  customElements.define("glass-studio-panel", GlassStudioPanel);
}
