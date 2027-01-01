/* Cardzuki: the table display, the picture a TV shows (the monitor page in a browser,
 * and the JPEG a Chromecast shows). One renderer for both, so they look the same.
 *
 * The cards played are the point (as the tracker's table display). Two layouts (`st.layout`):
 * - "bar": the last played card big in the middle with its rulings on its left, the players' life
 *   totals on the right, the cards played before it in the *Before* bar along the bottom;
 * - "single" (the hosted game's): the last card as tall as the screen allows, its rulings on its left,
 *   the cards played before it on the right and the life totals small in the bottom-left corner.
 * Before a game, the players who joined from their phones (`st.lobby`) show where the life totals go.
 * A trade (`st.trade`, trade.js's view) takes the whole screen: each side's cards with prices, the totals,
 * who gets more, accepted marks, and "Trade done" at the end.
 *
 * - `state(game, extra)`: what the screen shows, as plain JSON, from the running game (game.js) and
 *   the extras app.js keeps (the last played card, the ones before it, a dice / who-starts / winner
 *   moment, tonight's standings). No DOM: tested under gjs (tests/display.test.js).
 * - `draw(ctx, st, opts)`: paints `st` onto a 1920 x 1080 canvas in the Cardzuki look. Clocks count
 *   on from `st.now` by `opts.elapsed` ms (the monitor page redraws every second between states).
 * - `rulings(json)`: Scryfall's rulings of a card as the screen lists them.
 * - With `st.join` (the friends' link) the picture carries its QR code (qr.js) at the end of the bar; during a game what happened is there (`st.showLog`), unless the host asks for the code.
 * - `query(text)` / `findCard(heard, sf)`: a card someone said or typed ("Lightning Bolt", or a set code
 *   and number, also spelled out: "s n c 204") looked up on Scryfall, as the tracker's table does.
 * - `pictures(st)` lists the pictures a state needs; `image(url, onload)` loads them (Scryfall sends
 *   CORS headers, so the canvas can still be exported as a JPEG).
 */
