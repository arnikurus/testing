(function () {
  'use strict';

  var WEATHER_BASE = [
    { id: 'calm', roll: 1, icon: '☀️', ambient: 'calm' },
    { id: 'breeze', roll: 2, icon: '🌤️', ambient: 'breeze' },
    { id: 'fog', roll: 3, icon: '🌫️', ambient: 'fog' },
    { id: 'wind', roll: 4, icon: '💨', ambient: 'wind' },
    { id: 'rain', roll: 5, icon: '🌧️', ambient: 'rain' },
    { id: 'storm', roll: 6, icon: '⛈️', ambient: 'storm' }
  ];

  var BOAT_SPECS = {
    rent_boat: { id: 'rent_boat', maxDamage: 1, maxRepairs: 1, windStable: false, toughHull: false, hullFill: '#5b6e58', rimFill: '#738c6e' },
    gear_boat: { id: 'gear_boat', maxDamage: 1, maxRepairs: 3, windStable: false, toughHull: false, hullFill: '#5b6e58', rimFill: '#738c6e' },
    boat_wood: { id: 'boat_wood', maxDamage: 2, maxRepairs: 4, windStable: true, toughHull: false, hullFill: '#8c5832', rimFill: '#b5835a' },
    boat_alu: { id: 'boat_alu', maxDamage: 3, maxRepairs: 5, windStable: true, toughHull: true, hullFill: '#475569', rimFill: '#94a3b8' }
  };

  function getBoatSpec(id) {
    return BOAT_SPECS[id] || BOAT_SPECS.gear_boat;
  }

  var SHOP_BASE = [
    { id: 'rod_ultralight', slot: 'rod', cost: 5, type: 'gear' },
    { id: 'rod_feeder', slot: 'rod', cost: 7, type: 'gear' },
    { id: 'rod_jig', slot: 'rod', cost: 6, type: 'gear' },
    { id: 'rod_ice', slot: 'rod', cost: 6, type: 'gear' },
    { id: 'rod_surf', slot: 'rod', cost: 8, type: 'gear' },
    { id: 'reel_baitrunner', slot: 'reel', cost: 6, type: 'gear' },
    { id: 'reel_power', slot: 'reel', cost: 7, type: 'gear' },
    { id: 'reel_speed', slot: 'reel', cost: 6, type: 'gear' },
    { id: 'reel_multi', slot: 'reel', cost: 8, type: 'gear' },
    { id: 'line_braid', slot: 'line', cost: 6, type: 'gear' },
    { id: 'line_fluoro', slot: 'line', cost: 4, type: 'gear' },
    { id: 'line_titanium', slot: 'line', cost: 5, type: 'gear' },
    { id: 'line_shock', slot: 'line', cost: 6, type: 'gear' },
    { id: 'gear_net', slot: 'passive', cost: 6, type: 'passive' },
    { id: 'gear_gaff', slot: 'passive', cost: 6, type: 'passive' },
    { id: 'gear_echo', slot: 'passive', cost: 5, type: 'passive' },
    { id: 'gear_camera', slot: 'passive', cost: 7, type: 'passive' },
    { id: 'gear_glasses', slot: 'passive', cost: 5, type: 'passive', group: 'protect' },
    { id: 'gear_drogue', slot: 'passive', cost: 5, type: 'passive', group: 'protect' },
    { id: 'gear_icescoop', slot: 'passive', cost: 4, type: 'passive', group: 'protect' },
    { id: 'gear_waders', slot: 'passive', cost: 6, type: 'passive', group: 'protect' },
    { id: 'gear_mosqnet', slot: 'passive', cost: 4, type: 'passive', group: 'protect' },
    { id: 'gear_gloves', slot: 'passive', cost: 5, type: 'passive', group: 'protect' },
    { id: 'gear_boat', slot: 'passive', cost: 10, type: 'passive', group: 'boat' },
    { id: 'boat_wood', slot: 'passive', cost: 15, type: 'passive', group: 'boat' },
    { id: 'boat_alu', slot: 'passive', cost: 22, type: 'passive', group: 'boat' },
    { id: 'rent_boat', slot: 'consumable', cost: 2, type: 'boat_rent', qty: 1, group: 'boat' },
    { id: 'item_patch', slot: 'consumable', cost: 2, type: 'consumable', qty: 1, group: 'boat' },
    { id: 'item_insurance', slot: 'consumable', cost: 4, type: 'consumable', qty: 2, group: 'boat' },
    { id: 'lure_maggot', slot: 'lure', cost: 2, type: 'charge', charges: 2 },
    { id: 'lure_boilie', slot: 'lure', cost: 3, type: 'charge', charges: 2 },
    { id: 'lure_wobbler', slot: 'lure', cost: 5, type: 'wobbler', charges: 1 },
    { id: 'lure_clonk', slot: 'lure', cost: 4, type: 'charge', charges: 1 },
    { id: 'lure_balancer', slot: 'lure', cost: 4, type: 'charge', charges: 2 },
    { id: 'lure_pilker', slot: 'lure', cost: 5, type: 'charge', charges: 2 },
    { id: 'item_saver', slot: 'consumable', cost: 3, type: 'consumable', qty: 1 },
    { id: 'item_battery', slot: 'consumable', cost: 2, type: 'consumable', qty: 1 },
    { id: 'tackle_pack', slot: 'consumable', cost: 2, type: 'consumable', qty: 1 },
    { id: 'bait_pack', slot: 'consumable', cost: 2, type: 'consumable', qty: 2 },
    { id: 'bait_ice_pack', slot: 'consumable', cost: 3, type: 'consumable', qty: 2 },
    { id: 'bait_sea_pack', slot: 'consumable', cost: 3, type: 'consumable', qty: 2 }
  ];

  var QUEST_BASE = [
    { id: 'q_lake_reeds', scope: 'lake', zoneSlot: 'reeds', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'lake' && c.zoneId === 'reeds'; }); } },
    { id: 'q_lake_drop', scope: 'lake', zoneSlot: 'drop', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'lake' && c.zoneId === 'drop'; }); } },
    { id: 'q_lake_deep', scope: 'lake', zoneSlot: 'deep', reward: 4, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'lake' && c.zoneId === 'deep'; }); } },
    { id: 'q_river_backwater', scope: 'river', zoneSlot: 'reeds', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'river' && c.zoneId === 'reeds'; }); } },
    { id: 'q_river_riffle', scope: 'river', zoneSlot: 'drop', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'river' && c.zoneId === 'drop'; }); } },
    { id: 'q_river_channel', scope: 'river', zoneSlot: 'deep', reward: 4, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'river' && c.zoneId === 'deep'; }); } },
    { id: 'q_ice_reeds', scope: 'ice', zoneSlot: 'reeds', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'ice' && c.zoneId === 'reeds'; }); } },
    { id: 'q_ice_drop', scope: 'ice', zoneSlot: 'drop', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'ice' && c.zoneId === 'drop'; }); } },
    { id: 'q_ice_deep', scope: 'ice', zoneSlot: 'deep', reward: 4, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'ice' && c.zoneId === 'deep'; }); } },
    { id: 'q_sea_surf', scope: 'sea', zoneSlot: 'reeds', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'sea' && c.zoneId === 'reeds'; }); } },
    { id: 'q_sea_reef', scope: 'sea', zoneSlot: 'drop', reward: 3, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'sea' && c.zoneId === 'drop'; }); } },
    { id: 'q_sea_abyss', scope: 'sea', zoneSlot: 'deep', reward: 4, check: function (ds) { return ds.catches.some(function (c) { return c.waterId === 'sea' && c.zoneId === 'deep'; }); } },
    { id: 'q_two_fish', scope: 'any', reward: 3, check: function (ds) { return ds.catches.length >= 2; } },
    { id: 'q_clean_day', scope: 'any', reward: 3, check: function (ds) { return ds.snaps === 0 && ds.catches.length >= 1; } },
    { id: 'q_day_12', scope: 'any', reward: 4, check: function (ds) { return ds.points >= 12; } },
    { id: 'q_exact_skill', scope: 'any', reward: 3, check: function (ds) { return ds.exactMatches >= 1; } }
  ];

  function dict() {
    return window.TensionI18n ? window.TensionI18n.d() : {};
  }

  function hydrateWeather(w, waterId) {
    var wb = waterId || 'lake';
    var d = dict();
    var wLoc = (d.weatherByWater && d.weatherByWater[wb] && d.weatherByWater[wb][w.id]) || (d.weather && d.weather[w.id]) || {};
    var icon = w.icon;
    if (wb === 'ice' && w.id === 'rain') icon = '🌨️';
    else if (wb === 'ice' && w.id === 'storm') icon = '🌬️';
    return { id: w.id, roll: w.roll, icon: icon, ambient: w.ambient, name: wLoc.name || w.id, desc: wLoc.desc || '' };
  }

  function hydrateItem(it) {
    var loc = (dict().items && dict().items[it.id]) || {};
    return {
      id: it.id, slot: it.slot, cost: it.cost, type: it.type,
      charges: it.charges, qty: it.qty, group: it.group || null,
      name: loc.name || it.id, desc: loc.desc || ''
    };
  }

  function hydrateQuest(q, waterId) {
    var wb = waterId || (q.scope !== 'any' ? q.scope : 'lake');
    var d = dict();
    var qLoc = (q.scope === 'any' && d.questsByWater && d.questsByWater[wb] && d.questsByWater[wb][q.id]) || (d.quests && d.quests[q.id]) || {};
    return {
      id: q.id,
      scope: q.scope || 'any',
      zoneSlot: q.zoneSlot || null,
      reward: q.reward,
      check: q.check,
      title: qLoc.title || q.id,
      desc: qLoc.desc || ''
    };
  }

  function getWeatherById(id, waterId) {
    for (var i = 0; i < WEATHER_BASE.length; i++) {
      if (WEATHER_BASE[i].id === id) return hydrateWeather(WEATHER_BASE[i], waterId);
    }
    return hydrateWeather(WEATHER_BASE[1], waterId);
  }

  function rollWeather(excludeId, waterId) {
    var pool = WEATHER_BASE.filter(function (w) { return w.id !== excludeId; });
    return hydrateWeather(pool[Math.floor(Math.random() * pool.length)], waterId);
  }

  function getShopItems() {
    return SHOP_BASE.map(hydrateItem);
  }

  function getShopItem(id) {
    for (var i = 0; i < SHOP_BASE.length; i++) {
      if (SHOP_BASE[i].id === id) return hydrateItem(SHOP_BASE[i]);
    }
    return null;
  }

  function pickQuestsForDay(day, waterId) {
    var waterPool = QUEST_BASE.filter(function (q) {
      return waterId ? q.scope === waterId : q.scope !== 'any';
    });
    var anyPool = QUEST_BASE.filter(function (q) { return q.scope === 'any'; });
    var picked = [];
    if (waterPool.length > 0) {
      var wq = waterPool[Math.floor(Math.random() * waterPool.length)];
      picked.push({ id: wq.id, scope: wq.scope, zoneSlot: wq.zoneSlot, reward: wq.reward, day: day });
    }
    if (anyPool.length > 0) {
      var aq = anyPool[Math.floor(Math.random() * anyPool.length)];
      picked.push({ id: aq.id, scope: aq.scope, reward: aq.reward, day: day });
    }
    return picked;
  }

  function syncQuestsToWater(quests, waterId) {
    if (!quests || !quests.length || !waterId) return quests || [];
    return quests.map(function (q) {
      if (!q || q.scope === 'any') return q;
      var def = null;
      for (var i = 0; i < QUEST_BASE.length; i++) {
        if (QUEST_BASE[i].id === q.id) { def = QUEST_BASE[i]; break; }
      }
      var slot = q.zoneSlot || (def && def.zoneSlot);
      if (!slot) return q;
      for (var j = 0; j < QUEST_BASE.length; j++) {
        if (QUEST_BASE[j].scope === waterId && QUEST_BASE[j].zoneSlot === slot) {
          return {
            id: QUEST_BASE[j].id,
            scope: QUEST_BASE[j].scope,
            zoneSlot: slot,
            reward: QUEST_BASE[j].reward,
            day: q.day
          };
        }
      }
      return q;
    });
  }

  function getQuestDef(id, waterId) {
    for (var i = 0; i < QUEST_BASE.length; i++) {
      if (QUEST_BASE[i].id === id) return hydrateQuest(QUEST_BASE[i], waterId);
    }
    return null;
  }

  window.TensionData = {
    WEATHER_LIST: WEATHER_BASE,
    BOAT_SPECS: BOAT_SPECS,
    getBoatSpec: getBoatSpec,
    SHOP_ITEMS: SHOP_BASE,
    WARDEN_QUESTS: QUEST_BASE,
    getWeatherById: getWeatherById,
    rollWeather: rollWeather,
    getShopItems: getShopItems,
    getShopItem: getShopItem,
    pickQuestsForDay: pickQuestsForDay,
    syncQuestsToWater: syncQuestsToWater,
    getQuestDef: getQuestDef
  };
})();
