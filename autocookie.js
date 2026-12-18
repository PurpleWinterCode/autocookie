/*
 * AutoCookie — automatisation de Cookie Clicker (version web)
 * Conçu pour la version 2.05x : https://orteil.dashnet.org/cookieclicker/
 *
 * Gère : clic automatique, cookies dorés / colère, rennes, achats (bâtiments + améliorations),
 * réserve « Lucky! », morceaux de sucre (récolte + niveaux), grimoire, Père Noël, rides,
 * ascensions automatiques avec achat des améliorations célestes.
 * Ne gère pas (encore) : jardin, dragon, saisons, bourse, panthéon.
 *
 * Le script ne modifie jamais directement le nombre de cookies : il ne déclenche donc pas
 * le succès « Cheated cookies taste awful ».
 */
(function () {
  'use strict';

  if (typeof window.Game === 'undefined' || !Game.ObjectsById || !Game.ObjectsById.length) {
    alert('AutoCookie : ouvre Cookie Clicker et attends que le jeu soit chargé avant de lancer le script.');
    return;
  }
  if (window.AutoCookie) { window.AutoCookie.showPanel(); return; }

  // ---------------------------------------------------------------- Configuration
  var STORE_KEY = 'AutoCookieConfig';
  var DEFAULTS = {
    running: true,
    click: true,        // clic automatique sur le gros cookie
    clickMs: 25,        // intervalle entre deux clics (le jeu plafonne à ~50 clics/s)
    golden: true,       // cookies dorés
    wrath: true,        // cookies de colère (rouges)
    reindeer: true,     // rennes de Noël
    buy: true,          // achats de bâtiments et d'améliorations
    luckyBank: true,    // garder 6000 s de production en réserve (bonus « Lucky! » maximal)
    lumps: true,        // récolter les morceaux de sucre dès qu'ils sont mûrs
    levels: true,       // dépenser les morceaux en niveaux de bâtiments (jusqu'au niveau 10)
    grimoire: true,     // lancer « Force the Hand of Fate » quand la magie est pleine
    santa: true,        // faire évoluer le Père Noël
    wrinklers: true,    // éclater une ride quand toutes les places sont prises (jamais la brillante)
    ascend: true,       // ascensions automatiques
    firstAscend: 440,   // puces célestes visées pour la toute première ascension
    ascendRatio: 1      // ensuite : ascension quand le gain >= ratio × puces possédées (1 = doubler)
  };

  // Améliorations à ne jamais acheter automatiquement
  var EXCLUDED = {
    'Elder Pledge': 1, 'Elder Covenant': 1, 'Revoke Elder Covenant': 1,
    'Golden switch [off]': 1, 'Golden switch [on]': 1,
    'Shimmering veil [off]': 1, 'Shimmering veil [on]': 1,
    'Sugar frenzy': 1, 'Chocolate egg': 1
  };
  var failed = {}; // améliorations dont l'achat a échoué (pour ne pas bloquer la boucle)

  var cfg = loadCfg();
  function loadCfg() {
    var c = {}, k;
    for (k in DEFAULTS) c[k] = DEFAULTS[k];
    try {
      var s = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      for (k in s) if (k in DEFAULTS) c[k] = s[k];
    } catch (e) { /* stockage indisponible : on garde les valeurs par défaut */ }
    return c;
  }
  function saveCfg() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cfg)); } catch (e) { /* ignoré */ }
  }

  // ---------------------------------------------------------------- Utilitaires
  var status = { target: '—', info: '' };
  function fmt(n) { return typeof Beautify === 'function' ? Beautify(n) : String(Math.round(n)); }
  function safe(fn) { try { fn(); } catch (e) { console.warn('[AutoCookie]', e); } }
  function inAscension() { return Game.OnAscend || Game.AscendTimer > 0; }
  function baseCps() { return Math.max(Game.unbuffedCps || Game.cookiesPs || 0, 0.1); }
  function reserve() {
    if (!cfg.luckyBank || !Game.Has('Lucky day')) return 0;
    return baseCps() * 6000;
  }

  // ---------------------------------------------------------------- Clic
  function doClick() {
    if (!cfg.running || !cfg.click || inAscension()) return;
    Game.ClickCookie();
  }

  // ---------------------------------------------------------------- Cookies dorés et rennes
  function doShimmers() {
    var list = Game.shimmers.slice();
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s.type === 'golden' && cfg.golden && (cfg.wrath || !s.wrath)) s.pop();
      else if (s.type === 'reindeer' && cfg.reindeer) s.pop();
    }
  }

  // ---------------------------------------------------------------- Achats
  // Bâtiment le plus rentable : temps pour l'obtenir + temps pour le rembourser
  function bestBuilding() {
    var cps = Math.max(Game.cookiesPs, 0.1), bank = Game.cookies - reserve(), best = null;
    for (var i = 0; i < Game.ObjectsById.length; i++) {
      var o = Game.ObjectsById[i];
      if (o.locked) continue;
      var gain = o.storedCps * Game.globalCpsMult;
      if (!(gain > 0)) continue;
      var score = Math.max(o.price - bank, 0) / cps + o.price / gain;
      if (!best || score < best.score) best = { obj: o, price: o.price, score: score };
    }
    return best;
  }

  function cheapestUpgrade() {
    var best = null;
    for (var i = 0; i < Game.UpgradesInStore.length; i++) {
      var u = Game.UpgradesInStore[i];
      if (u.bought || u.pool === 'toggle' || u.pool === 'debug' || EXCLUDED[u.name] || failed[u.name]) continue;
      var p = u.getPrice();
      if (!best || p < best.price) best = { upg: u, price: p };
    }
    return best;
  }

  function doBuy() {
    if (Game.buyMode !== 1) { status.target = 'Mode vente actif : achats en pause'; return; }
    for (var n = 0; n < 20; n++) {
      var b = bestBuilding(), u = cheapestUpgrade(), avail = Game.cookies - reserve();
      // Une amélioration moins chère que le meilleur bâtiment (ou dérisoire) passe en priorité
      if (u && (!b || u.price <= b.price || u.price <= avail * 0.1)) {
        status.target = (u.upg.dname || u.upg.name) + ' (' + fmt(u.price) + ')';
        if (u.price > avail) return;
        u.upg.buy(true);
        if (!u.upg.bought) { failed[u.upg.name] = 1; }
      } else if (b) {
        status.target = (b.obj.dname || b.obj.name) + ' (' + fmt(b.price) + ')';
        if (b.price > avail) return;
        b.obj.buy(1);
      } else {
        return;
      }
    }
  }

  // ---------------------------------------------------------------- Morceaux de sucre
  function doLumps() {
    if (!Game.canLumps()) return;
    if (Date.now() - Game.lumpT >= Game.lumpRipeAge) Game.clickLump();
  }

  // Mini-jeux d'abord, puis le bâtiment au plus bas niveau, jusqu'au niveau 10
  var LEVEL_PRIORITY = ['Farm', 'Bank', 'Temple', 'Wizard tower'];
  function doLevels() {
    if (!Game.canLumps()) return;
    var pick = null, i, o;
    for (i = 0; i < LEVEL_PRIORITY.length; i++) {
      o = Game.Objects[LEVEL_PRIORITY[i]];
      if (o && o.amount > 0 && o.level < 1) { pick = o; break; }
    }
    if (!pick) {
      for (i = 0; i < Game.ObjectsById.length; i++) {
        o = Game.ObjectsById[i];
        if (o.amount < 1 || o.level >= 10) continue;
        if (!pick || o.level < pick.level) pick = o;
      }
    }
    if (!pick || Game.lumps < pick.level + 1) return;
    var ask = Game.prefs.askLumps;
    Game.prefs.askLumps = 0; // évite la fenêtre de confirmation
    try { pick.levelUp(); } finally { Game.prefs.askLumps = ask; }
  }

  // ---------------------------------------------------------------- Grimoire
  function doGrimoire() {
    var tower = Game.Objects['Wizard tower'];
    var M = tower && tower.minigameLoaded ? tower.minigame : null;
    if (!M || !M.spells) return;
    var spell = M.spells['hand of fate'];
    if (!spell) return;
    if (M.magic >= M.magicM - 0.01 && M.getSpellCost(spell) <= M.magic) M.castSpell(spell);
  }

  // ---------------------------------------------------------------- Père Noël
  function doSanta() {
    if (Game.Has('A festive hat') && Game.santaLevel < 14) Game.UpgradeSanta();
  }

  // ---------------------------------------------------------------- Rides
  function activeWrinklers() {
    var out = [];
    for (var i = 0; i < Game.wrinklers.length; i++) if (Game.wrinklers[i].phase === 2) out.push(Game.wrinklers[i]);
    return out;
  }
  function doWrinklers() {
    var max = Game.getWrinklersMax ? Game.getWrinklersMax() : 10;
    var act = activeWrinklers();
    if (act.length < max) return;
    var target = null;
    for (var i = 0; i < act.length; i++) {
      if (act[i].type === 1) continue; // ne jamais éclater la ride brillante
      if (!target || act[i].sucked > target.sucked) target = act[i];
    }
    if (target) target.hp = 0;
  }
  function popAllWrinklers() {
    var act = activeWrinklers();
    for (var i = 0; i < act.length; i++) if (act[i].type !== 1) act[i].hp = 0;
  }

  // ---------------------------------------------------------------- Ascension
  var asc = { state: 'idle', t: 0 };

  function prestige() {
    var owned = Math.floor(Game.HowMuchPrestige(Game.cookiesReset));
    var total = Math.floor(Game.HowMuchPrestige(Game.cookiesReset + Game.cookiesEarned));
    return { owned: owned, total: total, gain: total - owned };
  }
  function shouldAscend(p) {
    if (p.owned === 0) return p.total >= cfg.firstAscend;
    return p.gain >= Math.max(1, p.owned * cfg.ascendRatio);
  }

  function prestigeList() {
    if (Game.PrestigeUpgrades && Game.PrestigeUpgrades.length) return Game.PrestigeUpgrades;
    return Game.UpgradesById.filter(function (u) { return u.pool === 'prestige'; });
  }
  function parentsOk(u) {
    if (!u.parents) return true;
    for (var i = 0; i < u.parents.length; i++) {
      var p = typeof u.parents[i] === 'string' ? Game.Upgrades[u.parents[i]] : u.parents[i];
      if (p && !p.bought) return false;
    }
    return true;
  }
  // Achète les améliorations célestes disponibles, de la moins chère à la plus chère
  function buyHeavenly() {
    var list = prestigeList();
    for (var guard = 0; guard < 300; guard++) {
      var best = null;
      for (var i = 0; i < list.length; i++) {
        var u = list[i];
        if (u.bought || !parentsOk(u) || (u.showIf && !u.showIf())) continue;
        var price = u.getPrice();
        if (price <= Game.heavenlyChips && (!best || price < best.price)) best = { u: u, price: price };
      }
      if (!best) return;
      best.u.buy(true);
      if (!best.u.bought) return;
    }
  }

  function doAscend() {
    var now = Date.now();
    switch (asc.state) {
      case 'idle':
        if (!cfg.ascend || inAscension()) return;
        if (shouldAscend(prestige())) { popAllWrinklers(); asc.state = 'popping'; asc.t = now; }
        break;
      case 'popping': // laisse le temps aux rides éclatées de rendre leurs cookies
        if (now - asc.t > 3000) { Game.Ascend(1); asc.state = 'ascending'; asc.t = now; }
        break;
      case 'ascending':
        if (Game.OnAscend) { buyHeavenly(); asc.state = 'shopping'; asc.t = now; }
        break;
      case 'shopping':
        if (now - asc.t > 2000) { buyHeavenly(); Game.Reincarnate(1); asc.state = 'returning'; asc.t = now; }
        break;
      case 'returning':
        if (!inAscension()) asc.state = 'idle';
        break;
    }
  }

  // ---------------------------------------------------------------- Boucle principale
  function tick() {
    if (!cfg.running) return;
    safe(doAscend);
    if (inAscension() || asc.state !== 'idle') return;
    if (cfg.golden || cfg.reindeer) safe(doShimmers);
    if (cfg.lumps) safe(doLumps);
    if (cfg.levels) safe(doLevels);
    if (cfg.grimoire) safe(doGrimoire);
    if (cfg.santa) safe(doSanta);
    if (cfg.wrinklers) safe(doWrinklers);
    if (cfg.buy) safe(doBuy);
  }

  var clickTimer = null;
  function restartClick() {
    if (clickTimer) clearInterval(clickTimer);
    clickTimer = setInterval(function () { safe(doClick); }, Math.max(20, Number(cfg.clickMs) || 25));
  }
  restartClick();
  var mainTimer = setInterval(tick, 500);
  var uiTimer = setInterval(function () { safe(renderStatus); }, 1000);

  // ---------------------------------------------------------------- Écran toujours allumé
  var wakeLock = null;
  function requestWake() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l;
      l.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { /* refusé par le navigateur */ });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') requestWake();
  });
  requestWake();

  // ---------------------------------------------------------------- Panneau
  var OPTIONS = [
    ['running', 'Script actif'],
    ['click', 'Clic automatique'],
    ['golden', 'Cookies dorés'],
    ['wrath', 'Cookies de colère'],
    ['reindeer', 'Rennes'],
    ['buy', 'Achats automatiques'],
    ['luckyBank', 'Réserve « Lucky! »'],
    ['lumps', 'Récolte des morceaux de sucre'],
    ['levels', 'Niveaux de bâtiments'],
    ['grimoire', 'Grimoire (Hand of Fate)'],
    ['santa', 'Père Noël'],
    ['wrinklers', 'Éclater les rides'],
    ['ascend', 'Ascensions automatiques']
  ];
  var NUMBERS = [
    ['firstAscend', 'Puces pour la 1re ascension'],
    ['ascendRatio', 'Ratio de gain avant ascension'],
    ['clickMs', 'Intervalle de clic (ms)']
  ];

  var panel, statusEl;
  function buildPanel() {
    var css = document.createElement('style');
    css.textContent =
      '#ac-btn{position:fixed;left:8px;bottom:8px;z-index:100000;width:52px;height:52px;border-radius:26px;' +
      'border:2px solid #c90;background:#2a1a0a;color:#fc6;font:bold 15px sans-serif}' +
      '#ac-panel{position:fixed;left:8px;bottom:68px;z-index:100000;width:min(92vw,330px);max-height:70vh;' +
      'overflow:auto;background:rgba(20,12,4,.96);color:#eee;border:2px solid #c90;border-radius:10px;' +
      'padding:10px 12px;font:14px sans-serif;display:none;box-sizing:border-box}' +
      '#ac-panel h3{margin:0 0 6px;color:#fc6;font-size:16px}' +
      '#ac-panel label{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 0}' +
      '#ac-panel input[type=checkbox]{width:22px;height:22px;flex:none}' +
      '#ac-panel input[type=number]{width:80px;font-size:14px;padding:3px}' +
      '#ac-status{margin-top:8px;padding-top:8px;border-top:1px solid #654;font-size:13px;line-height:1.55}';
    document.head.appendChild(css);

    var btn = document.createElement('button');
    btn.id = 'ac-btn';
    btn.textContent = 'AC';
    btn.onclick = function () { panel.style.display = panel.style.display === 'block' ? 'none' : 'block'; requestWake(); };
    document.body.appendChild(btn);

    panel = document.createElement('div');
    panel.id = 'ac-panel';
    var h = document.createElement('h3');
    h.textContent = 'AutoCookie';
    panel.appendChild(h);

    OPTIONS.forEach(function (o) {
      var lab = document.createElement('label');
      var span = document.createElement('span');
      span.textContent = o[1];
      var inp = document.createElement('input');
      inp.type = 'checkbox';
      inp.checked = !!cfg[o[0]];
      inp.onchange = function () { cfg[o[0]] = inp.checked; saveCfg(); };
      lab.appendChild(span); lab.appendChild(inp);
      panel.appendChild(lab);
    });
    NUMBERS.forEach(function (o) {
      var lab = document.createElement('label');
      var span = document.createElement('span');
      span.textContent = o[1];
      var inp = document.createElement('input');
      inp.type = 'number';
      inp.step = o[0] === 'ascendRatio' ? '0.1' : '1';
      inp.value = cfg[o[0]];
      inp.onchange = function () {
        var v = Number(inp.value);
        if (!isFinite(v) || v <= 0) { inp.value = cfg[o[0]]; return; }
        cfg[o[0]] = v; saveCfg();
        if (o[0] === 'clickMs') restartClick();
      };
      lab.appendChild(span); lab.appendChild(inp);
      panel.appendChild(lab);
    });

    statusEl = document.createElement('div');
    statusEl.id = 'ac-status';
    panel.appendChild(statusEl);
    document.body.appendChild(panel);
  }

  function renderStatus() {
    if (!statusEl || panel.style.display !== 'block') return;
    var p = prestige();
    var lines = [
      '<b>État :</b> ' + (cfg.running ? (asc.state === 'idle' ? 'en jeu' : 'ascension (' + asc.state + ')') : 'en pause'),
      '<b>Prochain achat :</b> ' + status.target,
      '<b>Réserve :</b> ' + fmt(reserve()),
      '<b>Puces célestes :</b> ' + fmt(p.owned) + ' possédées, +' + fmt(p.gain) + ' à l’ascension',
      '<b>Morceaux de sucre :</b> ' + (Game.canLumps() ? fmt(Game.lumps) : 'pas encore débloqués'),
      '<b>Écran maintenu allumé :</b> ' + (wakeLock ? 'oui' : 'non')
    ];
    statusEl.innerHTML = lines.join('<br>');
  }

  buildPanel();

  window.AutoCookie = {
    cfg: cfg,
    showPanel: function () { panel.style.display = 'block'; },
    stop: function () {
      clearInterval(clickTimer); clearInterval(mainTimer); clearInterval(uiTimer);
      if (wakeLock) wakeLock.release();
      var b = document.getElementById('ac-btn'); if (b) b.remove();
      if (panel) panel.remove();
      delete window.AutoCookie;
    }
  };

  if (typeof Game.Notify === 'function') Game.Notify('AutoCookie', 'Script chargé. Touche le bouton « AC » en bas à gauche pour les réglages.', [16, 5], 6);
})();
