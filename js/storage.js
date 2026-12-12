(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    SETTINGS: "fastreading_settings_v1",
    ROUNDS: "fastreading_rounds_v1",
    BEST_SCORES: "fastreading_best_scores_v1",
    CHUNK_CONFIG: "fastreading_chunk_config_v1",
  };

  const DEFAULT_RADIUS = 120;

  const DEFAULT_SETTINGS = {
    exposureY: 10,         // O3: seconds (default 10s)
    reviewSec: 1.5,        // Seconds to show dot pattern after answering
    stepZ: 20,             // O4: px increment on stage up
    format: "round",       // "round" (10 trials) | "timed" (N min) | "sprint" (60s arcade)
    timedMinutes: 10,      // default 10 minutes for timed mode
    mode: "mixed",         // M2: "mixed" | "cluster" | "circle" | "duel" | "word"
    dotSize: 8,            // px diameter of peripheral dots
    showGuide: false,      // invisible boundary by default (M2)
    soundEnabled: true,    // Web Audio sound effects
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
        reviewSec: clampNumber(parsed.reviewSec, 0, 5, DEFAULT_SETTINGS.reviewSec),
        stepZ: clampNumber(parsed.stepZ, 5, 200, DEFAULT_SETTINGS.stepZ),
        timedMinutes: clampNumber(parsed.timedMinutes, 1, 60, DEFAULT_SETTINGS.timedMinutes),
        format: ["round", "timed", "sprint"].includes(parsed.format) ? parsed.format : DEFAULT_SETTINGS.format,
        dotSize: [6, 8, 11].includes(parsed.dotSize) ? parsed.dotSize : DEFAULT_SETTINGS.dotSize,
        mode: ["mixed", "cluster", "circle", "duel", "word", "decoy"].includes(parsed.mode)
          ? parsed.mode
          : DEFAULT_SETTINGS.mode,
        soundEnabled:
          typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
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
      localStorage.removeItem(STORAGE_KEYS.BEST_SCORES);
    } catch {
      // Ignore
    }
  }

  function loadBestScores() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.BEST_SCORES);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }

  function getBestScore(mode) {
    const scores = loadBestScores();
    return Number(scores[mode]) || 0;
  }

  function saveBestScore(mode, score) {
    const scores = loadBestScores();
    const prev = Number(scores[mode]) || 0;
    if (score > prev) {
      scores[mode] = score;
      try {
        localStorage.setItem(STORAGE_KEYS.BEST_SCORES, JSON.stringify(scores));
      } catch {
        // Ignore
      }
      return true;
    }
    return false;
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
        if (r.format === "timed" || r.format === "sprint") {
          lastAttemptPx = r.nextRadiusX || r.radiusX;
        } else {
          lastAttemptPx = r.radiusX;
        }
      }
      if (!last100) {
        if ((r.format === "timed" || r.format === "sprint") && r.best100Px) {
          last100 = r;
          last100Px = r.best100Px;
        } else if (r.format !== "timed" && r.format !== "sprint" && r.perfect) {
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

  const DEFAULT_CHUNK_CONFIG = {
    wpm: 350,
    chunkSize: 2, // 1~4 words per flash
    layout: "center", // "center" | "split"
    splitGap: 110, // px half-gap for split peripheral chunk mode
    text: "",
  };

  function loadChunkConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CHUNK_CONFIG);
      if (!raw) return { ...DEFAULT_CHUNK_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_CHUNK_CONFIG,
        ...parsed,
        wpm: clampNumber(parsed.wpm, 120, 1200, DEFAULT_CHUNK_CONFIG.wpm),
        chunkSize: clampNumber(parsed.chunkSize, 1, 4, DEFAULT_CHUNK_CONFIG.chunkSize),
        layout: ["center", "split"].includes(parsed.layout) ? parsed.layout : DEFAULT_CHUNK_CONFIG.layout,
        splitGap: clampNumber(parsed.splitGap, 50, 260, DEFAULT_CHUNK_CONFIG.splitGap),
        text: typeof parsed.text === "string" ? parsed.text : "",
      };
    } catch {
      return { ...DEFAULT_CHUNK_CONFIG };
    }
  }

  function saveChunkConfig(cfg) {
    try {
      localStorage.setItem(STORAGE_KEYS.CHUNK_CONFIG, JSON.stringify(cfg));
    } catch {
      // Ignore storage quota errors
    }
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
        bestScores: loadBestScores(),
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
    loadBestScores,
    getBestScore,
    saveBestScore,
    loadChunkConfig,
    saveChunkConfig,
    getStartCandidates,
    exportAllData,
    clampNumber,
  };
})(window);
