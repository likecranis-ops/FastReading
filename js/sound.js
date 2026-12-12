(function (global) {
  "use strict";

  let ctx = null;

  function getContext() {
    if (!ctx) {
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function playTone(freq, startOffset, duration, type, gainPeak) {
    const audio = getContext();
    if (!audio) return;
    const now = audio.currentTime + (startOffset || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak || 0.14, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audio.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // Pentatonic ascending scale for combo satisfaction (C5 -> G6)
  const COMBO_SCALE = [
    523.25, // C5
    587.33, // D5
    659.25, // E5
    783.99, // G5
    880.0,  // A5
    1046.5, // C6
    1174.66,// D6
    1318.51,// E6
    1567.98 // G6
  ];

  function playCorrect(combo, isFast) {
    const idx = Math.min(COMBO_SCALE.length - 1, Math.max(0, (combo || 1) - 1));
    const baseFreq = COMBO_SCALE[idx];
    playTone(baseFreq, 0, 0.14, "triangle", 0.16);
    if (isFast) {
      // Crisp bright harmonic ping for fast response
      playTone(baseFreq * 1.5, 0.045, 0.12, "sine", 0.11);
    }
  }

  function playWrong() {
    const audio = getContext();
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();

    osc.type = "triangle";
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.19);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);

    osc.connect(gain);
    gain.connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  }

  function playStageUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => {
      playTone(f, i * 0.065, 0.22, "triangle", 0.14);
    });
  }

  function playDemote() {
    playTone(329.63, 0, 0.16, "sine", 0.12);
    playTone(261.63, 0.11, 0.22, "sine", 0.12);
  }

  function playFever() {
    const notes = [659.25, 783.99, 987.77, 1318.51];
    notes.forEach((f, i) => {
      playTone(f, i * 0.05, 0.18, "sine", 0.12);
    });
  }

  function playNewBest() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      playTone(f, i * 0.06, 0.26, "triangle", 0.15);
    });
  }

  function playTick() {
    playTone(880, 0, 0.05, "sine", 0.07);
  }

  function playFinish() {
    playTone(783.99, 0, 0.16, "triangle", 0.14);
    playTone(1046.5, 0.12, 0.32, "triangle", 0.16);
  }

  global.FastReading = global.FastReading || {};
  global.FastReading.Sound = {
    playCorrect,
    playWrong,
    playStageUp,
    playDemote,
    playFever,
    playNewBest,
    playTick,
    playFinish,
  };
})(window);
