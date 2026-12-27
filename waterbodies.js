(function () {
  'use strict';

  var WATERBODIES = {
    lake: {
      id: 'lake',
      icon: '🏞️',
      isRiver: false,
      isIce: false,
      isSea: false,
      zones: {
        reeds: { id: 'reeds', startDistance: 2, diceCount: 1, snagOnAllOnes: false, current: false },
        drop: { id: 'drop', startDistance: 3, diceCount: 2, snagOnAllOnes: false, current: false },
        deep: { id: 'deep', startDistance: 4, diceCount: 3, snagOnAllOnes: true, current: false }
      }
    },
    river: {
      id: 'river',
      icon: '🌊',
      isRiver: true,
      isIce: false,
      isSea: false,
      zones: {
        reeds: { id: 'reeds', startDistance: 2, diceCount: 1, snagOnAllOnes: false, current: false },
        drop: { id: 'drop', startDistance: 3, diceCount: 2, snagOnAllOnes: false, current: true },
        deep: { id: 'deep', startDistance: 4, diceCount: 3, snagOnAllOnes: true, current: true }
      }
    },
    ice: {
      id: 'ice',
      icon: '❄️',
      isRiver: false,
      isIce: true,
      isSea: false,
      zones: {
        reeds: { id: 'reeds', startDistance: 2, diceCount: 1, snagOnAllOnes: false, current: false },
        drop: { id: 'drop', startDistance: 3, diceCount: 2, snagOnAllOnes: false, current: false },
        deep: { id: 'deep', startDistance: 4, diceCount: 3, snagOnAllOnes: true, current: false }
      }
    },
    sea: {
      id: 'sea',
      icon: '⚓',
      isRiver: false,
      isIce: false,
      isSea: true,
      zones: {
        reeds: { id: 'reeds', startDistance: 2, diceCount: 1, snagOnAllOnes: false, current: false },
        drop: { id: 'drop', startDistance: 3, diceCount: 2, snagOnAllOnes: false, current: true, sharpReef: true },
        deep: { id: 'deep', startDistance: 4, diceCount: 3, snagOnAllOnes: true, current: true }
      }
    }
  };

  var FISH_DEFS = {
    roach: { id: 'roach', water: 'lake', points: 1, strength: 1, trait: 'none' },
    rudd: { id: 'rudd', water: 'lake', points: 2, strength: 1, trait: 'rudd_school' },
    perch: { id: 'perch', water: 'lake', points: 3, strength: 2, trait: 'none' },
    crucian: { id: 'crucian', water: 'lake', points: 4, strength: 2, trait: 'weed_pull' },
    bream: { id: 'bream', water: 'lake', points: 6, strength: 2, trait: 'bream_flat' },
    tench: { id: 'tench', water: 'lake', points: 7, strength: 2, trait: 'tench_mud' },
    pike: { id: 'pike', water: 'lake', points: 11, strength: 3, trait: 'pike_candle' },
    amur: { id: 'amur', water: 'lake', points: 13, strength: 3, trait: 'amur_surge' },
    carp: { id: 'carp', water: 'lake', points: 15, strength: 3, trait: 'carp_locomotive' },
    catfish: { id: 'catfish', water: 'lake', points: 20, strength: 3, trait: 'bottom_heavy' },

    gudgeon: { id: 'gudgeon', water: 'river', points: 1, strength: 1, trait: 'live_bait' },
    dace: { id: 'dace', water: 'river', points: 2, strength: 1, trait: 'none' },
    chub: { id: 'chub', water: 'river', points: 5, strength: 2, trait: 'chub_tire' },
    nase: { id: 'nase', water: 'river', points: 4, strength: 2, trait: 'weed_pull' },
    grayling: { id: 'grayling', water: 'river', points: 8, strength: 2, trait: 'soft_lip' },
    burbot: { id: 'burbot', water: 'river', points: 7, strength: 2, trait: 'bottom_heavy' },
    zander: { id: 'zander', water: 'river', points: 10, strength: 3, trait: 'river_ambush' },
    asp: { id: 'asp', water: 'river', points: 12, strength: 3, trait: 'asp_tail' },
    barbel: { id: 'barbel', water: 'river', points: 16, strength: 3, trait: 'barbel_current' },
    taimen: { id: 'taimen', water: 'river', points: 22, strength: 3, trait: 'taimen_run' },

    ruffe: { id: 'ruffe', water: 'ice', points: 1, strength: 1, trait: 'live_bait' },
    smelt: { id: 'smelt', water: 'ice', points: 2, strength: 1, trait: 'rudd_school' },
    ice_perch: { id: 'ice_perch', water: 'ice', points: 4, strength: 2, trait: 'chub_tire' },
    vendace: { id: 'vendace', water: 'ice', points: 5, strength: 2, trait: 'soft_lip' },
    whitefish: { id: 'whitefish', water: 'ice', points: 8, strength: 2, trait: 'ice_circle' },
    ice_bream: { id: 'ice_bream', water: 'ice', points: 7, strength: 2, trait: 'bream_flat' },
    ice_trout: { id: 'ice_trout', water: 'ice', points: 12, strength: 3, trait: 'pike_candle' },
    ice_zander: { id: 'ice_zander', water: 'ice', points: 11, strength: 3, trait: 'river_ambush' },
    ice_pike: { id: 'ice_pike', water: 'ice', points: 17, strength: 3, trait: 'carp_locomotive' },
    ice_burbot: { id: 'ice_burbot', water: 'ice', points: 21, strength: 3, trait: 'bottom_heavy' },

    goby: { id: 'goby', water: 'sea', points: 1, strength: 1, trait: 'live_bait' },
    scad: { id: 'scad', water: 'sea', points: 2, strength: 1, trait: 'rudd_school' },
    mackerel: { id: 'mackerel', water: 'sea', points: 5, strength: 2, trait: 'chub_tire' },
    garfish: { id: 'garfish', water: 'sea', points: 5, strength: 2, trait: 'pike_candle' },
    flounder: { id: 'flounder', water: 'sea', points: 7, strength: 2, trait: 'bottom_heavy' },
    seabass: { id: 'seabass', water: 'sea', points: 9, strength: 2, trait: 'tench_mud' },
    cod: { id: 'cod', water: 'sea', points: 12, strength: 3, trait: 'bream_flat' },
    pollock: { id: 'pollock', water: 'sea', points: 14, strength: 3, trait: 'asp_tail' },
    halibut: { id: 'halibut', water: 'sea', points: 19, strength: 3, trait: 'barbel_current' },
    tuna: { id: 'tuna', water: 'sea', points: 24, strength: 3, trait: 'taimen_run' }
  };

  var BRACKETS = {
    lake: [
      { min: 2, max: 5, pair: ['roach', 'rudd'] },
      { min: 6, max: 8, pair: ['perch', 'crucian'] },
      { min: 9, max: 11, pair: ['bream', 'tench'] },
      { min: 12, max: 15, pair: ['pike', 'amur'] },
      { min: 16, max: 18, pair: ['carp', 'catfish'] }
    ],
    river: [
      { min: 2, max: 5, pair: ['gudgeon', 'dace'] },
      { min: 6, max: 8, pair: ['chub', 'nase'] },
      { min: 9, max: 11, pair: ['grayling', 'burbot'] },
      { min: 12, max: 15, pair: ['zander', 'asp'] },
      { min: 16, max: 18, pair: ['barbel', 'taimen'] }
    ],
    ice: [
      { min: 2, max: 5, pair: ['ruffe', 'smelt'] },
      { min: 6, max: 8, pair: ['ice_perch', 'vendace'] },
      { min: 9, max: 11, pair: ['whitefish', 'ice_bream'] },
      { min: 12, max: 15, pair: ['ice_trout', 'ice_zander'] },
      { min: 16, max: 18, pair: ['ice_pike', 'ice_burbot'] }
    ],
    sea: [
      { min: 2, max: 5, pair: ['goby', 'scad'] },
      { min: 6, max: 8, pair: ['mackerel', 'garfish'] },
      { min: 9, max: 11, pair: ['flounder', 'seabass'] },
      { min: 12, max: 15, pair: ['cod', 'pollock'] },
      { min: 16, max: 18, pair: ['halibut', 'tuna'] }
    ]
  };

  function dict() {
    return window.TensionI18n ? window.TensionI18n.d() : {};
  }

  function getWaterbody(id) {
    var wb = WATERBODIES[id] || WATERBODIES.lake;
    var loc = (dict().waterbodies && dict().waterbodies[wb.id]) || {};
    return {
      id: wb.id,
      icon: wb.icon,
      isRiver: wb.isRiver,
      isIce: !!wb.isIce,
      isSea: !!wb.isSea,
      name: loc.name || wb.id,
      desc: loc.desc || ''
    };
  }

  function getZone(waterId, zoneId) {
    var wb = WATERBODIES[waterId] || WATERBODIES.lake;
    var z = wb.zones[zoneId] || wb.zones.reeds;
    var key = wb.id === 'lake' ? zoneId : (zoneId + '_' + wb.id);
    var loc = (dict().zones && (dict().zones[key] || dict().zones[zoneId])) || {};
    return {
      id: z.id,
      startDistance: z.startDistance,
      diceCount: z.diceCount,
      snagOnAllOnes: z.snagOnAllOnes,
      current: z.current,
      sharpReef: !!z.sharpReef,
      name: loc.name || z.id,
      subtitle: loc.subtitle || '',
      desc: loc.desc || ''
    };
  }

  function getFishById(id) {
    var f = FISH_DEFS[id] || FISH_DEFS.roach;
    var loc = (dict().fish && dict().fish[f.id]) || {};
    return {
      id: f.id,
      water: f.water,
      points: f.points,
      strength: f.strength,
      trait: f.trait,
      name: loc.name || f.id,
      traitText: loc.traitText || ''
    };
  }

  function findBracket(waterId, rawSum) {
    var list = BRACKETS[waterId] || BRACKETS.lake;
    var sum = Math.max(2, Math.min(18, rawSum));
    for (var i = 0; i < list.length; i++) {
      if (sum >= list[i].min && sum <= list[i].max) return list[i];
    }
    return list[0];
  }

  function rollMysteryFish(waterId, rawSum) {
    var br = findBracket(waterId, rawSum);
    var pickIdx = Math.random() < 0.5 ? 0 : 1;
    var actual = getFishById(br.pair[pickIdx]);
    return {
      actualFish: actual,
      candidateIds: br.pair.slice(),
      bracketMin: br.min,
      bracketMax: br.max
    };
  }

  window.TensionWaters = {
    WATERBODIES: WATERBODIES,
    FISH_DEFS: FISH_DEFS,
    BRACKETS: BRACKETS,
    getWaterbody: getWaterbody,
    getZone: getZone,
    getFishById: getFishById,
    findBracket: findBracket,
    rollMysteryFish: rollMysteryFish
  };
})();
