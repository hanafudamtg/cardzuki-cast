/* Cardzuki: a game of Pokémon, Yu-Gi-Oh! or One Piece on the TV, and what happened in it in words. display.js draws every picture of the TV and
 * hands a state with a `duel` (cards/duel.js view) here: the two players left and right, the card shown between them (before the first one
 * the score, whose turn it is and the clock), the cards before it and the log below.
 *
 * - draw(k, ctx, st, o): k: display.js's drawing helpers and its words (L in the host's language).
 * - line(L, e): one entry of duel.js logOf in words, for the TV, the app's log and the other player's phone.
 * - pictures(st): the pictures it needs. CONDITION(L): the Special Conditions' names.
 */
(function (root) {
  "use strict";
  const CONDITION = (L) => ({ asleep: L("Asleep"), confused: L("Confused"), paralyzed: L("Paralyzed"), poisoned: L("Poisoned"), burned: L("Burned") });
  const PHASE = (L) => ({ draw: L("Draw Phase"), standby: L("Standby Phase"), main1: L("Main Phase 1"), battle: L("Battle Phase"), main2: L("Main Phase 2"), end: L("End Phase") });
  const num = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, "\u2009");

  function line(L, e) {
    const who = e.who, n = Math.abs(e.d === undefined ? e.n || 0 : e.d), up = e.d > 0;
    switch (e.kind) {
      case "first": return L("{0} goes first", who);
      case "turn": return L("Turn {0}: {1}", e.n, who);
      case "lp": return up ? L("{0} gained {1} LP → {2}", who, n, e.to) : L("{0} lost {1} LP → {2}", who, n, e.to);
      case "half": return L("{0}'s LP were halved → {1}", who, e.to);
      case "counters": return L("{0}: counters → {1}", who, e.to);
      case "prize": if (n === 1) return up ? L("{0} put a Prize card back → {1} left", who, e.to) : L("{0} took a Prize card → {1} left", who, e.to);
        return up ? L("{0} put {1} Prize cards back → {2} left", who, n, e.to) : L("{0} took {1} Prize cards → {2} left", who, n, e.to);
      case "put": return e.active ? L("{0}: {1} is in the Active Spot", who, e.name) : L("{0} put {1} on the Bench", who, e.name);
      case "evolve": return e.from && e.from !== e.name ? L("{0}: {1} became {2}", who, e.from, e.name) : L("{0}: {1} is in play", who, e.name);
      case "dmg": return up ? L("{0}'s {1} took {2} damage → {3}", who, e.name || L("Pokémon"), n, e.to) : L("{0}'s {1}: {2} damage healed → {3}", who, e.name || L("Pokémon"), n, e.to);
      case "cond": return e.on ? L("{0}'s {1} is now {2}", who, e.name || L("Pokémon"), CONDITION(L)[e.key]) : L("{0}'s {1} is no longer {2}", who, e.name || L("Pokémon"), CONDITION(L)[e.key]);
      case "swap": return L("{0} moved {1} to the Active Spot", who, e.name || L("a Pokémon"));
      case "ko": if (n === 1) return L("{0}'s {1} was Knocked Out: {2} takes a Prize card", who, e.name || L("Pokémon"), e.other);
        if (!n) return L("{0}'s {1} was Knocked Out", who, e.name || L("Pokémon"));
        return L("{0}'s {1} was Knocked Out: {2} takes {3} Prize cards", who, e.name || L("Pokémon"), e.other, n);
      case "away": return L("{0}'s {1} left play", who, e.name || L("Pokémon"));
      case "once": return e.on ? L("{0} used their {1}", who, { gx: L("GX attack"), vstar: L("VSTAR Power") }[e.key]) : L("{0}'s {1} is unused again", who, { gx: L("GX attack"), vstar: L("VSTAR Power") }[e.key]);
      case "checkup": {
        const p = e.name || L("Pokémon");
        return e.key === "poisoned" ? L("Checkup: poison, {0} now has {1} damage", p, e.to)
          : e.key === "burned" ? (e.heads ? L("Checkup: {0} now has {1} damage and no longer burns (heads)", p, e.to) : L("Checkup: {0} now has {1} damage and still burns (tails)", p, e.to))
          : e.key === "asleep" ? (e.heads ? L("Checkup: {0} woke up (heads)", p) : L("Checkup: {0} sleeps on (tails)", p)) : L("Checkup: {0} is no longer paralyzed", p);
      }
      case "life": return up ? L("{0} gained {1} life → {2}", who, n, e.to) : L("{0} lost {1} life → {2}", who, n, e.to);
      case "hit0": return L("{0} was hit with no Life left", who);
      case "don": return e.key === "add" ? L("{0} added {1} DON!! → {2}", who, n, e.to) : L("{0} returned {1} DON!! → {2}", who, n, e.to);
      case "card": return who ? L("{0} played {1}", who, e.name) : L("Played: {0}", e.name);
      case "roll": {
        const t = e.kind && e.v ? (e.heads !== undefined ? (e.v.length === 1 ? (e.v[0] ? L("coin: heads") : L("coin: tails")) : L("{0} coins: {1} heads", e.v.length, e.heads)) : `${L("Dice")}: ${e.v.join(", ")}`) : "";
        return who ? `${who} · ${t}` : t;
      }
      case "who": return L("{0} won the throw ({1})", who, (e.v || []).join(" : "));
      case "win": return who ? L("{0} won the game", who) : L("The game was a draw");
      case "next": return L("Game {0} begins", e.n);
      default: return "";
    }
  }

  function pictures(st) {
    const out = [];
    for (const s of st.duel.sides) { if (s.leader && s.leader.small) out.push(s.leader.small); for (const p of s.spots || []) if (p && p.small) out.push(p.small); }
    return out;
  }

  const clockText = (ms) => { const over = ms < 0, s = Math.floor(Math.abs(ms) / 1000); return `${over ? "+" : ""}${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

  function draw(k, ctx, st, o) {
    const { text, fit, rr, cover, image, L, W, H, SERIF, SANS, KIN, CREAM, CREAM_DIM, SHU } = k, g = st.duel, game = g.game, redraw = o.redraw;
    const X = [70, 1232], PW = 618, Y0 = 100, PH = 712, CXM = W / 2;
    const bad = "#ffb4a6";
    const pill = (s, x, y, color, ink) => { const f = `700 24px ${SANS}`; ctx.font = f; const w = ctx.measureText(s).width + 28; rr(ctx, x, y, w, 40, 20); ctx.fillStyle = color; ctx.fill(); text(ctx, s, x + 14, y + 28, f, ink || CREAM); return w + 10; };
    const card = (p, x, y, w, name) => {
      const h = w * 88 / 63, pic = p && p.small ? image(p.small, redraw) : null;
      if (pic) cover(ctx, pic, x, y, w, h, w * 0.05, 0);
      else { rr(ctx, x, y, w, h, w * 0.05); ctx.fillStyle = p ? "#33271f" : "rgba(210,173,90,.07)"; ctx.fill(); if (p && name) k.wrap(ctx, name, `700 ${Math.round(w / 7.5)}px ${SANS}`, w - 16, 4).forEach((l, i) => text(ctx, l, x + 8, y + 30 + i * w / 6, `700 ${Math.round(w / 7.5)}px ${SANS}`, CREAM_DIM)); }
      return h;
    };
    const damage = (p, x, y, w, size) => {             // the damage across the card's lower edge, red at its HP
      const out = p.hp && p.dmg >= p.hp, h = size * 1.35;
      if (p.dmg) { rr(ctx, x, y, w, h, h / 2); ctx.fillStyle = out ? SHU : "rgba(20,16,13,.9)"; ctx.fill(); text(ctx, String(p.dmg), x + w / 2, y + h / 2 + 2, `800 ${size}px ${SERIF}`, CREAM, "center", "middle"); }
    };

    g.sides.forEach((s, i) => {
      const x = X[i], on = g.turn.active === i && !g.waiting, mine = PW - 56;
      rr(ctx, x, Y0, PW, PH, 26); ctx.fillStyle = "#211913"; ctx.fill();
      rr(ctx, x, Y0, PW, 12, 6); ctx.fillStyle = s.color; ctx.fill();
      if (on) { rr(ctx, x, Y0, PW, PH, 26); ctx.lineWidth = 6; ctx.strokeStyle = KIN; ctx.stroke(); }
      const nm = (on ? "▶ " : "") + s.name, wins = g.bestOf > 1 ? g.wins[i] : 0;
      text(ctx, nm, x + 28, Y0 + 74, fit(ctx, nm, mine - 90, SANS, 700, 46, 22), on ? CREAM : CREAM_DIM);
      for (let w = 0; g.bestOf > 1 && w < 2; w++) { ctx.beginPath(); ctx.arc(x + PW - 44 - (1 - w) * 38, Y0 + 58, 13, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.strokeStyle = KIN; ctx.stroke(); if (w < wins) { ctx.fillStyle = KIN; ctx.fill(); } }
      const sub = [s.leader && s.leader.name, s.deck && s.deck.name].filter(Boolean).filter((v, j, l) => l.indexOf(v) === j).join(" · ");
      if (sub) text(ctx, sub, x + 28, Y0 + 114, fit(ctx, sub, mine, SANS, 500, 26, 16), KIN);

      if (game === "pokemon") {
        text(ctx, L("PRIZE CARDS LEFT"), x + 28, Y0 + 170, fit(ctx, L("PRIZE CARDS LEFT"), 250, SANS, 500, 22, 13), KIN);
        for (let c = 0; c < 6; c++) { rr(ctx, x + 28 + c * 42, Y0 + 186, 34, 47, 5); if (c < s.prizes) { ctx.fillStyle = s.color; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = CREAM; } else { ctx.lineWidth = 2; ctx.strokeStyle = "rgba(241,233,216,.25)"; } ctx.stroke(); }
        text(ctx, String(s.prizes), x + PW - 34, Y0 + 228, `800 104px ${SERIF}`, CREAM, "right");
        const a = s.spots[0], aw = 184, ay = Y0 + 262, ah = card(a, x + 28, ay, aw, a && a.name);
        if (a) {
          damage(a, x + 44, ay + ah - 70, aw - 32, 42);
          const tx = x + 28 + aw + 26, tw = PW - aw - 82;
          k.wrap(ctx, a.name || L("Active Pokémon"), `800 36px ${SERIF}`, tw, 2).forEach((l, j) => text(ctx, l, tx, ay + 36 + j * 42, `800 36px ${SERIF}`, CREAM));
          if (a.hp) {
            const left = Math.max(0, a.hp - a.dmg);
            text(ctx, L("{0} of {1} HP left", left, a.hp), tx, ay + 128, fit(ctx, L("{0} of {1} HP left", left, a.hp), tw, SANS, 700, 28, 16), left ? CREAM_DIM : bad);
            rr(ctx, tx, ay + 144, tw, 14, 7); ctx.fillStyle = "#3a2d24"; ctx.fill();
            if (left) { rr(ctx, tx, ay + 144, Math.max(14, tw * left / a.hp), 14, 7); ctx.fillStyle = left / a.hp > 0.5 ? "#5fa86a" : left / a.hp > 0.25 ? "#d9a441" : SHU; ctx.fill(); }
          }
          let px = tx, py = ay + 178;
          for (const c of Object.keys(a.cond || {})) { const t = CONDITION(L)[c]; ctx.font = `700 24px ${SANS}`; if (px > tx && px + ctx.measureText(t).width + 28 > tx + tw) { px = tx; py += 48; } px += pill(t, px, py, { poisoned: "#6c4f9c", burned: "#b8481f" }[c] || "#2b4a7a"); }
        } else text(ctx, L("No Active Pokémon"), x + 28 + aw + 26, ay + ah / 2, fit(ctx, L("No Active Pokémon"), PW - aw - 82, SANS, 500, 26, 15), CREAM_DIM, "left", "middle");
        const bench = s.spots.slice(1), gap = 10, bw = Math.min(104, (mine - gap * (bench.length - 1)) / bench.length), by = Y0 + PH - 22 - bw * 88 / 63;
        bench.forEach((p, j) => { const bx = x + 28 + j * (bw + gap), bh = card(p, bx, by, bw, p && p.name); if (p) damage(p, bx + 6, by + bh - 40, bw - 12, 24); });
      } else if (game === "yugioh") {
        const low = s.lp <= 2000;
        text(ctx, num(s.lp), x + PW / 2, Y0 + 330, fit(ctx, num(s.lp), mine, SERIF, 800, 190, 80), low ? bad : CREAM, "center", "middle");
        text(ctx, L("LIFE POINTS"), x + PW / 2, Y0 + 456, `500 28px ${SANS}`, KIN, "center");
        rr(ctx, x + 40, Y0 + 490, PW - 80, 22, 11); ctx.fillStyle = "#3a2d24"; ctx.fill();
        if (s.lp > 0) { rr(ctx, x + 40, Y0 + 490, Math.max(22, (PW - 80) * Math.min(1, s.lp / 8000)), 22, 11); ctx.fillStyle = low ? SHU : s.color; ctx.fill(); }
        let px = x + 40;
        if (on && s.done.summon) px += pill(L("Normal Summon used"), px, Y0 + 560, "#3a2d24", KIN);
        if (s.counters) pill(L("Counters: {0}", s.counters), px, Y0 + 560, "#3a2d24", CREAM);
      } else {
        const lw = 230, lh = card(s.leader, x + 28, Y0 + 150, lw, s.leader && s.leader.name), tx = x + 28 + lw + 30, tw = PW - lw - 86;
        text(ctx, String(s.life), tx + tw / 2, Y0 + 290, `800 220px ${SERIF}`, s.life <= 1 ? bad : CREAM, "center", "middle");
        text(ctx, L("LIFE"), tx + tw / 2, Y0 + 420, `500 28px ${SANS}`, KIN, "center");
        if (s.leader && s.leader.power) text(ctx, L("Power {0}", s.leader.power), tx + tw / 2, Y0 + 462, `700 26px ${SANS}`, CREAM_DIM, "center");
        const d = s.don, dy = Y0 + 150 + lh + 56, per = Math.ceil(d.max / 2), dw = Math.min(54, (mine - 8 * (per - 1)) / per);
        text(ctx, L("DON!! {0} active · {1} rested", d.active, d.rested), x + 28, dy, fit(ctx, L("DON!! {0} active · {1} rested", d.active, d.rested), mine, SANS, 700, 28, 16), KIN);
        for (let c = 0; c < d.max; c++) {
          const px = x + 28 + (c % per) * (dw + 8), py = dy + 18 + Math.floor(c / per) * 60;
          rr(ctx, px, py, dw, 50, 9);
          if (c < d.active) { ctx.fillStyle = KIN; ctx.fill(); } else if (c < d.active + d.rested) { ctx.fillStyle = "#5b4a2c"; ctx.fill(); } else { ctx.lineWidth = 2; ctx.strokeStyle = "rgba(241,233,216,.2)"; ctx.stroke(); }
        }
      }
    });

    // between them: the card shown; else the match
    const CW = 476, CH = Math.round(CW * 88 / 63), CX = CXM - CW / 2, left = g.clock.limit ? g.clock.limit - g.clock.ran - (g.clock.since !== null ? st.now + (o.elapsed || 0) - g.clock.since : 0) : null;
    const turn = g.turn.active === null ? null : L("Turn {0}: {1}", g.turn.n, g.sides[g.turn.active].name);
    const phase = game === "yugioh" && g.turn.active !== null ? PHASE(L)[g.turn.phase] : null;
    if (st.focus) {
      const head = [turn, phase, left === null ? null : clockText(left)].filter(Boolean).join("  ·  ");
      if (head) text(ctx, head, CXM, 66, fit(ctx, head, 760, SANS, 700, 32, 18), left !== null && left <= 0 ? bad : CREAM, "center");
      const pic = image(st.focus.image, redraw);
      rr(ctx, CX - 4, Y0 - 4, CW + 8, CH + 8, 26); ctx.fillStyle = "#463828"; ctx.fill();
      if (pic) cover(ctx, pic, CX, Y0, CW, CH, 24, 0);
      else text(ctx, st.focus.name, CXM, Y0 + CH / 2, fit(ctx, st.focus.name, CW - 60, SERIF, 800, 44, 20), CREAM_DIM, "center", "middle");
      if (st.focus.by) { const t = L("played by {0}", st.focus.by.name); text(ctx, t, CXM, Y0 + CH + 38, fit(ctx, t, CW, SANS, 500, 28, 16), st.focus.by.color ? CREAM : CREAM_DIM, "center"); }
    } else {
      if (g.bestOf > 1) { text(ctx, `${g.wins[0]} – ${g.wins[1]}`, CXM, 250, `800 130px ${SERIF}`, CREAM, "center", "middle"); text(ctx, L("BEST OF 3"), CXM, 350, `500 26px ${SANS}`, KIN, "center"); }
      else text(ctx, "対", CXM, 260, `800 150px ${SERIF}`, SHU, "center", "middle");
      if (left !== null) text(ctx, clockText(left), CXM, 460, `800 110px ${SERIF}`, left <= 0 ? bad : CREAM, "center", "middle");
      if (turn) text(ctx, turn, CXM, 580, fit(ctx, turn, 500, SANS, 700, 38, 20), CREAM, "center");
      if (phase) text(ctx, phase, CXM, 632, fit(ctx, phase, 500, SANS, 500, 32, 18), KIN, "center");
      if (!turn) text(ctx, L("Who goes first?"), CXM, 580, fit(ctx, L("Who goes first?"), 500, SANS, 700, 36, 20), CREAM_DIM, "center");
    }
    const qr = st.join && root.TkQR && !st.event;
    k.bar(ctx, st.before || [], 70, 868, qr ? 1080 : 1180, redraw);
    if (st.log && st.log.length) k.logBlock(ctx, st, 1232, 862, qr ? 400 : 618, 5);
    if (qr) { const q = 176; try { root.TkQR.draw(ctx, st.join, W - 70 - q, 880, q); text(ctx, L("SCAN TO PLAY ALONG"), W - 70 - q / 2, 866, fit(ctx, L("SCAN TO PLAY ALONG"), q + 30, SANS, 500, 18, 11), KIN, "center"); } catch (e) { /* too long a link */ } }
  }

  root.TkDuelView = { draw, line, pictures, CONDITION, PHASE, clockText, num };
  if (typeof module !== "undefined" && module.exports) module.exports = root.TkDuelView;
})(typeof window !== "undefined" ? window : globalThis);
