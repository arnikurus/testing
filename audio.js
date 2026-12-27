(function () {
  'use strict';

  var AudioEngine = {
    sfxEnabled: true,
    ambientEnabled: true,
    ctx: null,
    noiseBuffer: null,
    ambientStarted: false,
    waterGain: null,
    waterFilter: null,
    windGain: null,
    rainGain: null,
    weatherId: 'breeze',
    isEvening: false,
    isRiver: false,
    waterType: 'lake',
    daypart: 'morning',
    eventTimer: null,
    onLightningFlash: null,

    _ensureCtx: function () {
      var AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtor();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(function () {});
      }
      return this.ctx;
    },

    unlock: function () {
      var ctx = this._ensureCtx();
      if (!ctx) return;
      if (!this.ambientStarted) {
        this._initAmbientGraph(ctx);
      }
      this._applyAmbientLevels();
    },

    _createNoiseBuffer: function (ctx) {
      var len = ctx.sampleRate * 3;
      var buf = ctx.createBuffer(1, len, ctx.sampleRate);
      var data = buf.getChannelData(0);
      var lastOut = 0;
      for (var i = 0; i < len; i++) {
        var white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = lastOut * 2.8;
      }
      return buf;
    },

    _initAmbientGraph: function (ctx) {
      if (this.ambientStarted) return;
      this.ambientStarted = true;
      this.noiseBuffer = this._createNoiseBuffer(ctx);

      var makeChannel = function (self, filterType, freq, q, lfoHz, lfoDepth) {
        var src = ctx.createBufferSource();
        src.buffer = self.noiseBuffer;
        src.loop = true;

        var filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.value = freq;
        filter.Q.value = q;

        var gain = ctx.createGain();
        gain.gain.value = 0;

        if (lfoHz > 0) {
          var lfo = ctx.createOscillator();
          var lfoGain = ctx.createGain();
          lfo.frequency.value = lfoHz;
          lfoGain.gain.value = lfoDepth;
          lfo.connect(lfoGain);
          lfoGain.connect(filter.frequency);
          lfo.start();
        }

        src.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        src.start();
        return { gain: gain, filter: filter };
      };

      var wCh = makeChannel(this, 'lowpass', 360, 0.7, 0.16, 110);
      this.waterGain = wCh.gain;
      this.waterFilter = wCh.filter;
      this.windGain = makeChannel(this, 'bandpass', 520, 1.4, 0.11, 180).gain;
      this.rainGain = makeChannel(this, 'bandpass', 1350, 0.8, 0.08, 120).gain;

      var self = this;
      this.eventTimer = setInterval(function () {
        self._triggerNatureDetail();
      }, 4800);
    },

    _applyAmbientLevels: function () {
      if (!this.ctx || !this.ambientStarted) return;
      var t = this.ctx.currentTime;
      var on = this.ambientEnabled;
      var w = this.weatherId;
      var wt = this.waterType || (this.isRiver ? 'river' : 'lake');
      var isIce = wt === 'ice', isRiver = wt === 'river', isSea = wt === 'sea';

      var baseWater = w === 'calm' ? 0.03 : (w === 'storm' ? 0.055 : 0.04);
      var water = on ? (isIce ? 0.014 : isRiver ? baseWater + 0.028 : isSea ? baseWater + 0.024 : baseWater) : 0;
      var wind = on ? (isIce
        ? (w === 'storm' ? 0.098 : w === 'wind' ? 0.08 : 0.046)
        : (w === 'wind' ? 0.075 : w === 'storm' ? 0.068 : w === 'breeze' ? 0.025 : 0.008) + (isSea ? 0.018 : 0)) : 0;
      var rain = on ? (isIce ? (w === 'rain' ? 0.03 : w === 'storm' ? 0.02 : 0) : (w === 'rain' ? 0.065 : w === 'storm' ? 0.08 : 0)) : 0;

      if (this.waterFilter) {
        this.waterFilter.type = isRiver ? 'bandpass' : 'lowpass';
        this.waterFilter.Q.setTargetAtTime(isRiver ? 0.9 : (isIce || isSea ? 1.15 : 0.7), t, 0.25);
        this.waterFilter.frequency.setTargetAtTime(isIce ? 175 : isSea ? 470 : isRiver ? 640 : 330, t, 0.25);
      }
      this.waterGain.gain.setTargetAtTime(Math.max(0, water), t, 0.25);
      this.windGain.gain.setTargetAtTime(Math.max(0, wind), t, 0.25);
      this.rainGain.gain.setTargetAtTime(Math.max(0, rain), t, 0.25);
    },

    setScene: function (weatherId, isEvening, isRiver, daypart, waterId) {
      var prevWater = this.waterType;
      var prevDaypart = this.daypart;
      this.weatherId = weatherId || 'breeze';
      this.isEvening = !!isEvening;
      if (isRiver !== undefined) this.isRiver = !!isRiver;
      if (waterId) this.waterType = waterId;
      else this.waterType = this.isRiver ? 'river' : 'lake';
      this.daypart = daypart || (this.isEvening ? 'evening' : 'morning');
      this._applyAmbientLevels();
      if ((prevWater !== this.waterType || prevDaypart !== this.daypart) && this.ambientStarted) {
        this.playWaterSignature(this.waterType);
      }
    },

    playWaterSignature: function (waterId) {
      if (!this.ambientEnabled || !this.ctx || this.ctx.state !== 'running') return;
      if (waterId === 'ice') this._playIceCreak();
      else if (waterId === 'sea') this._playSeagull();
      else if (waterId === 'river') this._playRiverSwirl();
      else if (this.isEvening) this._playFrogCroak();
      else this._playQuietChirp(1920, 0.016);
    },

    _playRiverSwirl: function () {
      if (!this.ctx || !this.noiseBuffer) return;
      try {
        var now = this.ctx.currentTime;
        var src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        var filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(520, now);
        filter.frequency.exponentialRampToValueAtTime(980, now + 0.18);
        filter.frequency.exponentialRampToValueAtTime(420, now + 0.36);
        filter.Q.value = 2.4;
        var gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.026, now + 0.08);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.38);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.4);
      } catch (e) {}
    },

    setSfxEnabled: function (val) {
      this.sfxEnabled = !!val;
    },

    setAmbientEnabled: function (val) {
      this.ambientEnabled = !!val;
      if (this.ambientEnabled) {
        this.unlock();
      } else {
        this._applyAmbientLevels();
      }
    },

    _tone: function (freq, dur, type, gainVal, slideTo) {
      if (!this.sfxEnabled) return;
      var ctx = this._ensureCtx();
      if (!ctx) return;
      try {
        var now = ctx.currentTime;
        var osc = ctx.createOscillator();
        var gain = ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, now);
        if (slideTo) {
          osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
        }
        gain.gain.setValueAtTime(gainVal || 0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + dur);
      } catch (e) {}
    },

    _triggerNatureDetail: function () {
      if (!this.ambientEnabled || !this.ctx || this.ctx.state !== 'running') return;
      var chance = this.daypart === 'night' ? 0.82 : 0.65;
      if (document.hidden || Math.random() > chance) return;

      if (this.weatherId === 'storm' && this.waterType !== 'ice') {
        this.thunderNow();
        if (typeof this.onLightningFlash === 'function') {
          this.onLightningFlash();
        }
        return;
      }

      if (this.waterType === 'ice') {
        this._playIceCreak();
        return;
      }

      if (!this.isEvening && (this.weatherId === 'calm' || this.weatherId === 'breeze' || this.weatherId === 'fog')) {
        var roll = Math.random();
        if (this.waterType === 'sea' && roll < 0.45) {
          this._playSeagull();
          return;
        }
        var flyChance = this.daypart === 'day' ? 0.45 : 0.25;
        if (this.weatherId !== 'fog' && roll < flyChance) {
          this._playFlyBuzz();
        } else {
          var base = 1750 + Math.random() * 550;
          this._playQuietChirp(base, 0.015);
          var self = this;
          setTimeout(function () { self._playQuietChirp(base * 1.16, 0.013); }, 130);
        }
      } else if (this.isEvening) {
        var evRoll = Math.random();
        if (this.daypart === 'night' && (this.weatherId === 'calm' || this.weatherId === 'breeze' || this.weatherId === 'fog') && evRoll < 0.24) {
          this._playOwlHoot();
        } else if (this.weatherId === 'calm' || this.weatherId === 'breeze') {
          if (evRoll < (this.daypart === 'night' ? 0.65 : 0.5)) {
            this._playCrickets();
          } else {
            this._playFrogCroak();
          }
        } else {
          this._playFrogCroak();
        }
      }
    },

    _playOwlHoot: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var self = this;
        [0, 0.34].forEach(function (off, idx) {
          var osc = self.ctx.createOscillator();
          var gain = self.ctx.createGain();
          osc.type = 'sine';
          var f0 = idx === 0 ? 440 : 390;
          osc.frequency.setValueAtTime(f0, now + off);
          osc.frequency.exponentialRampToValueAtTime(f0 * 0.84, now + off + 0.24);
          gain.gain.setValueAtTime(0.001, now + off);
          gain.gain.linearRampToValueAtTime(0.015, now + off + 0.04);
          gain.gain.exponentialRampToValueAtTime(0.0004, now + off + 0.26);
          osc.connect(gain);
          gain.connect(self.ctx.destination);
          osc.start(now + off);
          osc.stop(now + off + 0.28);
        });
      } catch (e) {}
    },

    _playQuietChirp: function (freq, amp) {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var osc = this.ctx.createOscillator();
        var gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.24, now + 0.09);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(amp, now + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.11);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.12);
      } catch (e) {}
    },

    _playFrogCroak: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var self = this;
        var count = Math.random() < 0.65 ? 2 : 1;
        for (var i = 0; i < count; i++) {
          (function (offset) {
            var osc = self.ctx.createOscillator();
            var gain = self.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(185, now + offset);
            osc.frequency.exponentialRampToValueAtTime(118, now + offset + 0.13);
            gain.gain.setValueAtTime(0.001, now + offset);
            gain.gain.linearRampToValueAtTime(0.017, now + offset + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.0005, now + offset + 0.16);
            osc.connect(gain);
            gain.connect(self.ctx.destination);
            osc.start(now + offset);
            osc.stop(now + offset + 0.17);
          })(i * 0.22);
        }
      } catch (e) {}
    },

    _playCrickets: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var pulses = 3 + Math.floor(Math.random() * 2);
        for (var i = 0; i < pulses; i++) {
          var t = now + i * 0.075;
          var osc = this.ctx.createOscillator();
          var gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(4150 + (i % 2) * 180, t);
          gain.gain.setValueAtTime(0.0005, t);
          gain.gain.linearRampToValueAtTime(0.0085, t + 0.012);
          gain.gain.exponentialRampToValueAtTime(0.0004, t + 0.045);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + 0.05);
        }
      } catch (e) {}
    },

    _playFlyBuzz: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var osc = this.ctx.createOscillator();
        var lfo = this.ctx.createOscillator();
        var lfoGain = this.ctx.createGain();
        var gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(195 + Math.random() * 25, now);
        lfo.frequency.setValueAtTime(26, now);
        lfoGain.gain.setValueAtTime(14, now);
        lfo.connect(lfoGain);
        lfoGain.connect(osc.frequency);
        gain.gain.setValueAtTime(0.0005, now);
        gain.gain.linearRampToValueAtTime(0.007, now + 0.08);
        gain.gain.linearRampToValueAtTime(0.008, now + 0.24);
        gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.38);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        lfo.start(now);
        osc.start(now);
        lfo.stop(now + 0.4);
        osc.stop(now + 0.4);
      } catch (e) {}
    },

    _playSeagull: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var osc = this.ctx.createOscillator();
        var gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1450, now);
        osc.frequency.exponentialRampToValueAtTime(2100, now + 0.09);
        osc.frequency.exponentialRampToValueAtTime(1250, now + 0.28);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.012, now + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.3);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.31);
      } catch (e) {}
    },

    _playIceCreak: function () {
      if (!this.ctx) return;
      try {
        var now = this.ctx.currentTime;
        var osc = this.ctx.createOscillator();
        var gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(160, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.24);
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.012, now + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0004, now + 0.25);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.26);
      } catch (e) {}
    },

    thunderNow: function () {
      if (!this.ctx || !this.noiseBuffer) return;
      try {
        var now = this.ctx.currentTime;
        var src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        var filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(125, now);
        var gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.16, now + 0.15);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 1.85);
      } catch (e) {}
    },

    _haptic: function (pattern) {
      if (!this.sfxEnabled) return;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(pattern);
        }
      } catch (e) {}
    },

    splash: function () { this._tone(230, 0.19, 'triangle', 0.08, 120); this._haptic(20); },
    click: function () { this._tone(540, 0.055, 'sine', 0.045); },
    drag: function () { this._tone(340, 0.11, 'sawtooth', 0.038, 260); this._haptic(15); },
    coin: function () {
      this._tone(880, 0.09, 'sine', 0.06);
      var self = this;
      setTimeout(function () { self._tone(1175, 0.14, 'sine', 0.06); }, 70);
    },
    win: function () {
      this._tone(523, 0.14, 'triangle', 0.08);
      this._haptic([28, 40, 50]);
      var self = this;
      setTimeout(function () { self._tone(659, 0.2, 'triangle', 0.08); }, 110);
    },
    snap: function () { this._tone(140, 0.28, 'sawtooth', 0.1, 80); this._haptic([65, 35, 85]); }
  };

  window.TensionAudio = AudioEngine;

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', function () {
      if (!AudioEngine.ctx) return;
      if (document.hidden && AudioEngine.ctx.state === 'running') {
        AudioEngine.ctx.suspend().catch(function () {});
      } else if (!document.hidden && AudioEngine.ambientEnabled && AudioEngine.ctx.state === 'suspended') {
        AudioEngine.ctx.resume().catch(function () {});
      }
    });
  }
})();
