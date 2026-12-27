(function () {
  'use strict';

  function ensureZoneStats(player) {
    if (!player) return {};
    if (!player.zoneStats || typeof player.zoneStats !== 'object') {
      player.zoneStats = {};
    }
    return player.zoneStats;
  }

  function recordZoneStat(player, waterId, zoneId, field, pts) {
    if (!player || !zoneId) return;
    var stats = ensureZoneStats(player);
    var key = (waterId || 'lake') + '_' + zoneId;
    if (!stats[key]) {
      stats[key] = {
        waterId: waterId || 'lake',
        zoneId: zoneId,
        caught: 0,
        points: 0,
        lostBite: 0,
        lostFight: 0
      };
    }
    if (field === 'caught') {
      stats[key].caught += 1;
      stats[key].points += (pts || 0);
    } else if (field === 'lostBite') {
      stats[key].lostBite += 1;
    } else if (field === 'lostFight') {
      stats[key].lostFight += 1;
    }
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatDayHour(item, I18n) {
    if (!item || (item.day == null && item.hour == null)) return '';
    var d = item.day != null ? item.day : 1;
    var h = item.hour != null ? item.hour : 1;
    return I18n.t('ui.dayHourTag', { d: d, h: h });
  }

  function renderKeepnetHtml(player, viewMode, opts) {
    var I18n = opts.I18n;
    var Waters = opts.Waters;
    var catches = (player && (player.catchList || player.catches)) || [];
    if (!catches.length) {
      return '<p class="muted">' + esc(I18n.t('ui.noCatches') || I18n.t('hud.keepnetEmpty')) + '</p>';
    }

    if (viewMode === 'species') {
      var bySpecies = {};
      var order = [];
      catches.forEach(function (c) {
        var fId = c.fishId || c.id || 'unknown';
        if (!bySpecies[fId]) {
          bySpecies[fId] = { id: fId, count: 0, points: 0 };
          order.push(fId);
        }
        bySpecies[fId].count += 1;
        bySpecies[fId].points += (c.points || 0);
      });
      return order.map(function (k) {
        var g = bySpecies[k];
        var fishName = Waters.getFishName ? Waters.getFishName(g.id) : Waters.getFishById(g.id).name;
        return '<div class="catch-chip catch-group">' +
          '<span><strong>' + esc(fishName) + '</strong> ×' + g.count + '</span>' +
          '<strong>' + g.points + ' ' + esc(I18n.t('hud.ptsShort')) + '</strong>' +
          '</div>';
      }).join('');
    }

    if (viewMode === 'zone') {
      var byZone = {};
      var zOrder = [];
      catches.forEach(function (c) {
        var fId = c.fishId || c.id;
        var wId = c.waterId || (fId && Waters.getFishById(fId).water) || 'lake';
        var zId = c.zoneId || 'reeds';
        var key = wId + '_' + zId;
        if (!byZone[key]) {
          byZone[key] = { waterId: wId, zoneId: zId, count: 0, points: 0 };
          zOrder.push(key);
        }
        byZone[key].count += 1;
        byZone[key].points += (c.points || 0);
      });
      return zOrder.map(function (k) {
        var g = byZone[k];
        var wName = Waters.getWaterbody(g.waterId).name;
        var zName = Waters.getZone(g.waterId, g.zoneId).name;
        return '<div class="catch-chip catch-group">' +
          '<span><strong>' + esc(wName + ' · ' + zName) + '</strong> (' + g.count + ')</span>' +
          '<strong>' + g.points + ' ' + esc(I18n.t('hud.ptsShort')) + '</strong>' +
          '</div>';
      }).join('');
    }

    // Default: 'each'
    return catches.slice().reverse().map(function (c) {
      var fId = c.fishId || c.id;
      var fishName = c.name || (fId ? Waters.getFishById(fId).name : '?');
      if (fId && Waters.getFishById(fId)) fishName = Waters.getFishById(fId).name;
      var wId = c.waterId || (fId && Waters.getFishById(fId).water) || 'lake';
      var wName = Waters.getWaterbody(wId).name;
      var zName = c.zoneId ? Waters.getZone(wId, c.zoneId).name : (c.zone || '');
      var meta = formatDayHour(c, I18n);
      var sub = [meta, zName ? (wName + ' · ' + zName) : ''].filter(Boolean).join(' · ');
      return '<div class="catch-chip">' +
        '<div class="catch-main"><span>🐟 ' + esc(fishName) + '</span>' +
        (sub ? '<small class="catch-meta">' + esc(sub) + '</small>' : '') +
        '</div>' +
        '<strong>+' + (c.points || 0) + '</strong>' +
        '</div>';
    }).join('');
  }

  function renderZoneStatsHtml(player, currentWaterId, I18n, Waters) {
    var stats = ensureZoneStats(player);
    var keys = Object.keys(stats);
    if (!keys.length) {
      return '<p class="muted">' + esc(I18n.t('ui.zoneStatsEmpty')) + '</p>';
    }
    var curW = currentWaterId || 'lake';
    keys.sort(function (a, b) {
      var sa = stats[a], sb = stats[b];
      if (sa.waterId === curW && sb.waterId !== curW) return -1;
      if (sb.waterId === curW && sa.waterId !== curW) return 1;
      return a.localeCompare(b);
    });
    return keys.map(function (k) {
      var s = stats[k];
      var wName = Waters.getWaterbody(s.waterId).name;
      var zName = Waters.getZone(s.waterId, s.zoneId).name;
      return '<div class="zone-stat-row">' +
        '<div class="zs-head"><strong>' + esc(wName + ' · ' + zName) + '</strong>' +
        '<span class="zs-pts">' + s.points + ' ' + esc(I18n.t('hud.ptsShort')) + '</span></div>' +
        '<div class="zs-nums">' +
        '<span class="zs-good">' + esc(I18n.t('ui.statCaught', { n: s.caught })) + '</span>' +
        '<span class="zs-warn">' + esc(I18n.t('ui.statLostBite', { n: s.lostBite })) + '</span>' +
        '<span class="zs-bad">' + esc(I18n.t('ui.statLostFight', { n: s.lostFight })) + '</span>' +
        '</div>' +
        '</div>';
    }).join('');
  }

  window.TensionStats = {
    ensureZoneStats: ensureZoneStats,
    recordZoneStat: recordZoneStat,
    renderKeepnetHtml: renderKeepnetHtml,
    renderZoneStatsHtml: renderZoneStatsHtml
  };
})();
