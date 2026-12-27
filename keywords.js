/* Cardzuki: the keyword helper (window.TkKeywords). What a card's keywords mean, in one
 * plain sentence each, shown next to its rulings on the TV and on its card page, so a table with new players
 * doesn't have to stop and look things up.
 *
 * The explanations are the app's own words (not Wizards' reminder text), written in English and translated like
 * the rest of the app: N_("…") only marks a text for translation (tools/i18n_check.py finds it), and
 * explain() hands back the English, so the caller translates it in the language it shows (the TV: the host's).
 * The keyword's name stays as the card's rules text prints it (Scryfall's English Oracle text).
 *
 * - `explain(keywords, text)`: [{name, say}] for a card: Scryfall's `keywords` (keyword abilities and actions)
 *   that are in the list, then the predefined tokens and designations the rules text mentions (Treasure, Clue,
 *   the monarch, the initiative…), in that order, each once.
 * - `known(name)`: whether a keyword is in the list (a friend's phone may only send those).
 * No DOM: tested under gjs (tests/keywords.test.js).
 */
(function (root) {
  "use strict";
  const N_ = (s) => s;

  // keyword abilities and keyword actions, as Scryfall's `keywords` names them
  const LIST = [
    ["Flying", N_("Can only be blocked by creatures with flying or reach.")],
    ["Reach", N_("Can block creatures with flying.")],
    ["Trample", N_("When it's blocked, combat damage beyond what kills its blockers can go to the player or planeswalker it attacks.")],
    ["Deathtouch", N_("Any amount of damage it deals to a creature is enough to destroy that creature.")],
    ["Lifelink", N_("Damage it deals also gains its controller that much life.")],
    ["Vigilance", N_("Attacking doesn't make it tap.")],
    ["Haste", N_("It can attack and use its {T} abilities the turn it comes under your control.")],
    ["First strike", N_("It deals combat damage before creatures without first strike.")],
    ["Double strike", N_("It deals combat damage twice: once before creatures without first strike, then again with them.")],
    ["Menace", N_("It can't be blocked except by two or more creatures.")],
    ["Defender", N_("It can't attack.")],
    ["Flash", N_("You may cast it any time you could cast an instant, even on an opponent's turn.")],
    ["Hexproof", N_("It can't be the target of spells or abilities your opponents control.")],
    ["Shroud", N_("It can't be the target of any spell or ability, not even yours.")],
    ["Indestructible", N_("Damage and \"destroy\" effects don't destroy it. It can still be exiled, sacrificed or shrunk to 0 toughness.")],
    ["Ward", N_("When it becomes the target of an opponent's spell or ability, that spell or ability is countered unless they pay the ward cost.")],
    ["Protection", N_("Protection from a quality: it can't be blocked, targeted, dealt damage, enchanted or equipped by anything with that quality.")],
    ["Prowess", N_("Whenever you cast a noncreature spell, it gets +1/+1 until end of turn.")],
    ["Fear", N_("It can only be blocked by black creatures and artifact creatures.")],
    ["Intimidate", N_("It can only be blocked by artifact creatures and creatures that share a colour with it.")],
    ["Shadow", N_("It can only block or be blocked by creatures with shadow.")],
    ["Horsemanship", N_("It can only be blocked by creatures with horsemanship.")],
    ["Landwalk", N_("It can't be blocked as long as the defending player controls a land of the named type.")],
    ["Flanking", N_("Whenever a creature without flanking blocks it, the blocker gets -1/-1 until end of turn.")],
    ["Bushido", N_("When it blocks or becomes blocked, it gets +N/+N until end of turn (N is the number after bushido).")],
    ["Exalted", N_("Whenever a creature you control attacks alone, that creature gets +1/+1 until end of turn for each exalted you have.")],
    ["Annihilator", N_("Whenever it attacks, the defending player sacrifices as many permanents as the number after annihilator.")],
    ["Infect", N_("It deals damage to creatures as -1/-1 counters and to players as poison counters. Ten poison counters and a player loses.")],
    ["Wither", N_("It deals damage to creatures in the form of -1/-1 counters.")],
    ["Toxic", N_("Combat damage it deals to a player also gives them as many poison counters as the number after toxic.")],
    ["Poisonous", N_("Whenever it deals combat damage to a player, they get as many poison counters as the number after poisonous.")],
    ["Afflict", N_("Whenever it becomes blocked, the defending player loses as much life as the number after afflict.")],
    ["Undying", N_("When it dies, if it had no +1/+1 counters, it comes back with a +1/+1 counter.")],
    ["Persist", N_("When it dies, if it had no -1/-1 counters, it comes back with a -1/-1 counter.")],
    ["Changeling", N_("It is every creature type, everywhere: on the battlefield, in your hand and in your library.")],
    ["Devoid", N_("It has no colour, even though its mana cost has coloured mana.")],
    ["Cascade", N_("When you cast it, exile cards from the top of your library until a nonland card with lower mana value; you may cast that one for free. The rest go to the bottom in a random order.")],
    ["Convoke", N_("Your creatures can help cast it: each creature you tap pays for {1} or one mana of its colour.")],
    ["Improvise", N_("Your artifacts can help cast it: each artifact you tap pays for {1}.")],
    ["Delve", N_("Each card you exile from your graveyard while casting it pays for {1}.")],
    ["Affinity", N_("It costs {1} less for each artifact (or other named thing) you control.")],
    ["Undaunted", N_("It costs {1} less for each opponent you have.")],
    ["Cycling", N_("Pay the cycling cost and discard it from your hand: draw a card.")],
    ["Flashback", N_("You may cast it from your graveyard for its flashback cost. Then it's exiled.")],
    ["Kicker", N_("You may pay the extra kicker cost as you cast it for the extra effect.")],
    ["Multikicker", N_("You may pay the kicker cost any number of times as you cast it; the effect grows each time.")],
    ["Buyback", N_("Pay the extra buyback cost as you cast it and it returns to your hand instead of your graveyard.")],
    ["Madness", N_("If you discard it, you may cast it for its madness cost right then instead of putting it into your graveyard.")],
    ["Morph", N_("You may cast it face down as a 2/2 for {3}, and turn it face up any time for its morph cost.")],
    ["Megamorph", N_("Like morph, and it gets a +1/+1 counter when it's turned face up.")],
    ["Disguise", N_("You may cast it face down as a 2/2 with ward {2} for {3}, and turn it face up any time for its disguise cost.")],
    ["Ninjutsu", N_("Pay the ninjutsu cost and return an unblocked attacker you control to your hand: put this onto the battlefield tapped and attacking.")],
    ["Partner", N_("You can have two commanders if both have partner.")],
    ["Partner with", N_("It can be your second commander together with the named card. When it enters, a player may search their library for that card.")],
    ["Friends forever", N_("You can have two commanders if both have friends forever.")],
    ["Choose a background", N_("You can have a Background enchantment as your second commander.")],
    ["Doctor's companion", N_("It can be your second commander together with a Time Lord Doctor.")],
    ["Companion", N_("If your whole deck meets its condition, it can wait outside the game; once per game, pay {3} to put it into your hand as a sorcery.")],
    ["Crew", N_("Tap creatures you control with total power at least the crew number: this Vehicle becomes an artifact creature until end of turn.")],
    ["Saddle", N_("Tap creatures you control with total power at least the saddle number: this Mount is saddled until end of turn. Only as a sorcery.")],
    ["Station", N_("Tap another creature you control: put charge counters equal to its power on this. Only as a sorcery; more counters unlock more.")],
    ["Equip", N_("Pay the equip cost: attach this Equipment to a creature you control. Only as a sorcery.")],
    ["Reconfigure", N_("Pay the cost to attach it to a creature you control or to unattach it. While attached it isn't a creature.")],
    ["Enchant", N_("Says what this Aura can be attached to.")],
    ["Bestow", N_("You may cast it as an Aura for its bestow cost. If the enchanted creature leaves, it becomes a creature again.")],
    ["Living weapon", N_("When it enters, create a 0/0 black Phyrexian Germ creature token and attach this to it.")],
    ["For Mirrodin!", N_("When it enters, create a 2/2 red Rebel creature token and attach this to it.")],
    ["Job select", N_("When it enters, create a 1/1 Hero creature token and attach this to it.")],
    ["Dash", N_("You may cast it for its dash cost: it has haste and returns to your hand at the next end step.")],
    ["Blitz", N_("You may cast it for its blitz cost: it has haste and \"when it dies, draw a card\", and it's sacrificed at the next end step.")],
    ["Evoke", N_("You may cast it for its evoke cost; then it's sacrificed when it enters (its enter abilities still happen).")],
    ["Emerge", N_("You may cast it by sacrificing a creature and paying the emerge cost, reduced by that creature's mana value.")],
    ["Escape", N_("You may cast it from your graveyard for its escape cost, which includes exiling other cards from your graveyard.")],
    ["Harmonize", N_("You may cast it from your graveyard for its harmonize cost; tapping a creature you control lowers it by that creature's power. Then it's exiled.")],
    ["Embalm", N_("Exile it from your graveyard and pay the cost: create a token copy that's a white Zombie with no mana cost. Only as a sorcery.")],
    ["Eternalize", N_("Exile it from your graveyard and pay the cost: create a token copy that's a 4/4 black Zombie. Only as a sorcery.")],
    ["Unearth", N_("Pay the cost: return it from your graveyard with haste. It's exiled at the next end step or if it would leave. Only as a sorcery.")],
    ["Encore", N_("Exile it from your graveyard and pay the cost: for each opponent, a token copy with haste that attacks them this turn. They're sacrificed at the end step.")],
    ["Disturb", N_("You may cast it transformed from your graveyard for its disturb cost.")],
    ["Renew", N_("Exile it from your graveyard and pay the renew cost for its effect. Only as a sorcery.")],
    ["Foretell", N_("During your turn, pay {2} to exile it face down. On a later turn you may cast it for its foretell cost.")],
    ["Plot", N_("Pay the plot cost to exile it face up. On a later turn you may cast it for free as a sorcery.")],
    ["Suspend", N_("Pay the suspend cost to exile it with time counters. Remove one at each of your upkeeps; when the last is gone, cast it for free.")],
    ["Warp", N_("You may cast it from your hand for its warp cost. It's exiled at the next end step; on a later turn you may cast it from exile.")],
    ["Rebound", N_("Cast from your hand, it's exiled as it resolves; at your next upkeep you may cast it again for free.")],
    ["Retrace", N_("You may cast it from your graveyard by discarding a land card in addition to its other costs.")],
    ["Jump-start", N_("You may cast it from your graveyard by discarding a card in addition to its other costs. Then it's exiled.")],
    ["Aftermath", N_("The second half of this split card can only be cast from your graveyard.")],
    ["Overload", N_("You may cast it for its overload cost: then \"target\" in its text becomes \"each\".")],
    ["Spectacle", N_("You may cast it for its spectacle cost if an opponent lost life this turn.")],
    ["Surge", N_("You may cast it for its surge cost if you or a teammate cast another spell this turn.")],
    ["Prowl", N_("You may cast it for its prowl cost if a creature of a matching type dealt combat damage to a player this turn.")],
    ["Entwine", N_("Pay the entwine cost and you get all of its modes instead of one.")],
    ["Spree", N_("Choose one or more of its modes, paying each chosen mode's extra cost.")],
    ["Replicate", N_("Pay the replicate cost any number of times as you cast it: one copy for each time.")],
    ["Storm", N_("When you cast it, copy it for each other spell cast before it this turn.")],
    ["Casualty", N_("As you cast it, you may sacrifice a creature with at least the casualty number in power to copy the spell.")],
    ["Bargain", N_("As you cast it, you may sacrifice an artifact, enchantment or token for the extra effect.")],
    ["Gift", N_("As you cast it, you may promise an opponent the gift: they get it, and you get the extra effect.")],
    ["Offspring", N_("Pay the extra offspring cost as you cast it: when it enters, create a 1/1 token copy of it.")],
    ["Squad", N_("Pay the squad cost any number of times as you cast it: one token copy of it for each time.")],
    ["Prototype", N_("You may cast it for its prototype cost, with the smaller power and toughness shown (and that colour).")],
    ["Impending", N_("You may cast it for its impending cost: it enters with time counters and isn't a creature until the last is removed (one at each of your end steps).")],
    ["Backup", N_("When it enters, put that many +1/+1 counters on target creature. If that's another creature, it also gets this card's other abilities until end of turn.")],
    ["Training", N_("Whenever it attacks together with a creature with greater power, put a +1/+1 counter on it.")],
    ["Mentor", N_("Whenever it attacks, put a +1/+1 counter on target attacking creature with lesser power.")],
    ["Riot", N_("It enters with your choice of a +1/+1 counter or haste.")],
    ["Evolve", N_("Whenever a creature with greater power or toughness enters under your control, put a +1/+1 counter on it.")],
    ["Modular", N_("It enters with +1/+1 counters; when it dies, you may move them onto an artifact creature.")],
    ["Bloodthirst", N_("If an opponent was dealt damage this turn, it enters with that many +1/+1 counters.")],
    ["Fabricate", N_("When it enters, put that many +1/+1 counters on it, or create that many 1/1 Servo artifact creature tokens.")],
    ["Ravenous", N_("It enters with X +1/+1 counters. If X is 5 or more, draw a card when it enters.")],
    ["Afterlife", N_("When it dies, create that many 1/1 white and black Spirit tokens with flying.")],
    ["Myriad", N_("Whenever it attacks, for each other opponent create a token copy attacking that player. Exile the copies at end of combat.")],
    ["Melee", N_("Whenever it attacks, it gets +1/+1 until end of turn for each opponent you attacked this combat.")],
    ["Dethrone", N_("Whenever it attacks the player with the most life (or tied for most), put a +1/+1 counter on it.")],
    ["Battle cry", N_("Whenever it attacks, each other attacking creature gets +1/+0 until end of turn.")],
    ["Mobilize", N_("Whenever it attacks, create that many 1/1 red Warrior tokens, tapped and attacking. Sacrifice them at the next end step.")],
    ["Enlist", N_("As it attacks, you may tap a creature you control that isn't attacking (and can tap) to add its power to this one's.")],
    ["Extort", N_("Whenever you cast a spell, you may pay {W/B}: each opponent loses 1 life and you gain that much.")],
    ["Ascend", N_("If you control ten or more permanents, you get the city's blessing for the rest of the game.")],
    ["Daybound", N_("Day and night: if a player casts no spells during their own turn, it becomes night next turn; a player casting two or more spells in a turn makes it day next turn. This face shows by day.")],
    ["Nightbound", N_("Day and night: if a player casts two or more spells in a turn, it becomes day next turn; a turn in which the active player casts no spells makes it night. This face shows by night.")],
    ["Decayed", N_("It can't block. When it attacks, sacrifice it at end of combat.")],
    ["Exploit", N_("When it enters, you may sacrifice a creature (for the effect that follows).")],
    ["Hideaway", N_("When it enters, look at the top cards of your library, exile one face down and put the rest on the bottom. Later you may play it for free when the condition is met.")],
    ["Soulbond", N_("When it or another creature enters, you may pair it with an unpaired creature; both get the bonus while paired.")],
    ["Umbra armor", N_("If the enchanted creature would be destroyed, remove all damage from it and destroy this Aura instead.")],
    ["Totem armor", N_("If the enchanted creature would be destroyed, remove all damage from it and destroy this Aura instead.")],
    ["Phasing", N_("It phases out at your next untap step and back in at the one after: while phased out it's treated as if it doesn't exist.")],
    ["Split second", N_("While it's on the stack, players can't cast spells or activate abilities other than mana abilities.")],
    ["Echo", N_("At your first upkeep after it came under your control, pay its echo cost or sacrifice it.")],
    ["Cumulative upkeep", N_("At your upkeep, put an age counter on it, then pay the cost once for each age counter or sacrifice it.")],
    ["Vanishing", N_("It enters with time counters. Remove one at each of your upkeeps; when the last is removed, sacrifice it.")],
    ["Dredge", N_("If you would draw a card, you may instead mill that many cards and return this from your graveyard to your hand.")],
    ["Transmute", N_("Pay the cost and discard it: search your library for a card with the same mana value. Only as a sorcery.")],
    ["Craft", N_("Pay the cost and exile it plus the listed materials from the battlefield or your graveyard: it returns transformed. Only as a sorcery.")],
    ["Mutate", N_("Cast it for its mutate cost onto a non-Human creature you own: they become one creature with all their abilities.")],
    ["Exert", N_("You may exert it as it attacks: it won't untap during your next untap step.")],
    ["Exhaust", N_("Each exhaust ability can be activated only once.")],
    ["Start your engines!", N_("You get speed 1 if you have none. Once on each of your turns, when an opponent loses life, your speed goes up, to at most 4 (max speed).")],
    ["Max speed", N_("This ability only works while your speed is 4.")],
    ["Read ahead", N_("As this Saga enters, choose the chapter it starts on; the earlier chapters don't happen.")],
    ["Adapt", N_("If it has no +1/+1 counters, put that many +1/+1 counters on it.")],
    ["Amass", N_("Put that many +1/+1 counters on an Army you control; create a 0/0 Army creature token first if you have none.")],
    ["Bolster", N_("Put that many +1/+1 counters on the creature you control with the least toughness.")],
    ["Support", N_("Put a +1/+1 counter on each of up to that many other target creatures.")],
    ["Connive", N_("Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.")],
    ["Discover", N_("Exile cards from the top of your library until a nonland card with mana value up to the number; cast it for free or put it into your hand. The rest go to the bottom.")],
    ["Explore", N_("Reveal the top card of your library. A land goes to your hand; otherwise put a +1/+1 counter on this creature, and you may put the card into your graveyard.")],
    ["Fight", N_("Each of the two creatures deals damage equal to its power to the other.")],
    ["Goad", N_("Until your next turn, the goaded creature attacks each combat if it can, and attacks a player other than you if it can.")],
    ["Incubate", N_("Create an Incubator artifact token with that many +1/+1 counters; pay {2} to turn it into a Phyrexian artifact creature.")],
    ["Investigate", N_("Create a Clue token: an artifact with \"{2}, sacrifice this: draw a card\".")],
    ["Manifest", N_("Put the top card of your library onto the battlefield face down as a 2/2. If it's a creature card, you may turn it face up for its mana cost.")],
    ["Manifest dread", N_("Look at the top two cards of your library: manifest one (face down as a 2/2) and put the other into your graveyard.")],
    ["Cloak", N_("Put the card onto the battlefield face down as a 2/2 with ward {2}. A creature card can be turned face up for its mana cost.")],
    ["Mill", N_("Put that many cards from the top of a library into its owner's graveyard.")],
    ["Monstrosity", N_("If it isn't monstrous yet, put that many +1/+1 counters on it; it becomes monstrous.")],
    ["Populate", N_("Create a copy of a creature token you control.")],
    ["Proliferate", N_("Choose any number of permanents and players with counters: each gets another counter of each kind it already has.")],
    ["Scry", N_("Look at that many cards from the top of your library. Put any of them on the bottom and the rest back on top in any order.")],
    ["Surveil", N_("Look at that many cards from the top of your library. Put any of them into your graveyard and the rest back on top in any order.")],
    ["Venture into the dungeon", N_("Move your marker into the next room of a dungeon (enter one if you're not in one) and do what the room says.")],
    ["Learn", N_("You may put a Lesson card you own from outside the game into your hand, or discard a card to draw a card.")],
    ["Collect evidence", N_("Exile cards with total mana value at least the number from your graveyard.")],
    ["Suspect", N_("A suspected creature has menace and can't block, until it's no longer suspected.")],
    ["Forage", N_("Exile three cards from your graveyard or sacrifice a Food.")],
    ["Endure", N_("Put that many +1/+1 counters on it, or create a white Spirit creature token with that power and toughness.")],
    ["Behold", N_("Choose a permanent of the named kind you control, or reveal a card of that kind from your hand.")],
  ];

  // predefined tokens and designations the rules text mentions (Scryfall doesn't list them as keywords)
  const IN_TEXT = [
    ["Treasure", /\bTreasure\b/, N_("A Treasure is an artifact token with \"{T}, sacrifice this: add one mana of any colour\".")],
    ["Clue", /\bClue\b/, N_("A Clue is an artifact token with \"{2}, sacrifice this: draw a card\".")],
    ["Food", /\bFood\b/, N_("A Food is an artifact token with \"{2}, {T}, sacrifice this: you gain 3 life\".")],
    ["Blood", /\bBlood token/, N_("A Blood is an artifact token with \"{1}, {T}, discard a card, sacrifice this: draw a card\".")],
    ["Map", /\bMap token/, N_("A Map is an artifact token with \"{1}, {T}, sacrifice this: target creature you control explores\", only as a sorcery.")],
    ["Powerstone", /\bPowerstone\b/, N_("A Powerstone is an artifact token with \"{T}: add {C}\"; that mana can't be spent on nonartifact spells.")],
    ["The monarch", /\bthe monarch\b/i, N_("The monarch draws an extra card at the end of their turn. Deal combat damage to the monarch to become the monarch.")],
    ["The initiative", /\bthe initiative\b/i, N_("Taking the initiative ventures into the Undercity, and so does each of your upkeeps while you have it. Deal combat damage to its holder to take it.")],
    ["The city's blessing", /city's blessing/i, N_("Once you have the city's blessing, you keep it for the rest of the game.")],
  ];

  const byName = new Map(LIST.map(([name, say]) => [name.toLowerCase(), { name, say }]));
  const WALKS = /^(plains|island|swamp|mountain|forest|desert|legendary land|nonbasic land|snow land)walk$/i;

  function find(k) {
    const key = String(k || "").trim().toLowerCase();
    if (byName.has(key)) return byName.get(key);
    if (WALKS.test(key)) return { name: String(k).trim(), say: byName.get("landwalk").say };
    return null;
  }

  /** What a card's keywords mean: [{name, say}] (say in English: translate it where it's shown). */
  function explain(keywords, text) {
    const out = [];
    const seen = new Set();
    for (const k of Array.isArray(keywords) ? keywords : []) {
      const e = find(k);
      if (e && !seen.has(e.say + e.name)) { seen.add(e.say + e.name); out.push({ name: e.name === "Landwalk" ? String(k) : e.name, say: e.say }); }
    }
    const t = String(text || "");
    for (const [name, re, say] of IN_TEXT) {
      if (re.test(t) && !seen.has(say + name)) { seen.add(say + name); out.push({ name, say }); }
    }
    return out;
  }

  const known = (k) => !!find(k);

  root.TkKeywords = { explain, known, LIST, IN_TEXT };
})(typeof window !== "undefined" ? window : globalThis);
