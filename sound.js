/* Synthesized lab sounds (Web Audio, no files). Starts on the first click or key press, mute is remembered. */
(function () {
  'use strict';
  let ctx = null, master = null, hum = null, muted = false, tickT = 0;
  try { muted = localStorage.getItem('doselab-muted') === '1'; } catch (e) {}

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
    return ctx;
  }
  function tone(f, t0, dur, type, vol, f2) {
    if (!ensure() || muted) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + (t0 || 0);
    o.type = type || 'sine'; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(t0, dur, vol, hp) {
    if (!ensure() || muted) return;
    const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter(), t = ctx.currentTime + (t0 || 0);
    f.type = 'highpass'; f.frequency.value = hp || 1500; g.gain.value = vol || 0.2;
    s.buffer = buf; s.connect(f); f.connect(g); g.connect(master); s.start(t);
  }

  const S = {
    key() { tone(1800, 0, 0.03, 'square', 0.05, 900); noise(0, 0.02, 0.05, 3000); },
    tap() { tone(900, 0, 0.05, 'triangle', 0.08, 600); },
    drop() { tone(150, 0, 0.22, 'sine', 0.5, 45); noise(0, 0.08, 0.18, 400); tone(2400, 0.04, 0.05, 'triangle', 0.06, 1800); },
    remove() { tone(300, 0, 0.14, 'sine', 0.2, 700); },
    settle() { tone(1320, 0, 0.09, 'sine', 0.12); },
    pass() { tone(660, 0, 0.12, 'triangle', 0.16); tone(990, 0.1, 0.2, 'triangle', 0.16); },
    fail() { tone(220, 0, 0.18, 'sawtooth', 0.14, 180); tone(165, 0.16, 0.3, 'sawtooth', 0.14, 120); },
    click(n) { if (!ensure() || muted) return; for (let i = 0; i < Math.min(n, 4); i++) noise(i * 0.025, 0.006, 0.14, 2200); },
    chirp() { tone(1000, 0, 0.1, 'sine', 0.1, 1500); },
    /* chamber hum while a source sits in the well, with sparse detector ticks that get busier as the reading rises */
    hum(on, level) {
      if (!ensure()) return;
      if (on && !hum) {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = 55; o2.type = 'sine'; o2.frequency.value = 110.7; g.gain.value = 0;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 240;
        o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(master); o.start(); o2.start(); hum = { o, o2, g };
      }
      if (hum) hum.g.gain.setTargetAtTime(on && !muted ? 0.035 : 0, ctx.currentTime, 0.25);
      if (!on && hum) { const h = hum; hum = null; setTimeout(() => { try { h.o.stop(); h.o2.stop(); } catch (e) {} }, 900); }
      if (on && !muted && level > 0 && Date.now() - tickT > 120) {
        const rate = Math.min(14, 1.5 + Math.log10(1 + level) * 3.2);
        if (Math.random() < rate * 0.12) { tickT = Date.now(); noise(0, 0.012, 0.09, 2500); }
      }
    },
    get muted() { return muted; },
    setMuted(m) {
      muted = !!m; try { localStorage.setItem('doselab-muted', m ? '1' : '0'); } catch (e) {}
      if (master) master.gain.value = muted ? 0 : 0.5;
      if (hum) hum.g.gain.value = 0;
      if (!muted) S.chirp();
    }
  };
  /* unlock audio on the first gesture */
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, () => { ensure(); }, { once: true, capture: true }));
  window.LabSound = S;
})();
