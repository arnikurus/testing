(function () {
  'use strict';

  var APP_VERSION = 'v6.2';
  var DIFFICULTIES = ['easy', 'medium', 'hard', 'extreme'];
  var HARD_MOD_IDS = ['fatigue', 'backlash', 'pressure', 'predator', 'boatDrift', 'warden'];
  var DEFAULT_HARD_MODS = { fatigue: true, backlash: true, pressure: true, predator: true, boatDrift: true, warden: false };
  var MOON_MODES = ['auto', 'moonlit', 'moonless'];

  var EXTREME_HAZARDS = {
    1: { id: 'inshore', icon: '🌿', driftDir: 'reeds', groundsBoat: true, fightDrift: false, hullHazard: false, glareStrikeAdd: 0, glareBlindAngler: false, glareHideFish: false, glareVisual: false },
    2: { id: 'cross_drop', icon: '🌊', driftDir: 'drop', groundsBoat: false, fightDrift: true, hullHazard: false, glareStrikeAdd: 0, glareBlindAngler: false, glareHideFish: false, glareVisual: false },
    3: { id: 'out_deep', icon: '🌀', driftDir: 'deep', groundsBoat: false, fightDrift: true, hullHazard: false, glareStrikeAdd: 0, glareBlindAngler: false, glareHideFish: false, glareVisual: false },
    4: { id: 'glare_angler', icon: '✨', driftDir: null, groundsBoat: false, fightDrift: false, hullHazard: false, glareStrikeAdd: 1, glareBlindAngler: true, glareHideFish: false, glareVisual: true },
    5: { id: 'glare_fish', icon: '☀️', driftDir: 'next', groundsBoat: false, fightDrift: true, hullHazard: false, glareStrikeAdd: 1, glareBlindAngler: false, glareHideFish: true, glareVisual: true },
    6: { id: 'hull_hazard', icon: '💥', driftDir: null, groundsBoat: false, fightDrift: false, hullHazard: true, glareStrikeAdd: 0, glareBlindAngler: false, glareHideFish: false, glareVisual: false }
  };

  var DAYPARTS = {
    dawn: { id: 'dawn', icon: '🌅', bodyClass: 'time-morning', eveningAudio: false, bonusZone: 'reeds', waterBonus: 1, strikeAdd: 0 },
    day: { id: 'day', icon: '☀️', bodyClass: 'time-day', eveningAudio: false, bonusZone: 'drop', waterBonus: 1, strikeAdd: 1 },
    evening: { id: 'evening', icon: '🌇', bodyClass: 'time-evening', eveningAudio: true, bonusZone: 'deep', waterBonus: 1, strikeAdd: 0 },
    night: { id: 'night', icon: '🌙', bodyClass: 'time-night', eveningAudio: true, bonusZone: 'deep', waterBonus: 2, strikeAdd: 1 }
  };

  function isHardModOn(state, modId) {
    if (!state) return false;
    if (state.difficulty === 'extreme') {
      if (modId === 'warden' || modId === 'boatDrift') return true;
      return state.hardMods ? state.hardMods[modId] !== false : true;
    }
    return !!(state.difficulty === 'hard' && state.hardMods && state.hardMods[modId]);
  }

  function isBoatDriftEnabled(state) {
    return isHardModOn(state, 'boatDrift');
  }

  function isExtremeMode(state) {
    return !!(state && state.difficulty === 'extreme');
  }

  function evaluateExtremeHazard(face, ctxOrZoneId) {
    var f = Math.max(1, Math.min(6, parseInt(face, 10) || 1));
    if (!ctxOrZoneId || typeof ctxOrZoneId === 'string') {
      var def = EXTREME_HAZARDS[f];
      var resolvedZone = def.driftDir === 'next' ? getNextDriftZone(ctxOrZoneId || 'drop') : def.driftDir;
      return Object.assign({ face: f, resolvedZone: resolvedZone, counteredBy: null }, def);
    }
    var ctx = ctxOrZoneId;
    var zId = ctx.zoneId || 'drop';
    var waterId = ctx.waterId || 'lake';
    var weatherId = ctx.weatherId || 'breeze';
    var daypartId = ctx.daypartId || 'day';
    var moonPhase = ctx.moonPhase || null;
    var lampOn = !!ctx.lampOn;
    var highTide = !!ctx.highTide;
    var onBoat = !!ctx.onBoat;
    var gear = ctx.ownedGear || [];
    function hasGear(id) { return gear.indexOf(id) !== -1; }

    var isDawnDusk = (daypartId === 'dawn' || daypartId === 'evening');
    var isDarkNoLamp = (moonPhase === 'moonless' && !lampOn);
    var isDarkLamp = (moonPhase === 'moonless' && lampOn);
    var isSunnyOrMoon = !isDarkNoLamp && weatherId !== 'fog' && weatherId !== 'rain';

    var out = {
      face: f, id: 'inshore', icon: '🌿', driftDir: null, resolvedZone: null,
      groundsBoat: false, fightDrift: false, hullHazard: false,
      glareStrikeAdd: 0, glareBlindAngler: false, glareHideFish: false, glareVisual: false,
      midgesVisual: false, slushReelPen: false, chillLowestDie: false, slipperyHands: false,
      darkBlindFirst: false, freezeDragPen: 0, iceCrackDist: 0, iceTensionAdd: 0,
      anchorDragInStorm: false, extraDriftStep: false, shoreStrikeAdd: 0, counteredBy: null
    };

    if (f === 1) {
      if (waterId === 'ice') {
        out.id = 'ice_slush'; out.icon = '🧊';
        if (hasGear('gear_icescoop')) {
          out.counteredBy = 'gear_icescoop';
        } else {
          out.glareStrikeAdd = 1;
          out.slushReelPen = true;
        }
      } else if ((waterId === 'lake' || waterId === 'river') && (weatherId === 'calm' || weatherId === 'fog' || weatherId === 'rain') && (isDawnDusk || isDarkLamp)) {
        out.id = 'midges'; out.icon = '🦟';
        if (hasGear('gear_mosqnet')) {
          out.counteredBy = 'gear_mosqnet';
        } else {
          out.glareStrikeAdd = 1;
          out.chillLowestDie = true;
          out.midgesVisual = true;
        }
      } else {
        out.id = waterId === 'sea' ? 'sea_surf_push' : 'inshore';
        out.icon = waterId === 'sea' ? '🌊' : '🌿';
        out.driftDir = 'reeds'; out.resolvedZone = 'reeds';
        out.groundsBoat = true;
        if (!onBoat) {
          if (hasGear('gear_waders')) out.counteredBy = 'gear_waders';
          else out.shoreStrikeAdd = 1;
        }
      }
    } else if (f === 2) {
      if (waterId === 'ice') {
        out.id = 'ice_snowdrift'; out.icon = '🌬️';
        if (hasGear('gear_gloves')) {
          out.counteredBy = 'gear_gloves';
        } else {
          out.chillLowestDie = true;
          if (weatherId === 'wind' || weatherId === 'storm') out.glareStrikeAdd = 1;
        }
      } else if (waterId === 'sea') {
        out.id = 'sea_reef_push'; out.icon = '🌊';
        out.driftDir = 'drop'; out.resolvedZone = 'drop'; out.fightDrift = true;
        if (highTide) {
          if (hasGear('gear_drogue')) out.counteredBy = 'gear_drogue';
          else out.extraDriftStep = true;
        }
      } else if (waterId === 'lake' && weatherId === 'calm') {
        out.id = 'calm_still'; out.icon = '☀️';
        out.fightDrift = false;
        if (hasGear('gear_glasses')) {
          out.counteredBy = 'gear_glasses';
        } else {
          out.glareStrikeAdd = 1;
          out.glareVisual = true;
        }
      } else {
        out.id = 'cross_drop'; out.icon = '🌊';
        out.driftDir = 'drop'; out.resolvedZone = 'drop'; out.fightDrift = true;
      }
    } else if (f === 3) {
      if (waterId === 'ice') {
        out.id = 'ice_crack'; out.icon = '❄️';
        out.iceCrackDist = 1;
      } else if (waterId === 'sea') {
        out.id = 'sea_rip'; out.icon = '🌀';
        out.driftDir = 'deep'; out.resolvedZone = 'deep'; out.fightDrift = true;
        if (!highTide) {
          if (hasGear('gear_drogue')) out.counteredBy = 'gear_drogue';
          else out.extraDriftStep = true;
        }
      } else {
        out.id = 'out_deep'; out.icon = '🌀';
        out.driftDir = 'deep'; out.resolvedZone = 'deep'; out.fightDrift = true;
        if (isDawnDusk && (weatherId === 'calm' || weatherId === 'breeze')) {
          if (hasGear('gear_glasses')) {
            out.counteredBy = 'gear_glasses';
          } else {
            out.glareStrikeAdd = 1;
            out.glareVisual = true;
          }
        }
      }
    } else if (f === 4) {
      if (weatherId === 'fog') {
        out.id = 'fog_veil'; out.icon = '🌫️';
        if (hasGear('gear_echo')) {
          out.counteredBy = 'gear_echo';
        } else {
          out.glareStrikeAdd = 1;
          out.darkBlindFirst = true;
        }
      } else if (weatherId === 'rain') {
        out.id = 'wet_hands'; out.icon = '🌧️';
        if (hasGear('gear_gloves')) {
          out.counteredBy = 'gear_gloves';
        } else {
          out.slipperyHands = true;
        }
      } else if (weatherId === 'storm') {
        out.id = waterId === 'ice' ? 'blizzard_gust' : 'storm_squall';
        out.icon = '⛈️';
        var hasGlv = hasGear('gear_gloves'), hasGls = hasGear('gear_glasses');
        out.chillLowestDie = !hasGlv;
        out.glareBlindAngler = !hasGls;
        out.glareStrikeAdd = hasGls ? 0 : 1;
        out.glareVisual = !hasGls;
        if (hasGlv && hasGls) out.counteredBy = 'gear_gloves';
      } else if (isDarkNoLamp) {
        out.id = 'pitch_dark'; out.icon = '🌑';
        out.glareStrikeAdd = 1;
        out.darkBlindFirst = true;
      } else if (isDarkLamp && (waterId === 'lake' || waterId === 'river')) {
        out.id = 'lamp_moths'; out.icon = '🦟';
        if (hasGear('gear_mosqnet')) {
          out.counteredBy = 'gear_mosqnet';
        } else if (hasGear('gear_glasses')) {
          out.counteredBy = 'gear_glasses';
        } else {
          out.midgesVisual = true;
          out.glareBlindAngler = true;
          out.glareStrikeAdd = 1;
        }
      } else {
        out.id = 'glare_angler'; out.icon = '✨';
        if (hasGear('gear_glasses')) {
          out.counteredBy = 'gear_glasses';
        } else {
          out.glareStrikeAdd = weatherId === 'calm' ? 2 : 1;
          out.glareBlindAngler = true;
          out.glareVisual = true;
        }
      }
    } else if (f === 5) {
      if (waterId === 'ice' && weatherId !== 'rain') {
        out.id = 'ice_freeze'; out.icon = '🧊';
        if (hasGear('gear_icescoop')) {
          out.counteredBy = 'gear_icescoop';
        } else {
          out.glareHideFish = true;
          out.freezeDragPen = 1;
        }
      } else if (!isSunnyOrMoon) {
        out.id = 'murky_surge'; out.icon = '🌊';
        out.driftDir = 'next';
        out.resolvedZone = waterId === 'ice' ? null : getNextDriftZone(zId);
        out.fightDrift = waterId !== 'ice';
        out.glareHideFish = true;
      } else {
        out.id = 'glare_fish'; out.icon = '☀️';
        out.driftDir = 'next';
        out.resolvedZone = waterId === 'ice' ? null : getNextDriftZone(zId);
        out.fightDrift = waterId !== 'ice';
        if (hasGear('gear_glasses')) {
          out.counteredBy = 'gear_glasses';
        } else {
          out.glareStrikeAdd = 1;
          out.glareHideFish = true;
          out.glareVisual = true;
        }
      }
    } else {
      if (waterId === 'ice') {
        out.id = weatherId === 'rain' ? 'ice_thaw_crack' : 'ice_sharp_rim';
        out.icon = '🪨';
        out.hullHazard = true;
        if (weatherId === 'rain') {
          if (hasGear('gear_waders')) out.counteredBy = 'gear_waders';
          else out.iceTensionAdd = 1;
        }
      } else {
        out.id = 'hull_hazard'; out.icon = '💥';
        out.hullHazard = true;
        out.anchorDragInStorm = (weatherId === 'storm');
      }
    }
    return out;
  }

  function isNightActive(state) {
    if (!state) return false;
    if (state.phase === 'SETUP') {
      return !!((state.setupMode === 'short' && (state.setupDifficulty === 'extreme' || state.setupDaypart === 'night')) ||
        (state.setupMode === 'quick' && state.setupDifficulty === 'extreme'));
    }
    if (state.phase === 'SHOP') return false;
    if (state.mode === 'short') return state.daypart === 'night';
    if (state.difficulty === 'extreme') {
      if (state.mode === 'quick') return true;
      if (state.mode === 'campaign') return state.hour >= 5;
    }
    return false;
  }

  function getCurrentMoonPhase(state) {
    if (!isNightActive(state)) return null;
    if (state.phase === 'SETUP') {
      if (state.setupMoonMode === 'moonlit') return 'moonlit';
      if (state.setupMoonMode === 'moonless') return 'moonless';
      return state.nightMoonPhase || 'moonlit';
    }
    if (state.moonMode === 'moonlit') return 'moonlit';
    if (state.moonMode === 'moonless') return 'moonless';
    if (state.mode === 'quick') return state.hour <= 4 ? 'moonlit' : 'moonless';
    return state.nightMoonPhase || 'moonless';
  }

  function getNightModifiers(state, player, zone, lampOverride) {
    var moon = getCurrentMoonPhase(state);
    if (!moon) {
      return {
        active: false, moon: null, waterBonus: 0, strikeAdd: 0,
        extraSnag112: false, blindThirdDie: false, lampActive: false, lampSpookClose: false
      };
    }
    var lampActive = lampOverride !== undefined
      ? !!lampOverride
      : (state.phase === 'CAST'
        ? !!(player && player.headlampOn && player.headlampCharge > 0)
        : !!(state.turnLampActive));
    if (moon === 'moonlit') {
      var wb = !zone ? 0 : (zone.id === 'reeds' ? -1 : zone.id === 'drop' ? 2 : 1);
      return {
        active: true, moon: 'moonlit', waterBonus: wb,
        strikeAdd: lampActive ? 0 : 1, extraSnag112: false,
        blindThirdDie: false, lampActive: lampActive, lampSpookClose: lampActive
      };
    }
    var wb2 = !zone ? 0 : (lampActive && zone.id === 'reeds' ? -2 : zone.id === 'deep' ? 3 : 0);
    return {
      active: true, moon: 'moonless', waterBonus: wb2,
      strikeAdd: lampActive ? 0 : 1,
      extraSnag112: !lampActive && !!(zone && zone.id === 'deep'),
      blindThirdDie: !lampActive, lampActive: lampActive, lampSpookClose: lampActive
    };
  }

  function isWardenActive(state) {
    return !!(state && (state.difficulty === 'extreme' || (state.difficulty === 'hard' && state.hardMods && state.hardMods.warden)));
  }

  function createWardenState(waterId, isShort) {
    var pool = waterId === 'river' ? ['grayling', 'barbel', 'burbot', 'taimen']
      : waterId === 'ice' ? ['whitefish', 'ice_trout', 'ice_zander', 'ice_burbot']
      : waterId === 'sea' ? ['seabass', 'cod', 'halibut', 'tuna']
      : ['tench', 'bream', 'pike', 'carp'];
    var prot = pool[Math.floor(Math.random() * pool.length)];
    return {
      protectedFishId: prot,
      bagLimit: isShort ? 1 : 3,
      keptCount: 0,
      releasedCount: 0,
      violations: 0,
      illegalPts: 0,
      finedToday: false
    };
  }

  function evaluateKeepLegality(warden, fishId) {
    if (!warden) return { illegal: false, illegalSpecies: false, overLimit: false };
    var sp = warden.protectedFishId === fishId;
    var ov = warden.keptCount >= warden.bagLimit;
    return { illegal: sp || ov, illegalSpecies: sp, overLimit: ov };
  }

  function calcReleaseReward(fishId, fullPts, warden) {
    if (warden && warden.protectedFishId === fishId) {
      return { pts: fullPts, coins: 2, protectedBonus: true };
    }
    return { pts: Math.max(1, Math.ceil(fullPts * 0.5)), coins: 0, protectedBonus: false };
  }

  function shouldTriggerWardenRaid(warden, moonPhase, isEndOfDay) {
    if (!warden || warden.violations <= 0 || warden.finedToday) return false;
    var chance = isEndOfDay
      ? (moonPhase === 'moonless' ? 0.5 : 0.75)
      : (moonPhase === 'moonless' ? 0.3 : 0.45);
    return Math.random() < chance;
  }

  function applyFatigue(anglerDice, round, enabled, minRound) {
    var startRound = minRound || 4;
    if (!enabled || round < startRound || !anglerDice || !anglerDice.length) return false;
    var bestIdx = -1;
    for (var i = 0; i < anglerDice.length; i++) {
      if (anglerDice[i].face > 1 && (bestIdx === -1 || anglerDice[i].face > anglerDice[bestIdx].face)) {
        bestIdx = i;
      }
    }
    if (bestIdx === -1) return false;
    anglerDice[bestIdx].face -= 1;
    anglerDice[bestIdx].fatigued = true;
    return true;
  }

  function hasBacklash(anglerDice, enabled) {
    if (!enabled || !anglerDice || !anglerDice.length) return false;
    var ones = 0;
    for (var i = 0; i < anglerDice.length; i++) {
      if (anglerDice[i].face === 1) ones += 1;
    }
    if (ones >= 2) return true;
    return anglerDice.length >= 3 && anglerDice[0].face === anglerDice[1].face && anglerDice[1].face === anglerDice[2].face;
  }

  function getPressurePenalty(player, zoneId, enabled) {
    if (!enabled || !player || player.lastCastZone !== zoneId || !player.sameZoneStreak) return 0;
    return -Math.min(2, player.sameZoneStreak);
  }

  function recordZoneCast(player, zoneId) {
    if (!player || !zoneId) return;
    if (player.lastCastZone === zoneId) {
      player.sameZoneStreak = (player.sameZoneStreak || 0) + 1;
    } else {
      player.lastCastZone = zoneId;
      player.sameZoneStreak = 1;
    }
  }

  function getNextDriftZone(zoneId) {
    if (zoneId === 'reeds') return 'drop';
    if (zoneId === 'drop') return 'deep';
    return 'reeds';
  }

  function getDriftCastBonus(player, waterId, zone, driftEnabled) {
    if (driftEnabled === false) return 0;
    if ((waterId !== 'river' && waterId !== 'sea') || !player || !player.onBoat || player.boatAnchored || player.boatGrounded || !zone) return 0;
    var b = zone.current ? 1 : 0;
    if (player.driftTargetZone === zone.id) b += 1;
    return b;
  }

  function advanceBoatDriftZone(player, waterId, zoneId, driftEnabled) {
    if (!player) return;
    if (driftEnabled !== false && (waterId === 'river' || waterId === 'sea') && player.onBoat && !player.boatAnchored && !player.boatGrounded) {
      player.driftTargetZone = getNextDriftZone(zoneId);
    } else {
      player.driftTargetZone = null;
    }
  }

  function getPredatorId(fish, zoneId, waterId, uncoveredSix, enabled) {
    if (!enabled || !fish || fish.strength !== 1 || !uncoveredSix) return null;
    if (zoneId !== 'drop' && zoneId !== 'deep') return null;
    return waterId === 'river' ? 'taimen' : waterId === 'ice' ? 'ice_pike' : waterId === 'sea' ? 'tuna' : 'pike';
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderDifficultySetupHtml(state, I18n) {
    var diffCards = DIFFICULTIES.map(function (id) {
      var sel = state.setupDifficulty === id ? ' selected' : '';
      return '<button type="button" class="diff-card' + sel + '" data-action="set-difficulty" data-difficulty="' + id + '">' +
        '<strong>' + esc(I18n.t('ui.diff_' + id)) + '</strong>' +
        '<small>' + esc(I18n.t('ui.diff_' + id + 'Desc')) + '</small></button>';
    }).join('');

    var modsHtml = '';
    if (state.setupDifficulty === 'hard' || state.setupDifficulty === 'extreme') {
      var checks = HARD_MOD_IDS.map(function (id) {
        var forced = state.setupDifficulty === 'extreme' && (id === 'warden' || id === 'boatDrift');
        var isOn = forced || !!(state.setupHardMods && state.setupHardMods[id]);
        var dis = forced ? ' disabled' : '';
        return '<label class="mod-check"><input type="checkbox" data-action="toggle-hard-mod" data-mod="' + id + '"' + (isOn ? ' checked' : '') + dis + '> ' +
          '<span><strong>' + esc(I18n.t('ui.mod_' + id)) + '</strong> — <small>' + esc(I18n.t('ui.mod_' + id + 'Desc')) + '</small></span></label>';
      }).join('');
      modsHtml = '<div class="mods-box"><div class="mods-title">' + esc(I18n.t('ui.hardModsLabel')) + '</div><div class="mods-checks">' + checks + '</div></div>';
    }

    var moonHtml = '';
    if (state.setupDifficulty === 'extreme' || (state.setupMode === 'short' && state.setupDaypart === 'night')) {
      var moonBtns = MOON_MODES.map(function (mId) {
        var sel = (state.setupMoonMode || 'auto') === mId ? ' selected' : '';
        return '<button type="button" class="lure-pill' + sel + '" data-action="set-moon-mode" data-moon="' + mId + '">' + esc(I18n.t('ui.moon_' + mId)) + '</button>';
      }).join('');
      moonHtml = '<div class="boat-bar"><span><strong>' + esc(I18n.t('ui.moonLabel')) + '</strong></span><div class="boat-toggle-group">' + moonBtns + '</div></div>';
    }

    return '<div class="setup-block-label">' + esc(I18n.t('ui.diffLabel')) + '</div>' +
      '<div class="diff-grid">' + diffCards + '</div>' + modsHtml + moonHtml;
  }

  function renderDaypartSetupHtml(selectedId, I18n, isExtreme) {
    var ids = ['dawn', 'day', 'evening', 'night'];
    var activeId = isExtreme ? 'night' : selectedId;
    var cards = ids.map(function (id) {
      var dp = DAYPARTS[id];
      var sel = activeId === id ? ' selected' : '';
      var dis = (isExtreme && id !== 'night') ? ' disabled' : '';
      return '<button type="button" class="diff-card' + sel + '" data-action="set-daypart" data-daypart="' + id + '"' + dis + '>' +
        '<strong>' + dp.icon + ' ' + esc(I18n.t('ui.dp_' + id)) + '</strong>' +
        '<small>' + esc(I18n.t('ui.dp_' + id + 'Desc')) + '</small></button>';
    }).join('');
    return '<div class="setup-block-label">' + esc(I18n.t('ui.daypartLabel')) + '</div>' +
      '<div class="daypart-grid">' + cards + '</div>';
  }

  function renderRiverStanceGroupHtml(player, waterId, I18n, state) {
    if (waterId === 'ice' || !player || !player.onBoat) return '';
    if (state && !isBoatDriftEnabled(state)) return '';
    var dis = player.boatGrounded ? ' disabled' : '';
    var hint = waterId === 'lake' ? I18n.t('ui.lakeAnchorHint') : I18n.t('ui.driftHint');
    return '<div class="boat-bar river-stance-bar"><span><strong>' + esc(hint) + '</strong></span>' +
      '<div class="boat-toggle-group">' +
      '<button type="button" class="lure-pill' + (!player.boatAnchored ? ' selected' : '') + '" data-action="set-boat-stance" data-anchored="0"' + dis + '>' + esc(I18n.t('ui.stanceDrift')) + '</button>' +
      '<button type="button" class="lure-pill' + (player.boatAnchored ? ' selected' : '') + '" data-action="set-boat-stance" data-anchored="1"' + dis + '>' + esc(I18n.t('ui.stanceAnchored')) + '</button>' +
      '</div></div>';
  }

  function renderExtremeHazardBarHtml(hazard, player, waterId, anchoredNow, I18n, Waters) {
    if (!hazard) return '';
    var onBoat = !!(player && player.onBoat && waterId !== 'ice');
    var extra = '';
    if (hazard.counteredBy) {
      var itemLoc = I18n.d().items && I18n.d().items[hazard.counteredBy];
      extra += ' <span class="hazard-countered-badge">' + esc(I18n.t('ui.hazardCounteredBadge', { item: itemLoc ? itemLoc.name : hazard.counteredBy })) + '</span>';
    }
    if (onBoat && hazard.resolvedZone) {
      if (anchoredNow) {
        extra += ' <span class="badge">' + esc(I18n.t('ui.ehAnchoredSafeNote')) + '</span>';
      } else {
        var zObj = Waters.getZone(waterId || 'lake', hazard.resolvedZone);
        extra += ' <span class="badge">' + esc(I18n.t('ui.ehBoatTargetNote', { zone: zObj ? zObj.name : hazard.resolvedZone })) + '</span>';
      }
    }
    return '<div class="extreme-hazard-bar"><span><strong>' + hazard.icon + ' ' + esc(I18n.t('ui.extremeDieTitle', { f: hazard.face })) + '</strong> — ' +
      esc(I18n.t('ui.eh_' + hazard.id)) + '</span>' + (extra ? '<span>' + extra + '</span>' : '') + '</div>';
  }

  function renderNightAndWardenBarsHtml(state, player, I18n, Waters) {
    var html = '';
    if (isNightActive(state) && player) {
      var moon = getCurrentMoonPhase(state);
      var moonBadge = moon === 'moonlit' ? I18n.t('ui.nightMoonlitBadge') : I18n.t('ui.nightMoonlessBadge');
      var lampChg = player.headlampCharge || 0;
      var lampLabel = I18n.t('ui.headlampLabel', { chg: lampChg });
      var lampState = lampChg <= 0 ? I18n.t('ui.cameraDead') : (player.headlampOn ? I18n.t('ui.cameraToggleOn') : I18n.t('ui.cameraToggleOff'));
      var lampBtn = '<button type="button" class="lure-pill' + (player.headlampOn && lampChg > 0 ? ' selected' : '') + '" data-action="toggle-headlamp"' + (lampChg <= 0 ? ' disabled' : '') + '>' + esc(lampState) + '</button>';
      var batBtn = (player.batteries > 0 && lampChg < 3) ? '<button type="button" class="btn btn-sm btn-primary" data-action="use-battery-lamp">' + esc(I18n.t('ui.useBatteryLampBtn', { n: player.batteries })) + '</button>' : '';
      var chgBtn = (state.mode === 'campaign' && lampChg < 3 && (state.phase === 'SHOP' || state.phase === 'MIDDAY'))
        ? '<button type="button" class="btn btn-sm btn-amber" data-action="charge-lamp"' + (player.coins < 1 ? ' disabled' : '') + '>' + esc(I18n.t('ui.chargeLampBtn')) + '</button>' : '';
      html += '<div class="night-bar"><span><strong>' + esc(moonBadge) + '</strong></span>' +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><span>' + esc(lampLabel) + '</span>' + lampBtn + batBtn + chgBtn + '</div></div>';
    }
    if (isWardenActive(state) && state.warden) {
      var w = state.warden;
      var protName = Waters.getFishById(w.protectedFishId).name;
      var violTag = w.violations > 0 ? (' <span class="badge">' + esc(I18n.t('ui.wardenViolationBadge', { n: w.violations })) + '</span>') : '';
      html += '<div class="warden-bar' + (w.violations > 0 ? ' has-violation' : '') + '">' +
        '<span><strong>' + esc(I18n.t('ui.wardenBarTitle')) + '</strong> · ' +
        esc(I18n.t('ui.wardenProtected', { fish: protName })) + '</span>' +
        '<span>' + esc(I18n.t('ui.wardenLimit', { kept: w.keptCount, max: w.bagLimit })) + ' · ' +
        esc(I18n.t('ui.wardenReleasedCount', { n: w.releasedCount })) + violTag + '</span></div>';
    }
    if (isExtremeMode(state) && state.lastExtremeHazard && (state.phase === 'CAST' || state.phase === 'BITE' || state.phase === 'BAIT_DROP')) {
      html += renderExtremeHazardBarHtml(state.lastExtremeHazard, player, state.waterId, !!(player && player.boatAnchored), I18n, Waters);
    }
    return html;
  }

  function renderWardenChoiceHtml(pending, warden, isCampaign, I18n, Waters) {
    if (!pending || !pending.fish || !warden) return '';
    var fish = pending.fish;
    var leg = evaluateKeepLegality(warden, fish.id);
    var rel = calcReleaseReward(fish.id, pending.pts, warden);
    var relBonus = (rel.protectedBonus && isCampaign) ? (' ' + I18n.t('ui.wardenReleaseBonusTag')) : '';
    var keepBtnKey = leg.illegal ? 'ui.wardenKeepIllegalBtn' : 'ui.wardenKeepBtn';
    return '<div class="result-banner' + (leg.illegal ? ' warden-warn-card' : '') + '">' +
      '<h2 class="phase-title">' + esc(I18n.t('ui.wardenChoiceTitle', { fish: fish.name, pts: pending.pts })) + '</h2>' +
      '<p class="phase-lead">' + I18n.t('ui.wardenChoiceLead', {
        prot: esc(Waters.getFishById(warden.protectedFishId).name),
        kept: warden.keptCount,
        max: warden.bagLimit
      }) + '</p></div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:12px;">' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="warden-release">' + esc(I18n.t('ui.wardenReleaseBtn', { pts: rel.pts })) + esc(relBonus) + '</button>' +
      '<button type="button" class="btn ' + (leg.illegal ? 'btn-amber' : 'btn-outline') + ' btn-lg" data-action="warden-keep">' + esc(I18n.t(keepBtnKey, { pts: pending.pts })) + '</button></div>';
  }

  window.TensionChallenges = {
    APP_VERSION: APP_VERSION,
    DIFFICULTIES: DIFFICULTIES,
    HARD_MOD_IDS: HARD_MOD_IDS,
    DEFAULT_HARD_MODS: DEFAULT_HARD_MODS,
    MOON_MODES: MOON_MODES,
    DAYPARTS: DAYPARTS,
    isHardModOn: isHardModOn,
    isBoatDriftEnabled: isBoatDriftEnabled,
    isExtremeMode: isExtremeMode,
    evaluateExtremeHazard: evaluateExtremeHazard,
    renderExtremeHazardBarHtml: renderExtremeHazardBarHtml,
    isNightActive: isNightActive,
    getCurrentMoonPhase: getCurrentMoonPhase,
    getNightModifiers: getNightModifiers,
    isWardenActive: isWardenActive,
    createWardenState: createWardenState,
    evaluateKeepLegality: evaluateKeepLegality,
    calcReleaseReward: calcReleaseReward,
    shouldTriggerWardenRaid: shouldTriggerWardenRaid,
    applyFatigue: applyFatigue,
    hasBacklash: hasBacklash,
    getPressurePenalty: getPressurePenalty,
    recordZoneCast: recordZoneCast,
    getNextDriftZone: getNextDriftZone,
    getDriftCastBonus: getDriftCastBonus,
    advanceBoatDriftZone: advanceBoatDriftZone,
    getPredatorId: getPredatorId,
    renderDifficultySetupHtml: renderDifficultySetupHtml,
    renderDaypartSetupHtml: renderDaypartSetupHtml,
    renderRiverStanceGroupHtml: renderRiverStanceGroupHtml,
    renderNightAndWardenBarsHtml: renderNightAndWardenBarsHtml,
    renderWardenChoiceHtml: renderWardenChoiceHtml
  };
})();
