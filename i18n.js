/* Cardzuki: the app in seven languages (window.TkI18n).
 *
 * The English text is the key: t("Scan cards") gives the text in the chosen language, or the English when a
 * translation is missing. Values go in as {0}, {1}…: t("Moved {0} cards to {1}", n, name). Text that changes
 * with a number has a singular and a plural: tn(n, "{0} card", "{0} cards", n); a language's table keeps both
 * forms under the plural English key, as [one, other] (French counts 0 and 1 as one; Japanese has one form).
 *
 * The tables are lang/<code>.js, each `TkI18n.add("de", { …strict JSON… });` (the Android side reads the same
 * files as JSON, tools/i18n_check.py checks that every text has every translation). The language is
 * Settings' choice (tk.settings.lang), or the phone's own language when that's "auto" (the start) and one of
 * ours, else English. The app loads only its language's table, written in by load() while the page is still
 * being read, so it's there before game.js and app.js run; a change of language reloads the app. Pages that
 * show another phone's language (the TV) load every table and ask tl(lang, …).
 */
(function (root) {
  "use strict";
  const LANGS = { en: "English", de: "Deutsch", fr: "Français", es: "Español", it: "Italiano", nl: "Nederlands", ja: "日本語" };
  // the locale numbers and dates are written in (the decimal comma, the order of day and month)
  const LOCALES = { en: "en-GB", de: "de-DE", fr: "fr-FR", es: "es-ES", it: "it-IT", nl: "nl-NL", ja: "ja-JP" };
  const tables = {};
  let lang = "en";

  /** The language for a setting ("auto", a code, or nothing): one of ours, else English. */
  function pick(pref) {
    if (pref && pref !== "auto" && LANGS[pref]) return pref;
    const nav = typeof navigator !== "undefined" ? navigator : {};
    const asked = (nav.languages && nav.languages.length ? nav.languages : [nav.language || "en"]);
    for (const l of asked) {
      const code = String(l || "").toLowerCase().split(/[-_]/)[0];
      if (LANGS[code]) return code;
    }
    return "en";
  }

  function add(code, table) { tables[code] = Object.assign(tables[code] || {}, table); }

  const fill = (s, args) => (args.length ? String(s).replace(/\{(\d+)\}/g, (m, i) => (args[i] === undefined || args[i] === null ? m : String(args[i]))) : String(s));
  const one = (code, n) => (code === "ja" ? false : code === "fr" ? Math.abs(n) < 2 : Math.abs(n) === 1);

  /** The text in language `code`. */
  function tl(code, s, ...args) {
    const tr = (tables[code] || {})[s];
    return fill(typeof tr === "string" && tr ? tr : s, args);
  }
  /** Singular or plural in language `code`; the table keeps [one, other] under the plural English text. */
  function tnl(code, n, sing, plur, ...args) {
    const tr = (tables[code] || {})[plur];
    const s = Array.isArray(tr) && tr.length === 2 && tr[0] && tr[1] ? tr[one(code, n) ? 0 : 1] : (Math.abs(n) === 1 ? sing : plur);
    return fill(s, args);
  }
  const t = (s, ...args) => tl(lang, s, ...args);
  const tn = (n, sing, plur, ...args) => tnl(lang, n, sing, plur, ...args);

  /** A number written the language's way (1,234.5 / 1.234,5). */
  function num(v, digits, code) {
    const d = digits === undefined ? undefined : digits;
    return (+v || 0).toLocaleString(LOCALES[code || lang], d === undefined ? undefined : { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  /** A date written the language's way; `opts` as toLocaleDateString's. */
  function date(when, opts, code) { return new Date(when).toLocaleDateString(LOCALES[code || lang], opts); }

  /** Choose the language from the settings and, while the page is being read, write its table in. */
  function load(pref, base) {
    lang = pick(pref);
    if (typeof document === "undefined") return lang;
    if (document.documentElement) document.documentElement.lang = lang;
    if (lang !== "en" && !tables[lang] && document.readyState === "loading") {
      document.write(`<script src="${base || ""}lang/${lang}.js"><\/script>`);
    }
    return lang;
  }

  let where = "";                                       // from the page to this file's folder ("../" on web/cards)
  const asked = {};
  /**
   * On a page that shows another phone's language (the TV, the friends' page): true when `code`'s table is here;
   * else it's loaded once (lang/<code>.js next to the page) and `done` runs when it has arrived.
   */
  function need(code, done) {
    if (!code || code === "en" || tables[code] || !LANGS[code] || typeof document === "undefined") return true;
    if (asked[code]) { if (done) asked[code].push(done); return false; }
    asked[code] = done ? [done] : [];
    const s = document.createElement("script");
    s.src = `${where}lang/${code}.js`;
    s.onload = () => { for (const f of asked[code]) { try { f(); } catch (e) { /* a redraw that failed: the next one tries again */ } } asked[code] = []; };
    (document.head || document.documentElement).appendChild(s);
    return false;
  }

  let saved = null;
  try { saved = (JSON.parse(localStorage.getItem("tk.settings") || "{}") || {}).lang; } catch (e) { saved = null; }

  root.TkI18n = {
    LANGS, LOCALES, pick, add, load, need, t, tn, tl, tnl, num, date,
    get lang() { return lang; },
    get locale() { return LOCALES[lang]; },
    has: (code) => !!tables[code],
    table: (code) => tables[code] || {},
  };
  /** Set the language without loading anything (the tests, a page that loaded its tables itself). */
  root.TkI18n.use = (code) => { lang = LANGS[code] ? code : "en"; return lang; };
  // the app's own pages (index.html) choose at once; the TV and the friends' page (data-manual) choose themselves
  const me = typeof document !== "undefined" ? document.currentScript : null;
  if (me) where = String(me.getAttribute("src") || "").replace(/i18n\.js.*$/, "");
  if (typeof document !== "undefined" && !(me && me.hasAttribute("data-manual"))) load(saved, where);
})(typeof window !== "undefined" ? window : globalThis);