(function (root) {
  "use strict";

  // the picture is drawn in the host's language (st.lang); i18n.js holds the tables (the TV pages load the one asked for)
  const I = root.TkI18n || null;
  let cur = "en";
  const fillIn = (s, a) => String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] === undefined ? m : String(a[i])));
  const L = (s, ...a) => (I ? I.tl(cur, s, ...a) : fillIn(s, a));
  const Ln = (n, one, other, ...a) => (I ? I.tnl(cur, n, one, other, ...a) : fillIn(Math.abs(n) === 1 ? one : other, a));
  const KW = () => root.TkKeywords || null;               // keywords.js: what a card's keywords mean

  const W = 1920, H = 1080;
  const LACQUER = "#14100d", LACQUER_2 = "#2a1d16", KIN = "#d2ad5a", CREAM = "#f1e9d8", CREAM_DIM = "#aaa294", SHU = "#c8321f";
  const SERIF = '"Shippori Mincho B1", "Noto Serif CJK JP", "Noto Serif", Georgia, serif';
  const SANS = '"Zen Kaku Gothic New", "Noto Sans CJK JP", "Noto Sans", Roboto, Arial, sans-serif';
  const EVENT_MS = { roll: 15000, who: 30000, result: 20000, plane: 20000, scheme: 20000 };   // as the tracker's table display
  const BEFORE_MAX = 30;                 // cards kept for the bar (app.js); the state carries BAR_MAX of them
  const BAR_MAX = 12;
  const RULINGS_MAX = 12;
  const TONIGHT_MS = 12 * 3600000;

  const LOG_MAX = 20;                    // the last things that happened, in the state (friends' phones and the TV)

  // ---------------------------------------------------------------- the state (pure)

  /** What happened, newest first, with the names in it (game.js log entries): for logLine, here or on a friend's phone. */
  const STEPS = ["life", "cmd", "counter", "storm", "cast"], WAIT_MS = 3000;
  const sameStep = (a, b) => a.kind === b.kind && a.pid === b.pid && a.key === b.key;
  /**
   * The log's lines as they're told at `at`: a life total (or damage, a counter, storm, the tax) counted up tap by tap is one
   * line, WAIT_MS after the last tap, also when someone else was tapping in between. `wait`: ms until the next line is due (0: none).
   */
  function settled(log, at) {
    const out = [];
    let wait = 0;
    for (const e of log || []) {
      if (e.kind === "card" && !e.card) continue;            // its name isn't known yet
      if (STEPS.includes(e.kind)) {
        const i = out.findIndex((x) => sameStep(x, e) && e.t - x.t < WAIT_MS);
        const d = i < 0 ? e.d : out.splice(i, 1)[0].d + e.d;
        if (d) out.push(Object.assign({}, e, { d }));
      } else out.push(e);
    }
    const lines = out.filter((e) => {
      const left = STEPS.includes(e.kind) ? WAIT_MS - (at - e.t) : 0;
      if (left <= 0 || left > WAIT_MS) return true;
      wait = wait ? Math.min(wait, left) : left;
      return false;
    });
    return { lines, wait };
  }
  /** When a life total (or another number of STEPS) was last tapped, 0 for never: the Chromecast's picture waits for the last tap. */
  const lastTap = (g) => ((g && g.log) || []).slice(-12).reduce((m, e) => (STEPS.includes(e.kind) ? Math.max(m, e.t) : m), 0);
  /** How long until the next line of the log is due: the picture is sent again then. */
  const logWait = (g, at) => (g ? settled(g.log, at).wait : 0);

  function logOf(g, max, when) {
    const at = (pid) => (pid === null || pid === undefined ? null : g.players.concat((g.gone || []).map((x) => x.p)).find((p) => p.id === pid) || null);
    const name = (pid) => { const p = at(pid); return p ? p.name : ""; };
    return settled(g.log, when === undefined ? Date.now() : when).lines.slice(max ? -max : 0).reverse().map((e) => {
      const p = at(e.pid);
      const o = { t: e.t, kind: e.kind, name: p ? p.name : "", color: p ? p.color : null };
      for (const k of ["d", "to", "round", "day", "on", "out", "what"]) if (e[k] !== undefined) o[k] = e[k];
      if (e.kind === "cmd") { o.from = name(parseInt(e.key, 10)); o.partner = String(e.key).endsWith("b"); }
      if (e.kind === "counter") o.key = e.key;
      if (e.kind === "cast") { const c = p && (e.key === "b" ? p.partner : p.commander); o.card = c ? c.name : ""; }
      if (e.kind === "commander") o.card = e.name || "";
      if (e.kind === "card") o.card = e.card;
      if (e.kind === "seats") o.from = name(e.other);
      return o;
    });
  }

  /** One of logOf's lines in words. `lang`: the reader's language (without it the picture's). */
  function logLine(e, lang) {
    const was = cur;
    if (lang) cur = lang;
    try {
      if (e.duel) return root.TkDuelView ? root.TkDuelView.line(L, e) : "";      // Pokémon, Yu-Gi-Oh!, One Piece (duelview.js)
      const who = e.name, n = Math.abs(e.d || 0);
      switch (e.kind) {
        case "life": return e.d < 0 ? L("{0} took {1} damage → {2}", who, n, e.to) : L("{0} gained {1} life → {2}", who, n, e.to);
        case "cmd": {
          const from = e.partner ? L("{0}'s partner", e.from) : e.from;
          return e.d < 0 ? L("{0}: {1} commander damage from {2} taken back → {3}", who, n, from, e.to) : L("{0} took {1} commander damage from {2} → {3}", who, n, from, e.to);
        }
        case "counter": return `${who} ${e.d > 0 ? "+" : "−"}${n} ${{ poison: L("poison"), energy: L("energy"), experience: L("experience"), rad: L("rad"), tickets: L("tickets") }[e.key] || e.key} → ${e.to}`;
        case "cast": return e.d < 0 ? L("{0}: one cast of {1} taken back → commander tax +{2}", who, e.card || L("their commander"), 2 * e.to)
          : L("{0} cast {1} → commander tax +{2}", who, e.card || L("their commander"), 2 * e.to);
        case "storm": return L("Storm {0} → {1}", `${e.d > 0 ? "+" : "−"}${n}`, e.to);
        case "first": return L("{0} started the game", who);
        case "seats": return L("{0} and {1} changed seats", who, e.from);
        case "turn": return L("Round {0}: {1}'s turn", e.round, who);
        case "monarch": return who ? L("{0} became the monarch", who) : L("No monarch");
        case "initiative": return who ? L("{0} took the initiative", who) : L("Nobody has the initiative");
        case "day": return e.day ? (e.day === "night" ? L("It became night") : L("It became day")) : L("Day/night ended");
        case "blessing": return e.on ? L("{0} got the city's blessing", who) : L("{0} lost the city's blessing", who);
        case "removed": return L("{0} was removed from the game", who);
        case "back": return L("{0} is back at the table", who);
        case "out": return e.out ? L("{0} is out", who) : L("{0} is back in", who);
        case "commander": return e.card ? L("{0}'s commander: {1}", who, e.card) : L("{0} has no commander", who);
        case "card": return who ? L("{0} played {1}", who, e.card) : L("Played: {0}", e.card);
        case "roll": return e.what;
        default: return e.kind;
      }
    } finally { cur = was; }
  }

  /** Life, commander, clock, badges per player; turn, round, timer for the table. */
  function gameState(g, G, kanji, now) {
    const c = g.clock || {};
    const t = g.turn || {};
    const running = t.active !== null && t.active !== undefined && !t.paused;
    return {
      id: g.id,
      open: g.players.filter((p) => p.open).length,
      turns: g.turnsOn !== false,
      players: g.players.filter((p) => !p.open).map((p) => ({
        id: p.id, name: p.name, color: p.color, kanji: kanji ? kanji(p.color) : "", life: p.life, out: !!p.out, key: p.key || null,
        commander: p.commander ? { name: p.commander.name, art: p.commander.art || null } : null,
        partner: p.partner ? { name: p.partner.name, art: p.partner.art || null } : null,
        poison: (p.counters && p.counters.poison) || 0,
        cmd: Object.values(p.cmd || {}).reduce((a, b) => Math.max(a, b), 0),
        cmds: Object.assign({}, p.cmd),                      // per commander, as in game.js ("2", a partner "2b"): friends' phones count it too
        tax: 2 * (((p.casts || {}).a) || 0), taxB: p.partner ? 2 * (((p.casts || {}).b) || 0) : 0,     // commander tax: what the next cast costs extra
        monarch: g.monarch === p.id, initiative: g.initiative === p.id, blessing: (g.blessing || []).includes(p.id),
        lethal: G ? G.lethal(p).length > 0 && !p.out : false,
        clock: c.mode === "player" && G ? G.left(g, p.id) : null,
      })),
      active: t.active === undefined ? null : t.active, first: t.first === undefined ? null : t.first, round: t.round || 0, paused: !!t.paused,
      clock: c.mode || null, timer: c.mode === "round" && G ? G.left(g, null) : null,
      timerRuns: c.mode === "round" && !!c.roundStart && running,
      clockRuns: c.mode === "player" && running,
      day: g.day || null, storm: g.storm || 0,
    };
  }

  /** Wins and games per player name in the last 12 hours of history (finished games). */
  function tonight(history, now) {
    const end = (r) => r.ended || (r.date || 0) + (r.minutes || 0) * 60000;
    const recent = (history || []).filter((r) => now - end(r) < TONIGHT_MS);
    if (!recent.length) return null;
    const per = {};
    for (const r of recent) {
      for (const p of r.players || []) {
        const k = (p.name || "").toLowerCase();
        const e = per[k] = per[k] || { name: p.name, color: p.color, wins: 0, games: 0 };
        e.games += 1;
        if (p.won) e.wins += 1;
        if (p.color) e.color = p.color;
      }
    }
    const players = Object.values(per).sort((a, b) => b.wins - a.wins || b.games - a.games || a.name.localeCompare(b.name));
    return { games: recent.length, players };
  }

  /**
   * What the screen shows now. extra: {G, kanji(color), focus, before, event, history, now, v}.
   * An event (roll / who / result) shows until its `until`.
   */
  function state(game, extra) {
    const x = extra || {};
    const now = x.now || Date.now();
    const ev = x.event && x.event.until > now ? x.event : null;
    const gs = game ? gameState(game, x.G, x.kanji, now) : null;
    if (gs && x.plane) gs.plane = x.plane.name;                       // Planechase: the plane, in the top line
    if (gs && x.scheme) { gs.scheme = x.scheme.current ? x.scheme.current.name : null; gs.ongoing = (x.scheme.ongoing || []).slice(0, 6); }
    return {
      v: x.v || 0, now,
      game: gs,
      plane: x.plane || null,
      scheme: x.scheme || null,
      focus: x.focus || null,
      before: (x.before || []).slice(0, BAR_MAX).map((c) => ({ id: c.id, name: c.name, small: c.small, by: c.by || null })),
      count: x.count || 0,
      layout: x.layout === "single" ? "single" : "bar",
      event: ev,
      tonight: tonight(x.history, now),
      join: x.join || null,
      kicked: (x.kicked || []).slice(-20),                   // phones the host removed: their page shows only that
      trade: x.trade || null,                                // TkTrade.view(): the trade table instead of the game
      lobby: (x.lobby || []).slice(0, 8).map((l) => ({ key: l.key, name: l.name, color: l.color, commander: l.commander ? { name: l.commander.name, art: l.commander.art || null } : null,
        partner: l.commander && l.partner ? { name: l.partner.name } : null, deck: l.deck ? deckOf(l.deck) : null })),
      log: game ? logOf(game, LOG_MAX, x.now) : [],                 // what happened, newest first (logLine): friends' phones
      showLog: !!x.showLog,                                  // the TV shows the last of it too (a game without the QR code on the TV)
      rule0: !!x.rule0,                                      // everyone's deck and bracket side by side (the host page)
      lang: typeof x.lang === "string" && /^[a-z]{2}$/.test(x.lang) ? x.lang : "en",   // the host's language: the TV's words
    };
  }

  /** A player's deck for the Rule 0 screen (decks.js ruleZero, or what a friend's phone said), kept to plain values. */
  function deckOf(d) {
    const n = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : 0);
    const s = (v, len) => (typeof v === "string" ? v.slice(0, len) : "");
    return { name: s(d.name, 60), commanders: Array.isArray(d.commanders) ? d.commanders.slice(0, 2).map((x) => s(x, 80)) : [],
      bracket: n(d.bracket, 5), min: n(d.min, 5), gc: n(d.gc, 99), gcNames: Array.isArray(d.gcNames) ? d.gcNames.slice(0, 6).map((x) => s(x, 60)) : [],
      tutors: n(d.tutors, 99), extraTurns: n(d.extraTurns, 99), mld: n(d.mld, 99), declared: !!d.declared,
      combos: Array.isArray(d.combos) ? d.combos.slice(0, 4).map((x) => s(x, 120)) : [] };
  }

  /**
   * The state made to fit a Cast message (the app's own receiver; the channel takes 64 KB): the long parts
   * shortened step by step (rulings, rules text, the bar, the lobby's decks) until its JSON is at most `max`
   * characters. Most states fit untouched.
   */
  function forCast(st, max) {
    const lim = max || 60000;
    let s = JSON.stringify(st);
    if (s.length <= lim) return st;
    const o = JSON.parse(s);
    const steps = [
      () => { o.log = (o.log || []).slice(0, 8); },
      () => { if (o.focus && o.focus.rulings) o.focus.rulings = o.focus.rulings.slice(0, 6).map((r) => r.slice(0, 300)); },
      () => { if (o.focus && o.focus.text) o.focus.text = o.focus.text.slice(0, 1500); if (o.event && o.event.card && o.event.card.text) o.event.card.text = o.event.card.text.slice(0, 1500); },
      () => { if (o.focus) o.focus.rulings = (o.focus.rulings || []).slice(0, 2); o.before = (o.before || []).slice(0, 6); },
      () => { for (const l of o.lobby || []) if (l.deck) { l.deck.gcNames = []; l.deck.combos = l.deck.combos.slice(0, 1); } if (o.trade) for (const k of ["host", "guest"]) if (o.trade[k]) o.trade[k].cards = o.trade[k].cards.slice(0, 18); },
      () => { if (o.focus) { o.focus.rulings = []; o.focus.text = (o.focus.text || "").slice(0, 400); } if (o.plane) o.plane.text = ""; },
    ];
    for (const step of steps) {
      step();
      if (JSON.stringify(o).length <= lim) return o;
    }
    return o;
  }

  /** A card as the screen shows it, from a Scryfall card (search) and who showed it. */
  function card(c, by) {
    const faces = c.card_faces && !c.oracle_text ? c.card_faces : [c];
    const img = (k) => (c.image_uris ? c.image_uris[k] : c.card_faces && c.card_faces[0].image_uris ? c.card_faces[0].image_uris[k] : null);
    const f = faces[0];
    return {
      id: c.id, name: c.name, image: img("large") || img("normal"), small: img("small") || img("normal"),
      cost: f.mana_cost || "", type: f.type_line || "", text: faces.map((x) => x.oracle_text || "").filter(Boolean).join("\n—\n"),
      pt: f.power !== undefined ? `${f.power}/${f.toughness}` : f.loyalty !== undefined ? L("Loyalty {0}", f.loyalty) : "",
      by: by ? { id: by.id, name: by.name, color: by.color } : null,
      rulings: null,
      // a printing the table can't read (Japanese STA and SOA cards, textless promos): its rules text goes beside it (words)
      unread: !!((c.lang && c.lang !== "en" && c.lang !== cur) || c.textless),
      kw: Array.isArray(c.keywords) ? c.keywords.filter((k) => typeof k === "string").slice(0, 12).map((k) => k.slice(0, 40)) : [],
    };
  }

  /** Scryfall's /cards/<id>/rulings as the screen lists them: Wizards' own first, then by date, at most RULINGS_MAX. */
  function rulings(json) {
    const data = (json && json.data) || [];
    return data.filter((r) => r && typeof r.comment === "string" && r.comment.trim())
      .sort((a, b) => (a.source === "wotc" ? 0 : 1) - (b.source === "wotc" ? 0 : 1) || String(a.published_at).localeCompare(String(b.published_at)))
      .slice(0, RULINGS_MAX).map((r) => r.comment.trim().slice(0, 600));
  }

  /** Spoken text as a search: spelled letters joined ("s n c 204" → "snc 204"), filler words dropped (the tracker's spokenQuery). */
  function spoken(text) {
    return String(text || "").toLowerCase().replace(/[.,!?]/g, " ")
      .replace(/\b(?:[a-z0-9] ){1,5}[a-z0-9]\b/g, (m) => m.replace(/ /g, ""))
      .replace(/\b(number|nummer|set|card|show|play|played|kaart)\b/g, " ").replace(/\s+/g, " ").trim();
  }

  /** What a said or typed text asks for: {set, number, name} ("snc 204", "SNC #204") or {name}. */
  function query(text) {
    const q = spoken(text).replace(/#/g, " ").replace(/\s+/g, " ").trim();
    const m = /^([a-z0-9]{2,5}) (\d{1,4}[a-z]?)$/.exec(q);
    return m && /[a-z]/.test(m[1]) ? { set: m[1], number: m[2], name: q } : { name: q };
  }

  /** The first of `heard` (the recogniser's alternatives, or one typed text) Scryfall knows; null if none. sf(path) → Scryfall's JSON. */
  async function findCard(heard, sf) {                      // voice.js finds better; this is what the tests and an old page use
    for (const t of (heard || []).slice(0, 5)) {
      const q = query(t);
      if (!q.name) continue;
      if (q.set) { try { return await sf(`/cards/${encodeURIComponent(q.set)}/${encodeURIComponent(q.number)}`); } catch (e) { /* not a set and number */ } }
      try { return await sf(`/cards/named?fuzzy=${encodeURIComponent(q.name)}`); } catch (e) { /* try the next */ }
    }
    // said in the app's language: the printed names (cardnames.js, where it's loaded), the first alternatives only
    const CN = root.TkCardNames, lang = root.TkI18n ? root.TkI18n.lang : "en";
    if (CN) {
      for (const t of (heard || []).slice(0, 2)) {
        const q = query(t);
        if (q.set || !q.name) continue;
        const c = await CN.find(q.name, sf, lang);
        if (c) return c;
      }
    }
    return null;
  }

  /** The pictures a state needs (to wait for them before exporting a frame). */
  function pictures(st) {
    const out = st.duel && root.TkDuelView ? root.TkDuelView.pictures(st) : [];
    if (st.game) for (const p of st.game.players) { if (p.commander && p.commander.art) out.push(p.commander.art); }
    if (st.focus && st.focus.image) out.push(st.focus.image);
    if (st.focus && st.focus.cost) costSymbols(st.focus.cost).forEach((u) => { if (!out.includes(u)) out.push(u); });
    for (const b of st.before || []) if (b.small) out.push(b.small);
    if (st.event && st.event.art) out.push(st.event.art);
    if (st.rule0) for (const l of st.lobby || []) if (l.commander && l.commander.art) out.push(l.commander.art);
    if (st.event && st.event.card && st.event.card.image) out.push(st.event.card.image);
    if (st.trade) for (const s of [st.trade.host, st.trade.guest]) if (s) s.cards.slice(0, TRADE_SHOWN).forEach((c) => { if (c.small) out.push(c.small); });
    return out;
  }

  /** The official symbol's picture (Scryfall's card-symbols): {2/W} → …/2W.svg, {T} → …/T.svg. */
  const SYMBOLS = "https://svgs.scryfall.io/card-symbols/";
  function symbolUrl(sym) { return `${SYMBOLS}${sym.replace(/[{}/]/g, "").toUpperCase()}.svg`; }
  /** The symbols of a mana cost, as picture addresses (for `pictures`: loaded before the frame is drawn). */
  function costSymbols(cost) { return (String(cost || "").match(/\{[^}]+\}/g) || []).map(symbolUrl); }

  /**
   * The original card type symbols, from the Mana font (MIT, a recreation of Magic's symbols), loaded at run
   * time from jsDelivr (version pinned; not shipped in the APK). TYPE_GLYPHS: each type's character in it.
   */
  const MANA_FONT = "https://cdn.jsdelivr.net/npm/mana-font@1.18.0/fonts/mana.woff";
  const TYPE_GLYPHS = { Creature: "\ue61f", Planeswalker: "\ue623", Battle: "\ue9d1", Instant: "\ue621", Sorcery: "\ue624",
    Artifact: "\ue61e", Enchantment: "\ue620", Land: "\ue622", Kindred: "\ue925" };
  const TYPE_ORDER = ["Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Artifact", "Enchantment", "Land", "Kindred"];
  /** The types of a type line (its front face), in this order: "Legendary Artifact Creature — Golem" → ["Creature", "Artifact"]. */
  function typesOf(typeLine) {
    const front = String(typeLine || "").split(" // ")[0].split(/[—-]/)[0].replace(/\bTribal\b/, "Kindred");
    return TYPE_ORDER.filter((t) => new RegExp(`\\b${t}\\b`).test(front));
  }
  /** A type's character in the Mana font ("" for an unknown type). */
  function typeGlyph(type) { return TYPE_GLYPHS[type] || ""; }
  /** Loads the Mana font once (a promise; resolves false where it can't load, e.g. offline or no FontFace). */
  let manaFont = null;
  function loadManaFont() {
    if (manaFont) return manaFont;
    if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return (manaFont = Promise.resolve(false));
    const f = new FontFace("Mana", `url(${MANA_FONT}) format("woff")`);
    manaFont = f.load().then((ok) => { document.fonts.add(ok); return true; }).catch(() => false);
    return manaFont;
  }
  let manaReady = false;
  /** A type's symbol on a canvas (size px, its top left at x, y) once the font is there; false otherwise. */
  function drawType(ctx, type, x, y, size, color) {
    const g = typeGlyph(type);
    if (!g || !manaReady) return false;
    text(ctx, g, x, y + size * 0.86, `${size}px Mana`, color);
    return true;
  }

  /** {1}{G}{T} → 1G Tap: the text where a symbol can't be drawn (wrapped rules text, a symbol that didn't load). */
  function symbols(text) {
    return (text || "").replace(/\{T\}/g, L("Tap")).replace(/\{Q\}/g, L("Untap")).replace(/\{([^}]+)\}/g, (m, s) => s.replace("/", ""));
  }

  /** Commander tax on the TV: "Tax +4" (a partner's after a slash); null before the first cast. */
  function taxBit(p) {
    if (!p.tax && !p.taxB) return null;
    return L("Tax +{0}", p.taxB ? `${p.tax || 0}/+${p.taxB}` : p.tax);
  }

  function clockText(ms) {
    if (ms === null || ms === undefined) return "";
    if (ms <= 0) return L("time");
    const s = Math.ceil(ms / 1000);
    return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
      : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  /** The top line: whose turn, the round, paused, the round timer. */
  function topLine(gs, elapsed) {
    if (!gs) return "";
    const parts = [];
    const who = gs.turns === false ? null : gs.players.find((p) => p.id === gs.active);
    if (who) parts.push(L("{0}'s turn · round {1}", who.name, gs.round || 1));
    if (gs.paused && gs.turns !== false) parts.push(L("paused"));
    if (gs.timer !== null) {
      const left = gs.timer - (gs.timerRuns ? elapsed : 0);
      parts.push(left <= 0 ? L("time!") : L("{0} left", clockText(left)));
    }
    if (gs.day) parts.push(gs.day === "night" ? L("night") : L("day"));
    if (gs.storm) parts.push(L("storm {0}", gs.storm));
    if (gs.plane) parts.push(L("plane: {0}", gs.plane));
    if (gs.scheme) parts.push(L("scheme: {0}", gs.scheme));
    if (gs.ongoing && gs.ongoing.length) parts.push(L("ongoing: {0}", gs.ongoing.join(", ")));
    return parts.join("  ·  ");
  }

  // ---------------------------------------------------------------- pictures

  const cache = {};
  /** The picture at url once loaded (null until then; onload is called when it arrives). */
  function image(url, onload) {
    if (!url || typeof Image === "undefined") return null;
    let e = cache[url];
    if (!e) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      e = cache[url] = { img, ok: false, done: false, waiters: [] };
      img.onload = () => { e.ok = e.done = true; e.waiters.splice(0).forEach((f) => f()); };
      img.onerror = () => { e.done = true; e.waiters.splice(0).forEach((f) => f()); };
      img.src = url;
    }
    if (!e.done && onload) e.waiters.push(onload);
    return e.ok ? e.img : null;
  }

  /** Resolves when every picture of st has loaded or failed, or after ms. */
  function ready(st, ms) {
    return new Promise((resolve) => {
      const urls = pictures(st);
      const font = !!(st.focus && st.focus.type) && !manaReady;   // the type symbols' font, the first time
      let left = urls.length + (font ? 1 : 0);
      const timer = setTimeout(resolve, ms || 4000);
      const one = () => { if (--left <= 0) { clearTimeout(timer); resolve(); } };
      if (!left) { clearTimeout(timer); resolve(); return; }
      if (font) loadManaFont().then((ok) => { manaReady = ok; one(); });
      for (const u of urls) { image(u, one); if (cache[u].done) one(); }
    });
  }

  // ---------------------------------------------------------------- drawing helpers

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function text(ctx, s, x, y, font, color, align, base) {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align || "left";
    ctx.textBaseline = base || "alphabetic";
    ctx.fillText(s, x, y);
  }

  /** Font shrunk until s fits in w (from size down to min). */
  function fit(ctx, s, w, family, weight, size, min) {
    let z = size;
    for (; z > min; z -= 2) {
      ctx.font = `${weight} ${z}px ${family}`;
      if (ctx.measureText(s).width <= w) break;
    }
    return `${weight} ${z}px ${family}`;
  }

  function wrap(ctx, s, font, w, maxLines) {
    ctx.font = font;
    const out = [];
    const fits = (x) => ctx.measureText(x).width <= w;
    for (const para of String(s).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const joined = line ? `${line} ${word}` : word;
        if (fits(joined)) { line = joined; continue; }
        if (fits(word)) { out.push(line); line = word; continue; }
        // wider than the column on its own (Japanese runs without spaces): break between characters
        let run = line ? `${line} ` : "";
        for (const ch of Array.from(word)) {
          if (run.trim() && !fits(run + ch)) { out.push(run.trimEnd()); run = ch; } else run += ch;
        }
        line = run;
      }
      out.push(line);
    }
    if (out.length > maxLines) {
      out.length = maxLines;
      out[maxLines - 1] = out[maxLines - 1].replace(/[ .,;]*$/, "") + "…";
    }
    return out;
  }

  /** img covering (x, y, w, h), clipped to a rounded rectangle; dim 0..1 darkens it. */
  function cover(ctx, img, x, y, w, h, r, dim) {
    ctx.save();
    rr(ctx, x, y, w, h, r);
    ctx.clip();
    const s = Math.max(w / img.width, h / img.height);
    const iw = img.width * s, ih = img.height * s;
    ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
    if (dim) { ctx.fillStyle = `rgba(20,16,13,${dim})`; ctx.fillRect(x, y, w, h); }
    ctx.restore();
  }

  function background(ctx) {
    ctx.fillStyle = LACQUER;
    ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, 1000);
    g.addColorStop(0, LACQUER_2);
    g.addColorStop(1, LACQUER);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  // ---------------------------------------------------------------- the views

  // the layout: words left, the card in the middle, the players right, the Last played bar at the bottom
  const CARD_H = 700, CARD_W = Math.round(CARD_H * 63 / 88), CARD_X = 690, CARD_Y = 100;
  const CX = CARD_X, CY = CARD_Y, CW = CARD_W, CH = CARD_H;
  // "single": the card as tall as the screen allows; words and the life totals left of it
  const S_H = 1000, S_W = Math.round(S_H * 63 / 88), S_X = 620, S_Y = 40, S_LEFT_W = S_X - 70 - 50;
  const LEFT_X = 70, LEFT_W = CARD_X - 70 - 50;
  const RIGHT_X = CARD_X + CARD_W + 50, RIGHT_W = W - 70 - (CARD_X + CARD_W + 50);
  /** The label under the friends' QR code: how many seats are still open for a phone to take. */
  function joinLabel(st) {
    const open = st.game && st.game.open ? st.game.open : 0;
    if (open) return Ln(open, "{0} SEAT OPEN · SCAN TO JOIN", "{0} SEATS OPEN · SCAN TO JOIN", open);
    return st.game ? L("SCAN TO JOIN OR WATCH") : L("SCAN TO PLAY ALONG");
  }

  const BAR_Y = 850, THUMB_H = 190, THUMB_W = Math.round(THUMB_H * 63 / 88), QR_PX = 190;

  /** The players' life totals, in seat order, down the right side. */
  function players(ctx, gs, x, y, w, bottom, elapsed, redraw) {
    const ps = gs.players.slice(0, 8);
    // the rows fill the column beside the card (at most 170 px each), the words grow with them: readable from the couch
    const gap = 12, bh = Math.min(170, (bottom - y - gap * (ps.length - 1)) / ps.length);
    const big = (k, lo, hi) => Math.round(Math.min(hi, Math.max(lo, bh * k)));
    ps.forEach((p, i) => {
      const by = y + i * (bh + gap);
      const mine = gs.active === p.id;
      ctx.save();
      if (p.out) ctx.globalAlpha = 0.4;
      rr(ctx, x, by, w, bh, 16);
      ctx.fillStyle = "#241c16";
      ctx.fill();
      const art = p.commander && p.commander.art ? image(p.commander.art, redraw) : null;
      if (art) cover(ctx, art, x + 6, by + 6, w - 12, bh - 12, 12, 0.62);
      rr(ctx, x, by, 12, bh, 6);
      ctx.fillStyle = p.color;
      ctx.fill();
      const nameFont = fit(ctx, (mine ? "▶ " : "") + p.name, w - 200, SANS, 700, big(0.27, 30, 44), 16);
      const cn = cmdrName(p);
      text(ctx, (mine ? "▶ " : "") + p.name, x + 30, by + bh * (cn ? 0.36 : 0.44), nameFont, mine ? CREAM : CREAM_DIM);
      if (cn) text(ctx, cn, x + 30, by + bh * 0.62, fit(ctx, cn, w - 200, SANS, 500, big(0.165, 20, 28), 12), CREAM_DIM);    // the commander under the name
      const bits = [p.monarch ? L("Monarch") : null, p.initiative ? L("Initiative") : null, p.poison ? L("Poison {0}", p.poison) : null,
        p.cmd ? L("Cmd {0}", p.cmd) : null, taxBit(p), p.out ? L("Out") : null].filter(Boolean);
      if (p.clock !== null && p.clock !== undefined) bits.unshift(clockText(p.clock - (gs.clockRuns && mine ? elapsed : 0)));
      if (bits.length) text(ctx, bits.join(" · "), x + 30, by + bh * (cn ? 0.86 : 0.8), fit(ctx, bits.join(" · "), w - 200, SANS, 500, big(cn ? 0.135 : 0.16, cn ? 18 : 22, 26), 12), p.poison >= 10 || p.lethal ? "#ffb4a6" : KIN);
      text(ctx, String(p.life), x + w - 22, by + bh / 2 + 4, `800 ${Math.round(bh * 0.6)}px ${SERIF}`, p.lethal ? "#ffb4a6" : CREAM, "right", "middle");
      ctx.restore();
      if (mine) { rr(ctx, x, by, w, bh, 16); ctx.lineWidth = 5; ctx.strokeStyle = KIN; ctx.stroke(); }
    });
  }

  /** Before the first card (and no game yet tonight): how a card gets on the TV, as three numbered steps. */
  function howTo(ctx, st, x, y, w) {
    text(ctx, L("PLAY A CARD"), x, y, `500 24px ${SANS}`, KIN);
    y += 64;
    const steps = [L("Scan it with a phone's camera"), L("Or say its name to a phone"), L("Or type it in card search")];
    if (st.join) steps.push(L("Friends scan the QR code to join from their phones"));
    steps.forEach((s, i) => {
      ctx.beginPath();
      ctx.arc(x + 20, y - 11, 20, 0, Math.PI * 2);
      ctx.fillStyle = i === 3 ? KIN : SHU;
      ctx.fill();
      text(ctx, i === 3 ? "QR" : String(i + 1), x + 20, y - 10, `800 ${i === 3 ? 15 : 22}px ${SANS}`, CREAM, "center", "middle");
      const lines = wrap(ctx, s, `500 28px ${SANS}`, w - 64, 2);
      lines.forEach((ln, k) => text(ctx, ln, x + 64, y + k * 36, `500 28px ${SANS}`, i === 3 ? KIN : CREAM));
      y += 36 * lines.length + 34;
    });
  }

  function standings(ctx, t, x, y, w) {
    if (!t) return;
    text(ctx, Ln(t.games, "TONIGHT · {0} GAME", "TONIGHT · {0} GAMES", t.games), x, y, `500 24px ${SANS}`, KIN);
    y += 52;
    t.players.slice(0, 6).forEach((p, i) => {
      ctx.beginPath();
      ctx.arc(x + 12, y - 12, 12, 0, Math.PI * 2);
      ctx.fillStyle = p.color || KIN;
      ctx.fill();
      text(ctx, p.name, x + 40, y, fit(ctx, p.name, w - 150, SANS, 700, 32, 18), CREAM);
      text(ctx, `${p.wins} / ${p.games}`, x + w, y, `800 32px ${SERIF}`, i === 0 ? CREAM : CREAM_DIM, "right");
      y += 50;
    });
  }

  /**
   * The keyword helper: what the card's keywords mean (keywords.js), in the host's language, under its name. A few
   * at most (two of up to three lines when the card has rulings, else three of up to four), so the rulings keep room.
   */
  function keywordsBlock(ctx, f, x, y, w, foot, rulings) {
    const K = KW();
    const list = K ? K.explain(f.kw, f.text).slice(0, rulings ? (foot - y < 480 ? 1 : 2) : 3) : [];   // one beside the log: the rulings keep room
    if (!list.length) return y;
    y += 10;
    text(ctx, L("KEYWORDS"), x, y, `500 22px ${SANS}`, KIN);
    y += 40;
    const nf = `700 26px ${SANS}`, sf = `500 24px ${SANS}`;
    for (const k of list) {
      const room = Math.floor((foot - 10 - y) / 32);
      if (room < 2) break;
      text(ctx, k.name, x, y, nf, CREAM);
      y += 32;
      for (const l of wrap(ctx, symbols(L(k.say)), sf, w, Math.min(rulings ? 3 : 4, room - 1))) { text(ctx, l, x, y, sf, CREAM_DIM); y += 31; }
      y += 12;
    }
    return y;
  }

  /** Left of the card: its name, its keywords, then its rulings (as many as fit); without rulings its cost, type and text. */
  function words(ctx, f, x, y, w, bottom) {
    text(ctx, L("LAST PLAYED"), x, y, `500 24px ${SANS}`, KIN);
    y += 50;
    const big = f.name.length < 22;
    const tf = `800 ${big ? 52 : 42}px ${SERIF}`;
    for (const line of wrap(ctx, f.name, tf, w, 3)) { text(ctx, line, x, y, tf, CREAM); y += big ? 60 : 50; }
    let foot = bottom;
    if (f.by) {                                             // who played it, at the foot of the column
      foot = bottom - 46;
      ctx.beginPath();
      ctx.arc(x + 13, bottom - 12, 13, 0, Math.PI * 2);
      ctx.fillStyle = f.by.color || KIN;
      ctx.fill();
      text(ctx, L("played by {0}", f.by.name), x + 40, bottom - 2, fit(ctx, L("played by {0}", f.by.name), w - 40, SANS, 500, 30, 18), CREAM_DIM);
    }
    const line = 34, ruled = !!(f.rulings && f.rulings.length);
    if (f.unread && f.text && ruled) {                      // the card itself can't be read: its text first, the rulings under it
      const tx = `500 27px ${SANS}`, room = Math.max(3, Math.floor((foot - 20 - y) / 36));
      y += 6;
      text(ctx, L("RULES TEXT"), x, y, `500 22px ${SANS}`, KIN);
      y += 40;
      for (const l of wrap(ctx, symbols(f.text), tx, w, room)) { text(ctx, l, x, y, tx, CREAM); y += 36; }
      y += 8;
    }
    if (!(f.unread && f.text && ruled)) y = keywordsBlock(ctx, f, x, y, w, foot, !!(f.rulings && f.rulings.length));
    if (f.rulings && f.rulings.length && foot - 60 - y < line) return;   // no room for one: no empty heading
    if (f.rulings && f.rulings.length) {
      y += 10;
      text(ctx, L("RULINGS"), x, y, `500 22px ${SANS}`, KIN);
      y += 40;
      const rf = `500 25px ${SANS}`;
      for (const r of f.rulings) {
        const room = Math.floor((foot - 10 - y) / line);
        if (room < 1) break;                                 // no room for (the start of) another one
        const lines = wrap(ctx, symbols(r), rf, w - 28, room);
        ctx.beginPath();
        ctx.arc(x + 7, y - 9, 5, 0, Math.PI * 2);
        ctx.fillStyle = KIN;
        ctx.fill();
        for (const l of lines) { text(ctx, l, x + 28, y, rf, CREAM); y += line; }
        y += 14;
      }
      return;
    }
    if (f.cost) {                                           // the official symbols, the text where one didn't load
      const font = `700 28px ${SANS}`;
      text(ctx, L("Cost"), x, y, font, KIN);
      ctx.font = font;
      let cx = x + ctx.measureText(L("Cost")).width + 16;
      for (const part of String(f.cost).split(/(\{[^}]+\})/).filter(Boolean)) {
        const img = /^\{[^}]+\}$/.test(part) ? image(symbolUrl(part)) : null;
        if (img) { ctx.drawImage(img, cx, y - 27, 32, 32); cx += 36; continue; }
        const s = /^\{/.test(part) ? symbols(part) : part;
        text(ctx, s, cx, y, font, KIN);
        ctx.font = font;
        cx += ctx.measureText(s).width + 6;
      }
      y += 44;
    }
    if (f.type) {                                           // the type's Cardzuki seals, then the type line
      const seals = typesOf(f.type);
      let tx = x;
      for (const t of seals) if (drawType(ctx, t, tx, y - 28, 32, KIN)) tx += 40;
      const lines = wrap(ctx, f.type, `500 28px ${SANS}`, w - (tx - x), 2);
      for (const l of lines) { text(ctx, l, tx, y, `500 28px ${SANS}`, KIN); y += 38; }
      if (seals.length && lines.length < 2) y += 6;
    }
    if (f.text) {
      y += 12;
      const room = Math.max(1, Math.floor((foot - 60 - y) / 36));
      for (const l of wrap(ctx, symbols(f.text), `500 27px ${SANS}`, w, room)) { text(ctx, l, x, y, `500 27px ${SANS}`, CREAM); y += 36; }
    }
    if (f.pt && y < foot - 50) { y += 12; text(ctx, f.pt, x, y + 6, `800 36px ${SERIF}`, CREAM); }
  }

  /** The Last played bar: the cards before the one in the middle, newest first, a stripe in the player's colour. */
  function bar(ctx, list, x, y, right, redraw) {
    if (!list.length) return;
    text(ctx, L("BEFORE"), x, y - 14, `500 22px ${SANS}`, KIN);
    let bx = x;
    for (const b of list) {
      if (bx + THUMB_W > right) break;
      const p = image(b.small, redraw);
      if (p) cover(ctx, p, bx, y, THUMB_W, THUMB_H, 10, 0);
      else {
        rr(ctx, bx, y, THUMB_W, THUMB_H, 10);
        ctx.fillStyle = "#2a211b";
        ctx.fill();
        for (const [i, l] of wrap(ctx, b.name || "", `700 16px ${SANS}`, THUMB_W - 16, 4).entries()) text(ctx, l, bx + 8, y + 26 + i * 20, `700 16px ${SANS}`, CREAM_DIM);
      }
      if (b.by && b.by.color) { ctx.fillStyle = b.by.color; ctx.fillRect(bx, y + THUMB_H + 6, THUMB_W, 7); }
      bx += THUMB_W + 18;
    }
  }

  /** The card in the middle, or the place where it will be. */
  function middle(ctx, st, redraw, box) {
    const [CARD_X, CARD_Y, CARD_W, CARD_H] = box || [CX, CY, CW, CH];
    rr(ctx, CARD_X - 3, CARD_Y - 3, CARD_W + 6, CARD_H + 6, 34);
    ctx.fillStyle = st.focus ? "#463828" : "#221a15";
    ctx.fill();
    if (!st.focus) {
      text(ctx, "札", CARD_X + CARD_W / 2, CARD_Y + CARD_H * 0.36, `800 200px ${SERIF}`, SHU, "center", "middle");
      text(ctx, L("Waiting for the"), CARD_X + CARD_W / 2, CARD_Y + CARD_H * 0.62, `800 44px ${SERIF}`, CREAM, "center", "middle");
      text(ctx, L("first card"), CARD_X + CARD_W / 2, CARD_Y + CARD_H * 0.62 + 56, `800 44px ${SERIF}`, CREAM, "center", "middle");
      text(ctx, L("Scan, say or type one on a phone"), CARD_X + CARD_W / 2, CARD_Y + CARD_H * 0.62 + 120, `500 24px ${SANS}`, CREAM_DIM, "center", "middle");
      return;
    }
    const pic = image(st.focus.image, redraw);
    if (pic) cover(ctx, pic, CARD_X, CARD_Y, CARD_W, CARD_H, 32, 0);
    else text(ctx, st.focus.name, CARD_X + CARD_W / 2, CARD_Y + CARD_H / 2, fit(ctx, st.focus.name, CARD_W - 60, SERIF, 800, 44, 22), CREAM_DIM, "center", "middle");
  }

  /** A d20, a coin, the planar die or who starts, over everything for its few seconds. */
  function eventView(ctx, ev, redraw) {
    ctx.fillStyle = "rgba(20,16,13,0.93)";
    ctx.fillRect(0, 0, W, H);
    if (ev.kind === "roll") {
      text(ctx, (ev.title || "").toUpperCase(), W / 2, 230, `500 40px ${SANS}`, KIN, "center", "middle");
      text(ctx, ev.big || "", W / 2, H / 2, fit(ctx, ev.big || "", W - 200, SERIF, 800, 300, 80), CREAM, "center", "middle");
      if (ev.sub) text(ctx, ev.sub, W / 2, H / 2 + 220, `500 44px ${SANS}`, CREAM_DIM, "center", "middle");
      if (ev.by) text(ctx, L("thrown by {0}", ev.by), W / 2, H - 120, `500 32px ${SANS}`, CREAM_DIM, "center", "middle");
    } else if (ev.kind === "who") {
      text(ctx, L("WHO STARTS?"), W / 2, 150, `500 40px ${SANS}`, KIN, "center", "middle");
      const last = ev.rounds[ev.rounds.length - 1] || [];
      const n = last.length || 1;
      const bw = Math.min(280, (W - 200) / n - 30);
      last.forEach((r, i) => {
        const bx = W / 2 - (n * (bw + 30) - 30) / 2 + i * (bw + 30), by = 300;
        const win = r.name === ev.winner.name;
        rr(ctx, bx, by, bw, bw * 1.25, 24);
        ctx.fillStyle = r.color;
        ctx.fill();
        if (win) { ctx.lineWidth = 10; ctx.strokeStyle = KIN; ctx.stroke(); }
        text(ctx, String(r.v), bx + bw / 2, by + bw * 0.62, `800 ${Math.round(bw * 0.55)}px ${SERIF}`, CREAM, "center", "middle");
        text(ctx, r.name, bx + bw / 2, by + bw * 1.25 + 50, fit(ctx, r.name, bw, SANS, 700, 34, 18), win ? CREAM : CREAM_DIM, "center", "middle");
      });
      if (ev.rounds.length > 1) text(ctx, Ln(ev.rounds.length - 1, "after {0} tie", "after {0} ties", ev.rounds.length - 1), W / 2, 230, `500 30px ${SANS}`, CREAM_DIM, "center", "middle");
      text(ctx, L("{0} starts", ev.winner.name), W / 2, H - 170, `800 110px ${SERIF}`, ev.winner.color || CREAM, "center", "middle");
    } else if (ev.kind === "plane" || ev.kind === "scheme") {
      // a plane (its picture is stored turned on its side: drawn turned back, landscape) or a scheme set in motion
      const c = ev.card || {};
      text(ctx, (ev.title || "").toUpperCase() + (ev.by ? `  ·  ${ev.by}` : ""), W / 2, 92, `500 40px ${SANS}`, ev.title && /chaos/i.test(ev.title) ? SHU : KIN, "center", "middle");
      const pic = c.image ? image(c.image, redraw) : null;
      if (ev.kind === "plane") {
        const bw = 1240, bh = Math.round(bw * 672 / 936), cx = W / 2, cy = 140 + bh / 2;
        if (pic) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(Math.PI / 2);
          cover(ctx, pic, -bh / 2, -bw / 2, bh, bw, 26, 0);
          ctx.restore();
        } else text(ctx, c.name || "", cx, cy, fit(ctx, c.name || "", bw - 80, SERIF, 800, 90, 40), CREAM, "center", "middle");
      } else {
        const bh = 860, bw = Math.round(bh * 672 / 936), x = W / 2 - bw - 30, y = 150;
        if (pic) cover(ctx, pic, x, y, bw, bh, 26, 0);
        const tx = W / 2 + 30, tw = W - 120 - tx;
        let ty = 240;
        for (const l of wrap(ctx, c.name || "", `800 60px ${SERIF}`, tw, 3)) { text(ctx, l, tx, ty, `800 60px ${SERIF}`, CREAM); ty += 72; }
        if (c.type) { text(ctx, c.type, tx, ty + 10, `500 32px ${SANS}`, KIN); ty += 70; }
        for (const l of wrap(ctx, symbols(c.text || ""), `500 34px ${SANS}`, tw, 14)) { text(ctx, l, tx, ty, `500 34px ${SANS}`, CREAM); ty += 46; }
      }
    } else if (ev.kind === "result") {
      let y = 330;
      const art = ev.art ? image(ev.art, redraw) : null;
      if (art) {
        const pw = 620, ph = Math.round(pw * art.height / art.width);
        cover(ctx, art, (W - pw) / 2, 110, pw, ph, 24, 0);
        y = 110 + ph + 90;
      }
      const title = ev.winner ? L("{0} wins!", ev.winner.name) : L("A draw");
      text(ctx, title, W / 2, y, fit(ctx, title, W - 200, SERIF, 800, 120, 50), (ev.winner && ev.winner.color) || CREAM, "center", "middle");
      const bits = [ev.commander, ev.rounds ? L("{0} rounds", ev.rounds) : null, ev.minutes ? L("{0} min", ev.minutes) : null].filter(Boolean);
      text(ctx, bits.join(" · "), W / 2, y + 100, `500 38px ${SANS}`, CREAM_DIM, "center", "middle");
    }
  }

  // ---------------------------------------------------------------- Rule 0: everyone's deck before the game
  const N_ = (x) => x;                                     // only marked for translation: translated where it's drawn
  const BRACKET_NAMES = ["", N_("Exhibition"), N_("Battlecruiser"), N_("Clash"), N_("High-Power"), N_("Unlimited")];

  /** The brackets at the table: {low, high, ok} (ok: at most one apart), or null with no deck picked. */
  function bracketSpread(lobby) {
    const b = (lobby || []).map((l) => l.deck && l.deck.bracket).filter((x) => x >= 1);
    if (!b.length) return null;
    const low = Math.min(...b), high = Math.max(...b);
    return { low, high, ok: high - low <= 1 };
  }

  function rule0Tile(ctx, l, x, y, w, h, big, redraw) {
    rr(ctx, x, y, w, h, 22);
    ctx.fillStyle = "rgba(42,29,22,0.9)";
    ctx.fill();
    const artH = big ? 230 : 110;
    const art = l.commander && l.commander.art ? image(l.commander.art, redraw) : null;
    if (art) cover(ctx, art, x, y, w, artH, 22, 0.15);
    else if (l.commander) for (const [j, c] of wrap(ctx, cmdrName(l), `800 ${big ? 34 : 24}px ${SERIF}`, w - 48, 2).entries())
      text(ctx, c, x + w / 2, y + artH / 2 + (j - 0.5) * (big ? 40 : 28), `800 ${big ? 34 : 24}px ${SERIF}`, CREAM_DIM, "center", "middle");
    ctx.fillStyle = l.color || KIN;
    ctx.fillRect(x, y + artH, w, 8);
    let ty = y + artH + (big ? 58 : 42);
    text(ctx, l.name, x + 24, ty, fit(ctx, l.name, w - 48, SERIF, 800, big ? 46 : 32, 20), CREAM);
    const d = l.deck;
    ty += big ? 40 : 30;
    const sub = d ? (d.name || (d.commanders || []).join(" + ")) : cmdrName(l);
    if (sub) text(ctx, sub, x + 24, ty, fit(ctx, sub, w - 48, SANS, 500, big ? 26 : 20, 14), CREAM_DIM);
    if (!d || !d.bracket) {
      text(ctx, L("No deck picked yet"), x + w / 2, y + h - (big ? 200 : 70), `500 ${big ? 28 : 20}px ${SANS}`, CREAM_DIM, "center", "middle");
      return;
    }
    ty += big ? 30 : 16;
    const num = String(d.bracket);
    text(ctx, num, x + 24, ty + (big ? 120 : 70), `800 ${big ? 150 : 84}px ${SERIF}`, KIN);
    ctx.font = `800 ${big ? 150 : 84}px ${SERIF}`;
    const nx = x + 24 + ctx.measureText(num).width + 18;
    text(ctx, L(BRACKET_NAMES[d.bracket] || "").toUpperCase(), nx, ty + (big ? 62 : 38), `700 ${big ? 30 : 20}px ${SANS}`, CREAM);
    const note = d.declared ? (d.min && d.min !== d.bracket ? L("said by the player · list: {0}+", d.min) : L("said by the player")) : L("from the deck list");
    text(ctx, note, nx, ty + (big ? 100 : 62), `500 ${big ? 22 : 16}px ${SANS}`, CREAM_DIM);
    ty += big ? 170 : 96;
    const lines = [];
    if (d.gc) lines.push([Ln(d.gc, "{0} Game Changer{1}", "{0} Game Changers{1}", d.gc, big && d.gcNames.length ? `: ${d.gcNames.join(", ")}` : ""), KIN]);
    if (d.tutors) lines.push([Ln(d.tutors, "{0} tutor", "{0} tutors", d.tutors), CREAM]);
    if (d.extraTurns) lines.push([Ln(d.extraTurns, "{0} extra-turn card", "{0} extra-turn cards", d.extraTurns), CREAM]);
    if (d.mld) lines.push([L("Mass land denial ({0})", d.mld), SHU]);
    if (d.combos.length) lines.push(big ? [Ln(d.combos.length, "Combo: {0}", "Combos: {0}", d.combos.join("; ")), SHU] : [Ln(d.combos.length, "{0} two-card combo", "{0} two-card combos", d.combos.length), SHU]);
    if (!lines.length && !d.declared) lines.push([L("No Game Changers, tutors, extra turns, land denial or known combos"), CREAM_DIM]);
    const font = `500 ${big ? 26 : 18}px ${SANS}`;
    for (const [t, c] of lines) {
      for (const l2 of wrap(ctx, t, font, w - 48, big ? 3 : 1)) {
        if (ty > y + h - 20) return;
        text(ctx, l2, x + 24, ty, font, c);
        ty += big ? 34 : 24;
      }
    }
  }

  function rule0View(ctx, st, redraw) {
    const lobby = st.lobby || [];
    text(ctx, L("RULE 0 · WHAT ARE WE PLAYING?"), W / 2, 100, `800 46px ${SERIF}`, CREAM, "center", "middle");
    if (!lobby.length) {
      text(ctx, L("Nobody has joined yet"), W / 2, H / 2, `800 60px ${SERIF}`, CREAM_DIM, "center", "middle");
    } else {
      const n = lobby.length, cols = n <= 4 ? n : 4, rows = Math.ceil(n / cols), gap = 30;
      const tw = Math.min(520, (W - 140 - gap * (cols - 1)) / cols), th = rows === 1 ? 760 : 375;
      const x0 = (W - (tw * cols + gap * (cols - 1))) / 2;
      lobby.forEach((l, i) => rule0Tile(ctx, l, x0 + (i % cols) * (tw + gap), 160 + Math.floor(i / cols) * (th + 20), tw, th, rows === 1, redraw));
    }
    const sp = bracketSpread(lobby);
    if (sp) {
      const line = sp.low === sp.high ? L("Everyone at bracket {0}: good to go", sp.low) : sp.ok ? L("Brackets {0} and {1}: close enough", sp.low, sp.high) : L("Brackets {0} to {1}: talk it over", sp.low, sp.high);
      ctx.font = `800 40px ${SERIF}`;
      const bw = ctx.measureText(line).width + 90;
      rr(ctx, W / 2 - bw / 2, 960, bw, 74, 37);
      ctx.fillStyle = sp.ok ? "#2f6b45" : SHU;
      ctx.fill();
      text(ctx, line, W / 2, 998, `800 40px ${SERIF}`, CREAM, "center", "middle");
    }
    if (st.join && root.TkQR) {
      const q = 120;
      try { root.TkQR.draw(ctx, st.join, W - 70 - q, 30, q); } catch (e) { /* too long a link */ }
    }
  }

  // ---------------------------------------------------------------- the trade table
  const TRADE_SHOWN = 18;                        // card pictures per side (6 a row, 3 rows), then "+n more"
  const money = (cur, v) => `${cur}${(v || 0).toFixed(2)}`;

  /** One side of a trade: the name, accepted or not, the cards it gives with their prices, its total. */
  function tradeSide(ctx, t, sd, who, x, w, redraw) {
    const ok = t.ok[who];
    rr(ctx, x, 150, w, 800, 26);
    ctx.fillStyle = "rgba(42,29,22,0.85)";
    ctx.fill();
    if (ok) { ctx.lineWidth = 5; ctx.strokeStyle = "#4fd18b"; ctx.stroke(); }
    if (!sd) {
      text(ctx, L("Waiting for the other trader"), x + w / 2, 480, `800 44px ${SERIF}`, CREAM, "center", "middle");
      text(ctx, L("Scan the QR code to join the trade"), x + w / 2, 550, `500 28px ${SANS}`, CREAM_DIM, "center", "middle");
      return;
    }
    text(ctx, sd.name, x + 36, 212, fit(ctx, sd.name, w - 330, SERIF, 800, 52, 26), CREAM, "left", "middle");
    text(ctx, ok ? L("✓ ACCEPTED") : Ln(sd.cards.length, "GIVES {0} CARD", "GIVES {0} CARDS", sd.cards.length), x + w - 36, 212, `700 26px ${SANS}`, ok ? "#4fd18b" : KIN, "right", "middle");
    const per = sd.cards.length <= 4 ? 4 : sd.cards.length <= 10 ? 5 : 6, gap = 18, cw = Math.floor((w - 72 - gap * (per - 1)) / per), ch = Math.round(cw * 1.395);
    const shown = sd.cards.slice(0, sd.cards.length > TRADE_SHOWN ? TRADE_SHOWN - 1 : TRADE_SHOWN);
    shown.forEach((c, i) => {
      const cx = x + 36 + (i % per) * (cw + gap), cy = 262 + Math.floor(i / per) * (ch + 48);
      const pic = c.small ? image(c.small, redraw) : null;
      rr(ctx, cx, cy, cw, ch, 8);
      ctx.fillStyle = "#221a15";
      ctx.fill();
      if (pic) cover(ctx, pic, cx, cy, cw, ch, 8, 0);
      else for (const [j, l] of wrap(ctx, c.name, `700 16px ${SANS}`, cw - 12, 4).entries()) text(ctx, l, cx + cw / 2, cy + 30 + j * 20, `700 16px ${SANS}`, CREAM_DIM, "center");
      if (c.foil) text(ctx, "✨", cx + cw - 8, cy + 8, `700 24px ${SANS}`, CREAM, "right", "top");
      text(ctx, c.price ? money(t.cur, c.price) : L("no price"), cx + cw / 2, cy + ch + 24, `700 22px ${SANS}`, c.price ? CREAM : CREAM_DIM, "center", "middle");
    });
    if (sd.cards.length > shown.length) {
      const i = shown.length, cx = x + 36 + (i % per) * (cw + gap), cy = 262 + Math.floor(i / per) * (ch + 48);
      rr(ctx, cx, cy, cw, ch, 8);
      ctx.fillStyle = "#463828";
      ctx.fill();
      text(ctx, `+${sd.cards.length - shown.length}`, cx + cw / 2, cy + ch / 2, `800 44px ${SERIF}`, CREAM, "center", "middle");
    }
    if (!sd.cards.length) text(ctx, L("No cards yet"), x + w / 2, 520, `500 30px ${SANS}`, CREAM_DIM, "center", "middle");
    text(ctx, money(t.cur, t.totals[who]), x + w - 36, 900, `800 54px ${SERIF}`, KIN, "right", "middle");
    text(ctx, L("TOTAL"), x + 36, 900, `500 24px ${SANS}`, CREAM_DIM, "left", "middle");
  }

  function tradeView(ctx, st, redraw) {
    const t = st.trade;
    text(ctx, L("⇄ TRADE TABLE"), W / 2, 100, `800 44px ${SERIF}`, CREAM, "center", "middle");
    const w = 860;
    tradeSide(ctx, t, t.host, "host", 70, w, redraw);
    tradeSide(ctx, t, t.guest, "guest", W - 70 - w, w, redraw);
    const tt = t.totals;
    const getter = tt.ahead === "host" ? t.host && t.host.name : tt.ahead === "guest" ? t.guest && t.guest.name : null;
    const line = !t.guest ? "" : getter ? `${getter} gets ${money(t.cur, tt.diff)} more` : "Even trade";
    if (line) {
      ctx.font = `800 40px ${SERIF}`;
      const bw = Math.min(W - 200, ctx.measureText(line).width + 90);
      rr(ctx, W / 2 - bw / 2, 985, bw, 72, 36);
      ctx.fillStyle = getter ? SHU : "#2f6b45";
      ctx.fill();
      text(ctx, line, W / 2, 1022, `800 40px ${SERIF}`, CREAM, "center", "middle");
    }
    if (tt.unpriced) text(ctx, L("{0} without a price", tt.unpriced), W - 70, 1022, `500 22px ${SANS}`, CREAM_DIM, "right", "middle");
    if (st.join && root.TkQR && !t.guest) {
      const q = 200, qx = W - 70 - w / 2 - q / 2, qy = 620;
      try { root.TkQR.draw(ctx, st.join, qx, qy, q); } catch (e) { /* too long a link */ }
    }
    if (t.done) {
      ctx.fillStyle = "rgba(20,16,13,0.9)";
      ctx.fillRect(0, 0, W, H);
      text(ctx, L("Trade done ✓"), W / 2, H / 2 - 40, `800 130px ${SERIF}`, "#4fd18b", "center", "middle");
      text(ctx, L("{0} ⇄ {1} · {2} for {3} cards", t.host.name, t.guest ? t.guest.name : "", t.host.cards.length, t.guest ? t.guest.cards.length : 0), W / 2, H / 2 + 90, `500 40px ${SANS}`, CREAM_DIM, "center", "middle");
    }
  }

  /** A player's commander (and partner) as one line, "" without one. */
  const cmdrName = (p) => (p && p.commander ? p.commander.name + (p.partner ? ` + ${p.partner.name}` : "") : "");

  /** Who joined from their phones, before the game starts: two a row, from `bottom` up; returns the top. */
  function lobbyBlock(ctx, lobby, x, w, bottom) {
    const withCmd = lobby.some((l) => l.commander);
    const rows = Math.ceil(lobby.length / 2), bh = withCmd ? 70 : 56, gap = 10, bw = (w - gap) / 2;
    const top = bottom - rows * bh - (rows - 1) * gap;
    text(ctx, L("AT THE TABLE · {0}", lobby.length), x, top - 18, `500 22px ${SANS}`, KIN);
    lobby.forEach((l, i) => {
      const bx = x + (i % 2) * (bw + gap), by = top + Math.floor(i / 2) * (bh + gap);
      rr(ctx, bx, by, bw, bh, 12);
      ctx.fillStyle = "#241c16";
      ctx.fill();
      rr(ctx, bx, by, 10, bh, 5);
      ctx.fillStyle = l.color || KIN;
      ctx.fill();
      if (withCmd) {                                         // the name, the commander under it
        text(ctx, l.name, bx + 26, by + 30, fit(ctx, l.name, bw - 40, SANS, 700, 24, 14), CREAM);
        const cn = cmdrName(l);
        text(ctx, cn || L("no commander yet"), bx + 26, by + 56, fit(ctx, cn || L("no commander yet"), bw - 40, SANS, 500, 18, 11), cn ? KIN : CREAM_DIM);
      } else text(ctx, l.name, bx + 26, by + bh / 2 + 1, fit(ctx, l.name, bw - 40, SANS, 700, 24, 14), CREAM, "left", "middle");
    });
    return top - 50;
  }

  /** The life totals small in the bottom-left corner: two a row; returns their top. */
  function lifeCorner(ctx, gs, x, w, bottom, elapsed, redraw) {
    // read from the couch: up to four players a row each, as wide as the column; more go two beside each other
    const ps = gs.players.slice(0, 8), wide = ps.length <= 4;
    const cols = wide ? 1 : 2, rows = Math.ceil(ps.length / cols), bh = wide ? 100 : 108, gap = 10, bw = (w - gap * (cols - 1)) / cols;
    const top = bottom - rows * bh - (rows - 1) * gap;
    ps.forEach((p, i) => {
      const bx = x + (i % cols) * (bw + gap), by = top + Math.floor(i / cols) * (bh + gap);
      const mine = gs.active === p.id;
      ctx.save();
      if (p.out) ctx.globalAlpha = 0.4;
      rr(ctx, bx, by, bw, bh, 16);
      ctx.fillStyle = "#241c16";
      ctx.fill();
      const art = p.commander && p.commander.art ? image(p.commander.art, redraw) : null;
      if (art) cover(ctx, art, bx + 6, by + 6, bw - 12, bh - 12, 12, 0.6);
      rr(ctx, bx, by, 10, bh, 5);
      ctx.fillStyle = p.color;
      ctx.fill();
      const cn = cmdrName(p), name = (mine ? "▶ " : "") + p.name;
      const bits = [p.monarch ? L("Monarch") : null, p.poison ? L("Poison {0}", p.poison) : null, p.cmd ? L("Cmd {0}", p.cmd) : null, taxBit(p)].filter(Boolean);
      if (p.clock !== null && p.clock !== undefined) bits.unshift(clockText(p.clock - (gs.clockRuns && mine ? elapsed : 0)));
      const status = bits.join(" · "), lf = `800 ${wide ? 78 : 56}px ${SERIF}`;
      ctx.font = lf;
      const lifeW = ctx.measureText(String(p.life)).width, tw = bw - 24 - 16 - lifeW - 14;          // the words keep clear of the life total
      if (wide) {
        text(ctx, name, bx + 24, by + (cn || status ? 36 : 60), fit(ctx, name, tw, SANS, 700, 32, 20), mine ? CREAM : CREAM_DIM);
        if (cn) text(ctx, cn, bx + 24, by + (status ? 60 : 68), fit(ctx, cn, tw, SANS, 500, 20, 14), CREAM_DIM);           // the commander under the name
        if (status) text(ctx, status, bx + 24, by + bh - 12, fit(ctx, status, tw, SANS, 700, 24, 16), p.lethal ? "#ffb4a6" : KIN);
        text(ctx, String(p.life), bx + bw - 16, by + bh / 2 + 4, lf, p.lethal ? "#ffb4a6" : CREAM, "right", "middle");
      } else {                                               // half as wide: under the name what counts, the commander only when there is nothing
        text(ctx, name, bx + 24, by + 46, fit(ctx, name, tw, SANS, 700, 28, 18), mine ? CREAM : CREAM_DIM);
        const under = status || cn;
        if (under) text(ctx, under, bx + 24, by + bh - 14, fit(ctx, under, bw - 40, SANS, status ? 700 : 500, 22, 16), status ? (p.lethal ? "#ffb4a6" : KIN) : CREAM_DIM);
        text(ctx, String(p.life), bx + bw - 16, by + 42, lf, p.lethal ? "#ffb4a6" : CREAM, "right", "middle");
      }
      ctx.restore();
      if (mine) { rr(ctx, bx, by, bw, bh, 16); ctx.lineWidth = 5; ctx.strokeStyle = KIN; ctx.stroke(); }
    });
    return top;
  }

  /** The cards played before the one in the middle, newest first, three a row, a stripe in the player's colour. */
  function playedColumn(ctx, list, x, y, w, bottom, redraw) {
    const gap = 14, cols = 3, tw = (w - gap * (cols - 1)) / cols, th = tw * 88 / 63;
    text(ctx, L("BEFORE"), x, y, `500 22px ${SANS}`, KIN);
    y += 16;
    list.forEach((b, i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const bx = x + col * (tw + gap), by = y + row * (th + 26);
      if (by + th > bottom) return;
      const p = image(b.small, redraw);
      if (p) cover(ctx, p, bx, by, tw, th, 9, 0);
      else {
        rr(ctx, bx, by, tw, th, 9);
        ctx.fillStyle = "#2a211b";
        ctx.fill();
        for (const [k, l] of wrap(ctx, b.name || "", `700 15px ${SANS}`, tw - 14, 4).entries()) text(ctx, l, bx + 7, by + 24 + k * 19, `700 15px ${SANS}`, CREAM_DIM);
      }
      if (b.by && b.by.color) { ctx.fillStyle = b.by.color; ctx.fillRect(bx, by + th + 6, tw, 6); }
    });
  }

  // what happened, during a game, bottom right (where the friends' QR code is before it): 6 lines beside the bar, 8 with the card only
  const LOG_W = 470, S_LOG_LINES = 8, logH = (lines) => 48 + lines * 34;
  const logOn = (st) => !!(st.showLog && st.game);

  /** What happened, `lines` rows of it, newest first and brightest, with a dot in the player's colour. */
  function logBlock(ctx, st, x, y, w, lines) {
    if (!(st.log || []).length) return;
    text(ctx, L("WHAT HAPPENED"), x, y, `500 22px ${SANS}`, KIN);
    // a long line goes on under itself, as large as the others; `lines` counts rows, and an event that doesn't fit whole waits
    let row = 0;
    for (const [i, e] of st.log.entries()) {
      const font = `${i ? 500 : 700} 24px ${SANS}`, ls = wrap(ctx, logLine(e), font, w - 24, 3);          // three: the total at the end is never cut off
      if (row + ls.length > lines) break;
      const by = y + 40 + row * 34;
      if (e.color) { ctx.beginPath(); ctx.arc(x + 7, by - 8, 6, 0, Math.PI * 2); ctx.fillStyle = e.color; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = CREAM_DIM; ctx.stroke(); }
      ls.forEach((l, k) => text(ctx, l, x + 24, by + k * 34, font, i ? CREAM_DIM : CREAM));
      row += ls.length;
    }
  }

  /** "single": only the last card, as tall as the screen allows; its words and the life totals left of it. */
  function single(ctx, st, elapsed, redraw) {
    middle(ctx, st, redraw, [S_X, S_Y, S_W, S_H]);
    const bottom = H - 40;
    const lifeTop = st.game ? lifeCorner(ctx, st.game, 70, S_LEFT_W, bottom, elapsed, redraw)
      : st.lobby && st.lobby.length ? lobbyBlock(ctx, st.lobby, 70, S_LEFT_W, bottom) : bottom;
    if (st.focus) words(ctx, st.focus, 70, 110, S_LEFT_W, lifeTop - 40);
    else if (st.tonight) standings(ctx, st.tonight, 70, 110, S_LEFT_W);
    // right of the card: whose turn, the round and timer, the count, the friends' QR code
    const rx = S_X + S_W + 60, rw = W - 60 - rx;
    let y = 110;
    if (st.count) { text(ctx, Ln(st.count, "{0} CARD PLAYED", "{0} CARDS PLAYED", st.count), rx, y, `500 24px ${SANS}`, KIN); y += 56; }
    const line = topLine(st.game, elapsed);
    if (line) for (const l of wrap(ctx, line.replace(/  ·  /g, "\n"), `700 32px ${SANS}`, rw, 6)) { text(ctx, l, rx, y, `700 32px ${SANS}`, st.game.paused ? CREAM_DIM : CREAM); y += 44; }
    let qrTop = st.join && root.TkQR && !st.event ? H - 60 - Math.min(220, rw) - 40 : H - 40;
    if (logOn(st)) { qrTop -= logH(S_LOG_LINES); logBlock(ctx, st, rx, qrTop + 22, rw, S_LOG_LINES); }
    if ((st.before || []).length) playedColumn(ctx, st.before, rx, y + 24, rw, qrTop - 20, redraw);
    else if (!st.game && st.tonight && st.focus) standings(ctx, st.tonight, rx, y + 30, rw);
    if (st.join && root.TkQR && !st.event) {
      const q = Math.min(220, rw), x = W - 60 - q, qy = H - 60 - q;
      try { root.TkQR.draw(ctx, st.join, x, qy, q); text(ctx, joinLabel(st), x + q / 2, qy - 14, `500 20px ${SANS}`, KIN, "center"); } catch (e) { /* too long a link */ }
    }
  }

  /**
   * Paint st on ctx (1920 x 1080). opts: {elapsed: ms since st.now, redraw: called when a
   * picture arrives}.
   */
  function draw(ctx, st, opts) {
    const o = opts || {};
    const elapsed = o.elapsed || 0;
    cur = st && st.lang ? st.lang : "en";
    if (I && I.need) I.need(cur, o.redraw);                // a TV page loads the host's table the first time
    background(ctx);
    text(ctx, "花札 · CARDZUKI TABLE", 70, 58, `500 24px ${SANS}`, KIN);
    if (!st) return;
    if (st.duel && root.TkDuelView) {                      // a game of Pokémon, Yu-Gi-Oh! or One Piece (duelview.js)
      root.TkDuelView.draw({ text, fit, rr, cover, wrap, image, bar, logBlock, L, W, H, SERIF, SANS, KIN, CREAM, CREAM_DIM, SHU }, ctx, st, { elapsed, redraw: o.redraw });
      if (st.event) eventView(ctx, st.event, o.redraw);
      return;
    }
    if (st.rule0) {                                        // before the game: everyone's deck and bracket
      rule0View(ctx, st, o.redraw);
      if (st.event) eventView(ctx, st.event, o.redraw);
      return;
    }
    if (st.trade) {                                        // the trade table takes the whole screen
      tradeView(ctx, st, o.redraw);
      if (st.event) eventView(ctx, st.event, o.redraw);
      return;
    }
    if (st.layout === "single") {
      single(ctx, st, elapsed, o.redraw);
      if (st.event) eventView(ctx, st.event, o.redraw);
      return;
    }
    if (st.count) {
      const label = Ln(st.count, "{0} CARD PLAYED", "{0} CARDS PLAYED", st.count);
      text(ctx, label, W - 70, 58, `500 24px ${SANS}`, KIN, "right");
    }
    const line = topLine(st.game, elapsed);
    if (line) text(ctx, line, CARD_X + CARD_W / 2, 60, fit(ctx, line, 900, SANS, 700, 30, 18), st.game.paused ? CREAM_DIM : CREAM, "center");
    middle(ctx, st, o.redraw);
    if (st.focus) words(ctx, st.focus, LEFT_X, CARD_Y + 30, LEFT_W, CARD_Y + CARD_H);
    else if (st.tonight) standings(ctx, st.tonight, LEFT_X, CARD_Y + 30, LEFT_W);
    else howTo(ctx, st, LEFT_X, CARD_Y + 30, LEFT_W);
    if (st.game) players(ctx, st.game, RIGHT_X, CARD_Y, RIGHT_W, CARD_Y + CARD_H, elapsed, o.redraw);
    else if (st.lobby && st.lobby.length) lobbyBlock(ctx, st.lobby, RIGHT_X, RIGHT_W, CARD_Y + CARD_H);
    else if (st.tonight && st.focus) standings(ctx, st.tonight, RIGHT_X, CARD_Y + 30, RIGHT_W);
    const qr = st.join && root.TkQR, log = logOn(st) && !qr;
    bar(ctx, st.before || [], LEFT_X, BAR_Y, log ? W - 70 - LOG_W - 40 : qr ? W - 70 - QR_PX - 40 : W - 70, o.redraw);
    if (log) logBlock(ctx, st, W - 70 - LOG_W, BAR_Y - 14, LOG_W, 6);
    if (st.event) eventView(ctx, st.event, o.redraw);
    else if (qr) {
      const x = W - 70 - QR_PX, y = BAR_Y - 6;
      try { root.TkQR.draw(ctx, st.join, x, y, QR_PX); text(ctx, joinLabel(st), x + QR_PX / 2, y - 12, `500 20px ${SANS}`, KIN, "center"); } catch (e) { /* too long a link */ }
    }
  }

  const api = { cmdrName, logOf, logWait, lastTap, LOG_WAIT: WAIT_MS, logLine, LOG_MAX, speakIn: (lang) => { cur = lang || "en"; }, forCast, BRACKET_NAMES, bracketSpread, deckOf, W, H, EVENT_MS, BEFORE_MAX, BAR_MAX, state, card, rulings, tonight, pictures, symbols, symbolUrl, costSymbols, typesOf, typeGlyph, loadManaFont, drawType, TYPE_ORDER, clockText, taxBit, topLine, image, ready, draw, spoken, query, findCard };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.TkDisplay = api;
})(typeof window !== "undefined" ? window : globalThis);
