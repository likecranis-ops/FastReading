(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    SETTINGS: "fastreading_settings_v1",
    ROUNDS: "fastreading_rounds_v1",
  };

  const DEFAULT_RADIUS = 120;

  const DEFAULT_SETTINGS = {
    exposureY: 10,         // O3: seconds (default 10s)
    stepZ: 20,             // O4: px increment on stage up
    format: "round",       // "round" (10 trials, >=90%) | "timed" (N min, 9 streak)
    timedMinutes: 10,      // default 10 minutes for timed mode
    mode: "mixed",         // M2: "mixed" | "cluster" | "circle"
    dotSize: 8,            // px diameter of peripheral dots
    showGuide: false,      // invisible boundary by default (M2)
    preferredStart: "lastAttempt", // O2: "last100" | "lastAttempt" | "custom"
  };

  function getLocalDateKey(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (!raw) return { ...DEFAULT_SETTINGS };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        exposureY: clampNumber(parsed.exposureY, 0.1, 60, DEFAULT_SETTINGS.exposureY),
        stepZ: clampNumber(parsed.stepZ, 5, 200, DEFAULT_SETTINGS.stepZ),
        timedMinutes: clampNumber(parsed.timedMinutes, 1, 60, DEFAULT_SETTINGS.timedMinutes),
        format: ["round", "timed"].includes(parsed.format) ? parsed.format : DEFAULT_SETTINGS.format,
        dotSize: [6, 8, 11].includes(parsed.dotSize) ? parsed.dotSize : DEFAULT_SETTINGS.dotSize,
        mode: ["mixed", "cluster", "circle"].includes(parsed.mode) ? parsed.mode : DEFAULT_SETTINGS.mode,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }

  function loadRounds() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ROUNDS);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveRound(round) {
    const rounds = loadRounds();
    rounds.push(round);
    try {
      localStorage.setItem(STORAGE_KEYS.ROUNDS, JSON.stringify(rounds));
    } catch {
      // Ignore storage quota errors
    }
    return rounds;
  }

  function clearRounds() {
    try {
      localStorage.removeItem(STORAGE_KEYS.ROUNDS);
    } catch {
      // Ignore
    }
  }

  function getStartCandidates(rounds, modeFilter) {
    const allList = rounds || loadRounds();
    const list =
      modeFilter && modeFilter !== "all"
        ? allList.filter((r) => r.mode === modeFilter)
        : allList;

    let last100 = null;
    let last100Px = null;
    let lastAttempt = null;
    let lastAttemptPx = null;

    for (let i = list.length - 1; i >= 0; i--) {
      const r = list[i];
      if (!lastAttempt) {
        lastAttempt = r;
        // For timed mode, the last attempted stage is nextRadiusX (final stage reached)
        lastAttemptPx = r.format === "timed" ? (r.nextRadiusX || r.radiusX) : r.radiusX;
      }
      if (!last100) {
        if (r.format === "timed" && r.best100Px) {
          last100 = r;
          last100Px = r.best100Px;
        } else if (r.format !== "timed" && r.perfect) {
          last100 = r;
          last100Px = r.radiusX;
        }
      }
      if (lastAttempt && last100) break;
    }

    return {
      defaultRadius: DEFAULT_RADIUS,
      last100Px,
      last100Record: last100,
      lastAttemptPx,
      lastAttemptRecord: lastAttempt,
    };
  }

  function clampNumber(val, min, max, fallback) {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.min(max, Math.max(min, num));
  }

  function exportAllData() {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        settings: loadSettings(),
        rounds: loadRounds(),
      },
      null,
      2
    );
  }

  global.FastReading = global.FastReading || {};
  global.FastReading.Storage = {
    DEFAULT_RADIUS,
    DEFAULT_SETTINGS,
    getLocalDateKey,
    loadSettings,
    saveSettings,
    loadRounds,
    saveRound,
    clearRounds,
    getStartCandidates,
    exportAllData,
    clampNumber,
  };
})(window);
