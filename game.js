(function () {
  'use strict';

  var MAX_HOURS = 8;
  var MAX_TENSION = 10;
  var MAX_DISTANCE = 6;
  var CAMPAIGN_DAYS = 4;
  var MAX_BOAT_REPAIRS = 3;
  var INSURANCE_MAX_PAYOUT = 12;
  var BASE_DIST_X = [125, 245, 365, 505, 655, 785, 895];
  var ZONE_X = { reeds: 365, drop: 505, deep: 655 };
  var BOAT_IDS = ['gear_boat', 'boat_wood', 'boat_alu'];
  var STORAGE_KEY = 'tension_fishing_best';
  var CAMPAIGN_SAVE_KEY = 'tension_campaign_save_v1';
  var UI_PREFS_KEY = 'tension_ui_collapse_v1';
  var SIDE_PANEL_KEYS = ['keepnet', 'stats', 'log'];
  var SHOP_GROUP_KEYS = ['rods', 'reels', 'lines', 'boats', 'protect', 'misc'];

  var Data = window.TensionData;
  var AudioFX = window.TensionAudio;
  var I18n = window.TensionI18n;
  var Waters = window.TensionWaters;
  var Stats = window.TensionStats;
  var Challenges = window.TensionChallenges;
  var APP_VERSION = Challenges ? Challenges.APP_VERSION : 'v1.5';
  var deferredInstallPrompt = null;

  function getMaxHours() {
    return state && state.mode === 'short' ? 2 : MAX_HOURS;
  }

  function getDaypartObj() {
    if (!state || !Challenges) return null;
    if (state.phase === 'SETUP') {
      if (state.setupMode !== 'short' && state.setupDifficulty !== 'extreme') return null;
      var dpKey = state.setupDifficulty === 'extreme' ? 'night' : (state.setupDaypart || 'evening');
      return Challenges.DAYPARTS[dpKey] || null;
    }
    if (state.mode !== 'short' || !state.daypart) return null;
    return Challenges.DAYPARTS[state.daypart] || null;
  }

  function getZone(id, waterId) {
    return Waters.getZone(waterId || 'lake', id);
  }

  function getFishBySum(rawSum, waterId) {
    var br = Waters.findBracket(waterId || 'lake', rawSum);
    return Waters.getFishById(br.pair[0]);
  }

  function getFishNameById(id, fallback) {
    var f = I18n.d().fish && I18n.d().fish[id];
    return f ? f.name : (fallback || id);
  }

  function rollDie() { return Math.floor(Math.random() * 6) + 1; }

  function hasDuplicateFaces(dice) {
    var seen = {};
    for (var i = 0; i < dice.length; i++) {
      if (seen[dice[i].face]) return true;
      seen[dice[i].face] = true;
    }
    return false;
  }

  function evaluateWaterDice(faces, zoneId, extraSnag112) {
    var sum = 0, allOnes = true, hasOne = false;
    for (var i = 0; i < faces.length; i++) {
      sum += faces[i];
      if (faces[i] === 1) hasOne = true;
      else allOnes = false;
    }
    if (allOnes) return { status: (zoneId === 'deep' && faces.length >= 3) ? 'snag' : 'quiet', sum: sum };
    if (extraSnag112 && zoneId === 'deep' && faces.length >= 3) {
      var s = faces.slice().sort(function (a, b) { return a - b; });
      if (s[0] === 1 && s[1] === 1 && s[2] === 2) return { status: 'snag', sum: sum };
    }
    return { status: hasOne ? 'nibble' : 'hooked', sum: sum };
  }

  function getMaxTension(player) {
    var lim = MAX_TENSION;
    if (player && player.equipped) {
      if (player.equipped.line === 'line_braid') lim += 2;
      if (player.equipped.line === 'line_shock') lim += 1;
      if (player.equipped.rod === 'rod_ultralight') lim -= 2;
      if (player.equipped.rod === 'rod_surf') lim += 1;
    }
    var curW = state && state.phase === 'SETUP' ? state.setupWaterId : (state && state.waterId);
    if (curW === 'ice' && !(player && player.equipped && player.equipped.rod === 'rod_ice')) lim -= 1;
    if (player && player.lineWear) lim -= player.lineWear;
    return Math.max(5, lim);
  }

  function isBoatEffective(player, waterId) {
    return !!(player && player.onBoat && (waterId || (state && state.waterId)) !== 'ice');
  }

  function isHighTide() {
    return (state.hour % 2) === 1;
  }

  function getStartDistance(zone, weather, onBoat, player) {
    var d = zone.startDistance;
    if (onBoat && !(player && player.boatGrounded) && state && state.waterId !== 'ice' && (zone.id === 'drop' || zone.id === 'deep')) d -= 1;
    if (!onBoat && state && state.waterId !== 'ice' && hasPassive(player, 'gear_waders') && (zone.id === 'reeds' || zone.id === 'drop')) d -= 1;
    if (player && player.equipped && player.equipped.rod === 'rod_surf' && state && state.waterId === 'sea' && (zone.id === 'drop' || zone.id === 'deep')) d -= 1;
    if (weather && weather.id === 'fog' && zone.id !== 'reeds') d -= 1;
    return Math.max(1, d);
  }

  function clampSvgX(x) {
    return Math.max(92, Math.min(935, Math.round(x)));
  }

  function getScaleLayout(waterId, player, zone, fight, weather, onBoatNow) {
    if (!onBoatNow || waterId === 'ice') {
      return {
        tickXs: BASE_DIST_X.slice(),
        boatDx: 0,
        boatTilt: (player && player.boatDamage > 0) ? -4 : 0,
        scaleShifted: false,
        driftShift: 0
      };
    }
    if (player && player.boatGrounded) {
      return {
        tickXs: BASE_DIST_X.slice(),
        boatDx: 65,
        boatTilt: (player && player.boatDamage > 0) ? -6 : -3,
        scaleShifted: false,
        driftShift: 0
      };
    }
    var refZone = zone || getZone('drop', waterId);
    var refDist = (fight && fight.initialDistance) ? fight.initialDistance : getStartDistance(refZone, weather, true, player);
    var targetX = ZONE_X[refZone.id] || 505;
    var baseX = BASE_DIST_X[Math.min(6, Math.max(0, refDist))] || 505;
    var alignPx = targetX - baseX;
    var driftSteps = player ? (player.boatDriftSteps || 0) : 0;
    var driftPx = driftSteps * (waterId === 'sea' ? 75 : 55);
    if (player && player.driftDir === 'reeds') driftPx -= 35;
    var totalShift = alignPx + driftPx;
    return {
      tickXs: BASE_DIST_X.map(function (bx) { return clampSvgX(bx + totalShift); }),
      boatDx: Math.max(-30, Math.min(265, Math.round(totalShift * 0.85))),
      boatTilt: (player && player.boatDamage > 0) ? -4 : 0,
      scaleShifted: driftSteps > 0,
      driftShift: driftSteps
    };
  }

  function getStrikeTarget(player, weather, zone) {
    var t = 4;
    if (weather && (weather.id === 'calm' || weather.id === 'fog') && zone && zone.id !== 'reeds') t += 1;
    var dp = getDaypartObj();
    var nightMods = Challenges ? Challenges.getNightModifiers(state, player, zone) : { active: false, strikeAdd: 0 };
    if (dp && dp.strikeAdd && !(dp.id === 'night' && nightMods.active)) t += dp.strikeAdd;
    if (nightMods.active && nightMods.strikeAdd) t += nightMods.strikeAdd;
    if (Challenges && Challenges.isExtremeMode(state) && state.lastExtremeHazard) {
      if (state.lastExtremeHazard.glareStrikeAdd) t += state.lastExtremeHazard.glareStrikeAdd;
      if (state.lastExtremeHazard.shoreStrikeAdd) t += state.lastExtremeHazard.shoreStrikeAdd;
    }
    var mosqWindow = nightMods.active || (dp && (dp.id === 'dawn' || dp.id === 'evening')) || (state && state.hour >= 5);
    if (zone && zone.id === 'reeds' && state && (state.waterId === 'lake' || state.waterId === 'river') && mosqWindow && hasPassive(player, 'gear_mosqnet')) t -= 1;
    if (state && state.turnBaitType === 'ice' && state.waterId === 'ice') t -= 1;
    if (player && player.equipped && player.equipped.line === 'line_fluoro') t -= 1;
    return Math.max(2, Math.min(6, t));
  }

  function getSwallowTarget(weather, player, zone) {
    var t = weather && weather.id === 'rain' ? 2 : 3;
    var driftEnabled = Challenges ? Challenges.isBoatDriftEnabled(state) : false;
    if (driftEnabled && state && (state.waterId === 'river' || state.waterId === 'sea') && player && player.onBoat && !player.boatAnchored && !player.boatGrounded && zone && zone.current) {
      t -= 1;
    }
    if (state && state.waterId === 'ice' && hasPassive(player, 'gear_icescoop')) t -= 1;
    if (Challenges && Challenges.isExtremeMode(state) && state.lastExtremeHazard && state.lastExtremeHazard.glareStrikeAdd) {
      t += state.lastExtremeHazard.glareStrikeAdd;
    }
    return Math.max(2, Math.min(6, t));
  }

  function hasPassive(player, id) {
    return !!(player && player.ownedGear && player.ownedGear.indexOf(id) !== -1);
  }

  function hasAnyOwnedBoat(player) {
    return !!(player && player.ownedGear && BOAT_IDS.some(function (id) { return player.ownedGear.indexOf(id) !== -1; }));
  }

  function getActiveBoatId(player) {
    if (!player) return 'gear_boat';
    if (state && (state.mode === 'quick' || state.mode === 'short')) return player.boatType || state.setupBoatType || 'gear_boat';
    if (player.boatType && hasPassive(player, player.boatType)) return player.boatType;
    for (var i = BOAT_IDS.length - 1; i >= 0; i--) {
      if (hasPassive(player, BOAT_IDS[i])) return BOAT_IDS[i];
    }
    if (player.boatRentedToday) return 'rent_boat';
    return 'gear_boat';
  }

  function getActiveBoatSpec(player) {
    return (Data && Data.getBoatSpec) ? Data.getBoatSpec(getActiveBoatId(player)) : { id: 'gear_boat', maxDamage: 1, maxRepairs: 3, windStable: false, toughHull: false, hullFill: '#5b6e58', rimFill: '#738c6e' };
  }

  function hasBoatAccess(player) {
    if (!player || (state && state.waterId === 'ice')) return false;
    if (state && (state.mode === 'quick' || state.mode === 'short')) return !!player.onBoat;
    return hasAnyOwnedBoat(player) || !!player.boatRentedToday;
  }

  function getRoundMods(player, weather, fight, zone, fish, identified, forPreview) {
    var eq = (player && player.equipped) || {};
    var curStr = fight ? fight.currentStrength : 2;
    var activeTrait = (!forPreview || identified) && fish ? fish.trait : 'none';
    var boatNow = isBoatEffective(player);
    var boatGroundedNow = !!(boatNow && player && player.boatGrounded);
    var driftEnabled = Challenges ? Challenges.isBoatDriftEnabled(state) : false;
    var extremeActive = Challenges ? Challenges.isExtremeMode(state) : false;
    var riverDriftActive = (extremeActive && fight && fight.extremeHazard)
      ? !!(boatNow && !boatGroundedNow && !fight.boatAnchoredInFight && fight.extremeHazard.fightDrift)
      : !!(driftEnabled && boatNow && !boatGroundedNow && state && (state.waterId === 'river' || state.waterId === 'sea') && zone && zone.current && !(fight && fight.boatAnchoredInFight));
    var hasGlareFish = !!(fight && fight.fishDice && fight.fishDice.some(function (fd) { return !!fd.glareHidden; }));
    var nightMods = Challenges ? Challenges.getNightModifiers(state, player, zone) : { lampSpookClose: false };
    var freezePen = (fight && fight.extremeHazard && fight.extremeHazard.freezeDragPen) ? fight.extremeHazard.freezeDragPen : 0;
    var hasGloves = hasPassive(player, 'gear_gloves');
    return {
      maxTension: getMaxTension(player),
      hasLongNet: hasPassive(player, 'gear_net'),
      hasWaders: hasPassive(player, 'gear_waders'),
      catchDistance: ((hasPassive(player, 'gear_net') && curStr === 1) || (hasPassive(player, 'gear_gaff') && state && (state.waterId === 'ice' || state.waterId === 'sea') && curStr <= 2)) ? 1 : 0,
      dragRelief: Math.max(1, (eq.reel === 'reel_baitrunner' ? 3 : 2) - freezePen),
      powerReel: eq.reel === 'reel_power',
      smoothHighReel: eq.reel === 'reel_power' || eq.reel === 'reel_multi',
      speedReel: eq.reel === 'reel_speed',
      noSmoothOnOne: (weather && weather.id === 'wind') || (eq.line === 'line_braid' && !hasGloves),
      slushReelPen: !!(fight && fight.extremeHazard && fight.extremeHazard.slushReelPen),
      feederAvailable: eq.rod === 'rod_feeder' && !(fight && fight.feederUsed),
      riverCurrent: !!(zone && zone.current) && !riverDriftActive && eq.reel !== 'reel_multi',
      unanchoredRiverBoat: riverDriftActive,
      onBoat: boatNow,
      boatGrounded: boatGroundedNow,
      anchorAvailable: !!(boatNow && !boatGroundedNow && !(fight && fight.anchorUsed)),
      pikeHiddenCandle: !!(fight && fight.hasPikeDoubles && (!forPreview || (identified && !hasGlareFish))),
      lampSpookClose: nightMods.lampSpookClose,
      iceEdgeRisk: !!(state && state.waterId === 'ice' && eq.rod !== 'rod_ice' && eq.line !== 'line_shock'),
      sharpReef: !!(zone && zone.sharpReef && !(eq.line === 'line_fluoro' || eq.line === 'line_titanium' || eq.line === 'line_shock')),
      fishTrait: activeTrait,
      barbelCurrentHold: activeTrait === 'barbel_current' && fight && fight.distance >= 3
    };
  }

  function calculateRoundOutcome(fightState, anglerDice, mods) {
    var m = mods || {};
    var maxT = m.maxTension || MAX_TENSION;
    var dragRelief = m.dragRelief || 2;
    var deltaTension = 0, deltaDistance = 0, exactMatches = 0, feederUsedNow = false, reelCount = 0;
    var bottomHeavyTriggered = false, blindReelFailed = false, anchorTriggered = false, pikeCandleTriggered = false;
    var carpLocomotiveTriggered = false, boatDriftTriggered = false, uncoveredSix = false, lampSpookTriggered = false;
    var iceEdgeTriggered = false, iceCircleTriggered = false, reefAbrasionTriggered = false, blindAnchorFailed = false;
    var oarsFreedTriggered = false, oarsFailedTriggered = false, groundedPullTriggered = false;
    var rodByFishId = {}, dragByFishId = {};

    for (var i = 0; i < anglerDice.length; i++) {
      var ad = anglerDice[i];
      if (!ad.assignment) continue;
      var asg = ad.assignment;
      if (asg.type === 'rod' && asg.fishDieId != null) {
        rodByFishId[asg.fishDieId] = ad;
      } else if (asg.type === 'drag') {
        if (m.pikeHiddenCandle) {
          pikeCandleTriggered = true;
        } else {
          if (asg.fishDieId != null) dragByFishId[asg.fishDieId] = true;
          deltaDistance += 1;
          deltaTension -= dragRelief;
        }
      } else if (asg.type === 'reel') {
        reelCount += 1;
        var minReq = (m.fishTrait === 'bottom_heavy' && !m.powerReel) ? 4 : 3;
        if (ad.face < minReq) {
          if (ad.face === 3 && m.fishTrait === 'bottom_heavy' && !m.powerReel) bottomHeavyTriggered = true;
          else blindReelFailed = true;
          deltaTension += 1;
        } else {
          deltaDistance -= (m.speedReel && ad.face === 6) ? 2 : 1;
          if (m.slushReelPen) deltaTension += 1;
          if (m.speedReel && ad.face === 6) deltaTension += 1;
          else if ((m.smoothHighReel || m.powerReel) ? ad.face < 5 : ad.face < 6) deltaTension += 1;
        }
      } else if (asg.type === 'anchor') {
        if (ad.face >= 5) {
          deltaDistance -= 2;
          anchorTriggered = true;
        } else {
          blindAnchorFailed = true;
        }
      } else if (asg.type === 'oars') {
        var minOars = m.hasWaders ? 3 : 4;
        if (ad.face >= minOars) {
          deltaTension -= 1;
          oarsFreedTriggered = true;
        } else {
          oarsFailedTriggered = true;
        }
      } else if (asg.type === 'smooth') {
        if (!(m.noSmoothOnOne && ad.face === 1)) deltaTension -= 1;
      }
    }

    var fishHasSix = false, fishHasUncovered = false, tenchTriggered = false, taimenTriggered = false, underBoatTriggered = false;
    for (var j = 0; j < fightState.fishDice.length; j++) {
      var fd = fightState.fishDice[j];
      if (fd.face === 6) fishHasSix = true;
      if (dragByFishId[fd.id]) continue;
      var effPower = (m.fishTrait === 'carp_locomotive' && fd.face === 6) ? 7 : fd.face;
      if (m.fishTrait === 'carp_locomotive' && fd.face === 6) carpLocomotiveTriggered = true;
      var blocker = rodByFishId[fd.id];
      if (blocker) {
        if (blocker.face === effPower) exactMatches += 1;
        else if (m.feederAvailable && !feederUsedNow && blocker.face === effPower + 1) {
          exactMatches += 1;
          feederUsedNow = true;
        } else if (blocker.face < effPower) {
          deltaTension += effPower - blocker.face;
        }
      } else {
        fishHasUncovered = true;
        if (fd.face === 6) uncoveredSix = true;
        deltaTension += effPower;
        if (m.onBoat && fightState.distance === 1 && fightState.currentStrength >= 2 && fd.face === 6 && !underBoatTriggered) {
          deltaTension += 1;
          underBoatTriggered = true;
        }
        if (m.iceEdgeRisk && fightState.distance === 1 && fightState.currentStrength >= 2 && effPower >= 5 && !iceEdgeTriggered) {
          deltaTension += 1;
          iceEdgeTriggered = true;
        }
        if (m.fishTrait === 'tench_mud' && effPower >= 5) {
          deltaTension += 1;
          tenchTriggered = true;
        }
        if (m.fishTrait === 'taimen_run' && effPower === 6) {
          deltaDistance += 1;
          taimenTriggered = true;
        }
      }
    }
    if (m.sharpReef && uncoveredSix) {
      reefAbrasionTriggered = true;
    }
    if (m.lampSpookClose && fightState.distance === 1 && fishHasUncovered) {
      deltaTension += 1;
      lampSpookTriggered = true;
    }
    if (m.boatGrounded && !oarsFreedTriggered && fishHasUncovered) {
      deltaTension += 1;
      groundedPullTriggered = true;
    }

    var weedTriggered = false;
    if (m.fishTrait === 'weed_pull' && fishHasSix && reelCount > 0) {
      deltaTension += reelCount;
      weedTriggered = true;
    }
    var aspTriggered = false;
    if (m.fishTrait === 'asp_tail' && hasDuplicateFaces(fightState.fishDice)) {
      deltaDistance += 1;
      aspTriggered = true;
    }
    if (m.fishTrait === 'ice_circle' && fightState.distance === 1 && hasDuplicateFaces(fightState.fishDice)) {
      deltaDistance += 1;
      iceCircleTriggered = true;
    }
    var riverCurrentTriggered = false;
    if (m.riverCurrent && fightState.distance >= 3 && reelCount === 0) {
      deltaTension += 1;
      riverCurrentTriggered = true;
    }
    if (m.unanchoredRiverBoat && !anchorTriggered) {
      deltaDistance += 1;
      boatDriftTriggered = true;
    }

    var nextStrength = fightState.currentStrength;
    var barbelTriggered = false;
    var minStr = m.barbelCurrentHold ? 2 : 1;
    for (var k = 0; k < exactMatches; k++) {
      if (nextStrength > minStr) {
        nextStrength -= 1;
      } else {
        if (m.barbelCurrentHold && nextStrength === 2) barbelTriggered = true;
        deltaTension -= 1;
      }
    }

    var newTension = Math.max(0, fightState.tension + deltaTension);
    var newDistance = Math.max(0, fightState.distance + deltaDistance);
    var catchLimit = ((m.hasLongNet && nextStrength === 1) || m.catchDistance === 1) ? 1 : 0;

    var outcome = 'CONTINUE', softLipTriggered = false;
    if (newTension >= maxT) outcome = 'SNAP';
    else if (m.fishTrait === 'soft_lip' && newTension >= 8) { outcome = 'ESCAPED'; softLipTriggered = true; }
    else if (newDistance >= MAX_DISTANCE) outcome = 'ESCAPED';
    else if (newDistance <= catchLimit) outcome = 'CAUGHT';

    return {
      outcome: outcome, newTension: newTension, newDistance: newDistance,
      nextStrength: nextStrength, exactMatches: exactMatches, feederUsedNow: feederUsedNow,
      deltaTension: deltaTension, deltaDistance: deltaDistance,
      triggers: {
        weed: weedTriggered, tench: tenchTriggered, asp: aspTriggered,
        taimen: taimenTriggered, barbel: barbelTriggered,
        riverCurrent: riverCurrentTriggered, softLip: softLipTriggered,
        bottomHeavy: bottomHeavyTriggered, blindReelFail: blindReelFailed,
        underBoat: underBoatTriggered,
        anchor: anchorTriggered, blindAnchorFail: blindAnchorFailed, pikeCandle: pikeCandleTriggered,
        oarsFreed: oarsFreedTriggered, oarsFail: oarsFailedTriggered, groundedPull: groundedPullTriggered,
        carpLocomotive: carpLocomotiveTriggered, boatDrift: boatDriftTriggered,
        uncoveredSix: uncoveredSix, lampSpook: lampSpookTriggered,
        iceEdge: iceEdgeTriggered, iceCircle: iceCircleTriggered, reefAbrasion: reefAbrasionTriggered
      }
    };
  }

  function makeDefaultNames() {
    var base = I18n.t('ui.defaultAngler');
    return [base + ' 1', base + ' 2', base + ' 3', base + ' 4'];
  }

  var state = {
    phase: 'SETUP',
    setupMode: 'campaign',
    setupWaterId: 'lake',
    setupBoat: false,
    setupBoatType: 'gear_boat',
    setupDifficulty: 'medium',
    setupHardMods: { fatigue: true, backlash: true, pressure: true, predator: true, boatDrift: true, warden: false },
    setupDaypart: 'evening',
    setupMoonMode: 'auto',
    setupCount: 1,
    setupNames: makeDefaultNames(),
    keepnetView: 'each',
    panelsCollapsed: { keepnet: false, stats: false, log: false },
    shopGroupsCollapsed: { rods: false, reels: false, lines: false, boats: false, protect: false, misc: false },
    mode: 'campaign',
    difficulty: 'medium',
    hardMods: { fatigue: true, backlash: true, pressure: true, predator: true, boatDrift: true, warden: false },
    daypart: null,
    moonMode: 'auto',
    nightMoonPhase: 'moonlit',
    warden: null,
    lastExtremeHazard: null,
    pendingCatch: null,
    turnLampActive: false,
    waterId: 'lake',
    day: 1,
    hour: 1,
    activePlayerIdx: 0,
    players: [],
    morningWeatherId: 'breeze',
    eveningWeatherId: 'breeze',
    currentWeatherId: 'breeze',
    quests: [],
    dayStats: { catches: [], points: 0, snaps: 0, exactMatches: 0, earnedCoins: 0, questRewards: [] },
    useBait: false,
    selectedBaitType: 'standard',
    turnBaitType: null,
    activeLure: 'none',
    nextCastBonus: { zoneId: null, bonus: 0 },
    currentZoneId: null,
    waterDice: [],
    biteSubphase: null,
    mystery: null,
    fight: null,
    selectedAnglerDieId: 0,
    turnSummary: null,
    logs: [],
    animateRoll: false
  };

  function getActiveWaterId() {
    return state.phase === 'SETUP' ? (state.setupWaterId || 'lake') : (state.waterId || 'lake');
  }
  function getMorningWeather() { return Data.getWeatherById(state.morningWeatherId, getActiveWaterId()); }
  function getEveningWeather() { return Data.getWeatherById(state.eveningWeatherId, getActiveWaterId()); }
  function getCurrentWeather() { return Data.getWeatherById(state.currentWeatherId, getActiveWaterId()); }
  function getCurrentZone() { return state.currentZoneId ? getZone(state.currentZoneId, state.waterId) : null; }
  function getHookedFish() { return state.mystery ? Waters.getFishById(state.mystery.actualId) : null; }

  function addLog(key, vars, kind) {
    state.logs.unshift({ key: key, vars: vars || {}, kind: kind || 'info' });
    if (state.logs.length > 36) state.logs.length = 36;
  }

  function formatLogVars(vars) {
    var out = {};
    for (var k in vars) {
      if (!Object.prototype.hasOwnProperty.call(vars, k)) continue;
      if (k === 'zoneId') out.zone = getZone(vars[k], state.waterId).name;
      else if (k === 'fishId') out.fish = getFishNameById(vars[k], vars.fish);
      else if (k === 'weatherId') {
        var w = Data.getWeatherById(vars[k], getActiveWaterId());
        out.weather = w.icon + ' ' + w.name;
      } else if (k === 'itemId') {
        var it = Data.getShopItem(vars[k]);
        out.item = it ? it.name : vars[k];
      } else out[k] = vars[k];
    }
    return out;
  }

  function loadSoloBest() {
    try { return Math.max(0, parseInt(window.localStorage.getItem(STORAGE_KEY) || '0', 10) || 0); } catch (e) { return 0; }
  }

  function saveSoloBest(score) {
    try { if (score > loadSoloBest()) window.localStorage.setItem(STORAGE_KEY, String(score)); } catch (e) {}
  }

  function loadCampaignSave() {
    try {
      var raw = window.localStorage.getItem(CAMPAIGN_SAVE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function saveCampaignState() {
    if (state.mode !== 'campaign' || !state.players.length) return;
    try {
      var isDayDone = state.phase === 'GAME_OVER' || state.phase === 'DAY_END';
      var payload = {
        day: isDayDone ? state.day + 1 : state.day,
        waterId: state.waterId,
        difficulty: state.difficulty,
        hardMods: state.hardMods,
        moonMode: state.moonMode,
        nightMoonPhase: state.nightMoonPhase,
        player: state.players[0],
        morningWeatherId: state.morningWeatherId,
        eveningWeatherId: state.eveningWeatherId,
        quests: state.quests,
        phase: 'SHOP'
      };
      window.localStorage.setItem(CAMPAIGN_SAVE_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  function clearCampaignSave() {
    try { window.localStorage.removeItem(CAMPAIGN_SAVE_KEY); } catch (e) {}
  }

  function loadUiPrefs() {
    try {
      var raw = window.localStorage.getItem(UI_PREFS_KEY);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && parsed.panelsCollapsed) {
        SIDE_PANEL_KEYS.forEach(function (k) {
          if (typeof parsed.panelsCollapsed[k] === 'boolean') state.panelsCollapsed[k] = parsed.panelsCollapsed[k];
        });
      }
      if (parsed && parsed.shopGroupsCollapsed) {
        SHOP_GROUP_KEYS.forEach(function (k) {
          if (typeof parsed.shopGroupsCollapsed[k] === 'boolean') state.shopGroupsCollapsed[k] = parsed.shopGroupsCollapsed[k];
        });
      }
    } catch (e) {}
  }

  function saveUiPrefs() {
    try {
      window.localStorage.setItem(UI_PREFS_KEY, JSON.stringify({
        panelsCollapsed: state.panelsCollapsed,
        shopGroupsCollapsed: state.shopGroupsCollapsed
      }));
    } catch (e) {}
  }

  function syncCollapsiblePanelsDom() {
    var tip = I18n.t('ui.collapseToggleTip');
    var map = [
      { key: 'keepnet', panelId: 'keepnet-panel', btnId: 'btn-toggle-keepnet' },
      { key: 'stats', panelId: 'zone-stats-panel', btnId: 'btn-toggle-stats' },
      { key: 'log', panelId: 'log-panel', btnId: 'btn-toggle-log' }
    ];
    map.forEach(function (entry) {
      var collapsed = !!(state.panelsCollapsed && state.panelsCollapsed[entry.key]);
      var panelEl = document.getElementById(entry.panelId);
      var btnEl = document.getElementById(entry.btnId);
      if (panelEl) panelEl.classList.toggle('is-collapsed', collapsed);
      if (btnEl) {
        btnEl.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btnEl.setAttribute('title', tip);
        btnEl.setAttribute('aria-label', tip);
      }
    });
    var logBadge = document.getElementById('log-count-badge');
    if (logBadge) logBadge.textContent = String(state.logs.length);
  }

  function toggleSidePanel(panelId) {
    if (SIDE_PANEL_KEYS.indexOf(panelId) === -1) return;
    if (!state.panelsCollapsed) state.panelsCollapsed = { keepnet: false, stats: false, log: false };
    state.panelsCollapsed[panelId] = !state.panelsCollapsed[panelId];
    saveUiPrefs();
    AudioFX.click();
    syncCollapsiblePanelsDom();
  }

  function areAllShopGroupsCollapsed() {
    return SHOP_GROUP_KEYS.every(function (k) { return !!(state.shopGroupsCollapsed && state.shopGroupsCollapsed[k]); });
  }

  function toggleShopGroup(groupKey) {
    if (SHOP_GROUP_KEYS.indexOf(groupKey) === -1) return;
    if (!state.shopGroupsCollapsed) state.shopGroupsCollapsed = { rods: false, reels: false, lines: false, boats: false, protect: false, misc: false };
    state.shopGroupsCollapsed[groupKey] = !state.shopGroupsCollapsed[groupKey];
    saveUiPrefs();
    AudioFX.click();
    renderApp();
  }

  function toggleAllShopGroups() {
    var next = !areAllShopGroupsCollapsed();
    if (!state.shopGroupsCollapsed) state.shopGroupsCollapsed = {};
    SHOP_GROUP_KEYS.forEach(function (k) { state.shopGroupsCollapsed[k] = next; });
    saveUiPrefs();
    AudioFX.click();
    renderApp();
  }

  function getSoloRank(score) {
    if (score >= 45) return I18n.t('ranks.r45');
    if (score >= 30) return I18n.t('ranks.r30');
    if (score >= 15) return I18n.t('ranks.r15');
    return I18n.t('ranks.r0');
  }

  function getActivePlayer() { return state.players[state.activePlayerIdx] || null; }

  function createPlayer(name, isCampaign) {
    return {
      name: (name || '').trim() || I18n.t('ui.defaultAngler'),
      tackles: 3, bait: 3, baitIce: 0, baitSea: 0, coins: isCampaign ? 4 : 0, savers: 0,
      batteries: 0, cameraCharge: 0, cameraOn: false,
      headlampCharge: 3, headlampOn: false,
      lineWear: 0, lineStress: 0, onBoat: false, boatRentedToday: false,
      boatType: null, boatsState: {},
      boatDamage: 0, boatRepairsUsed: 0, boatPatches: 0, insuranceDaysLeft: 0,
      boatAnchored: false, boatDriftSteps: 0, boatGrounded: false, rowPenaltyNextCast: false,
      driftDir: null, driftTargetZone: null, lastCastZone: null, sameZoneStreak: 0,
      ownedGear: [], equipped: { rod: null, reel: null, line: null },
      lures: { lure_maggot: 0, lure_boilie: 0, lure_wobbler: 0, lure_clonk: 0, lure_balancer: 0, lure_pilker: 0 },
      catchList: [], zoneStats: {}, totalPoints: 0, bestFish: null
    };
  }

  function ensurePlayerFields(p) {
    if (!p) return;
    if (p.baitIce === undefined) p.baitIce = 0;
    if (p.baitSea === undefined) p.baitSea = 0;
    if (p.batteries === undefined) p.batteries = 0;
    if (p.cameraCharge === undefined) p.cameraCharge = 0;
    if (p.cameraOn === undefined) p.cameraOn = false;
    if (p.headlampCharge === undefined) p.headlampCharge = 3;
    if (p.headlampOn === undefined) p.headlampOn = false;
    if (p.lineWear === undefined) p.lineWear = 0;
    if (p.lineStress === undefined) p.lineStress = 0;
    if (p.onBoat === undefined) p.onBoat = false;
    if (p.boatRentedToday === undefined) p.boatRentedToday = false;
    if (p.boatType === undefined) p.boatType = null;
    if (!p.boatsState) p.boatsState = {};
    if (p.boatDamage === undefined) p.boatDamage = 0;
    if (p.boatRepairsUsed === undefined) p.boatRepairsUsed = 0;
    if (p.boatPatches === undefined) p.boatPatches = 0;
    if (p.insuranceDaysLeft === undefined) p.insuranceDaysLeft = 0;
    if (p.boatAnchored === undefined) p.boatAnchored = false;
    if (p.boatDriftSteps === undefined) p.boatDriftSteps = 0;
    if (p.boatGrounded === undefined) p.boatGrounded = false;
    if (p.rowPenaltyNextCast === undefined) p.rowPenaltyNextCast = false;
    if (p.driftDir === undefined) p.driftDir = null;
    if (p.driftTargetZone === undefined) p.driftTargetZone = null;
    if (p.lastCastZone === undefined) p.lastCastZone = null;
    if (p.sameZoneStreak === undefined) p.sameZoneStreak = 0;
    if (!p.lures) p.lures = {};
    if (p.lures.lure_balancer === undefined) p.lures.lure_balancer = 0;
    if (p.lures.lure_pilker === undefined) p.lures.lure_pilker = 0;
    if (!p.zoneStats) p.zoneStats = {};
  }

  function syncAmbientScene(unlockNow) {
    if (unlockNow) AudioFX.unlock();
    var wid = getActiveWaterId();
    var dp = getDaypartObj();
    var moon = Challenges ? Challenges.getCurrentMoonPhase(state) : null;
    var isEv = moon ? true : (dp ? dp.eveningAudio : (state.phase !== 'SETUP' && state.hour >= 5));
    var dpId = moon ? 'night' : (dp ? dp.id : (isEv ? 'evening' : 'morning'));
    var weather = getCurrentWeather();
    AudioFX.setScene(weather.ambient, isEv, wid === 'river', dpId, wid);
  }

  function rollDayWeather() {
    var m = Data.rollWeather(null, state.waterId);
    var e = Data.rollWeather(m.id, state.waterId);
    state.morningWeatherId = m.id;
    state.eveningWeatherId = e.id;
    state.currentWeatherId = m.id;
    syncAmbientScene(false);
  }

  function startNewGame(names, waterId, onBoat) {
    state.mode = 'quick';
    state.daypart = null;
    state.difficulty = state.setupDifficulty || 'medium';
    state.hardMods = Object.assign({}, state.setupHardMods);
    state.moonMode = state.setupMoonMode || 'auto';
    state.nightMoonPhase = Math.random() < 0.5 ? 'moonlit' : 'moonless';
    state.waterId = waterId || state.setupWaterId || 'lake';
    state.warden = (Challenges && Challenges.isWardenActive(state)) ? Challenges.createWardenState(state.waterId, false) : null;
    state.lastExtremeHazard = null;
    state.pendingCatch = null;
    state.day = 1;
    var useBoat = onBoat !== undefined ? !!onBoat : !!state.setupBoat;
    state.players = names.map(function (n, i) {
      var pl = createPlayer(n || (I18n.t('ui.defaultAngler') + ' ' + (i + 1)), false);
      pl.onBoat = state.waterId === 'ice' ? false : useBoat;
      pl.boatType = pl.onBoat ? (state.setupBoatType || 'gear_boat') : null;
      if (state.waterId === 'ice') pl.baitIce = 1;
      if (state.waterId === 'sea') pl.baitSea = 1;
      return pl;
    });
    state.hour = 1;
    state.activePlayerIdx = 0;
    state.useBait = false;
    state.selectedBaitType = 'standard';
    state.nextCastBonus = { zoneId: null, bonus: 0 };
    state.quests = [];
    state.logs = [];
    rollDayWeather();
    state.phase = 'CAST';
    addLog('quickStart', { weatherId: state.currentWeatherId }, 'good');
    renderApp();
  }

  function startShortGame(names, waterId, onBoat, daypart) {
    state.mode = 'short';
    state.difficulty = state.setupDifficulty || 'medium';
    state.hardMods = Object.assign({}, state.setupHardMods);
    state.daypart = state.difficulty === 'extreme' ? 'night' : (daypart || state.setupDaypart || 'evening');
    state.moonMode = state.setupMoonMode || 'auto';
    state.nightMoonPhase = Math.random() < 0.5 ? 'moonlit' : 'moonless';
    state.waterId = waterId || state.setupWaterId || 'lake';
    state.warden = (Challenges && Challenges.isWardenActive(state)) ? Challenges.createWardenState(state.waterId, true) : null;
    state.lastExtremeHazard = null;
    state.pendingCatch = null;
    state.day = 1;
    var useBoat = onBoat !== undefined ? !!onBoat : !!state.setupBoat;
    state.players = names.map(function (n, i) {
      var pl = createPlayer(n || (I18n.t('ui.defaultAngler') + ' ' + (i + 1)), false);
      pl.tackles = 2;
      pl.bait = 1;
      if (state.waterId === 'ice') pl.baitIce = 1;
      if (state.waterId === 'sea') pl.baitSea = 1;
      pl.headlampCharge = 2;
      pl.onBoat = state.waterId === 'ice' ? false : useBoat;
      pl.boatType = pl.onBoat ? (state.setupBoatType || 'gear_boat') : null;
      return pl;
    });
    state.hour = 1;
    state.activePlayerIdx = 0;
    state.useBait = false;
    state.selectedBaitType = 'standard';
    state.nextCastBonus = { zoneId: null, bonus: 0 };
    state.quests = [];
    state.logs = [];
    rollDayWeather();
    state.phase = 'CAST';
    addLog('shortStart', { daypart: I18n.t('ui.dp_' + state.daypart), weatherId: state.currentWeatherId }, 'good');
    renderApp();
  }

  function startCampaign(name, waterId) {
    state.mode = 'campaign';
    state.daypart = null;
    state.difficulty = state.setupDifficulty || 'medium';
    state.hardMods = Object.assign({}, state.setupHardMods);
    state.moonMode = state.setupMoonMode || 'auto';
    state.waterId = waterId || state.setupWaterId || 'lake';
    state.day = 1;
    state.players = [createPlayer(name || I18n.t('ui.defaultAngler'), true)];
    state.nextCastBonus = { zoneId: null, bonus: 0 };
    state.logs = [];
    prepareCampaignDay(1);
    saveCampaignState();
    renderApp();
  }

  function continueSavedCampaign() {
    var saved = loadCampaignSave();
    if (!saved || !saved.player) return;
    var p = saved.player;
    ensurePlayerFields(p);
    state.mode = 'campaign';
    state.daypart = null;
    state.difficulty = saved.difficulty || 'medium';
    state.hardMods = saved.hardMods ? Object.assign({}, saved.hardMods) : { fatigue: true, backlash: true, pressure: true, predator: true, boatDrift: true, warden: false };
    if (state.hardMods.boatDrift === undefined) state.hardMods.boatDrift = true;
    state.moonMode = saved.moonMode || 'auto';
    state.nightMoonPhase = saved.nightMoonPhase || 'moonlit';
    state.waterId = saved.waterId || 'lake';
    state.day = saved.day || 1;
    state.players = [p];
    state.nextCastBonus = { zoneId: null, bonus: 0 };
    state.logs = [];
    if (saved.phase === 'GAME_OVER' || saved.phase === 'DAY_COMPLETE') state.day += 1;
    prepareCampaignDay(state.day);
    renderApp();
  }

  function prepareCampaignDay(day) {
    var p = getActivePlayer();
    ensurePlayerFields(p);
    state.day = day;
    state.hour = 1;
    state.activePlayerIdx = 0;
    p.tackles = Math.max(p.tackles, 2);
    p.bait = Math.max(p.bait, 2);
    p.headlampCharge = Math.max(p.headlampCharge || 0, 2);
    p.boatRentedToday = false;
    p.onBoat = state.waterId === 'ice' ? false : hasAnyOwnedBoat(p);
    p.boatAnchored = false;
    p.boatDriftSteps = 0;
    p.boatGrounded = false;
    p.rowPenaltyNextCast = false;
    p.driftDir = null;
    p.driftTargetZone = null;
    p.lastCastZone = null;
    p.sameZoneStreak = 0;
    state.nightMoonPhase = Math.random() < 0.5 ? 'moonlit' : 'moonless';
    state.warden = (Challenges && Challenges.isWardenActive(state)) ? Challenges.createWardenState(state.waterId, false) : null;
    state.lastExtremeHazard = null;
    state.pendingCatch = null;
    state.useBait = false;
    state.activeLure = 'none';
    state.nextCastBonus = { zoneId: null, bonus: 0 };
    state.dayStats = { catches: [], points: 0, snaps: 0, exactMatches: 0, earnedCoins: 0, questRewards: [] };
    rollDayWeather();
    state.quests = Data.pickQuestsForDay(day, state.waterId);
    state.phase = 'SHOP';
    addLog('shopOpen', { day: day, weatherId: state.currentWeatherId }, 'info');
  }

  function buyShopItem(itemId) {
    var p = getActivePlayer(), item = Data.getShopItem(itemId);
    if (!p || !item || p.coins < item.cost) return;
    if (item.type === 'gear' || item.type === 'passive') {
      var alreadyOwned = p.ownedGear.indexOf(item.id) !== -1;
      var isBoatItem = BOAT_IDS.indexOf(item.id) !== -1;
      var curBSt = (p.boatsState && p.boatsState[item.id]) || { damage: p.boatDamage || 0, repairsUsed: p.boatRepairsUsed || 0 };
      if (isBoatItem && alreadyOwned && (curBSt.damage > 0 || curBSt.repairsUsed > 0)) {
        p.coins -= item.cost;
        if (!p.boatsState) p.boatsState = {};
        p.boatsState[item.id] = { damage: 0, repairsUsed: 0 };
        p.boatType = item.id;
        p.boatDamage = 0;
        p.boatRepairsUsed = 0;
        p.onBoat = state.waterId !== 'ice';
        p.boatRentedToday = false;
        AudioFX.coin();
        addLog('boatNewBought', {}, 'good');
        saveCampaignState();
        renderApp();
        return;
      }
      if (alreadyOwned) return;
      p.coins -= item.cost;
      if (isBoatItem && hasAnyOwnedBoat(p)) {
        var prevBid = getActiveBoatId(p);
        if (!p.boatsState) p.boatsState = {};
        p.boatsState[prevBid] = { damage: p.boatDamage || 0, repairsUsed: p.boatRepairsUsed || 0 };
      }
      p.ownedGear.push(item.id);
      if (item.slot !== 'passive') p.equipped[item.slot] = item.id;
      if (item.id === 'gear_camera') { p.cameraCharge = 4; p.cameraOn = true; }
      if (isBoatItem) {
        if (!p.boatsState) p.boatsState = {};
        p.boatsState[item.id] = { damage: 0, repairsUsed: 0 };
        p.boatType = item.id;
        p.boatDamage = 0; p.boatRepairsUsed = 0;
        p.onBoat = state.waterId !== 'ice'; p.boatRentedToday = false;
      }
    } else if (item.type === 'boat_rent') {
      if (p.boatRentedToday || hasAnyOwnedBoat(p)) return;
      p.coins -= item.cost;
      p.boatRentedToday = true;
      p.boatType = 'rent_boat';
      p.boatDamage = 0;
      p.boatRepairsUsed = 0;
      p.onBoat = state.waterId !== 'ice';
      AudioFX.coin();
      addLog('boatRented', {}, 'good');
      saveCampaignState();
      renderApp();
      return;
    } else if (item.type === 'wobbler') {
      if (p.lures.lure_wobbler > 0) return;
      p.coins -= item.cost;
      p.lures.lure_wobbler = 1;
      state.activeLure = 'lure_wobbler';
    } else if (item.type === 'charge') {
      p.coins -= item.cost;
      p.lures[item.id] = (p.lures[item.id] || 0) + item.charges;
      state.activeLure = item.id;
    } else if (item.id === 'item_saver') {
      p.coins -= item.cost;
      p.savers += 1;
    } else if (item.id === 'item_battery') {
      p.coins -= item.cost;
      p.batteries += 1;
    } else if (item.id === 'item_patch') {
      p.coins -= item.cost;
      p.boatPatches = (p.boatPatches || 0) + 1;
    } else if (item.id === 'item_insurance') {
      if ((p.insuranceDaysLeft || 0) >= 2) return;
      p.coins -= item.cost;
      p.insuranceDaysLeft = 2;
      AudioFX.coin();
      addLog('insuranceBought', { days: 2 }, 'good');
      saveCampaignState();
      renderApp();
      return;
    } else if (item.id === 'tackle_pack') {
      if (p.tackles >= 5) return;
      p.coins -= item.cost;
      p.tackles = Math.min(5, p.tackles + 1);
    } else if (item.id === 'bait_pack') {
      if (p.bait >= 6) return;
      p.coins -= item.cost;
      p.bait = Math.min(6, p.bait + 2);
      state.selectedBaitType = 'standard';
    } else if (item.id === 'bait_ice_pack') {
      if ((p.baitIce || 0) >= 6) return;
      p.coins -= item.cost;
      p.baitIce = Math.min(6, (p.baitIce || 0) + 2);
      state.selectedBaitType = 'ice';
    } else if (item.id === 'bait_sea_pack') {
      if ((p.baitSea || 0) >= 6) return;
      p.coins -= item.cost;
      p.baitSea = Math.min(6, (p.baitSea || 0) + 2);
      state.selectedBaitType = 'sea';
    }
    AudioFX.coin();
    addLog('bought', { itemId: item.id, cost: item.cost }, 'good');
    saveCampaignState();
    renderApp();
  }

  function toggleEquipItem(itemId) {
    var p = getActivePlayer(), item = Data.getShopItem(itemId);
    if (!p || !item || item.slot === 'passive' || p.ownedGear.indexOf(itemId) === -1) return;
    AudioFX.click();
    p.equipped[item.slot] = (p.equipped[item.slot] === itemId) ? null : itemId;
    saveCampaignState();
    renderApp();
  }

  function useCameraBattery() {
    var p = getActivePlayer();
    if (!p || !hasPassive(p, 'gear_camera') || p.batteries <= 0 || p.cameraCharge >= 4) return;
    p.batteries -= 1;
    p.cameraCharge = 4;
    p.cameraOn = true;
    AudioFX.click();
    addLog('batteryUsed', {}, 'good');
    saveCampaignState();
    renderApp();
  }

  function chargeCameraInBreak() {
    var p = getActivePlayer();
    if (!p || !hasPassive(p, 'gear_camera') || p.cameraCharge >= 4 || p.coins < 1) return;
    p.coins -= 1;
    p.cameraCharge = 4;
    p.cameraOn = true;
    AudioFX.coin();
    addLog('accCharged', {}, 'good');
    saveCampaignState();
    renderApp();
  }

  function useLampBattery() {
    var p = getActivePlayer();
    if (!p || p.batteries <= 0 || (p.headlampCharge || 0) >= 3) return;
    p.batteries -= 1;
    p.headlampCharge = 3;
    p.headlampOn = true;
    AudioFX.click();
    addLog('lampBatteryUsed', {}, 'good');
    if (state.mode === 'campaign') saveCampaignState();
    renderApp();
  }

  function chargeHeadlampInBreak() {
    var p = getActivePlayer();
    if (!p || (p.headlampCharge || 0) >= 3 || p.coins < 1) return;
    p.coins -= 1;
    p.headlampCharge = 3;
    p.headlampOn = true;
    AudioFX.coin();
    addLog('lampCharged', {}, 'good');
    saveCampaignState();
    renderApp();
  }

  function applyWardenFine(player) {
    if (!state.warden || state.warden.finedToday) return 0;
    state.warden.finedToday = true;
    var penalty = (state.warden.illegalPts || 0) + 5;
    player.totalPoints = Math.max(0, player.totalPoints - penalty);
    state.dayStats.points = Math.max(0, state.dayStats.points - penalty);
    player.catchList = player.catchList.filter(function (c) { return !c.illegal; });
    state.dayStats.catches = state.dayStats.catches.filter(function (c) { return !c.illegal; });
    if (state.mode === 'campaign') {
      player.coins = Math.max(0, player.coins - 4);
    }
    AudioFX.snap();
    addLog('wardenRaidLog', {}, 'danger');
    return penalty;
  }

  function recordLandedCatch(player, fishObj, pts, zone, opts) {
    var o = opts || {};
    var entry = {
      id: fishObj.id, fishId: fishObj.id, name: fishObj.name, points: pts,
      waterId: state.waterId, zoneId: zone.id, zone: zone.name,
      day: state.day, hour: state.hour, illegal: !!o.illegal
    };
    player.catchList.push(entry);
    player.totalPoints += pts;
    state.dayStats.catches.push(entry);
    state.dayStats.points += pts;
    Stats.recordZoneStat(player, state.waterId, zone.id, 'caught', pts);
    if (!player.bestFish || pts > player.bestFish.points) player.bestFish = { fishId: fishObj.id, name: fishObj.name, points: pts };
    if (fishObj.trait === 'rudd_school') { state.nextCastBonus = { zoneId: 'reeds', bonus: 1 }; addLog('ruddBonus', {}, 'good'); }
    if (fishObj.trait === 'live_bait') { state.nextCastBonus = { zoneId: 'deep', bonus: 2 }; addLog('gudgeonBonus', {}, 'good'); }
  }

  function resolveWardenChoice(keep) {
    var pc = state.pendingCatch, p = getActivePlayer();
    if (!pc || !p || !state.warden) return;
    state.pendingCatch = null;
    var fish = pc.fish, zone = pc.zone, pts = pc.pts, bs = pc.bonusSmallFish;
    if (bs) recordLandedCatch(p, Waters.getFishById(bs.id), bs.points, zone, { illegal: false });

    if (keep) {
      var leg = Challenges.evaluateKeepLegality(state.warden, fish.id);
      recordLandedCatch(p, fish, pts, zone, { illegal: leg.illegal });
      state.warden.keptCount += 1;
      if (leg.illegal) {
        state.warden.violations += 1;
        state.warden.illegalPts += pts;
        addLog('wardenViolationLog', { fishId: fish.id }, 'danger');
        if (Challenges.shouldTriggerWardenRaid(state.warden, Challenges.getCurrentMoonPhase(state), false)) {
          applyWardenFine(p);
          finishTurn('wardenRaidTitle', 'wardenRaidText', {}, 'danger');
          return;
        }
      }
      addLog('caughtLog', { name: p.name, fishId: fish.id, pts: pts }, 'good');
      finishTurn('caughtTitle', 'caughtText', { fishId: fish.id, pts: pts, total: p.totalPoints }, leg.illegal ? 'warn' : 'good');
      return;
    }

    var rel = Challenges.calcReleaseReward(fish.id, pts, state.warden);
    state.warden.releasedCount += 1;
    p.totalPoints += rel.pts;
    state.dayStats.points += rel.pts;
    if (rel.coins > 0 && state.mode === 'campaign') p.coins += rel.coins;
    Stats.recordZoneStat(p, state.waterId, zone.id, 'caught', rel.pts);
    AudioFX.splash();
    addLog('wardenReleasedLog', { name: p.name, fishId: fish.id, pts: rel.pts }, 'good');
    finishTurn('wardenReleasedTitle', 'wardenReleasedText', { pts: rel.pts, total: p.totalPoints }, 'good');
  }

  function replaceWornLine() {
    var p = getActivePlayer();
    if (!p || p.tackles < 2 || (!p.lineWear && !p.lineStress)) return;
    p.tackles -= 1;
    p.lineWear = 0;
    p.lineStress = 0;
    AudioFX.click();
    addLog('lineReplaced', {}, 'good');
    if (state.mode === 'campaign') saveCampaignState();
    renderApp();
  }

  function selectOwnedBoat(boatId) {
    var p = getActivePlayer();
    if (!p || BOAT_IDS.indexOf(boatId) === -1 || !hasPassive(p, boatId)) return;
    if (!p.boatsState) p.boatsState = {};
    var prevId = getActiveBoatId(p);
    if (hasPassive(p, prevId)) p.boatsState[prevId] = { damage: p.boatDamage || 0, repairsUsed: p.boatRepairsUsed || 0 };
    var nextSt = p.boatsState[boatId] || { damage: 0, repairsUsed: 0 };
    p.boatType = boatId;
    p.boatDamage = nextSt.damage || 0;
    p.boatRepairsUsed = nextSt.repairsUsed || 0;
    p.onBoat = state.waterId !== 'ice';
    p.boatRentedToday = false;
    var loc = Data.getShopItem(boatId);
    AudioFX.click();
    addLog('boatSelectedLog', { boat: loc ? loc.name : boatId }, 'info');
    if (state.mode === 'campaign') saveCampaignState();
    renderApp();
  }

  function repairBoatInShop() {
    var p = getActivePlayer(), spec = getActiveBoatSpec(p), bid = getActiveBoatId(p);
    if (!p || !hasBoatAccess(p) || !p.boatDamage || (p.boatRepairsUsed || 0) >= spec.maxRepairs || p.coins < 3) return;
    p.coins -= 3;
    p.boatDamage = Math.max(0, (p.boatDamage || 0) - 1);
    p.boatRepairsUsed = (p.boatRepairsUsed || 0) + 1;
    if (p.boatsState) p.boatsState[bid] = { damage: p.boatDamage, repairsUsed: p.boatRepairsUsed };
    AudioFX.coin();
    addLog('boatRepaired', { left: spec.maxRepairs - p.boatRepairsUsed }, 'good');
    if (state.mode === 'campaign') saveCampaignState();
    renderApp();
  }

  function useBoatPatch() {
    var p = getActivePlayer(), spec = getActiveBoatSpec(p), bid = getActiveBoatId(p);
    if (!p || !hasBoatAccess(p) || !p.boatDamage || (p.boatRepairsUsed || 0) >= spec.maxRepairs || (p.boatPatches || 0) <= 0) return;
    p.boatPatches -= 1;
    p.boatDamage = Math.max(0, (p.boatDamage || 0) - 1);
    p.boatRepairsUsed = (p.boatRepairsUsed || 0) + 1;
    if (p.boatsState) p.boatsState[bid] = { damage: p.boatDamage, repairsUsed: p.boatRepairsUsed };
    AudioFX.click();
    addLog('boatRepaired', { left: spec.maxRepairs - p.boatRepairsUsed }, 'good');
    if (state.mode === 'campaign') saveCampaignState();
    renderApp();
  }

  function getTotalGearValue(player) {
    if (!player) return 0;
    var val = 0;
    if (player.ownedGear) {
      player.ownedGear.forEach(function (id) {
        var it = Data.getShopItem(id);
        if (it) val += it.cost;
      });
    }
    val += (player.savers || 0) * 3 + (player.batteries || 0) * 2 + (player.boatPatches || 0) * 2;
    if (player.lures) {
      val += (player.lures.lure_wobbler || 0) * 5 + (player.lures.lure_clonk || 0) * 4 +
        (player.lures.lure_pilker || 0) * 2.5 + (player.lures.lure_balancer || 0) * 2 +
        (player.lures.lure_boilie || 0) * 1.5 + (player.lures.lure_maggot || 0);
    }
    return val;
  }

  function sinkBoat(player) {
    if (!player) return;
    var lostGear = getTotalGearValue(player);
    var lostPts = state.mode === 'campaign' ? (state.dayStats.points || 0) : (player.totalPoints || 0);
    var insured = (player.insuranceDaysLeft || 0) > 0;
    var savedPts = insured ? Math.min(8, Math.ceil(lostPts * 0.5)) : 0;

    player.catchList = [];
    player.totalPoints = 0;
    player.bestFish = null;
    state.dayStats.catches = [];
    state.dayStats.points = 0;

    player.ownedGear = [];
    player.equipped = { rod: null, reel: null, line: null };
    player.lures = { lure_maggot: 0, lure_boilie: 0, lure_wobbler: 0, lure_clonk: 0, lure_balancer: 0, lure_pilker: 0 };
    state.activeLure = 'none';
    player.savers = 0;
    player.batteries = 0;
    player.boatPatches = 0;
    player.cameraCharge = 0;
    player.cameraOn = false;
    player.onBoat = false;
    player.boatRentedToday = false;
    player.boatType = null;
    player.boatsState = {};
    player.boatAnchored = false;
    player.boatDriftSteps = 0;
    player.boatGrounded = false;
    player.rowPenaltyNextCast = false;
    player.driftDir = null;
    player.driftTargetZone = null;
    player.boatDamage = 0;
    player.boatRepairsUsed = 0;
    player.bait = 0;
    player.baitIce = 0;
    player.baitSea = 0;

    AudioFX.snap();
    if (insured) {
      player.insuranceDaysLeft = 0;
      if (state.mode === 'campaign') {
        player.tackles = 0;
        var payout = Math.max(1, Math.min(INSURANCE_MAX_PAYOUT, Math.round((lostGear + lostPts) * 0.5)));
        player.coins += payout;
        addLog('boatSunkInsured', { payout: payout }, 'danger');
        finishTurn('boatSunkTitle', 'boatSunkInsured', { payout: payout }, 'danger');
      } else {
        player.totalPoints = savedPts;
        player.tackles = 1;
        addLog('boatSunkInsuredQuick', { pts: savedPts }, 'danger');
        finishTurn('boatSunkTitle', 'boatSunkInsuredQuick', { pts: savedPts }, 'danger', { tacklesLeft: 1 });
      }
    } else {
      player.tackles = 0;
      addLog('boatSunkUninsured', {}, 'danger');
      finishTurn('boatSunkTitle', 'boatSunkUninsured', {}, 'danger', { tacklesLeft: 0 });
    }
  }

  function inflictBoatHazard(player, reasonText) {
    if (!isBoatEffective(player)) return 'none';
    var spec = getActiveBoatSpec(player), bid = getActiveBoatId(player);
    if ((player.boatDamage || 0) < spec.maxDamage) {
      player.boatDamage = (player.boatDamage || 0) + 1;
      if (!player.boatsState) player.boatsState = {};
      player.boatsState[bid] = { damage: player.boatDamage, repairsUsed: player.boatRepairsUsed || 0 };
      AudioFX.snap();
      addLog('boatDamaged', { reason: reasonText || '' }, 'danger');
      return 'damaged';
    }
    sinkBoat(player);
    return 'sunk';
  }

  function startFishingDay() {
    state.hour = 1;
    state.currentWeatherId = state.morningWeatherId;
    syncAmbientScene(false);
    state.phase = 'CAST';
    addLog('dayStart', { day: state.day, weatherId: state.currentWeatherId }, 'good');
    renderApp();
  }

  function finishTurn(titleKey, textKey, vars, kind, opts) {
    state.phase = 'TURN_RESULT';
    state.fight = null;
    state.turnSummary = { titleKey: titleKey, textKey: textKey, vars: vars || {}, kind: kind || 'info', opts: opts || {} };
    renderApp();
  }

  function nextTurn() {
    state.useBait = false;
    state.currentZoneId = null;
    state.waterDice = [];
    state.biteSubphase = null;
    state.mystery = null;
    state.fight = null;
    state.turnSummary = null;

    if (!state.players.some(function (p) { return p.tackles > 0; })) { finishDayOrGame(); return; }
    var idx = state.activePlayerIdx + 1, hour = state.hour;
    while (true) {
      if (idx >= state.players.length) { idx = 0; hour += 1; }
      if (hour > getMaxHours()) { finishDayOrGame(); return; }
      if (state.players[idx].tackles > 0) {
        state.activePlayerIdx = idx;
        var prevHour = state.hour;
        state.hour = hour;
        if (getMaxHours() > 4 && prevHour < 5 && hour >= 5) {
          state.currentWeatherId = state.eveningWeatherId;
          var nightFallback = state.difficulty === 'extreme';
          syncAmbientScene(false);
          addLog('eveningWeather', { weatherId: state.currentWeatherId }, 'warn');
          if (nightFallback) {
            var mKey = Challenges.getCurrentMoonPhase(state) === 'moonlit' ? 'ui.moon_moonlit' : 'ui.moon_moonless';
            addLog('nightFallLog', { moon: I18n.t(mKey) }, 'warn');
          }
          if (state.mode === 'campaign') {
            state.phase = 'MIDDAY';
            renderApp();
            return;
          }
        }
        state.phase = 'CAST';
        renderApp();
        return;
      }
      idx += 1;
    }
  }

  function finishDayOrGame() {
    var ap = getActivePlayer();
    if (state.warden && !state.warden.finedToday && ap) {
      if (state.warden.violations > 0 && Challenges && Challenges.shouldTriggerWardenRaid(state.warden, Challenges.getCurrentMoonPhase(state), true)) {
        applyWardenFine(ap);
      } else if (state.warden.violations === 0 && state.warden.releasedCount >= 1) {
        ap.totalPoints += 3;
        state.dayStats.points += 3;
        if (state.mode === 'campaign') ap.coins += 2;
        addLog('wardenHonestLog', {}, 'good');
      }
    }
    state.players.forEach(function (pl) {
      if (pl.boatRentedToday) {
        pl.boatRentedToday = false;
        if (!hasAnyOwnedBoat(pl)) {
          pl.onBoat = false;
          pl.boatType = null;
          pl.boatAnchored = false;
          pl.boatDriftSteps = 0;
          pl.boatGrounded = false;
          pl.rowPenaltyNextCast = false;
          pl.driftDir = null;
          pl.driftTargetZone = null;
        }
        addLog('boatRentEnded', {}, 'info');
      }
      if ((pl.insuranceDaysLeft || 0) > 0) {
        pl.insuranceDaysLeft -= 1;
        if (pl.insuranceDaysLeft === 0) addLog('insuranceExpired', {}, 'warn');
      }
    });
    if (state.mode === 'quick' || state.mode === 'short') {
      state.phase = 'GAME_OVER';
      if (state.mode === 'quick' && state.players.length === 1) saveSoloBest(state.players[0].totalPoints);
      renderApp();
      return;
    }
    var p = getActivePlayer(), ds = state.dayStats;
    ds.earnedCoins = ds.points;
    ds.questRewards = [];
    for (var i = 0; i < state.quests.length; i++) {
      var q = state.quests[i], def = Data.getQuestDef(q.id, state.waterId);
      if (def && def.check(ds)) { ds.earnedCoins += q.reward; ds.questRewards.push(q); }
    }
    p.coins += ds.earnedCoins;
    saveSoloBest(p.totalPoints);
    state.phase = (state.day === CAMPAIGN_DAYS) ? 'GAME_OVER' : 'DAY_END';
    saveCampaignState();
    renderApp();
  }

  function revealFish(by, logKey) {
    if (!state.mystery || state.mystery.identified) return;
    state.mystery.identified = true;
    state.mystery.identifiedBy = by;
    if (logKey) addLog(logKey, { fishId: state.mystery.actualId }, 'good');
  }

  function spendCameraCharge(player, weather) {
    if (!hasPassive(player, 'gear_camera') || !player.cameraOn || player.cameraCharge <= 0) return false;
    var coldDrain = (weather.id === 'fog' || weather.id === 'rain' || weather.id === 'storm') && Math.random() < 0.35;
    var cost = coldDrain ? 2 : 1;
    player.cameraCharge = Math.max(0, player.cameraCharge - cost);
    if (player.cameraCharge === 0) {
      player.cameraOn = false;
      addLog('cameraEmpty', {}, 'warn');
    }
    return true;
  }

  function consumeActiveLure(player, zoneId) {
    var lure = state.activeLure;
    state.turnLure = 'none';
    if (!lure || lure === 'none' || !player.lures[lure]) return;
    if (lure === 'lure_maggot' && (zoneId === 'reeds' || zoneId === 'drop')) {
      player.lures.lure_maggot -= 1;
      state.turnLure = 'lure_maggot';
    } else if (lure === 'lure_boilie') {
      player.lures.lure_boilie -= 1;
      state.turnLure = 'lure_boilie';
    } else if (lure === 'lure_wobbler' && (zoneId === 'drop' || zoneId === 'deep')) {
      state.turnLure = 'lure_wobbler';
    } else if (lure === 'lure_clonk' && zoneId === 'deep') {
      player.lures.lure_clonk -= 1;
      state.turnLure = 'lure_clonk';
    } else if (lure === 'lure_balancer') {
      player.lures.lure_balancer -= 1;
      state.turnLure = 'lure_balancer';
    } else if (lure === 'lure_pilker') {
      player.lures.lure_pilker -= 1;
      state.turnLure = 'lure_pilker';
    }
    if (lure !== 'lure_wobbler' && player.lures[lure] <= 0) state.activeLure = 'none';
  }

  function handleSnagOrSnap(player, titleKey, textKey, vars) {
    state.dayStats.snaps += 1;
    if (player.savers > 0) {
      player.savers -= 1;
      if ((player.lineWear || 0) < 4) {
        player.lineWear = Math.min(4, (player.lineWear || 0) + 1);
        addLog('lineWorn', { w: player.lineWear, maxT: getMaxTension(player) }, 'warn');
      }
      AudioFX.drag();
      addLog('saverRescue', {}, 'good');
      finishTurn(titleKey, textKey, vars, 'warn', { saver: true });
      return;
    }
    player.tackles -= 1;
    player.lineWear = 0;
    player.lineStress = 0;
    if (state.turnLure === 'lure_wobbler' && player.lures.lure_wobbler > 0) {
      player.lures.lure_wobbler = 0;
      state.activeLure = 'none';
      addLog('wobblerLost', {}, 'danger');
    }
    AudioFX.snap();
    finishTurn(titleKey, textKey, vars, 'danger', { tacklesLeft: player.tackles });
  }

  function castToZone(zoneId) {
    var zone = getZone(zoneId, state.waterId), player = getActivePlayer();
    if (!zone || !player) return;

    AudioFX.splash();
    state.currentZoneId = zone.id;
    state.animateRoll = true;
    state.turnCamActive = spendCameraCharge(player, getCurrentWeather());
    state.turnLampActive = false;
    if (Challenges && Challenges.isNightActive(state) && player.headlampOn && (player.headlampCharge || 0) > 0) {
      player.headlampCharge -= 1;
      state.turnLampActive = true;
      addLog('lampUsed', { chg: player.headlampCharge }, 'info');
      if (player.headlampCharge === 0) player.headlampOn = false;
    }
    consumeActiveLure(player, zoneId);

    state.turnCastBonus = 0;
    if (state.nextCastBonus && state.nextCastBonus.zoneId === zoneId) {
      state.turnCastBonus = state.nextCastBonus.bonus;
      state.nextCastBonus = { zoneId: null, bonus: 0 };
    }

    state.turnRowPenalty = player.rowPenaltyNextCast ? -1 : 0;
    if (player.rowPenaltyNextCast) {
      player.rowPenaltyNextCast = false;
      addLog('rowFatigueCastLog', {}, 'warn');
    }

    var pressurePen = Challenges ? Challenges.getPressurePenalty(player, zoneId, Challenges.isHardModOn(state, 'pressure')) : 0;
    state.turnPressurePen = pressurePen;
    if (pressurePen < 0) addLog('pressureLog', { pen: pressurePen }, 'warn');
    if (Challenges) Challenges.recordZoneCast(player, zoneId);

    var driftEnabled = Challenges ? Challenges.isBoatDriftEnabled(state) : false;
    var driftB = Challenges ? Challenges.getDriftCastBonus(player, state.waterId, zone, driftEnabled) : 0;
    state.turnDriftBonus = driftB;
    if (driftB > 0) addLog('driftCastBonusLog', { b: driftB }, 'good');
    if (Challenges) Challenges.advanceBoatDriftZone(player, state.waterId, zoneId, driftEnabled);
    if (Challenges && Challenges.isExtremeMode(state)) {
      state.lastExtremeHazard = Challenges.evaluateExtremeHazard(rollDie(), buildHazardContext(player, zoneId));
      if (applyExtremeHazardEffect(player, zone, state.lastExtremeHazard, !!player.boatAnchored, false) === 'sunk') return;
    } else if (driftEnabled && isBoatEffective(player) && !player.boatAnchored && !player.boatGrounded) {
      var cw = getCurrentWeather(), bSpec = getActiveBoatSpec(player);
      var skipWindOnStableLake = (state.waterId === 'lake' && cw.id === 'wind' && bSpec && bSpec.windStable);
      if (!skipWindOnStableLake && (state.waterId === 'river' || state.waterId === 'sea' || cw.id === 'wind' || cw.id === 'storm')) {
        if (resolveBoatDriftStep(player, zone) === 'sunk') return;
      }
    }

    var baitType = state.selectedBaitType || 'standard';
    var availBait = baitType === 'ice' ? (player.baitIce || 0) : baitType === 'sea' ? (player.baitSea || 0) : (player.bait || 0);
    if (state.useBait && availBait <= 0) {
      if ((player.bait || 0) > 0) { baitType = 'standard'; availBait = player.bait; }
      else if ((player.baitIce || 0) > 0) { baitType = 'ice'; availBait = player.baitIce; }
      else if ((player.baitSea || 0) > 0) { baitType = 'sea'; availBait = player.baitSea; }
    }
    var usedBait = !!(state.useBait && availBait > 0);
    state.turnUsedBait = usedBait;
    state.turnBaitType = usedBait ? baitType : null;
    var count = zone.diceCount + (usedBait ? 1 : 0);
    if (usedBait) {
      if (baitType === 'ice') player.baitIce = Math.max(0, (player.baitIce || 0) - 1);
      else if (baitType === 'sea') player.baitSea = Math.max(0, (player.baitSea || 0) - 1);
      else player.bait = Math.max(0, (player.bait || 0) - 1);
      state.useBait = false;
      addLog(baitType === 'ice' ? 'castBaitIce' : baitType === 'sea' ? 'castBaitSea' : 'castBait', { name: player.name, zoneId: zone.id }, 'info');
    } else {
      addLog('castPlain', { name: player.name, zoneId: zone.id }, 'info');
    }

    state.waterDice = [];
    for (var i = 0; i < count; i++) state.waterDice.push({ face: rollDie(), rerolled: false });

    if (state.turnLure === 'lure_clonk') {
      var minI = 0;
      for (var j = 1; j < state.waterDice.length; j++) if (state.waterDice[j].face < state.waterDice[minI].face) minI = j;
      state.waterDice[minI] = { face: 6, rerolled: true };
      addLog('clonkUsed', {}, 'good');
    } else if (state.turnLure === 'lure_maggot') {
      for (var k = 0; k < state.waterDice.length; k++) {
        if (state.waterDice[k].face === 1) {
          var rf = rollDie();
          state.waterDice[k] = { face: rf, rerolled: true };
          addLog('maggotUsed', { face: rf }, 'info');
          break;
        }
      }
    } else if (state.turnLure === 'lure_balancer') {
      for (var bIdx = 0; bIdx < state.waterDice.length; bIdx++) {
        if (state.waterDice[bIdx].face === 1) {
          var rfb = rollDie();
          state.waterDice[bIdx] = { face: rfb, rerolled: true };
          addLog('balancerUsed', { face: rfb }, 'info');
          break;
        }
      }
    } else if (state.turnLure === 'lure_pilker') {
      for (var pIdx = 0; pIdx < state.waterDice.length; pIdx++) {
        if (state.waterDice[pIdx].face <= 2) {
          var prevP = state.waterDice[pIdx].face;
          state.waterDice[pIdx] = { face: 4, rerolled: true };
          addLog('pilkerUsed', { prev: prevP }, 'info');
          break;
        }
      }
    }
    if (state.turnBaitType === 'sea') {
      for (var sb = 0; sb < state.waterDice.length; sb++) {
        if (state.waterDice[sb].face === 1) {
          state.waterDice[sb] = { face: 3, rerolled: true };
          break;
        }
      }
    }

    if (usedBait) { state.phase = 'BAIT_DROP'; renderApp(); }
    else processBiteDice();
  }

  function dropBaitDie(index) {
    if (state.phase !== 'BAIT_DROP' || index < 0 || index >= state.waterDice.length) return;
    AudioFX.click();
    var removed = state.waterDice.splice(index, 1)[0];
    addLog('baitDropped', { face: removed.face }, 'info');
    processBiteDice();
  }

  function dropLowestBaitDie() {
    if (state.phase !== 'BAIT_DROP' || !state.waterDice.length) return;
    var minIdx = 0;
    for (var i = 1; i < state.waterDice.length; i++) if (state.waterDice[i].face < state.waterDice[minIdx].face) minIdx = i;
    dropBaitDie(minIdx);
  }

  function computeWaterBonus(player, zone, weather) {
    var bonus = (state.turnCastBonus || 0) + (state.turnDriftBonus || 0) + (state.turnPressurePen || 0) + (state.turnRowPenalty || 0);
    if (weather.id === 'calm' && zone.id === 'reeds') bonus += 1;
    if ((weather.id === 'calm' || weather.id === 'breeze') && state.waterId !== 'ice' && zone.id === 'reeds' && hasPassive(player, 'gear_glasses')) bonus += 1;
    if (weather.id === 'wind' && zone.id === 'drop') bonus += 1;
    if (weather.id === 'storm' && (zone.id === 'drop' || zone.id === 'deep')) bonus += 2;
    if (state.waterId === 'sea') {
      if (isHighTide() && (zone.id === 'reeds' || zone.id === 'drop')) bonus += 1;
      else if (!isHighTide() && zone.id === 'deep') bonus += 1;
    }
    var dp = getDaypartObj();
    var nightMods = Challenges ? Challenges.getNightModifiers(state, player, zone) : { active: false, waterBonus: 0 };
    if (dp && dp.bonusZone === zone.id && !(dp.id === 'night' && nightMods.active)) bonus += dp.waterBonus;
    if (nightMods.active && nightMods.waterBonus) bonus += nightMods.waterBonus;
    if (state.turnUsedBait && hasPassive(player, 'gear_echo')) bonus += 1;
    if (state.turnBaitType === 'ice') bonus += (state.waterId === 'ice' ? 2 : 1);
    if (state.turnBaitType === 'sea') bonus += (state.waterId === 'sea' ? 2 : 1);
    if (state.turnLure === 'lure_wobbler') bonus += 2;
    if (state.turnLure === 'lure_boilie') bonus += 3;
    if (state.turnLure === 'lure_balancer') bonus += (state.waterId === 'ice' ? 2 : 1);
    if (state.turnLure === 'lure_pilker') bonus += (state.waterId === 'sea' ? 2 : 1);
    return bonus;
  }

  function createMysteryFromSum(totalSum) {
    var p = getActivePlayer();
    var rolled = Waters.rollMysteryFish(state.waterId, totalSum);
    var autoEasy = state.difficulty === 'easy';
    state.mystery = {
      actualId: rolled.actualFish.id,
      candidateIds: rolled.candidateIds,
      identified: !!(autoEasy || state.turnCamActive),
      identifiedBy: autoEasy ? 'easy' : (state.turnCamActive ? 'camera' : null)
    };
    if (state.turnCamActive && !autoEasy) {
      addLog('cameraId', { fishId: rolled.actualFish.id, chg: p.cameraCharge }, 'good');
    }
    return rolled.actualFish;
  }

  function processBiteDice() {
    var zone = getCurrentZone(), faces = state.waterDice.map(function (d) { return d.face; });
    var player = getActivePlayer();
    var nightMods = Challenges ? Challenges.getNightModifiers(state, player, zone) : { extraSnag112: false };
    var res = evaluateWaterDice(faces, zone.id, nightMods.extraSnag112);

    if (res.status === 'snag') {
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostFight', 0);
      addLog('snagLog', { name: player.name }, 'danger');
      if (isBoatEffective(player) && Math.random() < 0.45) {
        if (inflictBoatHazard(player, I18n.t('logs.snagTitle')) === 'sunk') return;
      }
      handleSnagOrSnap(player, 'snagTitle', 'snagText', {});
      return;
    }
    if (res.status === 'quiet' || (state.turnLure === 'lure_boilie' && res.sum < 7)) {
      addLog('quietLog', { name: player.name }, 'warn');
      finishTurn('quietTitle', state.turnLure === 'lure_boilie' ? 'quietBoilie' : 'quietPlain', {}, 'warn');
      return;
    }

    var totalSum = res.sum + computeWaterBonus(player, zone, getCurrentWeather());
    createMysteryFromSum(totalSum);
    if (res.status === 'hooked') {
      state.biteSubphase = 'hooked';
      state.phase = 'BITE';
      if (state.mystery.identified) addLog('hookedLog', { fishId: state.mystery.actualId, sum: totalSum }, 'good');
      else addLog('nibbleLog', {}, 'good');
      renderApp();
      return;
    }
    state.biteSubphase = 'nibble';
    state.phase = 'BITE';
    addLog('nibbleLog', {}, 'warn');
    renderApp();
  }

  function strikeImmediately() {
    if (state.phase !== 'BITE' || state.biteSubphase !== 'nibble') return;
    var player = getActivePlayer(), zone = getCurrentZone(), weather = getCurrentWeather();
    var target = getStrikeTarget(player, weather, zone), d = rollDie();
    state.animateRoll = true;
    if (d >= target) {
      AudioFX.click();
      beginReeling();
    } else {
      AudioFX.snap();
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostBite', 0);
      addLog('strikeFailLog', { roll: d, target: target }, 'warn');
      finishTurn('strikeFailTitle', 'strikeFailText', { roll: d, target: target }, 'warn');
    }
  }

  function waitToSwallow() {
    if (state.phase !== 'BITE' || state.biteSubphase !== 'nibble') return;
    var player = getActivePlayer(), zone = getCurrentZone(), weather = getCurrentWeather();
    var target = getSwallowTarget(weather, player, zone);
    state.animateRoll = true;
    var ok = true;
    for (var i = 0; i < state.waterDice.length; i++) {
      if (state.waterDice[i].face === 1) {
        var nf = rollDie();
        state.waterDice[i] = { face: nf, rerolled: true };
        if (nf < target) ok = false;
      }
    }
    if (ok) {
      var raw = state.waterDice.reduce(function (a, b) { return a + b.face; }, 0);
      var prevId = state.mystery && state.mystery.identified;
      createMysteryFromSum(raw + computeWaterBonus(player, zone, weather));
      if (!prevId && !state.turnCamActive && state.difficulty !== 'easy') state.mystery.identified = false;
      AudioFX.click();
      beginReeling();
    } else {
      AudioFX.snap();
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostBite', 0);
      addLog('swallowFailLog', { target: target }, 'warn');
      finishTurn('swallowFailTitle', 'swallowFailText', { target: target }, 'warn');
    }
  }

  function buildHazardContext(player, zoneId) {
    var dp = getDaypartObj();
    var nightMoon = Challenges ? Challenges.getCurrentMoonPhase(state) : null;
    var dpId = nightMoon ? 'night' : (dp ? dp.id : (state.hour >= 5 ? 'evening' : 'dawn'));
    var lampOn = state.phase === 'CAST'
      ? !!(player && player.headlampOn && (player.headlampCharge || 0) > 0)
      : !!state.turnLampActive;
    return {
      zoneId: zoneId || state.currentZoneId || 'drop',
      waterId: state.waterId || 'lake',
      weatherId: getCurrentWeather().id,
      daypartId: dpId,
      moonPhase: nightMoon,
      lampOn: lampOn,
      highTide: isHighTide(),
      onBoat: isBoatEffective(player),
      ownedGear: (player && player.ownedGear) || []
    };
  }

  function resolveBoatDriftStep(player, zone) {
    if (!player || !isBoatEffective(player) || player.boatGrounded) return 'none';
    var driftLimit = hasPassive(player, 'gear_drogue') ? 3 : 2;
    player.boatDriftSteps = Math.min(driftLimit, (player.boatDriftSteps || 0) + 1);
    if (player.boatDriftSteps >= driftLimit) {
      if (state.waterId === 'sea' && zone && (zone.id === 'drop' || zone.sharpReef || zone.current)) {
        player.boatDriftSteps = Math.max(1, driftLimit - 1);
        addLog('driftHitReefLog', {}, 'danger');
        return inflictBoatHazard(player, getZone('drop', 'sea').name);
      }
      if (state.waterId !== 'sea' || (zone && zone.id === 'reeds')) {
        player.boatGrounded = true;
        player.boatAnchored = false;
        player.driftDir = null;
        player.driftTargetZone = null;
        addLog('boatGroundedLog', {}, 'warn');
        return 'grounded';
      }
    }
    return 'drifted';
  }

  function applyExtremeHazardEffect(player, zone, hazard, anchoredNow, isFightRound, dmgRollOverride) {
    if (!player || !hazard) return 'ok';
    addLog(isFightRound ? 'extremeRoundRoll' : 'extremeCastRoll', { f: hazard.face, effect: I18n.t('ui.eh_' + hazard.id) }, hazard.face >= 4 ? 'warn' : 'info');
    if (hazard.counteredBy) {
      var cItem = Data.getShopItem(hazard.counteredBy);
      addLog('hazardCounteredLog', { item: cItem ? cItem.name : hazard.counteredBy }, 'good');
    }
    if (isBoatEffective(player)) {
      var spec = getActiveBoatSpec(player);
      var hasDrogue = hasPassive(player, 'gear_drogue');
      if (hazard.anchorDragInStorm && anchoredNow) {
        anchoredNow = false;
        player.boatAnchored = false;
        if (state.fight) state.fight.boatAnchoredInFight = false;
        addLog('stormAnchorDraggedLog', {}, 'danger');
      }
      if (!anchoredNow && !player.boatGrounded) {
        player.driftDir = hazard.resolvedZone || null;
        if (hazard.resolvedZone) {
          player.driftTargetZone = hazard.resolvedZone;
          addLog('extremeDriftDirLog', { zoneId: hazard.resolvedZone }, 'info');
        }
        if (hazard.groundsBoat) {
          if (state.waterId !== 'sea' || (zone && zone.id === 'reeds')) {
            player.boatGrounded = true;
            player.boatAnchored = false;
            player.driftDir = null;
            player.driftTargetZone = null;
            addLog('boatGroundedLog', {}, 'warn');
            return 'grounded';
          }
          player.boatDriftSteps = Math.max(0, (player.boatDriftSteps || 0) - 1);
        } else if (hazard.fightDrift && !hazard.hullHazard) {
          var targetZ = hazard.resolvedZone ? getZone(hazard.resolvedZone, state.waterId) : zone;
          var r1 = resolveBoatDriftStep(player, targetZ);
          if (r1 === 'sunk') return 'sunk';
          if (hazard.extraDriftStep && r1 !== 'grounded' && !player.boatGrounded) {
            if (resolveBoatDriftStep(player, targetZ) === 'sunk') return 'sunk';
          }
        }
      }
      if (hazard.hullHazard) {
        var minBreach = anchoredNow ? 4 : 1;
        if (hasDrogue) minBreach += 3;
        if (spec && spec.toughHull) minBreach += 3;
        if (!anchoredNow && minBreach <= 1) {
          return inflictBoatHazard(player, I18n.t('ui.eh_' + hazard.id));
        }
        var dRoll = dmgRollOverride !== undefined ? dmgRollOverride : rollDie();
        if (minBreach <= 6 && dRoll >= minBreach) {
          return inflictBoatHazard(player, I18n.t('ui.eh_' + hazard.id));
        }
        if (anchoredNow) {
          addLog('extremeAnchorHeldLog', {}, 'good');
          return 'anchor_held';
        }
        addLog((spec && spec.toughHull) ? 'aluSavedHullLog' : 'drogueSavedHullLog', {}, 'good');
        return 'ok';
      }
    } else if (hazard.hullHazard) {
      var eq = player.equipped || {};
      var iceShield = state.waterId === 'ice' && (eq.rod === 'rod_ice' || eq.line === 'line_shock');
      var waderShield = state.waterId === 'ice' && hazard.id === 'ice_thaw_crack' && hasPassive(player, 'gear_waders');
      if (!iceShield && !waderShield) {
        player.lineStress = (player.lineStress || 0) + 1;
        addLog('extremeShoreScrapedLog', {}, 'warn');
        if (player.lineStress >= 2) {
          player.lineStress = 0;
          if ((player.lineWear || 0) < 4) {
            player.lineWear = Math.min(4, (player.lineWear || 0) + 1);
            addLog('lineWorn', { w: player.lineWear, maxT: getMaxTension(player) }, 'warn');
          }
        }
      }
    }
    return 'ok';
  }

  function weighAnchorInFight() {
    var f = state.fight, p = getActivePlayer();
    if (!f || !p || !isBoatEffective(p) || !f.boatAnchoredInFight || f.weighAnchorUsed || p.boatGrounded) return;
    f.boatAnchoredInFight = false;
    f.weighAnchorUsed = true;
    p.boatAnchored = false;
    f.tension = Math.max(0, f.tension - 3);
    AudioFX.splash();
    addLog('anchorWeighed', {}, 'good');
    renderApp();
  }

  function rowOffShallowsInCast() {
    var p = getActivePlayer();
    if (!p || !isBoatEffective(p) || !p.boatGrounded) return;
    p.boatGrounded = false;
    p.boatDriftSteps = 0;
    p.driftTargetZone = null;
    if (!hasPassive(p, 'gear_waders')) p.rowPenaltyNextCast = true;
    AudioFX.splash();
    addLog('rowedOffShallows', {}, 'good');
    renderApp();
  }

  function beginReeling() {
    var p = getActivePlayer(), fish = getHookedFish(), weather = getCurrentWeather();
    var startTension = ((fish.trait === 'river_ambush' || fish.trait === 'asp_tail') ? 2 : 0) + (weather.id === 'storm' ? 1 : 0);
    var alreadyAnchored = !!(p && p.boatAnchored && !p.boatGrounded);
    var startDist = getStartDistance(getCurrentZone(), weather, isBoatEffective(p), p);
    state.fight = {
      round: 0, tension: startTension,
      distance: startDist,
      initialDistance: startDist,
      currentStrength: fish.strength, fishDice: [], anglerDice: [],
      isCandle: false, hasPikeDoubles: false, isBacklash: false,
      feederUsed: false, jigRerollUsed: false, amurSurged: false,
      anchorUsed: alreadyAnchored, boatAnchoredInFight: alreadyAnchored,
      weighAnchorUsed: false, extremeHazard: null,
      predatorStruck: false, bonusSmallFish: null
    };
    if (startTension > 0) addLog('startTension', { tension: startTension }, 'warn');
    state.phase = 'REEL';
    startReelRound();
  }

  function startReelRound() {
    var f = state.fight, fish = getHookedFish(), player = getActivePlayer();
    f.round += 1;
    f.jigRerollUsed = false;
    state.animateRoll = true;
    f.extremeHazard = null;
    if (Challenges && Challenges.isExtremeMode(state)) {
      f.extremeHazard = Challenges.evaluateExtremeHazard(rollDie(), buildHazardContext(player, state.currentZoneId));
      state.lastExtremeHazard = f.extremeHazard;
      var hzRes = applyExtremeHazardEffect(player, getCurrentZone(), f.extremeHazard, !!f.boatAnchoredInFight, true);
      if (hzRes === 'sunk') return;
      if (hzRes === 'anchor_held') f.tension = Math.min(getMaxTension(player) - 1, f.tension + 1);
      if (f.extremeHazard.iceTensionAdd) f.tension = Math.min(getMaxTension(player) - 1, f.tension + f.extremeHazard.iceTensionAdd);
      if (f.extremeHazard.iceCrackDist && state.waterId === 'ice' && (!player || !player.equipped || player.equipped.rod !== 'rod_ice') && (state.currentZoneId === 'reeds' || state.currentZoneId === 'drop')) {
        f.distance = Math.min(5, f.distance + f.extremeHazard.iceCrackDist);
        addLog('iceCrackPushLog', {}, 'warn');
      }
    }

    f.fishDice = [];
    for (var i = 0; i < f.currentStrength; i++) {
      var face = rollDie();
      f.fishDice.push({ id: i, face: face, power: (fish.trait === 'carp_locomotive' && face === 6) ? 7 : face, glareHidden: false });
    }
    if (f.extremeHazard && f.extremeHazard.glareHideFish && f.fishDice.length) {
      var topFdIdx = 0;
      for (var gf = 1; gf < f.fishDice.length; gf++) {
        if (f.fishDice[gf].face > f.fishDice[topFdIdx].face) topFdIdx = gf;
      }
      f.fishDice[topFdIdx].glareHidden = true;
    }

    var hasTitanium = player && player.equipped && player.equipped.line === 'line_titanium';
    f.hasPikeDoubles = fish.trait === 'pike_candle' && hasDuplicateFaces(f.fishDice) && !hasTitanium;
    f.isCandle = !!(f.hasPikeDoubles && state.mystery && state.mystery.identified);
    if (f.isCandle) addLog('pikeCandle', {}, 'warn');

    f.anglerDice = [];
    var nightMods = Challenges ? Challenges.getNightModifiers(state, player, getCurrentZone()) : { blindThirdDie: false };
    for (var j = 0; j < 3; j++) {
      var glareBlind = !!(f.extremeHazard && f.extremeHazard.glareBlindAngler && j === 0);
      var darkBlind = !!(f.extremeHazard && f.extremeHazard.darkBlindFirst && j === 0);
      f.anglerDice.push({ id: j, face: rollDie(), assignment: null, fatigued: false, blind: !!(glareBlind || darkBlind || (nightMods.blindThirdDie && j === 2)), glare: glareBlind });
    }
    if (f.extremeHazard && f.extremeHazard.chillLowestDie) {
      var chillIdx = -1;
      for (var ci = 0; ci < f.anglerDice.length; ci++) {
        if (f.anglerDice[ci].face > 1 && (chillIdx === -1 || f.anglerDice[ci].face < f.anglerDice[chillIdx].face)) chillIdx = ci;
      }
      if (chillIdx !== -1) {
        f.anglerDice[chillIdx].face -= 1;
        addLog('chillDieLog', {}, 'warn');
      }
    }
    if (f.extremeHazard && f.extremeHazard.slipperyHands) {
      var slipIdx = -1;
      for (var si = 0; si < f.anglerDice.length; si++) {
        if (f.anglerDice[si].face > 1 && (f.anglerDice[si].face % 2 === 1) && (slipIdx === -1 || f.anglerDice[si].face > f.anglerDice[slipIdx].face)) slipIdx = si;
      }
      if (slipIdx !== -1) {
        f.anglerDice[slipIdx].face -= 1;
        addLog('slipperyHandsLog', {}, 'warn');
      }
    }
    var fatigueStartRound = hasPassive(player, 'gear_gloves') ? 6 : 4;
    if (Challenges && Challenges.applyFatigue(f.anglerDice, f.round, Challenges.isHardModOn(state, 'fatigue'), fatigueStartRound)) {
      addLog('fatigueLog', { r: f.round }, 'warn');
    }
    f.isBacklash = !!(Challenges && Challenges.hasBacklash(f.anglerDice, Challenges.isHardModOn(state, 'backlash')));
    if (f.isBacklash) addLog('backlashLog', {}, 'warn');
    state.selectedAnglerDieId = 0;
    renderApp();
  }

  function selectFirstFreeDie() {
    if (!state.fight) return;
    for (var i = 0; i < state.fight.anglerDice.length; i++) {
      if (!state.fight.anglerDice[i].assignment) { state.selectedAnglerDieId = state.fight.anglerDice[i].id; return; }
    }
  }

  function getSelectedDie() {
    if (!state.fight) return null;
    var ad = state.fight.anglerDice[state.selectedAnglerDieId];
    if (ad && !ad.assignment) return ad;
    for (var i = 0; i < state.fight.anglerDice.length; i++) if (!state.fight.anglerDice[i].assignment) return state.fight.anglerDice[i];
    return null;
  }

  function jigRerollSelected() {
    var f = state.fight, p = getActivePlayer(), ad = getSelectedDie();
    if (!f || !p || p.equipped.rod !== 'rod_jig' || f.jigRerollUsed || !ad) return;
    AudioFX.click();
    var prev = ad.face;
    ad.face = rollDie();
    f.jigRerollUsed = true;
    state.animateRoll = true;
    addLog('jigReroll', { prev: prev, next: ad.face }, 'info');
    renderApp();
  }

  function assignDie(assignment) {
    var ad = getSelectedDie();
    if (!ad || !state.fight) return;
    AudioFX.click();
    ad.assignment = assignment;
    selectFirstFreeDie();
    renderApp();
  }

  function assignToRod(fishDieId) {
    var f = state.fight;
    if (!f || f.anglerDice.some(function (d) { return d.assignment && (d.assignment.type === 'rod' || d.assignment.type === 'drag') && d.assignment.fishDieId === fishDieId; })) return;
    assignDie({ type: 'rod', fishDieId: fishDieId });
  }

  function assignToDrag(fishDieIdOrAuto) {
    var f = state.fight;
    if (!f || f.isCandle) return;
    var targetId = fishDieIdOrAuto;
    if (targetId === null || targetId === undefined) {
      var best = null;
      for (var i = 0; i < f.fishDice.length; i++) {
        var fd = f.fishDice[i];
        var cov = f.anglerDice.some(function (d) { return d.assignment && (d.assignment.type === 'rod' || d.assignment.type === 'drag') && d.assignment.fishDieId === fd.id; });
        if (!cov && (!best || fd.power > best.power)) best = fd;
      }
      targetId = best ? best.id : null;
    } else if (f.anglerDice.some(function (d) { return d.assignment && (d.assignment.type === 'rod' || d.assignment.type === 'drag') && d.assignment.fishDieId === targetId; })) return;
    AudioFX.drag();
    assignDie({ type: 'drag', fishDieId: targetId });
  }

  function assignToReel() {
    var f = state.fight, p = getActivePlayer(), ad = getSelectedDie(), fish = getHookedFish();
    if (!f || f.isBacklash || !ad || !fish) return;
    var powerReel = p && p.equipped.reel === 'reel_power';
    var isId = state.mystery && state.mystery.identified;
    var minReel = (isId && fish.trait === 'bottom_heavy' && !powerReel) ? 4 : 3;
    if (!ad.blind && ad.face < minReel) return;
    assignDie({ type: 'reel' });
  }

  function assignToAnchor() {
    var f = state.fight, p = getActivePlayer(), ad = getSelectedDie();
    if (!f || !isBoatEffective(p) || p.boatGrounded || f.anchorUsed || !ad || (!ad.blind && ad.face < 5)) return;
    if (f.anglerDice.some(function (d) { return d.assignment && d.assignment.type === 'anchor'; })) return;
    assignDie({ type: 'anchor' });
  }

  function assignToOars() {
    var f = state.fight, p = getActivePlayer(), ad = getSelectedDie();
    var minOars = hasPassive(p, 'gear_waders') ? 3 : 4;
    if (!f || !isBoatEffective(p) || !p.boatGrounded || !ad || (!ad.blind && ad.face < minOars)) return;
    if (f.anglerDice.some(function (d) { return d.assignment && d.assignment.type === 'oars'; })) return;
    assignDie({ type: 'oars' });
  }

  function fillRemainingSmooth() {
    if (!state.fight) return;
    AudioFX.click();
    for (var i = 0; i < state.fight.anglerDice.length; i++) if (!state.fight.anglerDice[i].assignment) state.fight.anglerDice[i].assignment = { type: 'smooth' };
    renderApp();
  }

  function unassignAnglerDie(id) {
    if (!state.fight || !state.fight.anglerDice[id]) return;
    AudioFX.click();
    state.fight.anglerDice[id].assignment = null;
    state.selectedAnglerDieId = id;
    renderApp();
  }

  function logBlindDiceResults(f, mods, res) {
    if (!f || !f.anglerDice) return;
    var minReel = (mods.fishTrait === 'bottom_heavy' && !mods.powerReel) ? 4 : 3;
    f.anglerDice.forEach(function (ad) {
      if (!ad.blind || !ad.assignment) return;
      var t = ad.assignment.type;
      if (t === 'rod') {
        var fd = null;
        for (var i = 0; i < f.fishDice.length; i++) {
          if (f.fishDice[i].id === ad.assignment.fishDieId) { fd = f.fishDice[i]; break; }
        }
        var effPow = fd ? ((mods.fishTrait === 'carp_locomotive' && fd.face === 6) ? 7 : fd.face) : 0;
        if (ad.face === effPow || (mods.feederAvailable && ad.face === effPow + 1)) {
          addLog('blindRodExact', { f: ad.face }, 'good');
        } else if (ad.face > effPow) {
          addLog('blindRodSuccess', { f: ad.face }, 'good');
        } else {
          addLog('blindRodFail', { f: ad.face, diff: effPow - ad.face }, 'warn');
        }
      } else if (t === 'reel') {
        if (ad.face >= minReel) {
          addLog('blindReelSuccess', { f: ad.face, step: (mods.speedReel && ad.face === 6) ? 2 : 1 }, 'good');
        }
      } else if (t === 'anchor') {
        addLog(ad.face >= 5 ? 'blindAnchorSuccess' : 'blindAnchorFail', { f: ad.face }, ad.face >= 5 ? 'good' : 'warn');
      } else if (t === 'oars') {
        var minOarsLog = mods.hasWaders ? 3 : 4;
        addLog(ad.face >= minOarsLog ? 'blindOarsSuccess' : 'blindOarsFail', { f: ad.face }, ad.face >= minOarsLog ? 'good' : 'warn');
      } else if (t === 'drag') {
        addLog(mods.pikeHiddenCandle ? 'blindDragFail' : 'blindDragSuccess', { f: ad.face, relief: mods.dragRelief }, mods.pikeHiddenCandle ? 'warn' : 'good');
      } else if (t === 'smooth') {
        var failSmooth = !!(mods.noSmoothOnOne && ad.face === 1);
        addLog(failSmooth ? 'blindSmoothFail' : 'blindSmoothSuccess', { f: ad.face }, failSmooth ? 'warn' : 'good');
      }
    });
  }

  function commitReelRound() {
    var f = state.fight, player = getActivePlayer(), fish = getHookedFish(), zone = getCurrentZone();
    if (!f || !player || !fish || f.anglerDice.some(function (d) { return !d.assignment; })) return;

    if (f.fishDice) {
      f.fishDice.forEach(function (fd) {
        if (fd.glareHidden) {
          fd.glareHidden = false;
          addLog('glareFishRevealed', { f: fd.face }, 'info');
        }
      });
    }
    var mods = getRoundMods(player, getCurrentWeather(), f, zone, fish, state.mystery.identified, false);
    var res = calculateRoundOutcome(f, f.anglerDice, mods);
    logBlindDiceResults(f, mods, res);
    if (res.feederUsedNow) f.feederUsed = true;
    if (res.exactMatches > 0) {
      state.dayStats.exactMatches += res.exactMatches;
      addLog('exactLog', { cnt: res.exactMatches }, 'good');
    }
    if (res.triggers.riverCurrent) addLog('riverCurrent', {}, 'warn');
    if (res.triggers.boatDrift) addLog('boatDriftLog', {}, 'warn');
    if (res.triggers.lampSpook) addLog('lampSpookLog', {}, 'warn');
    if (res.triggers.iceEdge) addLog('iceEdgeBump', {}, 'warn');
    if (res.triggers.iceCircle) { addLog('whitefishCircle', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.blindReelFail) {
      var minReqR = mods.fishTrait === 'bottom_heavy' && !mods.powerReel ? 4 : 3;
      var bfDie = f.anglerDice.filter(function (d) { return d.blind && d.assignment && d.assignment.type === 'reel' && d.face < minReqR; })[0];
      addLog('blindReelFail', { f: bfDie ? bfDie.face : 1, min: minReqR }, 'warn');
    }
    if (res.triggers.pikeCandle) { addLog('pikeCandle', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.carpLocomotive) { revealFish('trait', null); addLog('carpLocomotiveReveal', { fishId: fish.id }, 'warn'); }
    if (res.triggers.weed) { addLog('weedPullReveal', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.tench) { addLog('tenchMud', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.asp) { addLog('aspTail', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.taimen) { addLog('taimenRun', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.barbel) { addLog('barbelHold', {}, 'warn'); revealFish('trait', 'traitRevealed'); }
    if (res.triggers.bottomHeavy) {
      revealFish('trait', null);
      addLog('bottomHeavyReveal', { fishId: fish.id }, 'warn');
    }
    if (res.triggers.underBoat) addLog('underBoat', {}, 'warn');
    if (res.triggers.groundedPull) addLog('boatGroundedPullLog', {}, 'warn');
    if (res.triggers.oarsFreed && isBoatEffective(player)) {
      player.boatGrounded = false;
      player.boatDriftSteps = 0;
      addLog('rowedOffShallows', {}, 'good');
    }
    if (res.triggers.anchor) {
      f.anchorUsed = true;
      f.boatAnchoredInFight = true;
      player.boatAnchored = true;
      addLog('anchorDropped', {}, 'good');
    }
    if (res.triggers.boatDrift && !res.triggers.anchor && isBoatEffective(player) && !player.boatGrounded && Challenges && Challenges.isBoatDriftEnabled(state) && !Challenges.isExtremeMode(state)) {
      if (resolveBoatDriftStep(player, zone) === 'sunk') return;
    }

    var fishVar = state.mystery.identified ? { fishId: fish.id } : { fish: I18n.t('ui.unknownFish') };
    if (isBoatEffective(player)) {
      var cSpec = getActiveBoatSpec(player);
      if (res.triggers.underBoat && !(cSpec && cSpec.toughHull) && Math.random() < 0.35) {
        if (inflictBoatHazard(player, fishVar.fishId ? getFishNameById(fishVar.fishId) : fishVar.fish) === 'sunk') return;
      } else if (res.triggers.reefAbrasion && Math.random() < 0.35) {
        if (inflictBoatHazard(player, zone.name) === 'sunk') return;
      } else if (getCurrentWeather().id === 'storm' && Math.random() < 0.2) {
        if (inflictBoatHazard(player, getCurrentWeather().name) === 'sunk') return;
      } else if ((player.boatDamage || 0) >= cSpec.maxDamage && Math.random() < 0.25) {
        sinkBoat(player);
        return;
      }
    }
    if (res.outcome === 'SNAP') {
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostFight', 0);
      addLog('snapLog', { name: player.name, tension: res.newTension, maxT: mods.maxTension }, 'danger');
      handleSnagOrSnap(player, 'snapTitle', 'snapText', Object.assign({ tension: res.newTension, maxT: mods.maxTension }, fishVar));
      return;
    }

    if (res.triggers.reefAbrasion && res.outcome !== 'SNAP') {
      addLog('reefAbrasion', {}, 'warn');
      player.lineStress = (player.lineStress || 0) + 1;
      if (player.lineStress >= 2) {
        player.lineStress = 0;
        if ((player.lineWear || 0) < 4) {
          player.lineWear = Math.min(4, (player.lineWear || 0) + 1);
          addLog('lineWorn', { w: player.lineWear, maxT: getMaxTension(player) }, 'warn');
        }
      }
    }

    if (res.newTension >= mods.maxTension - 1) {
      if ((player.lineWear || 0) < 4) {
        player.lineWear = Math.min(4, (player.lineWear || 0) + 1);
        addLog('lineWorn', { w: player.lineWear, maxT: getMaxTension(player) }, 'warn');
      }
    } else if (res.newTension >= mods.maxTension - 2) {
      player.lineStress = (player.lineStress || 0) + 1;
      if (player.lineStress >= 2) {
        player.lineStress = 0;
        if ((player.lineWear || 0) < 4) {
          player.lineWear = Math.min(4, (player.lineWear || 0) + 1);
          addLog('lineWorn', { w: player.lineWear, maxT: getMaxTension(player) }, 'warn');
        }
      }
    }

    if (res.triggers.softLip) {
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostFight', 0);
      AudioFX.snap();
      revealFish('trait', 'traitRevealed');
      addLog('softLipSnap', {}, 'warn');
      finishTurn('escapedTitle', 'softLipSnap', { fishId: fish.id }, 'warn');
      return;
    }
    if (res.outcome === 'ESCAPED') {
      Stats.recordZoneStat(player, state.waterId, zone.id, 'lostFight', 0);
      AudioFX.snap();
      addLog('escapedLog', Object.assign({ name: player.name, dist: res.newDistance }, fishVar), 'warn');
      finishTurn('escapedTitle', 'escapedText', Object.assign({ dist: res.newDistance }, fishVar), 'warn');
      return;
    }
    if (res.outcome === 'CAUGHT') {
      AudioFX.win();
      revealFish('caught', null);
      var pts = (player.equipped.rod === 'rod_ultralight' && fish.strength === 1) ? fish.points * 2 : fish.points;
      if (Challenges && Challenges.isWardenActive(state) && state.warden) {
        state.pendingCatch = { fish: fish, pts: pts, zone: zone, bonusSmallFish: f.bonusSmallFish };
        state.phase = 'WARDEN_CHOICE';
        renderApp();
        return;
      }
      if (f.bonusSmallFish) {
        recordLandedCatch(player, Waters.getFishById(f.bonusSmallFish.id), f.bonusSmallFish.points, zone, { illegal: false });
      }
      recordLandedCatch(player, fish, pts, zone, { illegal: false });
      addLog('caughtLog', { name: player.name, fishId: fish.id, pts: pts }, 'good');
      finishTurn('caughtTitle', 'caughtText', { fishId: fish.id, pts: pts, total: player.totalPoints }, 'good');
      return;
    }

    var predId = (!f.predatorStruck && Challenges) ? Challenges.getPredatorId(fish, zone.id, state.waterId, res.triggers.uncoveredSix, Challenges.isHardModOn(state, 'predator')) : null;
    if (predId) {
      var smPts = (player.equipped.rod === 'rod_ultralight' && fish.strength === 1) ? fish.points * 2 : fish.points;
      f.bonusSmallFish = { id: fish.id, name: fish.name, points: smPts };
      var predFish = Waters.getFishById(predId);
      state.mystery = { actualId: predFish.id, candidateIds: [predFish.id, predFish.id], identified: true, identifiedBy: 'trait' };
      f.predatorStruck = true;
      f.tension = Math.min(mods.maxTension - 1, res.newTension + 1);
      f.distance = Math.min(5, Math.max(2, res.newDistance + 1));
      f.currentStrength = predFish.strength;
      addLog('predatorStrike', { fishId: predFish.id }, 'danger');
      AudioFX.splash();
      startReelRound();
      return;
    }

    f.tension = res.newTension;
    f.distance = res.newDistance;
    f.currentStrength = res.nextStrength;
    if (fish.trait === 'bream_flat' && f.distance === 1 && f.currentStrength > 1) {
      f.currentStrength = 1;
      addLog('breamFlat', {}, 'good');
      revealFish('trait', 'traitRevealed');
    }
    if (fish.trait === 'amur_surge' && f.distance === 1 && !f.amurSurged && f.currentStrength < 3) {
      f.amurSurged = true;
      f.currentStrength = 3;
      addLog('amurSurge', {}, 'warn');
      revealFish('trait', 'traitRevealed');
    }
    if (fish.trait === 'chub_tire' && (f.round + 1) >= 3 && f.currentStrength > 1) {
      f.currentStrength = 1;
      addLog('chubTire', {}, 'good');
      revealFish('trait', 'traitRevealed');
    }
    startReelRound();
  }

  var PIP_MAPS = { 1: [4], 2: [2, 6], 3: [2, 4, 6], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };

  function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function renderDieHtml(face, variantClass, extraClasses, powerBadge, dataAttrs) {
    var active = PIP_MAPS[face] || [], pips = '';
    for (var i = 0; i < 9; i++) pips += '<span class="' + (active.indexOf(i) !== -1 ? 'pip' : 'pip empty') + '"></span>';
    var badgeHtml = powerBadge ? '<span class="die-power-tag">' + escapeHtml(powerBadge) + '</span>' : '';
    return '<div class="die ' + variantClass + ' ' + (extraClasses || '') + (state.animateRoll ? ' rolling' : '') + '" ' + (dataAttrs || '') + '>' + pips + badgeHtml + '</div>';
  }

  function getDisplayFishTitle() {
    if (!state.mystery) return '';
    if (state.mystery.identified) return Waters.getFishById(state.mystery.actualId).name;
    var a = Waters.getFishById(state.mystery.candidateIds[0]).name;
    var b = Waters.getFishById(state.mystery.candidateIds[1]).name;
    return I18n.t('ui.mysteryTitle', { a: a, b: b });
  }

  function applyStaticI18n() {
    var lang = I18n.getLang();
    document.title = I18n.t('meta.pageTitle') + ' (' + APP_VERSION + ')';
    document.getElementById('brand-title').textContent = I18n.t('meta.brandTitle') + ' (' + APP_VERSION + ')';
    document.getElementById('brand-subtitle').textContent = I18n.t('meta.brandSubtitle');
    var cardLink = document.getElementById('btn-ref-card');
    cardLink.setAttribute('href', I18n.t('meta.cardHref'));
    cardLink.textContent = I18n.t('meta.cardBtn');
    cardLink.classList.toggle('hidden', !!window.TENSION_STANDALONE);
    var installBtn = document.getElementById('btn-install-pwa');
    if (installBtn) {
      installBtn.textContent = I18n.t('top.installApp');
      installBtn.setAttribute('title', I18n.t('top.installAppTip'));
    }

    document.querySelectorAll('.lang-btn').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-lang') === lang);
    });

    document.getElementById('btn-ambient').textContent = AudioFX.ambientEnabled ? I18n.t('top.ambientOn') : I18n.t('top.ambientOff');
    document.getElementById('btn-sound').textContent = AudioFX.sfxEnabled ? I18n.t('top.sfxOn') : I18n.t('top.sfxOff');
    document.getElementById('btn-rules').textContent = I18n.t('top.rules');
    document.getElementById('btn-new-game').textContent = I18n.t('top.newGame');

    document.getElementById('lbl-tackles').textContent = I18n.t('hud.tackles');
    document.getElementById('lbl-bait').textContent = I18n.t('hud.bait');
    document.getElementById('lbl-keepnet').textContent = I18n.t('hud.keepnet');
    document.getElementById('lbl-pts-keepnet').textContent = I18n.t('hud.ptsShort');
    document.getElementById('lbl-wallet').textContent = I18n.t('hud.wallet');
    document.getElementById('lbl-best').textContent = I18n.t('hud.best');
    document.getElementById('lbl-pts-best').textContent = I18n.t('hud.ptsShort');

    var activeWater = state.phase === 'SETUP' ? state.setupWaterId : state.waterId;
    var zReeds = document.getElementById('svg-z-reeds');
    var zDrop = document.getElementById('svg-z-drop');
    var zDeep = document.getElementById('svg-z-deep');
    var tickSix = document.getElementById('svg-tick-txt-6');
    if (zReeds) zReeds.textContent = getZone('reeds', activeWater).name;
    if (zDrop) zDrop.textContent = getZone('drop', activeWater).name;
    if (zDeep) zDeep.textContent = getZone('deep', activeWater).name;
    if (tickSix) tickSix.textContent = I18n.t('svg.d6');

    document.getElementById('quests-title').textContent = I18n.t('hud.questsTitle');
    document.getElementById('keepnet-title').textContent = I18n.t('hud.keepnetTitle');
    document.getElementById('tab-keepnet-each').textContent = I18n.t('ui.viewEach');
    document.getElementById('tab-keepnet-species').textContent = I18n.t('ui.viewSpecies');
    document.getElementById('tab-keepnet-zone').textContent = I18n.t('ui.viewZone');
    document.getElementById('zone-stats-title').textContent = I18n.t('ui.zoneStatsTitle');
    document.getElementById('log-title').textContent = I18n.t('hud.logTitle');
    document.getElementById('rules-title').textContent = I18n.t('rulesTitle');
    document.getElementById('rules-body').innerHTML = I18n.t('rulesHtml');
  }

  function updateHeaderAndHud() {
    applyStaticI18n();
    var dp = getDaypartObj();
    var nightMoon = Challenges ? Challenges.getCurrentMoonPhase(state) : null;
    var isEvening = nightMoon ? true : (dp ? dp.eveningAudio : (state.hour >= 5)), weather = getCurrentWeather();
    var bodyCls = nightMoon === 'moonless' ? 'time-moonless' : (nightMoon === 'moonlit' ? 'time-night' : (dp ? dp.bodyClass : (isEvening ? 'time-evening' : 'time-morning')));
    document.body.classList.toggle('time-morning', bodyCls === 'time-morning');
    document.body.classList.toggle('time-day', bodyCls === 'time-day');
    document.body.classList.toggle('time-evening', bodyCls === 'time-evening');
    document.body.classList.toggle('time-night', bodyCls === 'time-night' || bodyCls === 'time-moonless');
    document.body.classList.toggle('time-moonless', bodyCls === 'time-moonless');
    document.body.classList.toggle('water-river', state.phase !== 'SETUP' && state.waterId === 'river');
    document.body.classList.toggle('water-ice', state.phase !== 'SETUP' && state.waterId === 'ice');
    document.body.classList.toggle('water-sea', state.phase !== 'SETUP' && state.waterId === 'sea');
    ['calm', 'breeze', 'fog', 'wind', 'rain', 'storm'].forEach(function (id) {
      document.body.classList.toggle('weather-' + id, state.phase !== 'SETUP' && weather.id === id);
    });

    var isPlaying = state.phase !== 'SETUP';
    document.getElementById('turn-badge').classList.toggle('hidden', !isPlaying);
    document.getElementById('weather-badge').classList.toggle('hidden', !isPlaying);
    document.getElementById('btn-new-game').classList.toggle('hidden', !isPlaying);
    document.getElementById('hud-panel').classList.toggle('hidden', !isPlaying);
    document.getElementById('quests-panel').classList.toggle('hidden', !(isPlaying && state.mode === 'campaign' && state.quests.length));
    syncCollapsiblePanelsDom();
    if (!isPlaying) {
      document.getElementById('catch-count-badge').textContent = I18n.t('hud.fishCount', { n: 0 });
      var setupCatchEl = document.getElementById('catch-list');
      if (setupCatchEl) {
        setupCatchEl.className = 'catch-list empty-note';
        setupCatchEl.textContent = I18n.t('hud.keepnetEmpty');
      }
      var setupStatsEl = document.getElementById('zone-stats-list');
      if (setupStatsEl) setupStatsEl.innerHTML = Stats.renderZoneStatsHtml(null, state.setupWaterId, I18n, Waters);
      return;
    }

    document.getElementById('time-of-day-icon').textContent = nightMoon === 'moonlit' ? '🌕' : (nightMoon === 'moonless' ? '🌑' : (dp ? dp.icon : (isEvening ? '🌇' : '🌅')));
    var dpPrefix = dp ? (I18n.t('ui.dp_' + dp.id) + ' • ') : '';
    var dayPart = state.mode === 'campaign' ? I18n.t('top.dayPrefix', { day: state.day }) : '';
    document.getElementById('hour-label').textContent = dpPrefix + dayPart + I18n.t('top.hour', { hour: state.hour, max: getMaxHours() });
    var active = getActivePlayer();
    document.getElementById('active-player-label').textContent = active ? active.name : '';
    document.getElementById('weather-badge').textContent = weather.icon + ' ' + weather.name;

    document.getElementById('hud-players').innerHTML = state.players.map(function (p, i) {
      var cls = 'player-chip' + (i === state.activePlayerIdx && state.phase !== 'GAME_OVER' ? ' active' : '') + (p.tackles <= 0 ? ' eliminated' : '');
      return '<span class="' + cls + '">' + escapeHtml(p.name) + ': <strong>' + p.totalPoints + '</strong> ' + I18n.t('hud.ptsShort') + ' (' + p.tackles + '🪝)</span>';
    }).join('');

    if (active) {
      document.getElementById('hud-tackles').textContent = active.tackles > 0 ? '🪝'.repeat(active.tackles) : '0';
      var baitIcons = (active.bait > 0 ? '🌾'.repeat(active.bait) : '') + (active.baitIce > 0 ? '🪱'.repeat(active.baitIce) : '') + (active.baitSea > 0 ? '🦐'.repeat(active.baitSea) : '');
      document.getElementById('hud-bait').textContent = baitIcons || '0';
      document.getElementById('hud-points').textContent = String(active.totalPoints);
      document.getElementById('hud-coins').textContent = String(active.coins);
    }
    document.getElementById('hud-coins-wrap').classList.toggle('hidden', state.mode !== 'campaign');
    document.getElementById('hud-best-wrap').classList.toggle('hidden', state.players.length > 1);
    document.getElementById('hud-best').textContent = String(loadSoloBest());

    if (state.mode === 'campaign' && state.quests.length) {
      document.getElementById('quests-day-badge').textContent = I18n.t('hud.dayLabel', { day: state.day });
      document.getElementById('quests-list').innerHTML = state.quests.map(function (q) {
        var def = Data.getQuestDef(q.id, state.waterId), done = def && def.check(state.dayStats);
        var sc = (def && def.scope) || q.scope || 'any';
        var scLabel = sc === 'lake' ? I18n.t('ui.scopeLake') : sc === 'river' ? I18n.t('ui.scopeRiver') : sc === 'ice' ? I18n.t('ui.scopeIce') : sc === 'sea' ? I18n.t('ui.scopeSea') : I18n.t('ui.scopeAny');
        return '<div class="quest-item' + (done ? ' done' : '') + '"><strong>' + (done ? '✅ ' : '◻️ ') + escapeHtml(def ? def.title : q.id) + ' (+' + q.reward + ' 🪙)</strong><div><span class="quest-scope-badge">' + escapeHtml(scLabel) + '</span>' + escapeHtml(def ? def.desc : '') + '</div></div>';
      }).join('');
    }

    document.querySelectorAll('#keepnet-tabs .keepnet-tab').forEach(function (btn) {
      btn.classList.toggle('active', btn.getAttribute('data-keepnet-view') === state.keepnetView);
    });

    var catches = active ? active.catchList : [];
    document.getElementById('catch-count-badge').textContent = I18n.t('hud.fishCount', { n: catches.length });
    var catchListEl = document.getElementById('catch-list');
    if (!catches.length) {
      catchListEl.className = 'catch-list empty-note';
      catchListEl.textContent = I18n.t('hud.keepnetEmpty');
    } else {
      catchListEl.className = 'catch-list';
      catchListEl.innerHTML = Stats.renderKeepnetHtml(active, state.keepnetView, { I18n: I18n, Waters: Waters });
    }
    var zoneStatsEl = document.getElementById('zone-stats-list');
    if (zoneStatsEl) {
      zoneStatsEl.innerHTML = Stats.renderZoneStatsHtml(active, state.waterId, I18n, Waters);
    }
    document.getElementById('event-log').innerHTML = state.logs.map(function (item) {
      var msg = item.key ? I18n.t('logs.' + item.key, formatLogVars(item.vars || {})) : item.text;
      return '<li class="log-' + item.kind + '">' + escapeHtml(msg) + '</li>';
    }).join('');
    syncCollapsiblePanelsDom();
  }

  function updatePondSvg() {
    var sun = document.getElementById('svg-sun'), rod = document.getElementById('svg-rod');
    var line = document.getElementById('svg-line'), bobber = document.getElementById('svg-bobber');
    var fishMarker = document.getElementById('svg-fish-marker'), fishQ = document.getElementById('svg-fish-q');
    var statusPill = document.getElementById('pond-status-pill');
    var fogLayer = document.getElementById('svg-fog-layer'), rainLayer = document.getElementById('svg-rain-layer');

    var dp = getDaypartObj(), nightMoon = Challenges ? Challenges.getCurrentMoonPhase(state) : null;
    var isEvening = nightMoon ? true : (dp ? dp.eveningAudio : (state.hour >= 5)), weather = getCurrentWeather(), wId = weather.id, zone = getCurrentZone();
    var sunCx = nightMoon ? '760' : (dp ? (dp.id === 'dawn' ? '220' : dp.id === 'day' ? '520' : dp.id === 'night' ? '760' : '780') : (isEvening ? '780' : '760'));
    var sunY = nightMoon ? '38' : (dp ? (dp.id === 'dawn' ? '68' : dp.id === 'day' ? '28' : dp.id === 'night' ? '38' : '78') : (isEvening ? '78' : '48'));
    var sunColor = nightMoon === 'moonlit' ? '#e2eafc' : (dp ? (dp.id === 'night' ? '#e2eafc' : dp.id === 'day' ? '#fff3b0' : dp.id === 'evening' ? '#ff7b54' : '#ffd166') : (isEvening ? '#ff7b54' : '#ffd166'));
    var sunOp = (nightMoon === 'moonless') ? '0' : ((state.phase !== 'SETUP' && (wId === 'rain' || wId === 'storm' || wId === 'fog')) ? '0.2' : '0.9');
    sun.setAttribute('cx', sunCx);
    sun.setAttribute('cy', sunY);
    sun.setAttribute('fill', sunColor);
    sun.setAttribute('opacity', sunOp);
    var starsEl = document.getElementById('svg-stars'), moonGlowEl = document.getElementById('svg-moon-glow'), moonPathEl = document.getElementById('svg-moon-path'), lampEl = document.getElementById('svg-headlamp-beam'), glareEl = document.getElementById('svg-glare-overlay'), midgesEl = document.getElementById('svg-midges-overlay');
    if (starsEl) starsEl.classList.toggle('hidden', !nightMoon);
    if (moonGlowEl) moonGlowEl.classList.toggle('hidden', nightMoon !== 'moonlit');
    if (moonPathEl) moonPathEl.classList.toggle('hidden', nightMoon !== 'moonlit');
    var activeHz = (state.phase === 'REEL' && state.fight) ? state.fight.extremeHazard : state.lastExtremeHazard;
    var hzVisible = !!(Challenges && Challenges.isExtremeMode(state) && activeHz && state.phase !== 'SETUP' && state.phase !== 'SHOP' && state.phase !== 'DAY_END' && state.phase !== 'GAME_OVER');
    if (glareEl) {
      glareEl.classList.toggle('hidden', !(hzVisible && activeHz.glareVisual));
    }
    if (midgesEl) {
      midgesEl.classList.toggle('hidden', !(hzVisible && activeHz.midgesVisual));
    }
    fogLayer.classList.toggle('hidden', state.phase === 'SETUP' || wId !== 'fog');
    rainLayer.classList.toggle('hidden', state.phase === 'SETUP' || (wId !== 'rain' && wId !== 'storm'));

    var activeP = getActivePlayer();
    var activeWater = state.phase === 'SETUP' ? state.setupWaterId : state.waterId;
    var onBoatNow = state.phase === 'SETUP' ? ((state.setupMode === 'quick' || state.setupMode === 'short') && state.setupBoat && state.setupWaterId !== 'ice') : isBoatEffective(activeP);
    var pondSvg = document.getElementById('pond-svg');
    var canDragBoat = state.phase === 'SETUP'
      ? ((state.setupMode === 'quick' || state.setupMode === 'short') && state.setupWaterId !== 'ice')
      : ((state.phase === 'CAST' || state.phase === 'SHOP') && state.waterId !== 'ice');
    if (pondSvg) pondSvg.classList.toggle('boat-draggable', canDragBoat);
    var zoneHitsEl = document.getElementById('svg-zone-hitboxes');
    if (zoneHitsEl) zoneHitsEl.classList.toggle('hidden', state.phase !== 'CAST');
    var seaDecorEl = document.getElementById('svg-sea-decor'), iceSheetEl = document.getElementById('svg-ice-sheet'), reedsEl = document.getElementById('svg-reeds');
    var reefRocksEl = document.getElementById('svg-reef-rocks'), activeZoneHighlightEl = document.getElementById('svg-active-zone-highlight');
    if (seaDecorEl) seaDecorEl.classList.toggle('hidden', activeWater !== 'sea');
    if (reefRocksEl) reefRocksEl.classList.toggle('hidden', activeWater !== 'sea');
    if (iceSheetEl) iceSheetEl.classList.toggle('hidden', activeWater !== 'ice');
    if (reedsEl) reedsEl.setAttribute('opacity', activeWater === 'ice' ? '0.45' : '1');

    var layout = getScaleLayout(activeWater, activeP, zone, state.fight, weather, onBoatNow);
    var isAnchoredNow = (state.phase === 'REEL' && state.fight) ? !!state.fight.boatAnchoredInFight : !!(activeP && activeP.boatAnchored && !activeP.boatGrounded);
    if (lampEl) {
      var lampShow = !!(nightMoon && activeP && ((state.phase === 'CAST' || state.phase === 'SHOP' || state.phase === 'MIDDAY') ? (activeP.headlampOn && activeP.headlampCharge > 0) : state.turnLampActive));
      lampEl.classList.toggle('hidden', !lampShow);
      var lx = (onBoatNow ? 178 + layout.boatDx : 68);
      lampEl.setAttribute('points', lx + ',78 ' + (lx + 262) + ',96 ' + (lx + 262) + ',152');
    }
    var shoreEl = document.getElementById('svg-angler-shore'), boatEl = document.getElementById('svg-boat'), leakEl = document.getElementById('svg-boat-leak'), anchorVisEl = document.getElementById('svg-anchor-visual');
    if (shoreEl) shoreEl.classList.toggle('hidden', onBoatNow);
    if (boatEl) {
      boatEl.classList.toggle('hidden', !onBoatNow);
      var boatTf = [];
      if (onBoatNow && layout.boatDx) boatTf.push('translate(' + layout.boatDx + ', 0)');
      if (onBoatNow && layout.boatTilt) boatTf.push('rotate(' + layout.boatTilt + ' 174 108)');
      boatEl.setAttribute('transform', boatTf.join(' '));
      var bSpecSvg = (state.phase === 'SETUP' && Data && Data.getBoatSpec) ? Data.getBoatSpec(state.setupBoatType || 'gear_boat') : getActiveBoatSpec(activeP);
      var hullEl = document.getElementById('svg-boat-hull'), rimEl = document.getElementById('svg-boat-rim');
      if (hullEl && bSpecSvg) hullEl.setAttribute('fill', bSpecSvg.hullFill);
      if (rimEl && bSpecSvg) rimEl.setAttribute('fill', bSpecSvg.rimFill);
    }
    if (leakEl) leakEl.classList.toggle('hidden', !(onBoatNow && activeP && activeP.boatDamage > 0));
    if (anchorVisEl) anchorVisEl.classList.toggle('hidden', !(onBoatNow && isAnchoredNow));

    var distMarkersEl = document.getElementById('svg-distance-markers');
    if (distMarkersEl) distMarkersEl.classList.toggle('scale-drifted', !!layout.scaleShifted);
    for (var ti = 0; ti < layout.tickXs.length; ti++) {
      var tx = layout.tickXs[ti];
      var tl = document.getElementById('svg-tick-line-' + ti);
      var tt = document.getElementById('svg-tick-txt-' + ti);
      if (tl) { tl.setAttribute('x1', String(tx)); tl.setAttribute('x2', String(tx)); }
      if (tt) tt.setAttribute('x', String(tx));
    }

    var showActiveZone = !!(zone && (state.phase === 'BAIT_DROP' || state.phase === 'BITE' || state.phase === 'REEL'));
    if (activeZoneHighlightEl) {
      activeZoneHighlightEl.classList.toggle('hidden', !showActiveZone);
      if (showActiveZone && ZONE_X[zone.id]) {
        activeZoneHighlightEl.setAttribute('x', String(ZONE_X[zone.id] - 65));
      }
    }
    ['reeds', 'drop', 'deep'].forEach(function (zid) {
      var lbl = document.getElementById('svg-z-' + zid);
      if (lbl) lbl.classList.toggle('active-zone', showActiveZone && zone.id === zid);
    });

    var dist = 3, tension = 0, maxT = getMaxTension(activeP);
    if (state.phase === 'REEL' && state.fight) { dist = Math.min(6, Math.max(0, state.fight.distance)); tension = state.fight.tension; }
    else if (zone) { dist = getStartDistance(zone, weather, onBoatNow, activeP); }

    var targetX = layout.tickXs[dist] || 505, bend = Math.min(28, tension * 2.6);
    var boatShiftX = onBoatNow ? layout.boatDx : 0;
    var rodBaseX = (onBoatNow ? 178 + boatShiftX : 68), rodBaseY = onBoatNow ? 94 : 90;
    var ctrlX = (onBoatNow ? 222 + boatShiftX : 125), tipX = (onBoatNow ? 275 + boatShiftX : 185) - bend * 0.5, tipY = (onBoatNow ? 60 : 56) + bend;
    rod.setAttribute('d', 'M' + rodBaseX + ',' + rodBaseY + ' Q' + ctrlX + ',' + (62 + bend * 0.4) + ' ' + tipX + ',' + tipY);
    var lineSagY = state.phase === 'REEL' ? Math.max(95, 148 - tension * 5) : 112;
    line.setAttribute('d', 'M' + tipX + ',' + tipY + ' Q' + ((tipX + targetX) / 2) + ',' + lineSagY + ' ' + targetX + ',' + (state.phase === 'REEL' ? 152 : 108));
    line.classList.toggle('line-taut', tension >= maxT - 5 && tension < maxT - 2);
    line.classList.toggle('line-danger', tension >= maxT - 2);

    bobber.style.setProperty('--bx', targetX + 'px');
    bobber.setAttribute('transform', 'translate(' + targetX + ', 108)');
    bobber.classList.toggle('bobber-nibble', state.phase === 'BITE' && state.biteSubphase === 'nibble');
    bobber.classList.toggle('hidden', state.phase === 'REEL' || state.phase === 'SHOP' || state.phase === 'MIDDAY');
    fishMarker.classList.toggle('hidden', state.phase !== 'REEL');
    fishMarker.setAttribute('transform', 'translate(' + targetX + ', 152)');
    if (fishQ) fishQ.classList.toggle('hidden', !(state.mystery && !state.mystery.identified));

    var mw = getMorningWeather();
    if (state.phase === 'SETUP') statusPill.textContent = I18n.t('svg.statusSetup');
    else if (state.phase === 'SHOP') statusPill.textContent = I18n.t('svg.statusShop', { day: state.day, icon: mw.icon, weather: mw.name });
    else if (state.phase === 'MIDDAY') statusPill.textContent = I18n.t('ui.middayTitle');
    else if (state.phase === 'CAST') statusPill.textContent = I18n.t('svg.statusCast', { icon: weather.icon, weather: weather.name });
    else if (state.phase === 'BAIT_DROP') statusPill.textContent = I18n.t('svg.statusBaitDrop');
    else if (state.phase === 'BITE') statusPill.textContent = state.biteSubphase === 'nibble' ? I18n.t('svg.statusNibble') : I18n.t('svg.statusHooked');
    else if (state.phase === 'REEL' && state.fight) statusPill.textContent = I18n.t('svg.statusReel', { fish: getDisplayFishTitle(), dist: state.fight.distance, tension: state.fight.tension, maxT: maxT });
    else if (state.phase === 'TURN_RESULT' && state.turnSummary) statusPill.textContent = I18n.t('logs.' + state.turnSummary.titleKey, formatLogVars(state.turnSummary.vars));
    else if (state.phase === 'DAY_END') statusPill.textContent = I18n.t('svg.statusDayEnd', { day: state.day });
    else if (state.phase === 'GAME_OVER') statusPill.textContent = I18n.t('svg.statusGameOver');
  }

  function renderWaterSelector(selectedId, actionName) {
    return '<div style="margin-bottom:6px;font-weight:600;font-size:0.9rem;">' + I18n.t('ui.waterLabel') + '</div><div class="water-selector">' +
      ['lake', 'river', 'ice', 'sea'].map(function (id) {
        var wb = Waters.getWaterbody(id);
        return '<button type="button" class="water-card' + (selectedId === id ? ' selected' : '') + '" data-action="' + actionName + '" data-water="' + id + '">' +
          '<strong>' + wb.icon + ' ' + escapeHtml(wb.name) + '</strong><small>' + escapeHtml(wb.desc) + '</small></button>';
      }).join('') + '</div>';
  }

  function renderSetupPhase() {
    var saved = loadCampaignSave();
    var modeTabs = '<div class="mode-tabs">' +
      '<button type="button" class="mode-tab' + (state.setupMode === 'campaign' ? ' selected' : '') + '" data-action="set-mode" data-mode="campaign">' + I18n.t('ui.modeCampaign') + '</button>' +
      '<button type="button" class="mode-tab' + (state.setupMode === 'quick' ? ' selected' : '') + '" data-action="set-mode" data-mode="quick">' + I18n.t('ui.modeQuick') + '</button>' +
      '<button type="button" class="mode-tab' + (state.setupMode === 'short' ? ' selected' : '') + '" data-action="set-mode" data-mode="short">' + I18n.t('ui.modeShort') + '</button></div>';
    var diffHtml = Challenges ? Challenges.renderDifficultySetupHtml(state, I18n) : '';

    if (state.setupMode === 'campaign') {
      var selWb = Waters.getWaterbody(state.setupWaterId);
      var contBtn = saved && saved.player ? '<button type="button" class="btn btn-amber btn-lg" data-action="continue-campaign">' + I18n.t('ui.continueSeasonBtn', { name: escapeHtml(saved.player.name), day: saved.day, coins: saved.player.coins }) + '</button>' : '';
      return '<h2 class="phase-title">' + I18n.t('ui.setupCampaignTitle') + '</h2>' + modeTabs +
        '<p class="phase-lead">' + I18n.t('ui.setupCampaignLead', { water: selWb.icon + ' ' + escapeHtml(selWb.name) }) + '</p>' +
        renderWaterSelector(state.setupWaterId, 'set-setup-water') +
        diffHtml +
        '<div class="player-inputs"><label class="input-field">' + I18n.t('ui.anglerNameLabel') + '<input type="text" maxlength="18" data-player-input="0" value="' + escapeHtml(state.setupNames[0]) + '"></label></div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px;"><button type="button" class="btn btn-primary btn-lg" data-action="start-campaign">' + I18n.t('ui.startSeasonBtn') + '</button>' + contBtn + '</div>';
    }
    var countBtns = [1, 2, 3, 4].map(function (n) {
      var label = n === 1 ? I18n.t('ui.soloPill') : I18n.t('ui.playersPill', { n: n });
      return '<button type="button" class="count-pill' + (state.setupCount === n ? ' selected' : '') + '" data-action="set-count" data-count="' + n + '">' + label + '</button>';
    }).join('');
    var inputs = '';
    for (var i = 0; i < state.setupCount; i++) inputs += '<label class="input-field">' + I18n.t('ui.anglerSlot', { n: i + 1 }) + '<input type="text" maxlength="18" data-player-input="' + i + '" value="' + escapeHtml(state.setupNames[i]) + '"></label>';
    var boatSetup = '<div class="boat-bar"><span><strong>' + I18n.t('ui.boatBonusBadge') + '</strong></span>' +
      '<div class="boat-toggle-group">' +
      '<button type="button" class="lure-pill' + (!state.setupBoat ? ' selected' : '') + '" data-action="set-setup-boat" data-boat="0">' + I18n.t('ui.fromShore') + '</button>' +
      '<button type="button" class="lure-pill' + (state.setupBoat ? ' selected' : '') + '" data-action="set-setup-boat" data-boat="1">' + I18n.t('ui.fromBoat') + '</button></div></div>';
    if (state.setupBoat) {
      var curBt = state.setupBoatType || 'gear_boat';
      boatSetup += '<div class="boat-bar"><span><strong>' + I18n.t('ui.setupBoatTypeLabel') + '</strong></span><div class="boat-toggle-group">' +
        BOAT_IDS.map(function (bid) {
          var bi = Data.getShopItem(bid);
          return '<button type="button" class="lure-pill' + (curBt === bid ? ' selected' : '') + '" data-action="set-setup-boat-type" data-boat-type="' + bid + '">' + escapeHtml(bi ? bi.name : bid) + '</button>';
        }).join('') + '</div></div>';
    }
    var isShort = state.setupMode === 'short';
    var dpHtml = (isShort && Challenges) ? Challenges.renderDaypartSetupHtml(state.setupDaypart, I18n, state.setupDifficulty === 'extreme') : '';
    return '<h2 class="phase-title">' + I18n.t(isShort ? 'ui.setupShortTitle' : 'ui.setupQuickTitle') + '</h2>' + modeTabs +
      '<p class="phase-lead">' + I18n.t(isShort ? 'ui.setupShortLead' : 'ui.setupQuickLead') + '</p>' +
      renderWaterSelector(state.setupWaterId, 'set-setup-water') +
      dpHtml +
      (state.setupWaterId === 'ice' ? '' : boatSetup) +
      diffHtml +
      '<div class="setup-players-count">' + countBtns + '</div><div class="player-inputs">' + inputs + '</div>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="' + (isShort ? 'start-short' : 'start-game') + '">' + I18n.t(isShort ? 'ui.startShortBtn' : 'ui.startQuickBtn') + '</button>';
  }

  function renderLineWearControls(p) {
    if (!p || (!p.lineWear && !p.lineStress)) return '';
    var stressTag = p.lineStress ? (' (+' + p.lineStress + ')') : '';
    var btn = '<button type="button" class="btn btn-sm btn-amber" data-action="replace-line"' + (p.tackles < 2 ? ' disabled' : '') + '>' + I18n.t('ui.replaceLineBtn') + '</button>';
    return '<div class="line-wear-bar"><span><strong>' + I18n.t('ui.lineWearBadge', { w: p.lineWear || 0, maxT: getMaxTension(p), stress: stressTag }) + '</strong></span>' + btn + '</div>';
  }

  function renderBoatStatusControls(p) {
    if (!p || state.mode !== 'campaign') return '';
    var hasBoat = hasBoatAccess(p);
    var insDays = p.insuranceDaysLeft || 0;
    if (!hasBoat && insDays <= 0) return '';
    var spec = getActiveBoatSpec(p), bid = getActiveBoatId(p);
    var bItem = Data.getShopItem(bid);
    var bName = bItem ? bItem.name : bid;
    var left = Math.max(0, spec.maxRepairs - (p.boatRepairsUsed || 0));
    var dmg = p.boatDamage || 0;
    var insBadge = insDays > 0
      ? ('<span class="badge">' + I18n.t('ui.insuranceActiveBadge', { days: insDays }) + '</span>')
      : ('<span class="badge">' + I18n.t('ui.insuranceNoneBadge') + '</span>');
    if (!hasBoat) {
      return '<div class="boat-hull-bar"><span>' + insBadge + '</span></div>';
    }
    var hullText = dmg > 0
      ? I18n.t('ui.boatHullMultiDamaged', { boat: escapeHtml(bName), dmg: dmg, maxHp: spec.maxDamage, left: left, maxRep: spec.maxRepairs })
      : (left <= 0 ? I18n.t('ui.boatNoRepairsLeft') : I18n.t('ui.boatHullMultiIntact', { boat: escapeHtml(bName), hp: spec.maxDamage, maxHp: spec.maxDamage, left: left, maxRep: spec.maxRepairs }));
    var btns = '';
    if (dmg > 0 && left > 0) {
      if ((p.boatPatches || 0) > 0) {
        btns += '<button type="button" class="btn btn-sm btn-primary" data-action="use-boat-patch">' + I18n.t('ui.usePatchBtn', { n: p.boatPatches }) + '</button>';
      }
      if (state.phase === 'SHOP' || state.phase === 'MIDDAY') {
        btns += '<button type="button" class="btn btn-sm btn-amber" data-action="repair-boat-shop"' + (p.coins < 3 ? ' disabled' : '') + '>' + I18n.t('ui.repairBoatShopBtn') + '</button>';
      }
    }
    if (state.phase === 'SHOP' && hasPassive(p, bid) && (dmg > 0 || left <= 0)) {
      var repCost = bItem ? bItem.cost : 10;
      btns += '<button type="button" class="btn btn-sm btn-amber" data-action="buy-item" data-item="' + bid + '"' + (p.coins < repCost ? ' disabled' : '') + '>' + I18n.t('ui.buyNewBoatBtn', { cost: repCost }) + '</button>';
    }
    return '<div class="boat-hull-bar' + (dmg > 0 ? ' damaged' : '') + '"><span><strong>' + hullText + '</strong> ' + insBadge + '</span><div style="display:flex;gap:6px;flex-wrap:wrap;">' + btns + '</div></div>';
  }

  function renderCameraBreakControls(p) {
    if (!hasPassive(p, 'gear_camera')) return '';
    var batBtn = (p.cameraCharge < 4 && p.batteries > 0) ? '<button type="button" class="btn btn-sm btn-primary" data-action="use-battery">' + I18n.t('ui.useBatteryBtn', { n: p.batteries }) + '</button>' : '';
    var chgBtn = p.cameraCharge < 4 ? '<button type="button" class="btn btn-sm btn-amber" data-action="charge-camera"' + (p.coins < 1 ? ' disabled' : '') + '>' + I18n.t('ui.chargeAccBtn') + '</button>' : '';
    return '<div class="camera-bar"><span><strong>' + I18n.t('ui.cameraFullBadge', { chg: p.cameraCharge }) + '</strong></span><div style="display:flex;gap:8px;flex-wrap:wrap;">' + batBtn + chgBtn + '</div></div>';
  }

  function renderShopPhase() {
    var p = getActivePlayer(), mw = getMorningWeather(), ew = getEveningWeather(), allItems = Data.getShopItems();
    var echoForecast = hasPassive(p, 'gear_echo') ? I18n.t('ui.eveningEcho', { icon: ew.icon, name: escapeHtml(ew.name) }) : I18n.t('ui.eveningHidden');

    function renderGroup(groupKey, title, filterFn) {
      var groupItems = allItems.filter(filterFn);
      var ownedInGroup = 0;
      var cards = groupItems.map(function (item) {
        var owned = p.ownedGear.indexOf(item.id) !== -1;
        var equipped = item.slot !== 'passive' && p.equipped[item.slot] === item.id;
        var isWobblerOwned = item.id === 'lure_wobbler' && p.lures.lure_wobbler > 0;
        var isRentedBoat = item.type === 'boat_rent' && !!p.boatRentedToday;
        if (owned || isWobblerOwned || isRentedBoat) ownedInGroup += 1;
        var cls = 'shop-card' + (equipped ? ' equipped' : (owned || isWobblerOwned ? ' owned' : ''));
        var btnHtml = '';
        if (item.type === 'gear') {
          btnHtml = owned
            ? '<button type="button" class="btn btn-sm ' + (equipped ? 'btn-amber' : 'btn-primary') + '" data-action="equip-item" data-item="' + item.id + '">' + (equipped ? I18n.t('ui.equippedBtn') : I18n.t('ui.equipBtn')) + '</button>'
            : '<button type="button" class="btn btn-sm btn-primary" data-action="buy-item" data-item="' + item.id + '"' + (p.coins < item.cost ? ' disabled' : '') + '>' + I18n.t('ui.buyForBtn', { cost: item.cost }) + '</button>';
        } else if (item.type === 'passive') {
          var isBoatItem = BOAT_IDS.indexOf(item.id) !== -1;
          if (isBoatItem && owned) {
            var activeBId = getActiveBoatId(p);
            var bSt = (p.boatsState && p.boatsState[item.id]) || { damage: item.id === activeBId ? (p.boatDamage || 0) : 0, repairsUsed: item.id === activeBId ? (p.boatRepairsUsed || 0) : 0 };
            if (bSt.damage > 0 || bSt.repairsUsed > 0) {
              btnHtml = '<button type="button" class="btn btn-sm btn-amber" data-action="buy-item" data-item="' + item.id + '"' + (p.coins < item.cost ? ' disabled' : '') + '>' + I18n.t('ui.buyNewBoatBtn', { cost: item.cost }) + '</button>';
            } else if (activeBId === item.id) {
              btnHtml = '<span class="badge">' + I18n.t('ui.activeBoatTag') + '</span>';
            } else {
              btnHtml = '<button type="button" class="btn btn-sm btn-primary" data-action="select-boat" data-boat-id="' + item.id + '">' + I18n.t('ui.selectBoatBtn') + '</button>';
            }
          } else {
            btnHtml = owned ? '<span class="badge">' + I18n.t('ui.inBoxTag') + '</span>' : '<button type="button" class="btn btn-sm btn-primary" data-action="buy-item" data-item="' + item.id + '"' + (p.coins < item.cost ? ' disabled' : '') + '>' + I18n.t('ui.buyForBtn', { cost: item.cost }) + '</button>';
          }
        } else if (item.type === 'boat_rent') {
          var boatBlocked = hasAnyOwnedBoat(p) || !!p.boatRentedToday;
          btnHtml = boatBlocked
            ? '<span class="badge">' + I18n.t('ui.boatRentedTag') + '</span>'
            : '<button type="button" class="btn btn-sm btn-primary" data-action="buy-item" data-item="' + item.id + '"' + (p.coins < item.cost ? ' disabled' : '') + '>' + I18n.t('ui.rentBoatBtn', { cost: item.cost }) + '</button>';
        } else {
          var countNote = item.slot === 'lure' ? I18n.t('ui.inBoxCount', { n: p.lures[item.id] || 0 })
            : item.id === 'item_saver' ? I18n.t('ui.inBoxCount', { n: p.savers })
            : item.id === 'item_battery' ? I18n.t('ui.inBoxCount', { n: p.batteries })
            : item.id === 'item_patch' ? I18n.t('ui.inBoxCount', { n: p.boatPatches || 0 })
            : item.id === 'item_insurance' ? I18n.t('ui.nowCount', { n: p.insuranceDaysLeft || 0, max: 2 })
            : item.id === 'tackle_pack' ? I18n.t('ui.nowCount', { n: p.tackles, max: 5 })
            : item.id === 'bait_ice_pack' ? I18n.t('ui.nowCount', { n: p.baitIce || 0, max: 6 })
            : item.id === 'bait_sea_pack' ? I18n.t('ui.nowCount', { n: p.baitSea || 0, max: 6 })
            : I18n.t('ui.nowCount', { n: p.bait, max: 6 });
          var maxed = isWobblerOwned || (item.id === 'tackle_pack' && p.tackles >= 5) || (item.id === 'bait_pack' && p.bait >= 6) ||
            (item.id === 'bait_ice_pack' && (p.baitIce || 0) >= 6) || (item.id === 'bait_sea_pack' && (p.baitSea || 0) >= 6) ||
            (item.id === 'item_insurance' && (p.insuranceDaysLeft || 0) >= 2);
          btnHtml = '<span class="slot-status">' + countNote + '</span><button type="button" class="btn btn-sm btn-primary" data-action="buy-item" data-item="' + item.id + '"' + ((p.coins < item.cost || maxed) ? ' disabled' : '') + '>' + (isWobblerOwned ? I18n.t('ui.ownedTag') : I18n.t('ui.buyBtn', { cost: item.cost })) + '</button>';
        }
        return '<div class="' + cls + '"><div class="shop-card-top"><span>' + escapeHtml(item.name) + '</span><span class="badge">' + item.cost + ' 🪙</span></div>' +
          '<div class="shop-card-desc">' + escapeHtml(item.desc) + '</div><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' + btnHtml + '</div></div>';
      }).join('');
      var isCollapsed = !!(state.shopGroupsCollapsed && state.shopGroupsCollapsed[groupKey]);
      var ownedBadge = ownedInGroup > 0 ? ('<span class="badge badge-owned">✓ ' + ownedInGroup + '</span>') : '';
      var countBadge = '<span class="badge">' + I18n.t('ui.shopGroupItemsCount', { n: groupItems.length }) + '</span>';
      return '<section class="shop-group' + (isCollapsed ? ' is-collapsed' : '') + '" data-shop-group="' + groupKey + '">' +
        '<button type="button" class="shop-section-toggle" data-action="toggle-shop-group" data-group="' + groupKey + '" aria-expanded="' + (isCollapsed ? 'false' : 'true') + '">' +
        '<span class="shop-section-heading"><span class="collapse-chevron" aria-hidden="true">▾</span><span>' + title + '</span></span>' +
        '<span class="shop-section-meta">' + ownedBadge + countBadge + '</span></button>' +
        '<div class="shop-grid">' + cards + '</div></section>';
    }

    var shopToolbarHtml = '<div class="shop-groups-toolbar"><button type="button" class="btn btn-sm btn-ghost" data-action="toggle-all-shop-groups">' +
      (areAllShopGroupsCollapsed() ? I18n.t('ui.shopExpandAllBtn') : I18n.t('ui.shopCollapseAllBtn')) + '</button></div>';

    var shopQuestsHtml = state.quests.length ? ('<div class="shop-quests-box"><h3>' + I18n.t('ui.shopQuestsTitle') + '</h3><div class="shop-quests-grid">' +
      state.quests.map(function (q) {
        var def = Data.getQuestDef(q.id, state.waterId);
        var sc = (def && def.scope) || q.scope || 'any';
        var scLabel = sc === 'lake' ? I18n.t('ui.scopeLake') : sc === 'river' ? I18n.t('ui.scopeRiver') : sc === 'ice' ? I18n.t('ui.scopeIce') : sc === 'sea' ? I18n.t('ui.scopeSea') : I18n.t('ui.scopeAny');
        return '<div class="quest-item"><strong>' + escapeHtml(def ? def.title : q.id) + ' (+' + q.reward + ' 🪙)</strong><div><span class="quest-scope-badge">' + escapeHtml(scLabel) + '</span>' + escapeHtml(def ? def.desc : '') + '</div></div>';
      }).join('') + '</div></div>') : '';

    return '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;"><h2 class="phase-title">' + I18n.t('ui.shopTitle', { day: state.day }) + '</h2>' +
      '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
      '<button type="button" class="btn btn-outline" data-action="save-exit-menu">' + I18n.t('ui.saveExitMenuBtn') + '</button>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="start-day">' + I18n.t('ui.goFishingBtn') + '</button></div></div>' +
      renderWaterSelector(state.waterId, 'set-shop-water') +
      shopQuestsHtml +
      '<div class="weather-banner"><div><strong>' + I18n.t('ui.morningLabel') + '</strong> ' + mw.icon + ' ' + escapeHtml(mw.name) + ' (' + escapeHtml(mw.desc) + ')' + echoForecast + '</div>' +
      '<div>' + I18n.t('ui.walletLabel') + ' <strong>' + p.coins + ' 🪙</strong></div></div>' +
      renderCameraBreakControls(p) +
      renderLineWearControls(p) +
      renderBoatStatusControls(p) +
      (Challenges ? Challenges.renderNightAndWardenBarsHtml(state, p, I18n, Waters) : '') +
      shopToolbarHtml +
      renderGroup('rods', I18n.t('ui.shopRods'), function (i) { return i.slot === 'rod'; }) +
      renderGroup('reels', I18n.t('ui.shopReels'), function (i) { return i.slot === 'reel'; }) +
      renderGroup('lines', I18n.t('ui.shopLines'), function (i) { return i.slot === 'line'; }) +
      renderGroup('boats', I18n.t('ui.shopBoats'), function (i) { return i.group === 'boat'; }) +
      renderGroup('protect', I18n.t('ui.shopProtection'), function (i) { return i.group === 'protect'; }) +
      renderGroup('misc', I18n.t('ui.shopMisc'), function (i) { return !i.group && (i.slot === 'passive' || i.slot === 'lure' || i.slot === 'consumable'); });
  }

  function renderMiddayPhase() {
    var p = getActivePlayer(), w = getCurrentWeather();
    return '<h2 class="phase-title">' + I18n.t('ui.middayTitle') + '</h2>' +
      '<p class="phase-lead">' + I18n.t('ui.middayLead', { weather: w.icon + ' ' + escapeHtml(w.name) }) + '</p>' +
      renderCameraBreakControls(p) +
      renderLineWearControls(p) +
      renderBoatStatusControls(p) +
      (Challenges ? Challenges.renderNightAndWardenBarsHtml(state, p, I18n, Waters) : '') +
      '<button type="button" class="btn btn-primary btn-lg" data-action="resume-evening">' + I18n.t('ui.middayResumeBtn') + '</button>';
  }

  function renderCastPhase() {
    var p = getActivePlayer(), weather = getCurrentWeather(), wb = Waters.getWaterbody(state.waterId);
    var curBaitType = state.selectedBaitType || 'standard';
    var curBaitCount = curBaitType === 'ice' ? (p.baitIce || 0) : curBaitType === 'sea' ? (p.baitSea || 0) : (p.bait || 0);
    if (curBaitCount <= 0) {
      if ((p.bait || 0) > 0) { curBaitType = 'standard'; curBaitCount = p.bait; state.selectedBaitType = 'standard'; }
      else if ((p.baitIce || 0) > 0) { curBaitType = 'ice'; curBaitCount = p.baitIce; state.selectedBaitType = 'ice'; }
      else if ((p.baitSea || 0) > 0) { curBaitType = 'sea'; curBaitCount = p.baitSea; state.selectedBaitType = 'sea'; }
    }
    var baitDisabled = curBaitCount <= 0 ? ' disabled' : '', baitChecked = state.useBait && curBaitCount > 0 ? ' checked' : '';
    var hasSpecBait = (p.baitIce || 0) > 0 || (p.baitSea || 0) > 0;
    var baitTypePills = !hasSpecBait ? '' : ('<div class="boat-toggle-group">' +
      '<button type="button" class="lure-pill' + (curBaitType === 'standard' ? ' selected' : '') + '" data-action="select-bait-type" data-bait-type="standard"' + ((p.bait || 0) <= 0 ? ' disabled' : '') + '>' + I18n.t('ui.baitStdPill', { n: p.bait || 0 }) + '</button>' +
      ((p.baitIce || 0) > 0 ? '<button type="button" class="lure-pill' + (curBaitType === 'ice' ? ' selected' : '') + '" data-action="select-bait-type" data-bait-type="ice">' + I18n.t('ui.baitIcePill', { n: p.baitIce }) + '</button>' : '') +
      ((p.baitSea || 0) > 0 ? '<button type="button" class="lure-pill' + (curBaitType === 'sea' ? ' selected' : '') + '" data-action="select-bait-type" data-bait-type="sea">' + I18n.t('ui.baitSeaPill', { n: p.baitSea }) + '</button>' : '') +
      '</div>');
    var lureKeys = ['none', 'lure_maggot', 'lure_boilie', 'lure_wobbler', 'lure_clonk', 'lure_balancer', 'lure_pilker'];
    var hasAnyLure = lureKeys.slice(1).some(function (k) { return p.lures[k] > 0; });
    var lureHtml = !hasAnyLure ? '' : '<div class="lure-bar"><span><strong>' + I18n.t('ui.lureLabel') + '</strong></span>' + lureKeys.map(function (k) {
      if (k !== 'none' && !p.lures[k]) return '';
      var cnt = k === 'none' ? '' : (k === 'lure_wobbler' ? ' (∞)' : ' (' + p.lures[k] + ')');
      return '<button type="button" class="lure-pill' + (state.activeLure === k ? ' selected' : '') + '" data-action="select-lure" data-lure="' + k + '">' + escapeHtml(I18n.t('lureShort.' + k)) + cnt + '</button>';
    }).join('') + '</div>';

    var camHtml = '';
    if (hasPassive(p, 'gear_camera')) {
      var camStateLabel = p.cameraCharge <= 0 ? I18n.t('ui.cameraDead') : (p.cameraOn ? I18n.t('ui.cameraToggleOn') : I18n.t('ui.cameraToggleOff'));
      var camBtn = '<button type="button" class="lure-pill' + (p.cameraOn && p.cameraCharge > 0 ? ' selected' : '') + '" data-action="toggle-camera"' + (p.cameraCharge <= 0 ? ' disabled' : '') + '>' + camStateLabel + '</button>';
      var batBtn = (p.batteries > 0 && p.cameraCharge < 4) ? '<button type="button" class="btn btn-sm btn-primary" data-action="use-battery">' + I18n.t('ui.useBatteryBtn', { n: p.batteries }) + '</button>' : '';
      camHtml = '<div class="camera-bar"><span><strong>' + I18n.t('ui.cameraLabel', { chg: p.cameraCharge }) + '</strong></span><div style="display:flex;gap:8px;align-items:center;">' + camBtn + batBtn + '</div></div>';
    }

    var boatBar = '';
    if (state.waterId === 'ice') {
      boatBar = '<div class="boat-bar"><span><strong>' + I18n.t('ui.iceRuleBadge') + '</strong></span></div>';
    } else {
      var boatStateBadge = '';
      if (isBoatEffective(p) && Challenges && Challenges.isBoatDriftEnabled(state)) {
        if (p.boatGrounded) boatStateBadge = ' <span class="anchor-grounded-badge">' + I18n.t('ui.boatGroundedBadge') + '</span>';
        else if (p.boatAnchored) boatStateBadge = ' <span class="anchor-active-badge">' + I18n.t('ui.anchorDownBadge') + '</span>';
        else boatStateBadge = ' <span class="anchor-drift-badge">' + I18n.t('ui.boatDriftingBadge', { drift: p.boatDriftSteps || 0 }) + '</span>';
      } else if (isBoatEffective(p) && p.boatAnchored) {
        boatStateBadge = ' <span class="anchor-active-badge">' + I18n.t('ui.anchorDownBadge') + '</span>';
      }
      if (state.mode === 'campaign' && (hasAnyOwnedBoat(p) || p.boatRentedToday)) {
        var activeBItem = Data.getShopItem(getActiveBoatId(p));
        var activeBLabel = activeBItem ? (' (' + escapeHtml(activeBItem.name) + ')') : '';
        boatBar = '<div class="boat-bar"><span><strong>' + I18n.t('ui.boatBonusBadge') + activeBLabel + '</strong>' + boatStateBadge + '</span>' +
          '<div class="boat-toggle-group">' +
          '<button type="button" class="lure-pill' + (!p.onBoat ? ' selected' : '') + '" data-action="toggle-boat" data-boat="0">' + I18n.t('ui.fromShore') + '</button>' +
          '<button type="button" class="lure-pill' + (p.onBoat ? ' selected' : '') + '" data-action="toggle-boat" data-boat="1">' + I18n.t('ui.fromBoat') + '</button></div></div>';
      } else if ((state.mode === 'quick' || state.mode === 'short') && p.onBoat) {
        boatBar = '<div class="boat-bar"><span><strong>' + I18n.t('ui.boatBonusBadge') + '</strong>' + boatStateBadge + '</span><span class="badge">' + I18n.t('ui.fromBoat') + '</span></div>';
      }
      if (isBoatEffective(p) && p.boatGrounded) {
        boatBar += '<div class="boat-hull-bar damaged"><span><strong>' + I18n.t('ui.boatGroundedBar') + '</strong></span>' +
          '<button type="button" class="btn btn-sm btn-primary" data-action="row-off-cast">' + I18n.t('ui.rowOffCastBtn') + '</button></div>';
      } else if (isBoatEffective(p) && (p.boatDriftSteps || 0) > 0) {
        boatBar += '<div class="boat-bar"><span>' + I18n.t('ui.scaleShiftedNote', { shift: p.boatDriftSteps }) + '</span></div>';
      }
      if (state.waterId === 'sea') {
        boatBar += '<div class="boat-bar"><span><strong>' + (isHighTide() ? I18n.t('ui.seaTideInBadge') : I18n.t('ui.seaTideOutBadge')) + '</strong></span></div>';
      }
    }
    var riverStanceBar = Challenges ? Challenges.renderRiverStanceGroupHtml(p, state.waterId, I18n, state) : '';

    var driftOn = !!(Challenges && Challenges.isBoatDriftEnabled(state));
    var zonesHtml = ['reeds', 'drop', 'deep'].map(function (id) {
      var z = getZone(id, state.waterId), d = getStartDistance(z, weather, isBoatEffective(p), p);
      var driftTag = (driftOn && (state.waterId === 'river' || state.waterId === 'sea') && isBoatEffective(p) && !p.boatAnchored && !p.boatGrounded && p.driftTargetZone === z.id) ? (' <span class="badge">' + I18n.t('ui.driftZoneBadge') + '</span>') : '';
      var presPen = Challenges ? Challenges.getPressurePenalty(p, z.id, Challenges.isHardModOn(state, 'pressure')) : 0;
      var presTag = presPen < 0 ? (' <span class="badge">' + I18n.t('ui.pressureBadge', { pen: presPen }) + '</span>') : '';
      return '<button type="button" class="zone-card" data-action="cast-zone" data-zone="' + z.id + '">' +
        '<div class="zone-title"><span>' + escapeHtml(z.name) + '</span><span class="badge">' + escapeHtml(z.subtitle) + '</span></div>' +
        '<div class="zone-meta"><span>' + I18n.t('ui.distMeta', { d: d }) + '</span><span>' + I18n.t('ui.waterMeta', { n: z.diceCount }) + '</span>' + driftTag + presTag + '</div>' +
        '<div class="zone-desc">' + escapeHtml(z.desc) + '</div></button>';
    }).join('');

    var protectIds = ['gear_glasses', 'gear_drogue', 'gear_icescoop', 'gear_waders', 'gear_mosqnet', 'gear_gloves'];
    var protectIcons = { gear_glasses: '🕶️', gear_drogue: '🪂', gear_icescoop: '🥄', gear_waders: '🥾', gear_mosqnet: '🦟', gear_gloves: '🧤' };
    var ownedProtect = protectIds.filter(function (gid) { return hasPassive(p, gid); });
    var protectStrip = !ownedProtect.length ? '' : ('<div class="protect-gear-strip">' + ownedProtect.map(function (gid) {
      var gi = Data.getShopItem(gid);
      return '<span class="gear-mini-pill">' + protectIcons[gid] + ' ' + escapeHtml(gi ? gi.name : gid) + '</span>';
    }).join('') + '</div>');

    return '<h2 class="phase-title">' + wb.icon + ' ' + escapeHtml(wb.name) + ' — ' + I18n.t('ui.castTitle', { name: escapeHtml(p.name) }) + '</h2>' +
      '<div class="weather-banner"><div><strong>' + weather.icon + ' ' + escapeHtml(weather.name) + ':</strong> ' + escapeHtml(weather.desc) + '</div>' +
      '<span class="badge">' + I18n.t('ui.lineStrengthBadge', { maxT: getMaxTension(p) }) + '</span></div>' +
      (Challenges ? Challenges.renderNightAndWardenBarsHtml(state, p, I18n, Waters) : '') +
      camHtml +
      protectStrip +
      renderLineWearControls(p) +
      renderBoatStatusControls(p) +
      boatBar +
      riverStanceBar +
      '<div class="bait-toggle-box"><label><input type="checkbox" data-action="toggle-bait"' + baitChecked + baitDisabled + '> ' + I18n.t('ui.baitToggle') + '</label>' +
      baitTypePills +
      '<span class="badge">' + I18n.t('ui.leftCount', { n: curBaitCount }) + '</span></div>' + lureHtml +
      '<p class="subtitle" style="margin:0 0 8px;">' + I18n.t('ui.svgCastBoatHint') + '</p>' +
      '<div class="zones-grid">' + zonesHtml + '</div>';
  }

  function renderBaitDropPhase() {
    var diceHtml = state.waterDice.map(function (d, i) {
      return renderDieHtml(d.face, 'die-water', 'selectable', null, 'data-action="drop-bait-die" data-idx="' + i + '"');
    }).join('');
    return '<h2 class="phase-title">' + I18n.t('ui.baitDropTitle') + '</h2><p class="phase-lead">' + I18n.t('ui.baitDropLead') + '</p>' +
      '<div class="dice-row">' + diceHtml + '</div><button type="button" class="btn btn-amber" data-action="drop-lowest-bait">' + I18n.t('ui.dropLowestBtn') + '</button>';
  }

  function renderBitePhase() {
    var p = getActivePlayer(), zone = getCurrentZone(), weather = getCurrentWeather(), hf = getHookedFish();
    var diceHtml = state.waterDice.map(function (d) { return renderDieHtml(d.face, 'die-water', d.rerolled ? 'rerolled' : '', null, ''); }).join('');
    var rawSum = state.waterDice.reduce(function (a, b) { return a + b.face; }, 0);
    var totalSum = rawSum + computeWaterBonus(p, zone, weather);
    var isId = state.mystery && state.mystery.identified;
    var fishTitle = getDisplayFishTitle();

    var cardHtml = '';
    if (hf) {
      if (isId) {
        var bKey = state.mystery.identifiedBy === 'easy' ? 'ui.identifiedEasyBadge' : 'ui.identifiedCamBadge';
        cardHtml = '<div class="result-banner"><h3>🐟 ' + escapeHtml(hf.name) + ' <span class="badge">' + I18n.t(bKey) + '</span></h3>' +
          '<p>' + I18n.t('ui.fishStats', { pts: hf.points, str: hf.strength, trait: escapeHtml(hf.traitText) }) + '</p></div>';
      } else {
        cardHtml = '<div class="result-banner mystery-card"><h3>' + escapeHtml(fishTitle) + '</h3>' +
          '<p>' + I18n.t('ui.fishStats', { pts: '?', str: hf.strength, trait: escapeHtml(I18n.t('ui.mysteryTraits')) }) + '</p></div>';
      }
    }

    if (state.biteSubphase === 'hooked' && hf) {
      return '<h2 class="phase-title">' + I18n.t('ui.hookedTitle') + '</h2><p class="phase-lead">' + I18n.t('ui.hookedLead', { sum: totalSum }) + '</p>' +
        '<div class="dice-row">' + diceHtml + '</div>' + cardHtml +
        '<button type="button" class="btn btn-primary btn-lg" data-action="begin-reel">' + I18n.t('ui.beginReelBtn') + '</button>';
    }
    var stT = getStrikeTarget(p, weather, zone), swT = getSwallowTarget(weather, p, zone);
    return '<h2 class="phase-title">' + I18n.t('ui.nibbleTitle') + '</h2><p class="phase-lead">' + I18n.t('ui.nibbleLead', { sum: totalSum }) + '</p>' +
      '<div class="dice-row">' + diceHtml + '</div>' + (isId ? cardHtml : '') +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:12px;">' +
      '<button type="button" class="btn btn-primary" data-action="bite-strike">' + I18n.t('ui.strikeBtn', { target: stT }) + '</button>' +
      '<button type="button" class="btn btn-amber" data-action="bite-wait">' + I18n.t('ui.waitBtn', { target: swT }) + '</button></div>';
  }

  function renderReelPhase() {
    var f = state.fight, p = getActivePlayer(), fish = getHookedFish(), weather = getCurrentWeather(), zone = getCurrentZone();
    var isId = state.mystery && state.mystery.identified;
    var previewMods = getRoundMods(p, weather, f, zone, fish, isId, true);
    var maxT = previewMods.maxTension, selectedAd = getSelectedDie();
    var minReel = (isId && fish.trait === 'bottom_heavy' && !previewMods.powerReel) ? 4 : 3;
    var allAssigned = f.anglerDice.every(function (d) { return !!d.assignment; });
    var tensPct = Math.min(100, Math.round((f.tension / maxT) * 100));
    var distPct = Math.min(100, Math.round((f.distance / MAX_DISTANCE) * 100));
    var rodMap = {}, dragMap = {}, reelList = [], anchorList = [], smoothList = [], freeDragList = [];

    f.anglerDice.forEach(function (ad) {
      if (!ad.assignment) return;
      if (ad.assignment.type === 'rod') rodMap[ad.assignment.fishDieId] = ad;
      else if (ad.assignment.type === 'drag') { if (ad.assignment.fishDieId != null) dragMap[ad.assignment.fishDieId] = ad; else freeDragList.push(ad); }
      else if (ad.assignment.type === 'reel') reelList.push(ad);
      else if (ad.assignment.type === 'anchor') anchorList.push(ad);
      else if (ad.assignment.type === 'smooth') smoothList.push(ad);
    });

    var fishSlotsHtml = f.fishDice.map(function (fd) {
      var rAd = rodMap[fd.id], dAd = dragMap[fd.id];
      var slotCls = 'fish-die-slot' + (rAd ? ' covered-rod' : dAd ? ' covered-drag' : '');
      var badge = (isId && !fd.glareHidden && fd.power > fd.face) ? ('=' + fd.power) : null, rightHtml = '';
      var effPow = isId ? fd.power : fd.face;
      if (rAd) {
        var isFeederExact = !rAd.blind && !fd.glareHidden && previewMods.feederAvailable && rAd.face === effPow + 1;
        var note = (rAd.blind || fd.glareHidden) ? '?' : ((rAd.face === effPow || isFeederExact) ? I18n.t('ui.exactNote') : (rAd.face > effPow ? I18n.t('ui.zeroTensNote') : I18n.t('ui.plusTensNote', { n: effPow - rAd.face })));
        rightHtml = '<span class="slot-status">' + note + '</span><button type="button" class="assigned-chip" data-action="unassign-die" data-id="' + rAd.id + '">' + I18n.t('ui.rodChip', { f: rAd.blind ? '?' : rAd.face }) + '</button>';
      } else if (dAd) {
        rightHtml = '<span class="slot-status">' + I18n.t('ui.draggedNote') + '</span><button type="button" class="assigned-chip" data-action="unassign-die" data-id="' + dAd.id + '">' + I18n.t('ui.dragChip', { f: dAd.blind ? '?' : dAd.face }) + '</button>';
      } else {
        rightHtml = '<button type="button" class="btn btn-sm btn-primary" data-action="assign-rod" data-fish-id="' + fd.id + '"' + (!selectedAd ? ' disabled' : '') + '>' + I18n.t('ui.rodBtn') + '</button>' +
          '<button type="button" class="btn btn-sm btn-ghost" data-action="assign-drag" data-fish-id="' + fd.id + '"' + ((!selectedAd || f.isCandle) ? ' disabled' : '') + '>' + I18n.t('ui.dragBtn') + '</button>';
      }
      var fishDieHtml = fd.glareHidden
        ? '<div class="die die-fish die-glare"><span>✨?</span></div>'
        : renderDieHtml(fd.face, 'die-fish', '', badge, '');
      return '<div class="' + slotCls + '">' + fishDieHtml + '<div class="fish-die-actions">' + rightHtml + '</div></div>';
    }).join('');

    var anglerDiceHtml = f.anglerDice.map(function (ad) {
      var cls = 'selectable' + (ad.fatigued ? ' fatigued' : '') + (ad.assignment ? ' assigned' : (selectedAd && selectedAd.id === ad.id ? ' selected' : ''));
      if (ad.blind) {
        var blindCls = ad.glare ? 'die-glare' : 'die-blind';
        var blindGlyph = ad.glare ? '✨?' : '?';
        return '<div class="die die-angler ' + blindCls + ' ' + cls + (state.animateRoll ? ' rolling' : '') + '" data-action="' + (ad.assignment ? 'unassign-die' : 'select-die') + '" data-id="' + ad.id + '"><span>' + blindGlyph + '</span></div>';
      }
      return renderDieHtml(ad.face, 'die-angler', cls, null, 'data-action="' + (ad.assignment ? 'unassign-die' : 'select-die') + '" data-id="' + ad.id + '"');
    }).join('');

    function chipsFor(list, label) {
      return !list.length ? '' : '<div class="assigned-chips">' + list.map(function (ad) {
        return '<button type="button" class="assigned-chip" data-action="unassign-die" data-id="' + ad.id + '">' + label + ' [' + (ad.blind ? '?' : ad.face) + '] ✕</button>';
      }).join('') + '</div>';
    }

    var hasBlind = f.anglerDice.some(function (ad) { return !!ad.blind; });
    var hasGlareFish = f.fishDice.some(function (fd) { return !!fd.glareHidden; });
    var maskedDice = hasBlind ? f.anglerDice.map(function (ad) { return ad.blind ? Object.assign({}, ad, { face: 3 }) : ad; }) : f.anglerDice;
    var previewFight = hasGlareFish ? Object.assign({}, f, {
      fishDice: f.fishDice.map(function (fd) { return fd.glareHidden ? Object.assign({}, fd, { face: 3, power: 3 }) : fd; })
    }) : f;
    var preview = calculateRoundOutcome(previewFight, maskedDice, previewMods);
    var fcCls = 'forecast-bar' + (preview.outcome === 'SNAP' || preview.outcome === 'ESCAPED' ? ' forecast-danger' : (preview.outcome === 'CAUGHT' ? ' forecast-win' : ''));
    var fcTag = preview.outcome === 'SNAP' ? I18n.t('ui.fcSnap') : preview.outcome === 'ESCAPED' ? I18n.t('ui.fcEscaped') : preview.outcome === 'CAUGHT' ? I18n.t('ui.fcCaught') : I18n.t('ui.fcContinue');
    var jigBtn = (p.equipped.rod === 'rod_jig' && !f.jigRerollUsed && selectedAd && !selectedAd.blind) ? '<button type="button" class="btn btn-sm btn-amber" data-action="jig-reroll">' + I18n.t('ui.jigRerollBtn', { f: selectedAd.face }) + '</button>' : '';

    var idBadge = isId ? (state.mystery.identifiedBy === 'easy' ? I18n.t('ui.identifiedEasyBadge') : state.mystery.identifiedBy === 'camera' ? I18n.t('ui.identifiedCamBadge') : I18n.t('ui.identifiedTraitBadge')) : '';
    var traitLine = isId ? escapeHtml(fish.traitText) : escapeHtml(I18n.t('ui.mysteryTraits'));
    var curWarn = (zone && zone.current) ? ('<div class="candle-warning">' + I18n.t('ui.waterCurrentBadge') + '</div>') : '';
    var backlashBanner = f.isBacklash ? ('<div class="candle-warning">' + I18n.t('ui.backlashWarn') + '</div>') : '';

    var anchorHtml = !previewMods.onBoat ? '' :
      (previewMods.boatGrounded ? '' : ('<button type="button" class="btn action-zone-btn" data-action="assign-anchor"' + (!(selectedAd && (selectedAd.blind || selectedAd.face >= 5) && !f.anchorUsed && !anchorList.length) ? ' disabled' : '') + '><span>' + I18n.t('ui.anchorZoneTitle') + ' <small>' + I18n.t('ui.anchorZoneSub') + '</small></span><span>→</span></button>' + chipsFor(anchorList, I18n.t('ui.anchorChip'))));

    var oarsList = [];
    f.anglerDice.forEach(function (ad) { if (ad.assignment && ad.assignment.type === 'oars') oarsList.push(ad); });
    var minOarsNeed = previewMods.hasWaders ? 3 : 4;
    var oarsSub = previewMods.hasWaders ? I18n.t('ui.oarsZoneWaders') : I18n.t('ui.oarsZoneSub');
    var oarsHtml = (!previewMods.onBoat || !previewMods.boatGrounded) ? '' :
      ('<button type="button" class="btn action-zone-btn" data-action="assign-oars"' + (!(selectedAd && (selectedAd.blind || selectedAd.face >= minOarsNeed) && !oarsList.length) ? ' disabled' : '') + '><span>' + I18n.t('ui.oarsZoneTitle') + ' <small>' + oarsSub + '</small></span><span>→</span></button>' + chipsFor(oarsList, I18n.t('ui.oarsChip', { f: '' }).replace(' []', '').replace(' [] ✕', '')));

    var weighAnchorBar = '';
    if (previewMods.onBoat) {
      var fightBoatBadge = p.boatGrounded
        ? '<span class="anchor-grounded-badge">' + I18n.t('ui.boatGroundedBadge') + '</span>'
        : f.boatAnchoredInFight
          ? '<span class="anchor-active-badge">' + I18n.t('ui.anchorDownBadge') + '</span>'
          : '<span class="anchor-drift-badge">' + I18n.t('ui.boatDriftingBadge', { drift: p.boatDriftSteps || 0 }) + '</span>';
      var weighBtn = (f.boatAnchoredInFight && !f.weighAnchorUsed && !p.boatGrounded)
        ? ('<button type="button" class="btn btn-sm btn-amber" data-action="weigh-anchor">' + I18n.t('ui.weighAnchorBtn') + '</button>')
        : '';
      weighAnchorBar = '<div class="boat-bar"><span>' + fightBoatBadge + '</span>' + weighBtn + '</div>';
    }

    var extremeBarHtml = (Challenges && Challenges.isExtremeMode(state) && f.extremeHazard)
      ? Challenges.renderExtremeHazardBarHtml(f.extremeHazard, p, state.waterId, !!f.boatAnchoredInFight, I18n, Waters)
      : '';

    return '<div class="fight-header"><div class="fish-identity"><h3>🐟 ' + escapeHtml(getDisplayFishTitle()) + ' <span class="badge">' + I18n.t('ui.roundBadge', { r: f.round }) + '</span>' + (idBadge ? ' <span class="badge">' + idBadge + '</span>' : '') + '</h3>' +
      '<p class="fish-trait-note">' + traitLine + ' • ' + I18n.t('ui.strengthInfo', { str: f.currentStrength }) + (hasPassive(p, 'gear_net') ? I18n.t('ui.longNetNote') : '') + '</p></div><span class="badge">' + (isId ? (fish.points + ' ' + I18n.t('hud.ptsShort')) : '?') + '</span></div>' +
      extremeBarHtml + weighAnchorBar + curWarn + backlashBanner + (f.isCandle ? '<div class="candle-warning">' + I18n.t('ui.candleWarn') + '</div>' : '') +
      '<div class="meters-grid"><div class="meter-box"><div class="meter-top"><span>' + I18n.t('ui.distMeter') + '</span><strong>' + f.distance + ' / 6</strong></div><div class="meter-bar"><div class="meter-fill distance-fill" style="width:' + distPct + '%"></div></div></div>' +
      '<div class="meter-box"><div class="meter-top"><span>' + I18n.t('ui.tensMeter', { maxT: maxT }) + '</span><strong>' + f.tension + ' / ' + maxT + '</strong></div><div class="meter-bar"><div class="meter-fill ' + (f.tension >= maxT - 3 ? 'tension-high' : 'tension-safe') + '" style="width:' + tensPct + '%"></div></div></div></div>' +
      '<div class="reel-columns"><div class="reel-subcard"><h4>' + I18n.t('ui.fishPullsTitle') + '</h4>' + fishSlotsHtml + '</div>' +
      '<div class="reel-subcard"><h4>' + I18n.t('ui.anglerDiceTitle') + '</h4><div class="dice-row">' + anglerDiceHtml + jigBtn + '</div><div class="action-zones">' +
      '<button type="button" class="btn action-zone-btn" data-action="assign-reel"' + (!(selectedAd && (selectedAd.blind || selectedAd.face >= minReel) && !f.isBacklash) ? ' disabled' : '') + '><span>' + I18n.t('ui.reelZoneTitle') + ' <small>' + I18n.t('ui.reelZoneSub', { min: minReel, step: previewMods.speedReel ? '1/2' : '1' }) + '</small></span><span>→</span></button>' + chipsFor(reelList, I18n.t('ui.reelChip')) +
      anchorHtml + oarsHtml +
      '<button type="button" class="btn action-zone-btn" data-action="assign-drag-auto"' + (!(selectedAd && !f.isCandle) ? ' disabled' : '') + '><span>' + I18n.t('ui.dragZoneTitle') + ' <small>' + I18n.t('ui.dragZoneSub', { relief: previewMods.dragRelief }) + '</small></span><span>→</span></button>' + chipsFor(freeDragList, I18n.t('ui.dragChip', { f: '' }).replace(' [] ✕', '')) +
      '<button type="button" class="btn action-zone-btn" data-action="assign-smooth"' + (!selectedAd ? ' disabled' : '') + '><span>' + I18n.t('ui.smoothZoneTitle') + ' <small>(' + (previewMods.noSmoothOnOne ? I18n.t('ui.smoothZoneSubNoOne') : I18n.t('ui.smoothZoneSub')) + ')</small></span><span>→</span></button>' + chipsFor(smoothList, I18n.t('ui.smoothChip')) +
      '</div>' + (!allAssigned ? '<button type="button" class="btn btn-sm btn-ghost" style="margin-top:8px;" data-action="fill-smooth">' + I18n.t('ui.fillSmoothBtn') + '</button>' : '') + '</div></div>' +
      '<div class="' + fcCls + '"><div><strong>' + I18n.t('ui.forecastPrefix') + '</strong> ' + I18n.t('ui.forecastBody', { d0: f.distance, d1: preview.newDistance, t0: f.tension, t1: preview.newTension, maxT: maxT }) + ' • <strong>' + fcTag + '</strong>' + (hasBlind ? I18n.t('ui.blindDieForecastNote') : '') + (hasGlareFish ? I18n.t('ui.glareForecastNote') : '') + '</div>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="commit-round"' + (!allAssigned ? ' disabled' : '') + '>' + I18n.t('ui.commitRoundBtn') + '</button></div>';
  }

  function renderTurnResultPhase() {
    var sum = state.turnSummary || { titleKey: 'quietTitle', textKey: 'quietPlain', vars: {}, opts: {} };
    var vars = formatLogVars(sum.vars || {});
    var title = I18n.t('logs.' + sum.titleKey, vars) + (sum.opts && sum.opts.saver ? I18n.t('logs.saverSuffix') : '');
    var text = I18n.t('logs.' + sum.textKey, vars);
    if (sum.opts && sum.opts.saver) text += I18n.t('logs.saverTextAdd');
    else if (sum.opts && sum.opts.tacklesLeft !== undefined) text += I18n.t('logs.tacklesLeft', { n: sum.opts.tacklesLeft });
    return '<div class="result-banner"><h2 class="phase-title">' + escapeHtml(title) + '</h2><p class="phase-lead">' + escapeHtml(text) + '</p></div>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="next-turn">' + I18n.t('ui.nextTurnBtn') + '</button>';
  }

  function renderDayEndPhase() {
    var ds = state.dayStats, p = getActivePlayer();
    var qHtml = ds.questRewards.length
      ? ('<p>' + I18n.t('ui.questsDone', { list: ds.questRewards.map(function (q) { var d = Data.getQuestDef(q.id, state.waterId); return '<strong>' + escapeHtml(d ? d.title : q.id) + ' (+' + q.reward + ' 🪙)</strong>'; }).join(', ') }) + '</p>')
      : ('<p>' + I18n.t('ui.questsNone') + '</p>');
    return '<div class="result-banner"><h2 class="phase-title">' + I18n.t('ui.dayEndTitle', { day: state.day }) + '</h2>' +
      '<p class="phase-lead">' + I18n.t('ui.dayEndLead', { cnt: ds.catches.length, pts: ds.points, coins: ds.earnedCoins, wallet: p.coins }) + '</p>' + qHtml + '</div>' +
      '<div style="display:flex;flex-wrap:wrap;gap:10px;">' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="next-day">' + I18n.t('ui.toNextShopBtn', { day: state.day + 1 }) + '</button>' +
      '<button type="button" class="btn btn-outline btn-lg" data-action="save-exit-menu">' + I18n.t('ui.saveExitMenuBtn') + '</button></div>';
  }

  function renderGameOverPhase() {
    if (state.mode === 'campaign') {
      var p = getActivePlayer(), ds = state.dayStats;
      return '<h2 class="phase-title">' + I18n.t('ui.seasonEndTitle', { day: state.day }) + '</h2><div class="result-banner">' +
        '<p class="phase-lead">' + I18n.t('ui.seasonEndLead', { name: escapeHtml(p.name), pts: p.totalPoints, rank: getSoloRank(p.totalPoints), cnt: p.catchList.length, coins: p.coins }) + '</p>' +
        '<p>' + I18n.t('ui.seasonEndLastDay', { coins: ds.earnedCoins, best: loadSoloBest() }) + '</p></div>' +
        '<div style="display:flex;flex-wrap:wrap;gap:10px;"><button type="button" class="btn btn-primary btn-lg" data-action="next-day">' + I18n.t('ui.continueFreeBtn', { day: state.day + 1 }) + '</button>' +
        '<button type="button" class="btn btn-outline btn-lg" data-action="save-exit-menu">' + I18n.t('ui.mainMenuBtn') + '</button></div>';
    }
    var sorted = state.players.slice().sort(function (a, b) {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return (b.bestFish ? b.bestFish.points : 0) - (a.bestFish ? a.bestFish.points : 0);
    });
    var rows = sorted.map(function (pl, i) {
      var tr = pl.bestFish ? (getFishNameById(pl.bestFish.fishId, pl.bestFish.name) + ' (' + pl.bestFish.points + ')') : '—';
      return '<tr><td>' + (i + 1) + '</td><td><strong>' + escapeHtml(pl.name) + '</strong></td><td><strong>' + pl.totalPoints + '</strong></td><td>' + pl.catchList.length + '</td><td>' + escapeHtml(tr) + '</td></tr>';
    }).join('');
    var note = state.players.length === 1
      ? '<p class="phase-lead">' + I18n.t('ui.quickSoloNote', { rank: getSoloRank(state.players[0].totalPoints), best: loadSoloBest() }) + '</p>'
      : '<p class="phase-lead">' + I18n.t('ui.quickMultiNote', { name: escapeHtml(sorted[0].name), pts: sorted[0].totalPoints }) + '</p>';
    return '<h2 class="phase-title">' + I18n.t('ui.quickEndTitle') + '</h2>' + note +
      '<table class="standings-table"><thead><tr><th>#</th><th>' + I18n.t('ui.thAngler') + '</th><th>' + I18n.t('ui.thPoints') + '</th><th>' + I18n.t('ui.thFish') + '</th><th>' + I18n.t('ui.thTrophy') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="reset-setup">' + I18n.t('ui.newFishingBtn') + '</button>';
  }

  function renderApp() {
    updateHeaderAndHud();
    updatePondSvg();
    var ws = document.getElementById('workspace');
    if (state.phase === 'SETUP') ws.innerHTML = renderSetupPhase();
    else if (state.phase === 'SHOP') ws.innerHTML = renderShopPhase();
    else if (state.phase === 'MIDDAY') ws.innerHTML = renderMiddayPhase();
    else if (state.phase === 'CAST') ws.innerHTML = renderCastPhase();
    else if (state.phase === 'BAIT_DROP') ws.innerHTML = renderBaitDropPhase();
    else if (state.phase === 'BITE') ws.innerHTML = renderBitePhase();
    else if (state.phase === 'REEL') ws.innerHTML = renderReelPhase();
    else if (state.phase === 'WARDEN_CHOICE' && Challenges) ws.innerHTML = Challenges.renderWardenChoiceHtml(state.pendingCatch, state.warden, state.mode === 'campaign', I18n, Waters);
    else if (state.phase === 'TURN_RESULT') ws.innerHTML = renderTurnResultPhase();
    else if (state.phase === 'DAY_END') ws.innerHTML = renderDayEndPhase();
    else if (state.phase === 'GAME_OVER') ws.innerHTML = renderGameOverPhase();
    state.animateRoll = false;
  }

  function switchLanguage(lang) {
    var oldBase = I18n.t('ui.defaultAngler');
    I18n.setLang(lang);
    var newBase = I18n.t('ui.defaultAngler');
    for (var i = 0; i < state.setupNames.length; i++) {
      if (state.setupNames[i] === oldBase + ' ' + (i + 1)) state.setupNames[i] = newBase + ' ' + (i + 1);
    }
    renderApp();
  }

  function handleSvgZoneClick(zoneId) {
    if (state.phase !== 'CAST') return false;
    if (zoneId !== 'reeds' && zoneId !== 'drop' && zoneId !== 'deep') return false;
    AudioFX.unlock();
    castToZone(zoneId);
    return true;
  }

  function applySvgBoatDrop(wantBoat) {
    var want = !!wantBoat;
    if (state.phase === 'SETUP') {
      if ((state.setupMode === 'quick' || state.setupMode === 'short') && state.setupWaterId !== 'ice') {
        state.setupBoat = want;
        AudioFX.click();
        renderApp();
        return true;
      }
      return false;
    }
    if ((state.phase !== 'CAST' && state.phase !== 'SHOP') || state.waterId === 'ice') return false;
    var p = getActivePlayer();
    if (!p) return false;
    if (state.mode === 'quick' || state.mode === 'short') {
      if (p.onBoat !== want) {
        p.onBoat = want;
        if (!want) { p.boatAnchored = false; p.boatDriftSteps = 0; p.boatGrounded = false; p.driftDir = null; p.driftTargetZone = null; }
        AudioFX.click();
        addLog(want ? 'boatLaunchedSvg' : 'boatReturnedShore', {}, 'info');
        renderApp();
      }
      return true;
    }
    if (hasBoatAccess(p)) {
      if (p.onBoat !== want) {
        p.onBoat = want;
        if (!want) { p.boatAnchored = false; p.boatDriftSteps = 0; p.boatGrounded = false; p.driftDir = null; p.driftTargetZone = null; }
        AudioFX.click();
        addLog(want ? 'boatLaunchedSvg' : 'boatReturnedShore', {}, 'info');
        renderApp();
      }
      return true;
    }
    if (want) {
      AudioFX.click();
      addLog('boatNeedShopLog', {}, 'warn');
      renderApp();
    }
    return false;
  }

  function bindEvents() {
    document.querySelector('.lang-switch').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-lang]');
      if (!btn) return;
      AudioFX.unlock();
      AudioFX.click();
      switchLanguage(btn.getAttribute('data-lang'));
    });

    var ws = document.getElementById('workspace');
    ws.addEventListener('click', function (e) {
      AudioFX.unlock();
      var target = e.target.closest('[data-action]');
      if (!target) return;
      var act = target.getAttribute('data-action');
      if (act === 'set-mode') { state.setupMode = target.getAttribute('data-mode') || 'campaign'; syncAmbientScene(true); renderApp(); }
      else if (act === 'set-setup-water') { state.setupWaterId = target.getAttribute('data-water') || 'lake'; syncAmbientScene(true); renderApp(); }
      else if (act === 'set-setup-boat') { state.setupBoat = target.getAttribute('data-boat') === '1'; renderApp(); }
      else if (act === 'set-setup-boat-type') { state.setupBoatType = target.getAttribute('data-boat-type') || 'gear_boat'; AudioFX.click(); renderApp(); }
      else if (act === 'select-boat') selectOwnedBoat(target.getAttribute('data-boat-id'));
      else if (act === 'toggle-shop-group') toggleShopGroup(target.getAttribute('data-group'));
      else if (act === 'toggle-all-shop-groups') toggleAllShopGroups();
      else if (act === 'set-difficulty') {
        state.setupDifficulty = target.getAttribute('data-difficulty') || 'medium';
        if (state.setupDifficulty === 'extreme' && state.setupHardMods) {
          Challenges.HARD_MOD_IDS.forEach(function (id) { state.setupHardMods[id] = true; });
        }
        syncAmbientScene(true);
        renderApp();
      }
      else if (act === 'set-moon-mode') { state.setupMoonMode = target.getAttribute('data-moon') || 'auto'; syncAmbientScene(true); renderApp(); }
      else if (act === 'set-daypart') { state.setupDaypart = target.getAttribute('data-daypart') || 'evening'; syncAmbientScene(true); renderApp(); }
      else if (act === 'set-shop-water') {
        state.waterId = target.getAttribute('data-water') || 'lake';
        if (Data.syncQuestsToWater) state.quests = Data.syncQuestsToWater(state.quests, state.waterId);
        var swPl = getActivePlayer();
        if (swPl) {
          if (state.waterId === 'ice') { swPl.onBoat = false; swPl.boatAnchored = false; swPl.boatDriftSteps = 0; swPl.boatGrounded = false; swPl.driftTargetZone = null; }
          else if (hasBoatAccess(swPl)) swPl.onBoat = true;
        }
        if (Challenges && Challenges.isWardenActive(state)) state.warden = Challenges.createWardenState(state.waterId, false);
        syncAmbientScene(true);
        saveCampaignState();
        renderApp();
      }
      else if (act === 'repair-boat-shop') repairBoatInShop();
      else if (act === 'use-boat-patch') useBoatPatch();
      else if (act === 'select-bait-type') { state.selectedBaitType = target.getAttribute('data-bait-type') || 'standard'; state.useBait = true; AudioFX.click(); renderApp(); }
      else if (act === 'toggle-boat') {
        var bp = getActivePlayer();
        if (bp && hasBoatAccess(bp)) { bp.onBoat = target.getAttribute('data-boat') === '1'; if (!bp.onBoat) { bp.boatAnchored = false; bp.boatDriftSteps = 0; bp.boatGrounded = false; bp.driftTargetZone = null; } AudioFX.click(); renderApp(); }
      }
      else if (act === 'set-boat-stance') {
        var sp = getActivePlayer();
        if (sp && sp.onBoat && !sp.boatGrounded) { sp.boatAnchored = target.getAttribute('data-anchored') === '1'; if (sp.boatAnchored) { sp.driftDir = null; sp.driftTargetZone = null; } AudioFX.click(); renderApp(); }
      }
      else if (act === 'row-off-cast') rowOffShallowsInCast();
      else if (act === 'weigh-anchor') weighAnchorInFight();
      else if (act === 'replace-line') replaceWornLine();
      else if (act === 'save-exit-menu') { saveCampaignState(); state.phase = 'SETUP'; renderApp(); }
      else if (act === 'set-count') { state.setupCount = parseInt(target.getAttribute('data-count'), 10) || 1; renderApp(); }
      else if (act === 'start-campaign') startCampaign(state.setupNames[0], state.setupWaterId);
      else if (act === 'continue-campaign') continueSavedCampaign();
      else if (act === 'start-game') startNewGame(state.setupNames.slice(0, state.setupCount), state.setupWaterId);
      else if (act === 'start-short') startShortGame(state.setupNames.slice(0, state.setupCount), state.setupWaterId, state.setupBoat, state.setupDaypart);
      else if (act === 'buy-item') buyShopItem(target.getAttribute('data-item'));
      else if (act === 'equip-item') toggleEquipItem(target.getAttribute('data-item'));
      else if (act === 'use-battery') useCameraBattery();
      else if (act === 'charge-camera') chargeCameraInBreak();
      else if (act === 'use-battery-lamp') useLampBattery();
      else if (act === 'charge-lamp') chargeHeadlampInBreak();
      else if (act === 'toggle-headlamp') {
        var hlP = getActivePlayer();
        if (hlP && (hlP.headlampCharge || 0) > 0) { hlP.headlampOn = !hlP.headlampOn; AudioFX.click(); renderApp(); }
      }
      else if (act === 'warden-keep') resolveWardenChoice(true);
      else if (act === 'warden-release') resolveWardenChoice(false);
      else if (act === 'toggle-camera') {
        var pl = getActivePlayer();
        if (pl && pl.cameraCharge > 0) { pl.cameraOn = !pl.cameraOn; AudioFX.click(); renderApp(); }
      }
      else if (act === 'start-day') startFishingDay();
      else if (act === 'resume-evening') { state.phase = 'CAST'; renderApp(); }
      else if (act === 'select-lure') { state.activeLure = target.getAttribute('data-lure') || 'none'; renderApp(); }
      else if (act === 'cast-zone') castToZone(target.getAttribute('data-zone'));
      else if (act === 'drop-bait-die') dropBaitDie(parseInt(target.getAttribute('data-idx'), 10));
      else if (act === 'drop-lowest-bait') dropLowestBaitDie();
      else if (act === 'begin-reel') beginReeling();
      else if (act === 'bite-strike') strikeImmediately();
      else if (act === 'bite-wait') waitToSwallow();
      else if (act === 'select-die') { state.selectedAnglerDieId = parseInt(target.getAttribute('data-id'), 10); renderApp(); }
      else if (act === 'unassign-die') unassignAnglerDie(parseInt(target.getAttribute('data-id'), 10));
      else if (act === 'jig-reroll') jigRerollSelected();
      else if (act === 'assign-rod') assignToRod(parseInt(target.getAttribute('data-fish-id'), 10));
      else if (act === 'assign-drag') assignToDrag(parseInt(target.getAttribute('data-fish-id'), 10));
      else if (act === 'assign-drag-auto') assignToDrag(null);
      else if (act === 'assign-reel') assignToReel();
      else if (act === 'assign-anchor') assignToAnchor();
      else if (act === 'assign-oars') assignToOars();
      else if (act === 'assign-smooth') assignDie({ type: 'smooth' });
      else if (act === 'fill-smooth') fillRemainingSmooth();
      else if (act === 'commit-round') commitReelRound();
      else if (act === 'next-turn') nextTurn();
      else if (act === 'next-day') { prepareCampaignDay(state.day + 1); saveCampaignState(); renderApp(); }
      else if (act === 'reset-setup') { state.phase = 'SETUP'; renderApp(); }
    });

    document.getElementById('keepnet-tabs').addEventListener('click', function (e) {
      var tab = e.target.closest('[data-keepnet-view]');
      if (!tab) return;
      AudioFX.click();
      state.keepnetView = tab.getAttribute('data-keepnet-view') || 'each';
      renderApp();
    });

    var sideCol = document.querySelector('.side-column');
    if (sideCol) {
      sideCol.addEventListener('click', function (e) {
        var toggleEl = e.target.closest('[data-toggle-panel]');
        if (!toggleEl) return;
        AudioFX.unlock();
        toggleSidePanel(toggleEl.getAttribute('data-toggle-panel'));
      });
    }

    ws.addEventListener('change', function (e) {
      var act = e.target.getAttribute('data-action');
      if (act === 'toggle-bait') state.useBait = !!e.target.checked;
      else if (act === 'toggle-hard-mod') {
        var mod = e.target.getAttribute('data-mod');
        if (mod && state.setupHardMods) state.setupHardMods[mod] = !!e.target.checked;
      }
    });
    ws.addEventListener('input', function (e) {
      var idxAttr = e.target.getAttribute('data-player-input');
      if (idxAttr !== null) state.setupNames[parseInt(idxAttr, 10)] = e.target.value;
    });

    document.getElementById('btn-ambient').addEventListener('click', function () {
      AudioFX.setAmbientEnabled(!AudioFX.ambientEnabled);
      this.setAttribute('aria-pressed', String(AudioFX.ambientEnabled));
      applyStaticI18n();
    });
    document.getElementById('btn-sound').addEventListener('click', function () {
      AudioFX.unlock();
      AudioFX.setSfxEnabled(!AudioFX.sfxEnabled);
      this.setAttribute('aria-pressed', String(AudioFX.sfxEnabled));
      applyStaticI18n();
    });
    AudioFX.onLightningFlash = function () {
      var el = document.getElementById('svg-lightning');
      if (!el) return;
      el.classList.remove('flash');
      void el.offsetWidth;
      el.classList.add('flash');
    };

    var rulesModal = document.getElementById('rules-modal');
    document.getElementById('btn-rules').addEventListener('click', function () { rulesModal.classList.remove('hidden'); });
    document.getElementById('btn-close-rules').addEventListener('click', function () { rulesModal.classList.add('hidden'); });
    rulesModal.addEventListener('click', function (e) { if (e.target.getAttribute('data-close-modal') === 'true') rulesModal.classList.add('hidden'); });
    document.getElementById('btn-new-game').addEventListener('click', function () { state.phase = 'SETUP'; renderApp(); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') rulesModal.classList.add('hidden');
      if (state.phase === 'REEL' && (e.key === '1' || e.key === '2' || e.key === '3')) {
        var idx = parseInt(e.key, 10) - 1;
        if (state.fight && state.fight.anglerDice[idx] && !state.fight.anglerDice[idx].assignment) {
          state.selectedAnglerDieId = idx;
          renderApp();
        }
      }
    });

    var pondSvg = document.getElementById('pond-svg');
    if (pondSvg) {
      var dragState = { active: false, moved: false, startX: 0 };
      var suppressZoneClickUntil = 0;

      function svgPointX(evt) {
        var rect = pondSvg.getBoundingClientRect();
        if (!rect.width) return 0;
        return ((evt.clientX - rect.left) / rect.width) * 960;
      }

      pondSvg.addEventListener('pointerdown', function (e) {
        if (!pondSvg.classList.contains('boat-draggable')) return;
        var anglerNode = e.target.closest('#svg-angler-shore, #svg-boat');
        if (!anglerNode) return;
        AudioFX.unlock();
        dragState.active = true;
        dragState.moved = false;
        dragState.startX = e.clientX;
        pondSvg.classList.add('dragging-angler');
        var dropHint = document.getElementById('svg-boat-drop-hint');
        if (dropHint) dropHint.classList.remove('hidden');
        if (pondSvg.setPointerCapture && e.pointerId !== undefined) {
          try { pondSvg.setPointerCapture(e.pointerId); } catch (err) {}
        }
      });

      window.addEventListener('pointermove', function (e) {
        if (!dragState.active) return;
        if (Math.abs(e.clientX - dragState.startX) > 12) dragState.moved = true;
      });

      window.addEventListener('pointerup', function (e) {
        if (!dragState.active) return;
        var wasMoved = dragState.moved;
        dragState.active = false;
        pondSvg.classList.remove('dragging-angler');
        var dropHint = document.getElementById('svg-boat-drop-hint');
        if (dropHint) dropHint.classList.add('hidden');
        if (wasMoved) {
          suppressZoneClickUntil = Date.now() + 250;
          var x = svgPointX(e);
          applySvgBoatDrop(x >= 122);
        }
      });

      window.addEventListener('pointercancel', function () {
        if (!dragState.active) return;
        dragState.active = false;
        pondSvg.classList.remove('dragging-angler');
        var dropHint = document.getElementById('svg-boat-drop-hint');
        if (dropHint) dropHint.classList.add('hidden');
      });

      pondSvg.addEventListener('click', function (e) {
        if (Date.now() < suppressZoneClickUntil) return;
        var zSpot = e.target.closest('[data-svg-zone]');
        if (!zSpot) return;
        handleSvgZoneClick(zSpot.getAttribute('data-svg-zone'));
      });
    }
  }

  function initPwaSupport() {
    var installBtn = document.getElementById('btn-install-pwa');
    if (window.TENSION_STANDALONE) {
      if (installBtn) installBtn.classList.add('hidden');
      return;
    }
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn) installBtn.classList.remove('hidden');
    });
    window.addEventListener('appinstalled', function () {
      deferredInstallPrompt = null;
      if (installBtn) installBtn.classList.add('hidden');
    });
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        if (deferredInstallPrompt.userChoice && typeof deferredInstallPrompt.userChoice.then === 'function') {
          deferredInstallPrompt.userChoice.then(function () {
            deferredInstallPrompt = null;
            installBtn.classList.add('hidden');
          }).catch(function () {});
        } else {
          deferredInstallPrompt = null;
          installBtn.classList.add('hidden');
        }
      });
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      var proto = window.location.protocol;
      var host = window.location.hostname;
      if (proto === 'https:' || host === 'localhost' || host === '127.0.0.1') {
        var registerSw = function () {
          navigator.serviceWorker.register('./sw.js').catch(function () {});
        };
        if (document.readyState === 'complete') registerSw();
        else window.addEventListener('load', registerSw);
      }
    }
  }

  function runTensionSelfTests() {
    var details = [], passed = 0, failed = 0;
    function assert(name, cond) {
      if (cond) { passed += 1; details.push({ name: name, ok: true }); }
      else { failed += 1; details.push({ name: name, ok: false }); }
    }

    assert('40 fish species (10 lake + 10 river + 10 ice + 10 sea)', Object.keys(Waters.FISH_DEFS).length === 40);
    assert('all 4 waterbodies cover 2..18', Waters.findBracket('lake', 18).pair.length === 2 && Waters.findBracket('river', 2).pair.length === 2 && Waters.findBracket('ice', 18).pair.length === 2 && Waters.findBracket('sea', 2).pair.length === 2);
    assert('evaluateWaterDice [1,1,1] deep -> snag', evaluateWaterDice([1, 1, 1], 'deep').status === 'snag');

    var riverCur = calculateRoundOutcome(
      { tension: 2, distance: 3, currentStrength: 1, fishDice: [{ id: 0, face: 2, power: 2 }] },
      [{ id: 0, face: 4, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 2, assignment: { type: 'smooth' } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { riverCurrent: true }
    );
    assert('river current adds +1 tension without reel at dist>=3', riverCur.triggers.riverCurrent === true && riverCur.newTension === 1);

    var graylingBreak = calculateRoundOutcome(
      { tension: 7, distance: 2, currentStrength: 1, fishDice: [{ id: 0, face: 5, power: 5 }] },
      [{ id: 0, face: 3, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 4, assignment: { type: 'reel' } }, { id: 2, face: 1, assignment: { type: 'smooth' } }],
      { maxTension: 10, fishTrait: 'soft_lip' }
    );
    assert('grayling soft_lip escapes at tension >= 8', graylingBreak.newTension === 9 && graylingBreak.triggers.softLip === true && graylingBreak.outcome === 'ESCAPED');

    var ruDict = I18n.getDict('ru');
    var parityOk = ['en', 'lt'].every(function (l) {
      var d = I18n.getDict(l);
      if (!d) return false;
      var sections = ['meta', 'top', 'hud', 'svg', 'waterbodies', 'zones', 'fish', 'weather', 'items', 'lureShort', 'quests', 'ranks', 'ui', 'logs'];
      var baseOk = sections.every(function (sec) {
        return d[sec] && Object.keys(ruDict[sec]).every(function (k) { return k in d[sec]; });
      });
      var nestedOk = ['weatherByWater', 'questsByWater'].every(function (sec) {
        return d[sec] && ['lake', 'river', 'ice', 'sea'].every(function (wb) {
          return d[sec][wb] && Object.keys(ruDict[sec][wb]).every(function (k) { return k in d[sec][wb]; });
        });
      });
      return baseOk && nestedOk;
    });
    assert('3-language dictionary parity (ru/en/lt)', parityOk);

    var mysteryAndCamOk = false;
    var origLang = I18n.getLang();
    try {
      var prevSave = window.localStorage.getItem(CAMPAIGN_SAVE_KEY);
      startCampaign('Тест', 'river');
      var p = getActivePlayer();
      p.coins = 20;
      buyShopItem('gear_camera');
      buyShopItem('item_battery');
      var chgBefore = p.cameraCharge;
      startFishingDay();
      state.waterDice = [{ face: 5, rerolled: false }, { face: 5, rerolled: false }, { face: 5, rerolled: false }];
      state.currentZoneId = 'deep';
      state.turnCamActive = spendCameraCharge(p, getCurrentWeather());
      processBiteDice();
      var camWorked = state.mystery && state.mystery.identified === true && p.cameraCharge < chgBefore && p.cameraCharge >= 2;
      p.cameraOn = false;
      state.turnCamActive = false;
      processBiteDice();
      var hiddenWorked = state.mystery && state.mystery.identified === false && state.mystery.candidateIds.length === 2;
      useCameraBattery();
      var batWorked = p.cameraCharge === 4 && p.batteries === 0;
      mysteryAndCamOk = !!(camWorked && hiddenWorked && batWorked);
      if (prevSave === null) clearCampaignSave();
      else window.localStorage.setItem(CAMPAIGN_SAVE_KEY, prevSave);
      state.phase = 'SETUP'; state.players = []; state.quests = []; state.logs = []; state.mystery = null;
      switchLanguage(origLang);
    } catch (err) { mysteryAndCamOk = false; }
    assert('mystery fish, camera drain, and battery recharge', mysteryAndCamOk);

    var boatStart = getStartDistance(getZone('deep', 'lake'), Data.getWeatherById('breeze'), true);
    var anchorOut = calculateRoundOutcome(
      { tension: 3, distance: 3, currentStrength: 2, fishDice: [{ id: 1, face: 6, power: 6 }] },
      [{ id: 0, face: 5, assignment: { type: 'anchor' } }, { id: 1, face: 6, assignment: { type: 'rod', fishDieId: 1 } }, { id: 2, face: 3, assignment: { type: 'smooth' } }],
      { onBoat: true, anchorAvailable: true, maxTension: 10 }
    );
    var diveOut = calculateRoundOutcome(
      { tension: 3, distance: 1, currentStrength: 2, fishDice: [{ id: 0, face: 2, power: 2 }, { id: 1, face: 6, power: 6 }] },
      [{ id: 0, face: 2, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 3, assignment: { type: 'smooth' } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { onBoat: true, maxTension: 10 }
    );
    assert('boat distance, anchor (-2 dist, +0 tens), and underBoat dive (+1 tens)', boatStart === 3 && anchorOut.triggers.anchor && anchorOut.newDistance === 1 && anchorOut.newTension === 2 && diveOut.triggers.underBoat && diveOut.newTension === 8);

    var wearPl = createPlayer('WearTest', true);
    wearPl.lineWear = 2;
    wearPl.tackles = 3;
    var maxBefore = getMaxTension(wearPl);
    state.players = [wearPl];
    state.activePlayerIdx = 0;
    state.mode = 'quick';
    replaceWornLine();
    assert('line wear lowers maxTension and replaceWornLine restores it', maxBefore === 8 && getMaxTension(wearPl) === 10 && wearPl.tackles === 2 && wearPl.lineWear === 0);

    var bottomOut = calculateRoundOutcome(
      { tension: 2, distance: 3, currentStrength: 3, fishDice: [{ id: 0, face: 2, power: 2 }] },
      [{ id: 0, face: 3, assignment: { type: 'reel' } }, { id: 1, face: 4, assignment: { type: 'rod', fishDieId: 0 } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { fishTrait: 'bottom_heavy', powerReel: false, maxTension: 10 }
    );
    assert('deferred bottom_heavy trigger on 3 in reel at round commit', bottomOut.triggers.bottomHeavy === true && bottomOut.newDistance === 3 && bottomOut.newTension === 2);

    var dayQuests = Data.pickQuestsForDay(3);
    var scopedCount = dayQuests.filter(function (q) { return q.scope === 'lake' || q.scope === 'river' || q.scope === 'ice' || q.scope === 'sea'; }).length;
    var anyCount = dayQuests.filter(function (q) { return q.scope === 'any'; }).length;
    var lakeDropQ = Data.getQuestDef('q_lake_drop');
    var scopedCheckOk = lakeDropQ && lakeDropQ.check({ catches: [{ waterId: 'lake', zoneId: 'drop' }] }) && !lakeDropQ.check({ catches: [{ waterId: 'river', zoneId: 'drop' }] });
    assert('waterbody-scoped warden quests', scopedCount === 1 && anyCount === 1 && scopedCheckOk);

    var statPl = createPlayer('StatsTest', true);
    statPl.catchList = [
      { id: 'catfish', fishId: 'catfish', points: 20, waterId: 'lake', zoneId: 'deep', day: 2, hour: 6 },
      { id: 'catfish', fishId: 'catfish', points: 20, waterId: 'lake', zoneId: 'deep', day: 2, hour: 7 }
    ];
    Stats.recordZoneStat(statPl, 'lake', 'deep', 'caught', 20);
    Stats.recordZoneStat(statPl, 'river', 'drop', 'lostBite', 0);
    var hEach = Stats.renderKeepnetHtml(statPl, 'each', { I18n: I18n, Waters: Waters });
    var hSpecies = Stats.renderKeepnetHtml(statPl, 'species', { I18n: I18n, Waters: Waters });
    var hZone = Stats.renderKeepnetHtml(statPl, 'zone', { I18n: I18n, Waters: Waters });
    var hZStats = Stats.renderZoneStatsHtml(statPl, 'lake', I18n, Waters);
    assert('keepnet 3 view modes and zone statistics rendering', hEach.indexOf('2') !== -1 && hSpecies.indexOf('×2') !== -1 && hZone.indexOf('40') !== -1 && hZStats.indexOf('20') !== -1);

    assert('brand-title includes version in parentheses', document.getElementById('brand-title').textContent.indexOf('(' + APP_VERSION + ')') !== -1);

    state.difficulty = 'easy';
    state.players = [createPlayer('EasyTest', false)];
    state.activePlayerIdx = 0;
    state.turnCamActive = false;
    state.waterId = 'lake';
    createMysteryFromSum(13);
    var easyOk = !!(state.mystery && state.mystery.identified === true && state.mystery.identifiedBy === 'easy');
    state.difficulty = 'medium';
    state.mystery = { actualId: 'pike', candidateIds: ['pike', 'amur'], identified: false, identifiedBy: null };
    state.fight = { round: 1, tension: 2, distance: 3, currentStrength: 3, hasPikeDoubles: true, isCandle: false, fishDice: [{ id: 0, face: 4, power: 4 }, { id: 1, face: 4, power: 4 }, { id: 2, face: 2, power: 2 }], anglerDice: [] };
    var pModsHidden = getRoundMods(state.players[0], Data.getWeatherById('breeze'), state.fight, getZone('deep', 'lake'), Waters.getFishById('pike'), false, true);
    var cModsCommit = getRoundMods(state.players[0], Data.getWeatherById('breeze'), state.fight, getZone('deep', 'lake'), Waters.getFishById('pike'), false, false);
    var pikeCommit = calculateRoundOutcome(state.fight, [{ id: 0, face: 5, assignment: { type: 'drag', fishDieId: 0 } }, { id: 1, face: 4, assignment: { type: 'rod', fishDieId: 1 } }, { id: 2, face: 3, assignment: { type: 'smooth' } }], cModsCommit);
    assert('easy auto-identifies; medium defers pike_candle until commitReelRound', easyOk && !pModsHidden.pikeHiddenCandle && pikeCommit.triggers.pikeCandle === true && pikeCommit.newDistance === 3);

    var fDice = [{ id: 0, face: 6, fatigued: false }, { id: 1, face: 1, fatigued: false }, { id: 2, face: 1, fatigued: false }];
    var fatOk = Challenges.applyFatigue(fDice, 4, true) && fDice[0].face === 5 && fDice[0].fatigued === true;
    var backOk = Challenges.hasBacklash(fDice, true) === true;
    var prPl = createPlayer('PresTest', false);
    Challenges.recordZoneCast(prPl, 'drop');
    var presOk = Challenges.getPressurePenalty(prPl, 'drop', true) === -1 && Challenges.getPredatorId(Waters.getFishById('roach'), 'deep', 'lake', true, true) === 'pike';
    assert('hard modifiers: fatigue, backlash, pressure, predator', fatOk && backOk && presOk);

    startShortGame(['ShortAngler'], 'river', true, 'night');
    var shPl = getActivePlayer();
    var shortHoursOk = getMaxHours() === 2 && document.body.classList.contains('time-night') && shPl.tackles === 2;
    shPl.boatAnchored = false;
    state.difficulty = 'hard';
    state.hardMods.boatDrift = true;
    var dBonus = Challenges.getDriftCastBonus(shPl, 'river', getZone('drop', 'river'), true);
    var dMods = getRoundMods(shPl, Data.getWeatherById('breeze'), { tension: 1, distance: 3, currentStrength: 2, boatAnchoredInFight: false }, getZone('drop', 'river'), Waters.getFishById('grayling'), false, false);
    var driftRound = calculateRoundOutcome({ tension: 1, distance: 3, currentStrength: 2, fishDice: [{ id: 0, face: 2, power: 2 }] }, [{ id: 0, face: 3, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 2, assignment: { type: 'smooth' } }, { id: 2, face: 2, assignment: { type: 'smooth' } }], dMods);
    assert('short 2h trip + night mode + unanchored river boat drift', shortHoursOk && dBonus === 1 && driftRound.triggers.boatDrift === true && driftRound.newDistance === 4);

    state.setupDifficulty = 'extreme';
    state.setupMoonMode = 'moonless';
    startNewGame(['NightAngler'], 'lake', false);
    var np = getActivePlayer();
    np.headlampOn = false;
    var nModsDark = Challenges.getNightModifiers(state, np, getZone('deep', 'lake'));
    var moonlessSnag = evaluateWaterDice([1, 1, 2], 'deep', nModsDark.extraSnag112).status === 'snag';
    var sunHiddenDark = document.getElementById('svg-sun').getAttribute('opacity') === '0';
    state.moonMode = 'moonlit';
    updateHeaderAndHud();
    updatePondSvg();
    var nModsMoon = Challenges.getNightModifiers(state, np, getZone('drop', 'lake'));
    var moonPathVis = !document.getElementById('svg-moon-path').classList.contains('hidden');
    np.headlampOn = true; np.headlampCharge = 2;
    var nModsLamp = Challenges.getNightModifiers(state, np, getZone('reeds', 'lake'));
    assert('extreme night: moonless 1-1-2 snag, blind die, moonlit +2 drop & SVG sync', moonlessSnag && nModsDark.blindThirdDie && sunHiddenDark && nModsMoon.waterBonus === 2 && moonPathVis && !nModsLamp.blindThirdDie);

    state.warden = Challenges.createWardenState('lake', false);
    var protId = state.warden.protectedFishId;
    state.warden.keptCount = 0;
    state.pendingCatch = { fish: Waters.getFishById(protId), pts: 10, zone: getZone('drop', 'lake'), bonusSmallFish: null };
    resolveWardenChoice(false);
    var relOk = state.warden.releasedCount === 1 && np.totalPoints === 10 && state.warden.violations === 0;
    state.pendingCatch = { fish: Waters.getFishById(protId), pts: 10, zone: getZone('drop', 'lake'), bonusSmallFish: null };
    resolveWardenChoice(true);
    var keepIllegalOk = state.warden.violations === 1 && (state.warden.finedToday ? np.totalPoints === 5 : np.totalPoints === 20);
    applyWardenFine(np);
    var finedOk = state.warden.finedToday === true && np.totalPoints === 5;
    assert('warden catch-and-release, protected violation & confiscation fine', relOk && keepIllegalOk && finedOk);

    state.pendingCatch = { fish: Waters.getFishById(protId), pts: 10, zone: getZone('drop', 'lake'), bonusSmallFish: null };
    var wHtml = Challenges.renderWardenChoiceHtml(state.pendingCatch, state.warden, false, I18n, Waters);
    assert('warden choice renders <strong> tag cleanly without double escaping', wHtml.indexOf('<strong>') !== -1 && wHtml.indexOf('&lt;strong&gt;') === -1);

    state.setupDifficulty = 'medium';
    startNewGame(['IceAngler'], 'ice', true);
    var icePl = getActivePlayer();
    var iceNoBoat = !isBoatEffective(icePl) && getMaxTension(icePl) === 9;
    var iceEdgeOut = calculateRoundOutcome(
      { tension: 2, distance: 1, currentStrength: 2, fishDice: [{ id: 0, face: 5, power: 5 }] },
      [{ id: 0, face: 3, assignment: { type: 'smooth' } }, { id: 1, face: 3, assignment: { type: 'smooth' } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { maxTension: 9, iceEdgeRisk: true, fishTrait: 'whitefish_circle' }
    );
    var iceCircleOut = calculateRoundOutcome(
      { tension: 2, distance: 1, currentStrength: 2, fishDice: [{ id: 0, face: 4, power: 4 }, { id: 1, face: 4, power: 4 }] },
      [{ id: 0, face: 4, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 4, assignment: { type: 'rod', fishDieId: 1 } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { maxTension: 9, iceEdgeRisk: true, fishTrait: 'ice_circle' }
    );
    assert('ice waterbody: thin line maxT 9, no boat, iceEdge +1 tens, whitefish ice_circle +1 dist', iceNoBoat && iceEdgeOut.triggers.iceEdge === true && iceEdgeOut.newTension === 5 && iceCircleOut.triggers.iceCircle === true && iceCircleOut.newDistance === 2);

    startNewGame(['SeaAngler'], 'sea', true);
    state.turnCastBonus = 0; state.turnDriftBonus = 0; state.turnPressurePen = 0; state.turnUsedBait = false; state.turnLure = 'none';
    var seaPl = getActivePlayer();
    state.hour = 1;
    var tideInBonus = computeWaterBonus(seaPl, getZone('reeds', 'sea'), Data.getWeatherById('breeze'));
    state.hour = 2;
    var tideOutDeepBonus = computeWaterBonus(seaPl, getZone('deep', 'sea'), Data.getWeatherById('breeze'));
    var reefOut = calculateRoundOutcome(
      { tension: 2, distance: 3, currentStrength: 2, fishDice: [{ id: 0, face: 6, power: 6 }] },
      [{ id: 0, face: 3, assignment: { type: 'smooth' } }, { id: 1, face: 3, assignment: { type: 'smooth' } }, { id: 2, face: 2, assignment: { type: 'smooth' } }],
      { maxTension: 10, sharpReef: true }
    );
    var iceQ = Data.getQuestDef('q_ice_deep'), seaQ = Data.getQuestDef('q_sea_reef');
    assert('sea tides, rocky reef abrasion, and ice/sea scoped quests', tideInBonus === 1 && tideOutDeepBonus === 1 && reefOut.triggers.reefAbrasion === true && iceQ && iceQ.scope === 'ice' && seaQ && seaQ.scope === 'sea');

    var v4WeatherOk = APP_VERSION === 'v6.2' &&
      Data.getWeatherById('storm', 'ice').name !== Data.getWeatherById('storm', 'lake').name &&
      Data.getWeatherById('rain', 'ice').icon === '🌨️';
    var v4QuestsOk = Data.pickQuestsForDay(1, 'sea')[0].scope === 'sea' &&
      Data.syncQuestsToWater([{ id: 'q_lake_deep', scope: 'lake', zoneSlot: 'deep', reward: 4, day: 1 }], 'ice')[0].id === 'q_ice_deep' &&
      Data.getQuestDef('q_two_fish', 'ice').title !== Data.getQuestDef('q_two_fish', 'lake').title;
    assert('v5.0 waterbody-adapted weather and missions', v4WeatherOk && v4QuestsOk);

    state.setupDifficulty = 'medium';
    startShortGame(['DayTest'], 'ice', false, 'day');
    var shortDayClsOk = document.body.classList.contains('time-day') && document.getElementById('hour-label').textContent.indexOf(I18n.t('ui.dp_day')) !== -1;
    state.daypart = 'evening';
    updateHeaderAndHud();
    var shortEvClsOk = document.body.classList.contains('time-evening') && document.getElementById('hour-label').textContent.indexOf(I18n.t('ui.dp_evening')) !== -1;
    assert('short trip applies and updates time-of-day classes and label', shortDayClsOk && shortEvClsOk);

    startNewGame(['BlindTest'], 'lake', false);
    var bPl = getActivePlayer();
    state.currentZoneId = 'drop';
    state.mystery = { actualId: 'perch', candidateIds: ['perch', 'roach'], identified: true, identifiedBy: 'easy' };
    state.fight = { round: 1, tension: 2, distance: 3, currentStrength: 1, fishDice: [{ id: 0, face: 4, power: 4 }], anglerDice: [
      { id: 0, face: 4, assignment: { type: 'rod', fishDieId: 0 }, blind: true },
      { id: 1, face: 3, assignment: { type: 'reel' }, blind: false },
      { id: 2, face: 1, assignment: { type: 'smooth' }, blind: true }
    ] };
    state.currentWeatherId = 'wind';
    commitReelRound();
    var blindRodLogged = state.logs.some(function (l) { return l.key === 'blindRodExact' && l.vars.f === 4; });
    var blindSmoothLogged = state.logs.some(function (l) { return l.key === 'blindSmoothFail' && l.vars.f === 1; });
    assert('blind dice log exact face and success/fail outcomes', blindRodLogged && blindSmoothLogged);

    startNewGame(['SvgTest'], 'lake', false);
    var dragOk = applySvgBoatDrop(true) && getActivePlayer().onBoat === true && applySvgBoatDrop(false) && getActivePlayer().onBoat === false;
    var castSvgOk = handleSvgZoneClick('reeds') && state.currentZoneId === 'reeds' && state.phase !== 'CAST';
    assert('SVG zone click casts and angler drag toggles boat', dragOk && castSvgOk);

    startCampaign('BoatTest', 'sea');
    var btPl = getActivePlayer();
    btPl.coins = 30;
    buyShopItem('rent_boat');
    var rentedNow = btPl.boatRentedToday === true && btPl.onBoat === true;
    finishDayOrGame();
    var rentResetOk = rentedNow && btPl.boatRentedToday === false && btPl.onBoat === false;

    buyShopItem('gear_boat');
    buyShopItem('item_insurance');
    btPl.onBoat = true;
    btPl.catchList = [{ id: 'cod', points: 13 }];
    btPl.totalPoints = 13;
    state.dayStats.points = 13;
    var dmg1 = inflictBoatHazard(btPl, 'Test') === 'damaged' && btPl.boatDamage === 1;
    repairBoatInShop();
    btPl.boatDamage = 1; repairBoatInShop();
    btPl.boatDamage = 1; repairBoatInShop();
    var repLimitOk = btPl.boatRepairsUsed === 3;
    btPl.boatDamage = 1;
    repairBoatInShop();
    var blockedFourth = btPl.boatDamage === 1 && btPl.boatRepairsUsed === 3;
    var sunkRes = inflictBoatHazard(btPl, 'Storm') === 'sunk';
    var wipedAndInsured = btPl.catchList.length === 0 && btPl.ownedGear.length === 0 && btPl.insuranceDaysLeft === 0 && btPl.coins > 11;
    assert('end-of-day boat rental reset, 3x repair limit, sinking & capped insurance', rentResetOk && dmg1 && repLimitOk && blockedFourth && sunkRes && wipedAndInsured);

    startNewGame(['IceGearTest'], 'ice', false);
    var igPl = getActivePlayer();
    igPl.ownedGear.push('rod_ice');
    igPl.equipped.rod = 'rod_ice';
    igPl.baitIce = 2;
    state.selectedBaitType = 'ice';
    state.turnBaitType = 'ice';
    var iceGearMaxT = getMaxTension(igPl) === 10 && !getRoundMods(igPl, Data.getWeatherById('breeze', 'ice'), null, getZone('drop', 'ice'), Waters.getFishById('ice_perch'), true, false).iceEdgeRisk;
    var iceBaitBonus = computeWaterBonus(igPl, getZone('drop', 'ice'), Data.getWeatherById('breeze', 'ice')) === 2;
    assert('new ice/sea gear and specialized groundbaits work cleanly', iceGearMaxT && iceBaitBonus);

    startNewGame(['DriftTest'], 'lake', true);
    var dPl = getActivePlayer();
    dPl.boatAnchored = true;
    state.currentZoneId = 'drop';
    state.mystery = { actualId: 'perch', candidateIds: ['perch', 'roach'], identified: true, identifiedBy: 'easy' };
    state.currentWeatherId = 'calm';
    beginReeling();
    state.fight.tension = 5;
    updatePondSvg();
    var anchorShownOk = !document.getElementById('svg-anchor-visual').classList.contains('hidden');
    var dropTickPos = parseInt(document.getElementById('svg-tick-txt-2').getAttribute('x'), 10);
    var zoneUnshiftedOk = dropTickPos === ZONE_X.drop && document.getElementById('svg-z-drop').textContent === getZone('drop', 'lake').name;
    weighAnchorInFight();
    var weighOk = !state.fight.boatAnchoredInFight && state.fight.tension === 2 && document.getElementById('svg-anchor-visual').classList.contains('hidden');
    resolveBoatDriftStep(dPl, getZone('reeds', 'lake'));
    var shiftClsOk = (dPl.boatDriftSteps === 1) && (updatePondSvg() || true) && document.getElementById('svg-distance-markers').classList.contains('scale-drifted');
    resolveBoatDriftStep(dPl, getZone('reeds', 'lake'));
    var groundedOk = dPl.boatGrounded === true && getStartDistance(getZone('deep', 'lake'), Data.getWeatherById('calm', 'lake'), true, dPl) === 4;
    var oarsOut = calculateRoundOutcome(
      { tension: 4, distance: 3, currentStrength: 1, fishDice: [{ id: 0, face: 2, power: 2 }] },
      [{ id: 0, face: 4, assignment: { type: 'oars' } }, { id: 1, face: 3, assignment: { type: 'rod', fishDieId: 0 } }],
      { maxTension: 10, onBoat: true, boatGrounded: true }
    );
    var seaDPl = createPlayer('SeaDrift', false);
    seaDPl.onBoat = true;
    state.waterId = 'sea';
    resolveBoatDriftStep(seaDPl, getZone('drop', 'sea'));
    var seaReefHit = resolveBoatDriftStep(seaDPl, getZone('drop', 'sea')) === 'damaged' && seaDPl.boatDamage === 1;
    assert('v5.1 unshifted zone, anchor weigh, boat drift grounding & reef damage', anchorShownOk && zoneUnshiftedOk && weighOk && shiftClsOk && groundedOk && oarsOut.triggers.oarsFreed && seaReefHit);

    startNewGame(['HardDriftOpt'], 'river', true);
    state.difficulty = 'medium';
    var mNoDrift = !Challenges.isBoatDriftEnabled(state) && Challenges.getDriftCastBonus(getActivePlayer(), 'river', getZone('drop', 'river'), false) === 0;
    state.difficulty = 'hard';
    state.hardMods.boatDrift = false;
    var hDriftOff = !Challenges.isBoatDriftEnabled(state);
    state.hardMods.boatDrift = true;
    var hDriftOn = Challenges.isBoatDriftEnabled(state);

    state.setupDifficulty = 'extreme';
    state.setupMoonMode = 'moonlit';
    startNewGame(['ExtremeDieTest'], 'lake', true);
    state.currentWeatherId = 'breeze';
    var exPl = getActivePlayer();
    exPl.headlampOn = true; exPl.headlampCharge = 2;
    var exForcedDrift = Challenges.isBoatDriftEnabled(state) && Challenges.isExtremeMode(state);
    var hz1 = Challenges.evaluateExtremeHazard(1, 'drop');
    var hz1Res = applyExtremeHazardEffect(exPl, getZone('drop', 'lake'), hz1, false, false);
    var exGrounded = hz1Res === 'grounded' && exPl.boatGrounded === true;
    exPl.boatGrounded = false; exPl.boatDriftSteps = 0; exPl.boatAnchored = false;
    var hz3 = Challenges.evaluateExtremeHazard(3, 'reeds');
    applyExtremeHazardEffect(exPl, getZone('reeds', 'lake'), hz3, false, false);
    var exDriftDeep = exPl.driftDir === 'deep' && exPl.driftTargetZone === 'deep';
    var hz4 = Challenges.evaluateExtremeHazard(4, 'drop');
    state.lastExtremeHazard = hz4;
    updatePondSvg();
    var exGlareStrike = getStrikeTarget(exPl, Data.getWeatherById('breeze', 'lake'), getZone('drop', 'lake')) === 5 && !document.getElementById('svg-glare-overlay').classList.contains('hidden');
    var hz5 = Challenges.evaluateExtremeHazard(5, 'drop');
    state.currentZoneId = 'drop';
    state.mystery = { actualId: 'perch', candidateIds: ['perch', 'roach'], identified: true, identifiedBy: 'easy' };
    state.fight = { round: 1, tension: 2, distance: 3, currentStrength: 2, boatAnchoredInFight: true, extremeHazard: hz5,
      fishDice: [{ id: 0, face: 2, power: 2, glareHidden: false }, { id: 1, face: 6, power: 6, glareHidden: true }],
      anglerDice: [{ id: 0, face: 4, assignment: { type: 'rod', fishDieId: 0 } }, { id: 1, face: 5, assignment: { type: 'rod', fishDieId: 1 } }, { id: 2, face: 3, assignment: { type: 'smooth' } }]
    };
    commitReelRound();
    exPl.onBoat = true; exPl.boatDamage = 0; exPl.boatGrounded = false;
    var exGlareReveal = state.logs.some(function (l) { return l.key === 'glareFishRevealed' && l.vars.f === 6; });
    var hz6 = Challenges.evaluateExtremeHazard(6, 'drop');
    var exAnchorHeld = applyExtremeHazardEffect(exPl, getZone('drop', 'lake'), hz6, true, true, 2) === 'anchor_held';
    var exUnanchoredHit = applyExtremeHazardEffect(exPl, getZone('drop', 'lake'), hz6, false, true) === 'damaged' && exPl.boatDamage === 1;
    assert('v5.2 hard boatDrift toggle & extreme randomness die (drift, glare & hull risk)', mNoDrift && hDriftOff && hDriftOn && exForcedDrift && exGrounded && exDriftDeep && exGlareStrike && exGlareReveal && exAnchorHeld && exUnanchoredHit);

    startCampaign('V6HullAndGear', 'lake');
    var v6Pl = getActivePlayer();
    v6Pl.coins = 50;
    buyShopItem('boat_wood');
    var w1 = inflictBoatHazard(v6Pl, 'R1') === 'damaged' && v6Pl.boatDamage === 1;
    var w2 = inflictBoatHazard(v6Pl, 'R2') === 'damaged' && v6Pl.boatDamage === 2;
    var w3 = inflictBoatHazard(v6Pl, 'R3') === 'sunk' && !hasAnyOwnedBoat(v6Pl);
    v6Pl.tackles = 3;
    v6Pl.coins = 100;
    buyShopItem('boat_alu');
    state.difficulty = 'extreme';
    var aluOk = inflictBoatHazard(v6Pl, 'A1') === 'damaged' && inflictBoatHazard(v6Pl, 'A2') === 'damaged' && inflictBoatHazard(v6Pl, 'A3') === 'damaged' && v6Pl.boatDamage === 3;
    var hzAlu6 = Challenges.evaluateExtremeHazard(6, { zoneId: 'drop', waterId: 'lake', weatherId: 'breeze', daypartId: 'day', onBoat: true, ownedGear: v6Pl.ownedGear });
    var aluResist = applyExtremeHazardEffect(v6Pl, getZone('drop', 'lake'), hzAlu6, false, true, 2) === 'ok';
    buyShopItem('gear_icescoop');
    buyShopItem('gear_gloves');
    buyShopItem('gear_mosqnet');
    buyShopItem('gear_glasses');
    buyShopItem('gear_waders');
    buyShopItem('gear_drogue');
    var hzIceCtr = Challenges.evaluateExtremeHazard(1, { zoneId: 'reeds', waterId: 'ice', weatherId: 'breeze', daypartId: 'day', ownedGear: v6Pl.ownedGear });
    var hzRainCtr = Challenges.evaluateExtremeHazard(4, { zoneId: 'drop', waterId: 'river', weatherId: 'rain', daypartId: 'day', ownedGear: v6Pl.ownedGear });
    var hzMidgeCtr = Challenges.evaluateExtremeHazard(1, { zoneId: 'reeds', waterId: 'lake', weatherId: 'calm', daypartId: 'dawn', ownedGear: v6Pl.ownedGear });
    var hzGlareCtr = Challenges.evaluateExtremeHazard(4, { zoneId: 'drop', waterId: 'lake', weatherId: 'breeze', daypartId: 'day', ownedGear: v6Pl.ownedGear });
    var countersOk = hzIceCtr.counteredBy === 'gear_icescoop' && !hzIceCtr.slushReelPen &&
      hzRainCtr.counteredBy === 'gear_gloves' && !hzRainCtr.slipperyHands &&
      hzMidgeCtr.counteredBy === 'gear_mosqnet' && !hzMidgeCtr.midgesVisual &&
      hzGlareCtr.counteredBy === 'gear_glasses' && !hzGlareCtr.glareBlindAngler;
    v6Pl.onBoat = false;
    state.waterId = 'lake';
    var waderDistOk = getStartDistance(getZone('drop', 'lake'), Data.getWeatherById('breeze', 'lake'), false, v6Pl) === 2;
    v6Pl.onBoat = true; v6Pl.boatGrounded = true;
    rowOffShallowsInCast();
    var waderRowOk = !v6Pl.boatGrounded && v6Pl.rowPenaltyNextCast === false;
    v6Pl.equipped.line = 'line_braid';
    var gloveMods = getRoundMods(v6Pl, Data.getWeatherById('breeze', 'lake'), null, getZone('drop', 'lake'), Waters.getFishById('perch'), true, false);
    var gloveFatigueBlocked = !Challenges.applyFatigue([{ face: 6 }, { face: 4 }, { face: 2 }], 4, true, 6) && !gloveMods.noSmoothOnOne;
    v6Pl.boatGrounded = false; v6Pl.boatDriftSteps = 0;
    var drogueHold = resolveBoatDriftStep(v6Pl, getZone('reeds', 'lake')) === 'drifted' && resolveBoatDriftStep(v6Pl, getZone('reeds', 'lake')) === 'drifted' && v6Pl.boatGrounded === false;
    assert('v6.0 multi-tier boats, adapted elemental die & protective apparel', w1 && w2 && w3 && aluOk && aluResist && countersOk && waderDistOk && waderRowOk && gloveFatigueBlocked && drogueHold);

    var prevUiPrefs = null;
    try { prevUiPrefs = window.localStorage.getItem(UI_PREFS_KEY); } catch (e) {}
    state.shopGroupsCollapsed = { rods: false, reels: false, lines: false, boats: false, protect: false, misc: false };
    state.panelsCollapsed = { keepnet: false, stats: false, log: false };
    startCampaign('V61CollapseTest', 'lake');
    var shopGroupNodes = document.querySelectorAll('[data-shop-group]');
    toggleShopGroup('rods');
    var rodsEl = document.querySelector('[data-shop-group="rods"]');
    var boatsEl = document.querySelector('[data-shop-group="boats"]');
    var oneShopCollapsed = shopGroupNodes.length === 6 && rodsEl && rodsEl.classList.contains('is-collapsed') && boatsEl && !boatsEl.classList.contains('is-collapsed');
    toggleAllShopGroups();
    var allShopCollapsed = areAllShopGroupsCollapsed();
    toggleAllShopGroups();
    var allShopExpanded = !areAllShopGroupsCollapsed();
    toggleSidePanel('keepnet');
    toggleSidePanel('stats');
    toggleSidePanel('log');
    var sideCollapsed = document.getElementById('keepnet-panel').classList.contains('is-collapsed') &&
      document.getElementById('zone-stats-panel').classList.contains('is-collapsed') &&
      document.getElementById('log-panel').classList.contains('is-collapsed') &&
      document.getElementById('btn-toggle-keepnet').getAttribute('aria-expanded') === 'false' &&
      document.getElementById('btn-toggle-stats').getAttribute('aria-expanded') === 'false' &&
      document.getElementById('btn-toggle-log').getAttribute('aria-expanded') === 'false';
    toggleSidePanel('keepnet');
    toggleSidePanel('stats');
    toggleSidePanel('log');
    var sideExpanded = !document.getElementById('keepnet-panel').classList.contains('is-collapsed') &&
      !document.getElementById('zone-stats-panel').classList.contains('is-collapsed') &&
      !document.getElementById('log-panel').classList.contains('is-collapsed');
    state.shopGroupsCollapsed = { rods: false, reels: false, lines: false, boats: false, protect: false, misc: false };
    state.panelsCollapsed = { keepnet: false, stats: false, log: false };
    try {
      if (prevUiPrefs === null) window.localStorage.removeItem(UI_PREFS_KEY);
      else window.localStorage.setItem(UI_PREFS_KEY, prevUiPrefs);
    } catch (e) {}
    assert('v6.1 collapsible shop groups and collapsible keepnet/stats/log panels', oneShopCollapsed && allShopCollapsed && allShopExpanded && sideCollapsed && sideExpanded);

    var prevStandalone = window.TENSION_STANDALONE;
    var pwaCheckBase = APP_VERSION === 'v6.2' && typeof AudioFX._haptic === 'function' && !!document.getElementById('btn-install-pwa');
    window.TENSION_STANDALONE = true;
    applyStaticI18n();
    var refHiddenStandalone = document.getElementById('btn-ref-card').classList.contains('hidden');
    window.TENSION_STANDALONE = false;
    applyStaticI18n();
    var refShownWeb = !document.getElementById('btn-ref-card').classList.contains('hidden');
    window.TENSION_STANDALONE = prevStandalone;
    applyStaticI18n();
    assert('v6.2 PWA install button, mobile haptics & standalone mode', pwaCheckBase && refHiddenStandalone && refShownWeb);

    state.phase = 'SETUP'; state.mode = 'campaign'; state.difficulty = 'medium'; state.setupDifficulty = 'medium'; state.setupBoat = false; state.setupBoatType = 'gear_boat'; state.daypart = null; state.warden = null; state.lastExtremeHazard = null; state.pendingCatch = null; state.players = []; state.quests = []; state.logs = []; state.mystery = null; state.selectedBaitType = 'standard'; state.turnBaitType = null;
    renderApp();
    return { passed: passed, failed: failed, total: passed + failed, details: details };
  }

  window.runTensionSelfTests = runTensionSelfTests;
  loadUiPrefs();
  bindEvents();
  initPwaSupport();
  renderApp();

  if (window.location.search.indexOf('selftest=1') !== -1) {
    var result = runTensionSelfTests();
    var outEl = document.getElementById('selftest-output');
    if (outEl) { outEl.classList.remove('hidden'); outEl.textContent = JSON.stringify(result, null, 2); }
    if (typeof window.fetch === 'function') {
      window.fetch('/__selftest_result', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result) }).catch(function () {});
    }
  }
})();
