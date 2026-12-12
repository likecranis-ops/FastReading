(function (global) {
  "use strict";

  const { Storage, Generator, Stats, Sound, ChunkReader } = global.FastReading;
  const TRIALS_PER_ROUND = 10;
  const PASS_THRESHOLD = 90; // 90% (9/10)
  const TIMED_STREAK_TARGET = 9; // 9 consecutive correct -> stage up
  const SPRINT_DURATION_SEC = 60; // 60s arcade speed attack
  const SPRINT_STREAK_TARGET = 6; // 6 consecutive correct -> stage up in sprint
  const DEMOTE_WRONG_STREAK = 3; // 3 consecutive wrong -> demote stage
  const MIN_RADIUS = 40;

  function createEmptyCountStats() {
    const map = {};
    for (let n = 1; n <= 9; n++) {
      map[n] = { correct: 0, total: 0 };
    }
    return map;
  }

  function buildCountStatsFromTrials(trials) {
    const map = createEmptyCountStats();
    for (const t of trials) {
      if (map[t.actual]) {
        map[t.actual].total++;
        if (t.correct) map[t.actual].correct++;
      }
    }
    return map;
  }

  const state = {
    phase: "IDLE", // IDLE | FIXATION | STIMULUS | WAITING_ANSWER | FEEDBACK | SESSION_COMPLETE
    settings: Storage.loadSettings(),
    rounds: Storage.loadRounds(),

    // Start screen & stats filter
    selectedStartChoice: "lastAttempt", // last100 | lastAttempt | custom
    statsModeFilter: "all", // all | mixed | cluster | circle

    // Active session state
    activeFormat: "round", // "round" | "timed" | "sprint"
    stageNumber: 1,
    sessionStartRadiusX: Storage.DEFAULT_RADIUS,
    currentRadiusX: Storage.DEFAULT_RADIUS,
    wrongStreak: 0,
    combo: 0,
    maxCombo: 0,
    wasFever: false,

    // Round mode counters
    trialIndex: 0,
    trials: [],

    // Timed & Sprint mode counters
    streak: 0,
    timedCorrect: 0,
    timedTotal: 0,
    timedResponseSumMs: 0,
    timedStagesCleared: 0,
    timedDemotedCount: 0,
    timedBestClearedPx: null,
    timedCountStats: createEmptyCountStats(),
    timedEndAt: 0,
    timedTimerInterval: null,
    lastTickSec: -1,

    // Sprint arcade score
    sprintScore: 0,
    sprintBestBefore: 0,
    sprintNewBestAnnounced: false,

    // Current trial
    currentTrial: null,
    trialShownAt: 0,
    exposureTimer: null,
    phaseTimer: null,
    feedbackNextAction: null,
    capNotified: false,

    // UI modal flags
    statsOpen: false,
    settingsOpen: false,
  };

  // DOM references
  const dom = {
    stage: document.getElementById("stage"),
    guideLayer: document.getElementById("guide-layer"),
    dotsLayer: document.getElementById("dots-layer"),
    wordQuadrants: document.getElementById("word-quadrants"),
    comboAura: document.getElementById("combo-aura"),
    comboBadge: document.getElementById("combo-badge"),
    floatingScoreLayer: document.getElementById("floating-score-layer"),
    feedbackRing: document.getElementById("feedback-ring"),
    feedbackLabel: document.getElementById("feedback-label"),
    toastContainer: document.getElementById("toast-container"),

    hudLeft: document.getElementById("hud-left"),
    hudStage: document.getElementById("hud-stage"),
    hudRadius: document.getElementById("hud-radius"),
    hudProgress: document.getElementById("hud-progress"),
    hudTimerSep: document.getElementById("hud-timer-sep"),
    hudTimer: document.getElementById("hud-timer"),
    hudScoreSep: document.getElementById("hud-score-sep"),
    hudScore: document.getElementById("hud-score"),
    hudModeTag: document.getElementById("hud-mode-tag"),

    btnHome: document.getElementById("btn-home"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    btnSettings: document.getElementById("btn-settings"),
    btnCloseSettings: document.getElementById("btn-close-settings"),
    settingsPanel: document.getElementById("settings-panel"),

    inputExposure: document.getElementById("input-exposure"),
    inputReviewSec: document.getElementById("input-review-sec"),
    inputStepZ: document.getElementById("input-step-z"),
    inputTimedMin: document.getElementById("input-timed-min"),
    settingsModeGroup: document.getElementById("settings-mode-group"),
    settingsDotSizeGroup: document.getElementById("settings-dotsize-group"),
    toggleSound: document.getElementById("toggle-sound"),
    toggleGuide: document.getElementById("toggle-guide"),

    answerBar: document.getElementById("answer-bar"),
    answerButtons: document.getElementById("answer-buttons"),
    duelButtons: document.getElementById("duel-buttons"),
    wordButtons: document.getElementById("word-buttons"),
    answerHint: document.getElementById("answer-hint"),

    startOverlay: document.getElementById("start-overlay"),
    startTodayBest: document.getElementById("start-today-best"),
    startTodayGain: document.getElementById("start-today-gain"),
    startTodayRate: document.getElementById("start-today-rate"),
    streakFire: document.getElementById("streak-fire"),
    streakTitle: document.getElementById("streak-title"),
    streakSub: document.getElementById("streak-sub"),
    streakDays: document.getElementById("streak-days"),
    screenLimitHint: document.getElementById("screen-limit-hint"),

    startFormatCards: document.getElementById("start-format-cards"),
    formatTimedLabel: document.getElementById("format-timed-label"),
    formatSprintBest: document.getElementById("format-sprint-best"),
    startModeCards: document.getElementById("start-mode-cards"),

    choiceLast100: document.getElementById("choice-last-100"),
    choiceLastAttempt: document.getElementById("choice-last-attempt"),
    valLast100: document.getElementById("val-last-100"),
    subLast100: document.getElementById("sub-last-100"),
    valLastAttempt: document.getElementById("val-last-attempt"),
    subLastAttempt: document.getElementById("sub-last-attempt"),
    inputCustomX: document.getElementById("input-custom-x"),

    summaryY: document.getElementById("summary-y"),
    summaryZ: document.getElementById("summary-z"),
    btnStartSettings: document.getElementById("btn-start-settings"),
    btnStartGame: document.getElementById("btn-start-game"),
    btnOpenChunk: document.getElementById("btn-open-chunk"),
    btnOpenStats: document.getElementById("btn-open-stats"),

    sessionOverlay: document.getElementById("session-overlay"),
    sessionBadge: document.getElementById("session-badge"),
    sessionTitle: document.getElementById("session-title"),
    sessionDesc: document.getElementById("session-desc"),
    sessionStat1Label: document.getElementById("session-stat1-label"),
    sessionStat2Label: document.getElementById("session-stat2-label"),
    sessionStat3Label: document.getElementById("session-stat3-label"),
    sessionScore: document.getElementById("session-score"),
    sessionRate: document.getElementById("session-rate"),
    sessionStages: document.getElementById("session-stages"),
    sessionStartX: document.getElementById("session-start-x"),
    sessionEndX: document.getElementById("session-end-x"),
    btnSessionRestart: document.getElementById("btn-session-restart"),
    btnSessionStats: document.getElementById("btn-session-stats"),
    btnSessionHome: document.getElementById("btn-session-home"),

    statsOverlay: document.getElementById("stats-overlay"),
    statsModeTabs: document.getElementById("stats-mode-tabs"),
    btnCloseStats: document.getElementById("btn-close-stats"),
    btnExportData: document.getElementById("btn-export-data"),
    btnResetData: document.getElementById("btn-reset-data"),
  };

  /* =========================================================
     Initialization & Event Binding
     ========================================================= */

  function init() {
    state.selectedStartChoice = state.settings.preferredStart || "lastAttempt";
    if (ChunkReader) {
      ChunkReader.init({
        onExit: returnToStartScreen,
        onRecordSaved: (updatedRounds) => {
          state.rounds = updatedRounds;
        },
      });
    }
    syncSettingsUI();
    refreshStartScreen();
    bindEvents();
    updateScreenLimitHint();
  }

  function bindEvents() {
    // Settings panel toggle (O5)
    dom.btnSettings.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSettings(!state.settingsOpen);
    });
    dom.btnCloseSettings.addEventListener("click", () => toggleSettings(false));
    dom.btnStartSettings.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleSettings(true);
    });

    // Close settings when clicking outside
    document.addEventListener("click", (e) => {
      if (
        state.settingsOpen &&
        !dom.settingsPanel.contains(e.target) &&
        !dom.btnSettings.contains(e.target) &&
        !dom.btnStartSettings.contains(e.target)
      ) {
        toggleSettings(false);
      }
    });

    // Settings inputs (O3, O4, Timed Minutes)
    dom.inputExposure.addEventListener("change", () => {
      state.settings.exposureY = Storage.clampNumber(dom.inputExposure.value, 0.1, 60, 10);
      saveAndSyncSettings();
    });

    dom.inputReviewSec.addEventListener("change", () => {
      state.settings.reviewSec = Storage.clampNumber(dom.inputReviewSec.value, 0, 5, 1.5);
      saveAndSyncSettings();
    });

    dom.inputStepZ.addEventListener("change", () => {
      state.settings.stepZ = Storage.clampNumber(dom.inputStepZ.value, 5, 200, 20);
      saveAndSyncSettings();
    });

    dom.inputTimedMin.addEventListener("change", () => {
      state.settings.timedMinutes = Storage.clampNumber(dom.inputTimedMin.value, 1, 60, 10);
      saveAndSyncSettings();
    });

    // Quick preset chips in settings
    dom.settingsPanel.querySelectorAll(".chip-row").forEach((row) => {
      const targetId = row.dataset.target;
      row.querySelectorAll(".chip").forEach((chip) => {
        chip.addEventListener("click", () => {
          const val = Number(chip.dataset.value);
          if (targetId === "input-exposure") {
            state.settings.exposureY = val;
          } else if (targetId === "input-review-sec") {
            state.settings.reviewSec = val;
          } else if (targetId === "input-step-z") {
            state.settings.stepZ = val;
          } else if (targetId === "input-timed-min") {
            state.settings.timedMinutes = val;
          }
          saveAndSyncSettings();
        });
      });
    });

    // Mode buttons inside settings
    dom.settingsModeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.settings.mode = btn.dataset.mode;
        saveAndSyncSettings();
        if (state.phase === "IDLE") refreshStartScreen();
      });
    });

    // Dot size buttons inside settings
    dom.settingsDotSizeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.settings.dotSize = Number(btn.dataset.dotsize);
        saveAndSyncSettings();
        updateScreenLimitHint();
      });
    });

    // Sound toggle
    dom.toggleSound.addEventListener("change", () => {
      state.settings.soundEnabled = dom.toggleSound.checked;
      saveAndSyncSettings();
      if (state.settings.soundEnabled) playSfx("playCorrect", 1, false);
    });

    // Guide toggle
    dom.toggleGuide.addEventListener("change", () => {
      state.settings.showGuide = dom.toggleGuide.checked;
      saveAndSyncSettings();
      renderGuideLayer();
    });

    // Start screen format cards (Round vs Timed)
    dom.startFormatCards.querySelectorAll(".mode-card").forEach((card) => {
      card.addEventListener("click", () => {
        state.settings.format = card.dataset.format;
        saveAndSyncSettings();
      });
    });

    // Start screen mode cards (M2)
    dom.startModeCards.querySelectorAll(".mode-card").forEach((card) => {
      card.addEventListener("click", () => {
        state.settings.mode = card.dataset.mode;
        saveAndSyncSettings();
        refreshStartScreen();
      });
    });

    // Start screen radius choices (O2)
    dom.choiceLast100.addEventListener("click", () => selectStartChoice("last100"));
    dom.choiceLastAttempt.addEventListener("click", () => selectStartChoice("lastAttempt"));
    dom.inputCustomX.addEventListener("input", () => {
      selectStartChoice("custom");
    });

    // Start / Navigation buttons
    dom.btnStartGame.addEventListener("click", startFromStartScreen);
    if (dom.btnOpenChunk && ChunkReader) {
      dom.btnOpenChunk.addEventListener("click", () => {
        toggleSettings(false);
        ChunkReader.openSetupModal();
      });
    }
    dom.btnHome.addEventListener("click", exitTrainingToStart);
    dom.btnSessionHome.addEventListener("click", returnToStartScreen);
    dom.btnSessionRestart.addEventListener("click", () => {
      startSession(state.sessionStartRadiusX);
    });

    // Answer pad buttons (M3: 1~9, Duel, Word 1~4)
    dom.answerButtons.querySelectorAll(".num-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.num);
        handleAnswer(num);
      });
    });

    dom.duelButtons.querySelectorAll(".duel-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        handleAnswer(btn.dataset.side);
      });
    });

    dom.wordButtons.querySelectorAll(".word-choice-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        handleAnswer(Number(btn.dataset.choice));
      });
    });

    dom.wordQuadrants.querySelectorAll(".word-quad-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        handleAnswer(Number(btn.dataset.choice));
      });
    });

    // Stats modal & mode filter tabs (O1)
    dom.btnOpenStats.addEventListener("click", () => openStatsModal("all"));
    dom.btnSessionStats.addEventListener("click", () => openStatsModal(state.settings.mode));
    dom.btnCloseStats.addEventListener("click", closeStatsModal);
    dom.statsOverlay.addEventListener("click", (e) => {
      if (e.target === dom.statsOverlay) closeStatsModal();
    });

    dom.statsModeTabs.querySelectorAll(".filter-tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        state.statsModeFilter = tab.dataset.filter;
        syncStatsTabs();
        Stats.renderStatsModal(state.rounds, state.statsModeFilter);
      });
    });

    dom.btnExportData.addEventListener("click", () => {
      const json = Storage.exportAllData();
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fastreading-backup-${Storage.getLocalDateKey()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    dom.btnResetData.addEventListener("click", () => {
      if (confirm("저장된 모든 독시야 트레이닝 기록을 초기화할까요?")) {
        Storage.clearRounds();
        state.rounds = [];
        Stats.renderStatsModal(state.rounds, state.statsModeFilter);
        refreshStartScreen();
      }
    });

    // Fullscreen toggle
    dom.btnFullscreen.addEventListener("click", toggleFullscreen);

    // Keyboard controls
    document.addEventListener("keydown", handleKeyDown);

    // Resize updates
    window.addEventListener("resize", () => {
      updateScreenLimitHint();
      renderGuideLayer();
    });
  }

  /* =========================================================
     Settings & Start Screen UI
     ========================================================= */

  function toggleSettings(open) {
    state.settingsOpen = open;
    dom.settingsPanel.classList.toggle("hidden", !open);
    dom.btnSettings.classList.toggle("active", open);
  }

  function saveAndSyncSettings() {
    Storage.saveSettings(state.settings);
    syncSettingsUI();
  }

  function syncSettingsUI() {
    const s = state.settings;
    dom.inputExposure.value = s.exposureY;
    dom.inputReviewSec.value = s.reviewSec;
    dom.inputStepZ.value = s.stepZ;
    dom.inputTimedMin.value = s.timedMinutes;
    dom.summaryY.textContent = s.exposureY;
    dom.summaryZ.textContent = s.stepZ;
    dom.formatTimedLabel.textContent = s.timedMinutes;
    dom.toggleSound.checked = Boolean(s.soundEnabled);
    dom.toggleGuide.checked = Boolean(s.showGuide);

    // Highlight active chips
    dom.settingsPanel.querySelectorAll('.chip-row[data-target="input-exposure"] .chip').forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.value) === Number(s.exposureY));
    });
    dom.settingsPanel.querySelectorAll('.chip-row[data-target="input-review-sec"] .chip').forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.value) === Number(s.reviewSec));
    });
    dom.settingsPanel.querySelectorAll('.chip-row[data-target="input-step-z"] .chip').forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.value) === Number(s.stepZ));
    });
    dom.settingsPanel.querySelectorAll('.chip-row[data-target="input-timed-min"] .chip').forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.value) === Number(s.timedMinutes));
    });

    // Format cards
    dom.startFormatCards.querySelectorAll(".mode-card").forEach((card) => {
      card.classList.toggle("selected", card.dataset.format === s.format);
    });

    // Mode buttons (both settings & start screen)
    dom.settingsModeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.mode === s.mode);
    });
    dom.startModeCards.querySelectorAll(".mode-card").forEach((card) => {
      card.classList.toggle("selected", card.dataset.mode === s.mode);
    });

    // Dot size buttons
    dom.settingsDotSizeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.dotsize) === Number(s.dotSize));
    });
  }

  function refreshStartScreen() {
    const mode = state.settings.mode;
    const summary = Stats.computeSummary(state.rounds, mode);
    const candidates = Storage.getStartCandidates(state.rounds, mode);
    const bestSprint = Storage.getBestScore(mode);

    if (dom.formatSprintBest) {
      dom.formatSprintBest.textContent =
        bestSprint > 0
          ? `최고 기록 ${bestSprint.toLocaleString()}점 · 경신 도전!`
          : `콤보·속도 보너스 최고점 도전!`;
    }

    // O1 quick strip (for currently selected mode)
    dom.startTodayBest.textContent =
      summary.todayBestPassedPx !== null ? `${summary.todayBestPassedPx} px` : "-";
    dom.startTodayGain.textContent = `+${summary.todayGainPx} px`;
    dom.startTodayRate.textContent =
      summary.todayRate !== null ? `${summary.todayRate}%` : "-";

    // Attendance streak bar
    renderAttendanceStreak();

    // O2 two start choices: last 100% px & last attempted px
    const last100Val = candidates.last100Px !== null ? candidates.last100Px : candidates.defaultRadius;
    const lastAttemptVal =
      candidates.lastAttemptPx !== null ? candidates.lastAttemptPx : candidates.defaultRadius;
    const modeName = Stats.MODE_LABELS[mode] || mode;

    dom.valLast100.textContent = `${last100Val} px`;
    dom.subLast100.textContent = candidates.last100Record
      ? `${candidates.last100Record.dateKey} · ${modeName} 완벽 달성`
      : `${modeName} 기록 없음 · 기본값`;

    dom.valLastAttempt.textContent = `${lastAttemptVal} px`;
    if (candidates.lastAttemptRecord) {
      const r = candidates.lastAttemptRecord;
      if (r.format === "sprint") {
        dom.subLastAttempt.textContent = `${r.dateKey} · 60초 어택 (${(r.score || 0).toLocaleString()}점)`;
      } else if (r.format === "timed") {
        dom.subLastAttempt.textContent = `${r.dateKey} · 시간제 (${r.rate}%)`;
      } else {
        dom.subLastAttempt.textContent = r.passed
          ? `${r.dateKey} · ${r.rate}% (다음 ${r.nextRadiusX}px)`
          : `${r.dateKey} · ${r.rate}% 재도전`;
      }
    } else {
      dom.subLastAttempt.textContent = `${modeName} 기록 없음 · 기본값`;
    }

    selectStartChoice(state.selectedStartChoice, true);
  }

  function renderAttendanceStreak() {
    if (!dom.streakTitle || !dom.streakDays) return;
    const info = Stats.computeAttendanceStreak(state.rounds);

    dom.streakFire.classList.toggle("inactive", info.currentStreak === 0);
    dom.streakTitle.textContent =
      info.currentStreak > 0 ? `${info.currentStreak}일 연속 출석 중` : "출석 스트릭 시작 전";

    if (info.todayDone) {
      dom.streakSub.textContent = `오늘 출석 완료! · 최장 ${info.bestStreak}일 · 누적 ${info.totalDays}일`;
    } else if (info.currentStreak > 0) {
      dom.streakSub.textContent = `오늘 1판 완료하면 ${info.currentStreak + 1}일 연속! · 최장 ${info.bestStreak}일`;
    } else {
      dom.streakSub.textContent =
        info.bestStreak > 0
          ? `오늘 1판으로 다시 시작! (역대 최장 ${info.bestStreak}일)`
          : "오늘 첫 트레이닝을 완료하고 연속 출석을 쌓아보세요";
    }

    dom.streakDays.innerHTML = info.last7Days
      .map((d) => {
        const cls = ["streak-day"];
        if (d.done) cls.push("done");
        if (d.isToday) cls.push("today");
        return `
          <div class="${cls.join(" ")}" title="${d.dateKey}${d.done ? " 출석 완료" : ""}">
            <span class="streak-dot">${d.done ? "✓" : ""}</span>
            <span class="streak-day-label">${d.dayLabel}</span>
          </div>
        `;
      })
      .join("");
  }

  function selectStartChoice(choice, silent) {
    state.selectedStartChoice = choice;
    const candidates = Storage.getStartCandidates(state.rounds, state.settings.mode);

    dom.choiceLast100.classList.toggle("selected", choice === "last100");
    dom.choiceLastAttempt.classList.toggle("selected", choice === "lastAttempt");

    if (choice === "last100") {
      const px = candidates.last100Px !== null ? candidates.last100Px : candidates.defaultRadius;
      dom.inputCustomX.value = px;
    } else if (choice === "lastAttempt") {
      const px =
        candidates.lastAttemptPx !== null ? candidates.lastAttemptPx : candidates.defaultRadius;
      dom.inputCustomX.value = px;
    }

    if (!silent) {
      state.settings.preferredStart = choice;
      Storage.saveSettings(state.settings);
    }
  }

  function updateScreenLimitHint() {
    const maxSafe = Generator.getMaxSafeRadius(
      window.innerWidth,
      window.innerHeight,
      state.settings.dotSize
    );
    dom.screenLimitHint.textContent = `현재 화면 최대 권장 반지름: ${maxSafe}px`;
  }

  /* =========================================================
     Toast Notification (Non-blocking Stage Banner)
     ========================================================= */

  function showToast(title, subtitle, variant, durationMs) {
    const toast = document.createElement("div");
    toast.className = `toast ${variant || "info"}`;
    toast.innerHTML = subtitle
      ? `<span>${title}</span><span class="toast-sub">${subtitle}</span>`
      : `<span>${title}</span>`;

    // Keep only the latest centered toast so it never clutters the fixation point
    dom.toastContainer.innerHTML = "";
    dom.toastContainer.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("show");
    });

    const hold = durationMs || 1150;
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => {
        toast.remove();
      }, 220);
    }, hold);
  }

  /* =========================================================
     Sound & Combo / Floating Score Helpers
     ========================================================= */

  function playSfx(methodName, ...args) {
    if (!state.settings.soundEnabled || !Sound || typeof Sound[methodName] !== "function") return;
    try {
      Sound[methodName](...args);
    } catch {
      // Ignore audio policy errors
    }
  }

  function updateComboUI() {
    const c = state.combo;
    const isSprint = state.activeFormat === "sprint";

    if (c < 2) {
      dom.comboAura.className = "combo-aura";
      dom.comboBadge.className = "combo-badge";
      dom.comboBadge.textContent = "";
      return;
    }

    if (c >= 8) {
      dom.comboAura.className = "combo-aura combo-fever";
      dom.comboBadge.className = "combo-badge show fever";
      dom.comboBadge.textContent = isSprint ? `⚡ FEVER ${c} · x4` : `⚡ FEVER ${c} COMBO!`;
    } else if (c >= 5) {
      dom.comboAura.className = "combo-aura combo-hot";
      dom.comboBadge.className = "combo-badge show hot";
      dom.comboBadge.textContent = isSprint ? `🔥 ${c} COMBO · x3` : `🔥 ${c} COMBO`;
    } else {
      dom.comboAura.className = "combo-aura combo-warm";
      dom.comboBadge.className = "combo-badge show";
      dom.comboBadge.textContent = isSprint ? `🔥 ${c} COMBO · x2` : `🔥 ${c} COMBO`;
    }
  }

  function spawnFloatingScore(text, tier) {
    const el = document.createElement("div");
    el.className = `floating-score ${tier || ""}`;
    el.textContent = text;
    dom.floatingScoreLayer.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 880);
  }

  /* =========================================================
     Game Loop (10-Round, Timed 9-Streak, & 60s Speed Attack)
     ========================================================= */

  function startFromStartScreen() {
    const chosenX = Storage.clampNumber(dom.inputCustomX.value, 40, 1200, Storage.DEFAULT_RADIUS);
    startSession(chosenX);
  }

  function startSession(startRadiusX) {
    clearAllTimers();
    toggleSettings(false);
    closeStatsModal();

    state.activeFormat = state.settings.format;
    state.stageNumber = 1;
    state.sessionStartRadiusX = startRadiusX;
    state.currentRadiusX = startRadiusX;
    state.wrongStreak = 0;
    state.combo = 0;
    state.maxCombo = 0;
    state.wasFever = false;
    state.capNotified = false;

    // Reset round counters
    state.trialIndex = 0;
    state.trials = [];

    // Reset timed & sprint counters
    state.streak = 0;
    state.timedCorrect = 0;
    state.timedTotal = 0;
    state.timedResponseSumMs = 0;
    state.timedStagesCleared = 0;
    state.timedDemotedCount = 0;
    state.timedBestClearedPx = null;
    state.timedCountStats = createEmptyCountStats();
    state.lastTickSec = -1;

    // Reset sprint arcade score
    state.sprintScore = 0;
    state.sprintBestBefore = Storage.getBestScore(state.settings.mode);
    state.sprintNewBestAnnounced = false;

    dom.startOverlay.classList.add("hidden");
    dom.sessionOverlay.classList.add("hidden");
    dom.hudLeft.classList.remove("hidden");
    dom.answerBar.classList.remove("hidden");

    const isTimed = state.activeFormat === "timed";
    const isSprint = state.activeFormat === "sprint";
    const hasTimer = isTimed || isSprint;

    dom.hudTimerSep.classList.toggle("hidden", !hasTimer);
    dom.hudTimer.classList.toggle("hidden", !hasTimer);
    dom.hudScoreSep.classList.toggle("hidden", !isSprint);
    dom.hudScore.classList.toggle("hidden", !isSprint);

    syncAnswerBarForMode(state.settings.mode);
    updateComboUI();

    if (isSprint) {
      state.timedEndAt = Date.now() + SPRINT_DURATION_SEC * 1000;
      updateTimedClock();
      state.timedTimerInterval = setInterval(updateTimedClock, 150);
      const bestTxt =
        state.sprintBestBefore > 0
          ? `최고 ${state.sprintBestBefore.toLocaleString()}점 돌파 도전!`
          : `빠르게 맞혀 콤보·피버 점수를 쌓으세요!`;
      showToast(`⚡ 60초 스피드 어택 · ${startRadiusX}px`, bestTxt, "fever", 1150);
    } else if (isTimed) {
      const durationMs = state.settings.timedMinutes * 60 * 1000;
      state.timedEndAt = Date.now() + durationMs;
      updateTimedClock();
      state.timedTimerInterval = setInterval(updateTimedClock, 250);
      showToast(
        `Stage 1 · ${startRadiusX}px`,
        `${state.settings.timedMinutes}분 제한 · 9연속 승급 / 3연속 오답 강등`,
        "info",
        1150
      );
    } else {
      showToast(
        `Stage 1 · ${startRadiusX}px`,
        "90% 이상 승급 / 3연속 오답 강등",
        "info",
        1100
      );
    }

    renderGuideLayer();
    beginNextTrial(1200);
  }

  function updateTimedClock() {
    const remainingMs = Math.max(0, state.timedEndAt - Date.now());
    const totalSec = Math.ceil(remainingMs / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    dom.hudTimer.textContent = `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
    dom.hudTimer.classList.toggle("low", totalSec <= (state.activeFormat === "sprint" ? 10 : 30));

    if (state.activeFormat === "sprint" && totalSec > 0 && totalSec <= 5 && totalSec !== state.lastTickSec) {
      state.lastTickSec = totalSec;
      playSfx("playTick");
    }

    if (remainingMs <= 0) {
      finishTimedSession(false);
    }
  }

  function beginNextTrial(delayMs) {
    clearTrialTimers();
    clearDots();
    hideWordQuadrants();
    clearFeedback();

    state.phase = "FIXATION";
    updateHUD();

    state.phaseTimer = setTimeout(() => {
      showStimulus();
    }, delayMs || 420);
  }

  function getWordExposureMs() {
    // Word flash works best at 0.3~1.0s; default to 0.5s if user kept a long dot exposure (>1s)
    if (state.settings.exposureY <= 1) {
      return Math.max(100, Math.round(state.settings.exposureY * 1000));
    }
    return 500;
  }

  function showStimulus() {
    const trial = Generator.generateTrial({
      radiusX: state.currentRadiusX,
      modeSetting: state.settings.mode,
      dotSize: state.settings.dotSize,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    });

    state.currentTrial = trial;
    state.trialShownAt = performance.now();
    state.phase = "STIMULUS";
    hideWordQuadrants();

    if (trial.isCapped && !state.capNotified) {
      state.capNotified = true;
      showToast("화면 최대 권장 반지름 도달", "F11 전체화면으로 더 넓게 연습하세요", "info", 2400);
    }

    syncAnswerBarForMode(trial.mode, trial);
    updateHUD(trial.mode);
    renderStimulus(trial, null);

    // M2 + O3: Hide stimulus after Y seconds (Word mode: crisp flash -> show 4-quadrant choices)
    const exposureMs =
      trial.mode === "word"
        ? getWordExposureMs()
        : Math.max(100, Math.round(state.settings.exposureY * 1000));

    state.exposureTimer = setTimeout(() => {
      if (state.phase === "STIMULUS") {
        clearDots();
        state.phase = "WAITING_ANSWER";
        if (trial.mode === "word") {
          state.trialShownAt = performance.now();
          showWordQuadrants(trial);
        }
      }
    }, exposureMs);
  }

  function getReviewDurationMs(isCorrect) {
    if (state.activeFormat === "sprint") {
      return isCorrect ? 360 : 850;
    }
    const baseMs = Math.round((state.settings.reviewSec ?? 1.5) * 1000);
    if (baseMs <= 0) {
      return isCorrect ? 360 : 620;
    }
    return isCorrect ? baseMs : baseMs + 500;
  }

  function scheduleFeedbackNext(delayMs, action) {
    state.feedbackNextAction = action;
    state.phaseTimer = setTimeout(() => {
      const fn = state.feedbackNextAction;
      state.feedbackNextAction = null;
      if (fn) fn();
    }, delayMs);
  }

  function handleAnswer(input) {
    if (state.phase !== "STIMULUS" && state.phase !== "WAITING_ANSWER") return;
    if (!state.currentTrial) return;

    const trial = state.currentTrial;
    // In word mode, wait until the flash disappears and 4-quadrant choices appear
    if (trial.mode === "word" && state.phase !== "WAITING_ANSWER") return;

    clearTrialTimers();

    const responseMs = Math.max(1, Math.round(performance.now() - state.trialShownAt));
    let isCorrect = false;
    let actualForStats = null;
    let feedbackText = "";

    if (trial.mode === "duel") {
      isCorrect = input === trial.answerSide;
      const winLabel = trial.answerSide === "left" ? "왼쪽" : "오른쪽";
      feedbackText = isCorrect
        ? `정답! (${trial.leftCount} vs ${trial.rightCount})`
        : `오답 · ${winLabel} 많음 (${trial.leftCount} vs ${trial.rightCount})`;

      const btn = dom.duelButtons.querySelector(`.duel-btn[data-side="${input}"]`);
      if (btn) {
        btn.classList.add("pressed");
        setTimeout(() => btn.classList.remove("pressed"), 140);
      }
    } else if (trial.mode === "word") {
      isCorrect = Number(input) === trial.correctIndex;
      feedbackText = isCorrect
        ? `정답! "${trial.targetWord}"`
        : `오답 · 정답 "${trial.targetWord}"`;

      // Highlight correct and wrong quadrant buttons around center fixation dot
      dom.wordQuadrants.querySelectorAll(".word-quad-btn").forEach((btn) => {
        const idx = Number(btn.dataset.choice);
        if (idx === trial.correctIndex) {
          btn.classList.add("choice-correct");
        } else if (idx === Number(input) && !isCorrect) {
          btn.classList.add("choice-wrong");
        } else {
          btn.classList.add("choice-dim");
        }
      });
    } else {
      actualForStats = trial.count;
      isCorrect = Number(input) === trial.count;
      if (trial.mode === "decoy") {
        feedbackText = isCorrect
          ? `정답! (검은 점 ${trial.count}개)`
          : `오답 · 검은 점 ${trial.count}개 (입력 ${input})`;
      } else {
        feedbackText = isCorrect
          ? `정답! (${trial.count}개)`
          : `오답 · 정답 ${trial.count}개 (입력 ${input})`;
      }

      const btn = dom.answerButtons.querySelector(`.num-btn[data-num="${input}"]`);
      if (btn) {
        btn.classList.add("pressed");
        setTimeout(() => btn.classList.remove("pressed"), 140);
      }
    }

    // Update combo & play sound
    if (isCorrect) {
      state.combo++;
      if (state.combo > state.maxCombo) state.maxCombo = state.combo;
      const isBlitz = responseMs <= 900;
      const isFast = responseMs <= 1600;

      if (state.combo === 8 && !state.wasFever) {
        state.wasFever = true;
        playSfx("playFever");
      } else {
        playSfx("playCorrect", state.combo, isFast);
      }

      // Award sprint points & floating feedback
      if (state.activeFormat === "sprint") {
        const speedBonus = isBlitz ? 100 : isFast ? 50 : 0;
        const mult = state.combo >= 8 ? 4 : state.combo >= 5 ? 3 : state.combo >= 2 ? 2 : 1;
        const gained = (100 + speedBonus) * mult;
        state.sprintScore += gained;

        const tag = state.combo >= 8 ? "FEVER!" : isBlitz ? "BLITZ!" : isFast ? "FAST!" : "";
        const tier = state.combo >= 8 ? "fever" : isFast ? "fast" : "";
        spawnFloatingScore(`+${gained}${tag ? " " + tag : ""}`, tier);

        if (
          state.sprintBestBefore > 0 &&
          state.sprintScore > state.sprintBestBefore &&
          !state.sprintNewBestAnnounced
        ) {
          state.sprintNewBestAnnounced = true;
          playSfx("playNewBest");
          showToast("🏆 NEW BEST!", `최고 기록 ${state.sprintScore.toLocaleString()}점 돌파!`, "new-best", 1300);
        }
      } else if (isBlitz && state.combo >= 3) {
        spawnFloatingScore(`⚡ ${state.combo} COMBO!`, state.combo >= 8 ? "fever" : "fast");
      }
    } else {
      state.combo = 0;
      state.wasFever = false;
      playSfx("playWrong");
    }

    updateComboUI();

    state.phase = "FEEDBACK";
    const showReview = state.activeFormat === "sprint" || (state.settings.reviewSec ?? 1.5) > 0;
    if (showReview) {
      renderStimulus(trial, isCorrect ? "reveal-correct" : "reveal-wrong");
    } else {
      clearDots();
    }
    showFeedback(isCorrect, feedbackText);

    if (state.activeFormat === "timed" || state.activeFormat === "sprint") {
      handleTimedAnswer(isCorrect, actualForStats, responseMs);
    } else {
      handleRoundAnswer(isCorrect, actualForStats, input, responseMs);
    }
  }

  function handleRoundAnswer(isCorrect, actual, num, responseMs) {
    state.trials.push({
      index: state.trialIndex + 1,
      mode: state.currentTrial.mode,
      actual,
      answer: num,
      correct: isCorrect,
      responseMs,
    });

    state.trialIndex++;

    if (isCorrect) {
      state.wrongStreak = 0;
    } else {
      state.wrongStreak++;
    }

    const delay = getReviewDurationMs(isCorrect);

    // 3 consecutive wrong answers -> immediate demotion
    if (state.wrongStreak >= DEMOTE_WRONG_STREAK) {
      scheduleFeedbackNext(delay, () => {
        demoteRoundAndContinue();
      });
      return;
    }

    scheduleFeedbackNext(delay, () => {
      if (state.trialIndex >= TRIALS_PER_ROUND) {
        completeRoundAndAutoAdvance();
      } else {
        beginNextTrial();
      }
    });
  }

  function demoteRoundAndContinue() {
    const total = state.trials.length;
    const correct = state.trials.filter((t) => t.correct).length;
    const rate = total > 0 ? Math.round((correct / total) * 100) : 0;
    const avgResponseMs = Math.round(
      state.trials.reduce((sum, t) => sum + t.responseMs, 0) / Math.max(1, total)
    );

    const prevRadiusX = state.currentRadiusX;
    const nextRadiusX = Math.max(MIN_RADIUS, prevRadiusX - state.settings.stepZ);
    const diff = prevRadiusX - nextRadiusX;

    const roundRecord = {
      id: Date.now(),
      format: "round",
      timestamp: new Date().toISOString(),
      dateKey: Storage.getLocalDateKey(),
      radiusX: prevRadiusX,
      nextRadiusX,
      mode: state.settings.mode,
      correct,
      total,
      rate,
      passed: false,
      perfect: false,
      demoted: true,
      avgResponseMs,
      exposureY: state.settings.exposureY,
      stepZ: state.settings.stepZ,
      countStats: buildCountStatsFromTrials(state.trials),
    };

    state.rounds = Storage.saveRound(roundRecord);

    state.trialIndex = 0;
    state.trials = [];
    state.wrongStreak = 0;
    state.stageNumber = Math.max(1, state.stageNumber - 1);
    state.currentRadiusX = nextRadiusX;
    renderGuideLayer();

    playSfx("playDemote");
    showToast(
      `Stage ${state.stageNumber} · ${nextRadiusX}px 강등`,
      diff > 0 ? `3연속 오답 · -${diff}px` : `3연속 오답 · 최소 반지름 유지`,
      "demote",
      1250
    );

    beginNextTrial(1350);
  }

  function completeRoundAndAutoAdvance() {
    const total = state.trials.length;
    const correct = state.trials.filter((t) => t.correct).length;
    const rate = Math.round((correct / total) * 100);
    const passed = rate >= PASS_THRESHOLD;
    const perfect = rate === 100;
    const avgResponseMs = Math.round(
      state.trials.reduce((sum, t) => sum + t.responseMs, 0) / Math.max(1, total)
    );

    const prevRadiusX = state.currentRadiusX;
    const nextRadiusX = passed ? prevRadiusX + state.settings.stepZ : prevRadiusX;

    const roundRecord = {
      id: Date.now(),
      format: "round",
      timestamp: new Date().toISOString(),
      dateKey: Storage.getLocalDateKey(),
      radiusX: prevRadiusX,
      nextRadiusX,
      mode: state.settings.mode,
      correct,
      total,
      rate,
      passed,
      perfect,
      demoted: false,
      avgResponseMs,
      exposureY: state.settings.exposureY,
      stepZ: state.settings.stepZ,
      countStats: buildCountStatsFromTrials(state.trials),
    };

    state.rounds = Storage.saveRound(roundRecord);

    // Auto-advance without stopping + Centered Stage Toast Popup
    state.trialIndex = 0;
    state.trials = [];
    state.wrongStreak = 0;

    if (passed) {
      state.stageNumber++;
      state.currentRadiusX = nextRadiusX;
      renderGuideLayer();
      playSfx("playStageUp");
      showToast(
        `Stage ${state.stageNumber} · ${nextRadiusX}px`,
        `${correct}/${total} (${rate}%) 성공 · +${state.settings.stepZ}px`,
        "stage-up",
        1200
      );
    } else {
      showToast(
        `Stage ${state.stageNumber} · ${prevRadiusX}px 재도전`,
        `${correct}/${total} (${rate}%) · 목표 90%`,
        "retry",
        1150
      );
    }

    beginNextTrial(1300);
  }

  function handleTimedAnswer(isCorrect, actual, responseMs) {
    const isSprint = state.activeFormat === "sprint";
    const streakTarget = isSprint ? SPRINT_STREAK_TARGET : TIMED_STREAK_TARGET;

    state.timedTotal++;
    state.timedResponseSumMs += responseMs;
    if (actual && state.timedCountStats[actual]) {
      state.timedCountStats[actual].total++;
      if (isCorrect) state.timedCountStats[actual].correct++;
    }

    let pendingStageEvent = null;
    if (isCorrect) {
      state.timedCorrect++;
      state.streak++;
      state.wrongStreak = 0;

      if (state.streak >= streakTarget) {
        // Streak target reached -> automatic stage up!
        const clearedPx = state.currentRadiusX;
        state.timedBestClearedPx =
          state.timedBestClearedPx === null
            ? clearedPx
            : Math.max(state.timedBestClearedPx, clearedPx);
        state.timedStagesCleared++;
        state.stageNumber++;
        state.streak = 0;
        state.currentRadiusX = clearedPx + state.settings.stepZ;
        if (isSprint) {
          state.sprintScore += 250;
        }
        pendingStageEvent = {
          title: `Stage ${state.stageNumber} · ${state.currentRadiusX}px`,
          sub: isSprint
            ? `${streakTarget}연속 승급! +${state.settings.stepZ}px · 보너스 +250점`
            : `${streakTarget}연속 달성! +${state.settings.stepZ}px`,
          variant: "stage-up",
          sfx: "playStageUp",
          duration: isSprint ? 900 : 1200,
          nextDelay: isSprint ? 750 : 1300,
        };
      }
    } else {
      state.streak = 0;
      state.wrongStreak++;

      if (state.wrongStreak >= DEMOTE_WRONG_STREAK) {
        // 3 consecutive wrong -> demote stage with red toast!
        const prevRadiusX = state.currentRadiusX;
        const nextRadiusX = Math.max(MIN_RADIUS, prevRadiusX - state.settings.stepZ);
        const diff = prevRadiusX - nextRadiusX;
        state.wrongStreak = 0;
        state.timedDemotedCount++;
        state.stageNumber = Math.max(1, state.stageNumber - 1);
        state.currentRadiusX = nextRadiusX;
        pendingStageEvent = {
          title: `Stage ${state.stageNumber} · ${nextRadiusX}px 강등`,
          sub: diff > 0 ? `3연속 오답 · -${diff}px` : `3연속 오답 · 최소 반지름 유지`,
          variant: "demote",
          sfx: "playDemote",
          duration: isSprint ? 900 : 1250,
          nextDelay: isSprint ? 800 : 1350,
        };
      }
    }

    updateHUD();

    const delay = getReviewDurationMs(isCorrect);
    scheduleFeedbackNext(delay, () => {
      if (state.phase === "SESSION_COMPLETE" || state.phase === "IDLE") return;
      if (pendingStageEvent) {
        renderGuideLayer();
        playSfx(pendingStageEvent.sfx);
        showToast(
          pendingStageEvent.title,
          pendingStageEvent.sub,
          pendingStageEvent.variant,
          pendingStageEvent.duration
        );
        beginNextTrial(pendingStageEvent.nextDelay);
      } else {
        beginNextTrial(isSprint ? 240 : 420);
      }
    });
  }

  function finishTimedSession(endedEarly) {
    clearAllTimers();
    clearDots();
    hideWordQuadrants();
    clearFeedback();

    const isSprint = state.activeFormat === "sprint";

    // Only save if at least 1 trial was answered
    let record = null;
    if (state.timedTotal > 0) {
      const rate = Math.round((state.timedCorrect / state.timedTotal) * 100);
      const avgResponseMs = Math.round(state.timedResponseSumMs / state.timedTotal);
      const bestPassedPx =
        state.timedBestClearedPx !== null ? state.timedBestClearedPx : state.sessionStartRadiusX;
      const isNewBest = isSprint ? Storage.saveBestScore(state.settings.mode, state.sprintScore) : false;

      record = {
        id: Date.now(),
        format: isSprint ? "sprint" : "timed",
        durationMin: isSprint ? 1 : state.settings.timedMinutes,
        timestamp: new Date().toISOString(),
        dateKey: Storage.getLocalDateKey(),
        startRadiusX: state.sessionStartRadiusX,
        radiusX: bestPassedPx,
        nextRadiusX: state.currentRadiusX,
        best100Px: state.timedBestClearedPx,
        stagesCleared: state.timedStagesCleared,
        demotedCount: state.timedDemotedCount,
        mode: state.settings.mode,
        correct: state.timedCorrect,
        total: state.timedTotal,
        rate,
        passed: state.timedStagesCleared > 0,
        perfect: state.timedStagesCleared > 0,
        avgResponseMs,
        exposureY: state.settings.exposureY,
        stepZ: state.settings.stepZ,
        countStats: state.timedCountStats,
        score: isSprint ? state.sprintScore : undefined,
        maxCombo: state.maxCombo,
        isNewBest,
      };
      state.rounds = Storage.saveRound(record);
    }

    if (endedEarly) {
      returnToStartScreen();
      return;
    }

    playSfx(record?.isNewBest ? "playNewBest" : "playFinish");
    state.phase = "SESSION_COMPLETE";
    renderTimedSessionSummary(record);
  }

  function renderTimedSessionSummary(r) {
    const isSprint = state.activeFormat === "sprint";
    const correct = r ? r.correct : 0;
    const total = r ? r.total : 0;
    const rate = r ? r.rate : 0;
    const stages = r ? r.stagesCleared : 0;
    const startX = state.sessionStartRadiusX;
    const endX = state.currentRadiusX;

    if (isSprint) {
      const score = r ? r.score || 0 : 0;
      const isNewBest = Boolean(r && r.isNewBest);
      dom.sessionBadge.className = isNewBest ? "result-badge success" : "result-badge retry";
      dom.sessionBadge.textContent = isNewBest ? "🏆 신기록 달성!" : "⚡ 60초 스피드 어택 완료!";
      dom.sessionTitle.textContent = `${score.toLocaleString()}점`;
      dom.sessionDesc.textContent = isNewBest
        ? `최고 기록을 경신했습니다! (${correct}/${total} 정답 · 최고 ${state.maxCombo}콤보)`
        : `최고 기록: ${Storage.getBestScore(state.settings.mode).toLocaleString()}점 · 다시 도전해보세요!`;

      dom.sessionStat1Label.textContent = "정답 / 시도";
      dom.sessionStat2Label.textContent = "정확도";
      dom.sessionStat3Label.textContent = "최고 콤보";
      dom.sessionScore.textContent = `${correct} / ${total}`;
      dom.sessionRate.textContent = `${rate}%`;
      dom.sessionStages.textContent = `${state.maxCombo}연속`;
    } else {
      dom.sessionBadge.className = stages > 0 ? "result-badge success" : "result-badge retry";
      dom.sessionBadge.textContent =
        stages > 0 ? `${stages}단계 승급 완료!` : `${state.settings.timedMinutes}분 세션 종료`;
      dom.sessionTitle.textContent = `시간제한 트레이닝 완료`;
      dom.sessionDesc.textContent =
        stages > 0
          ? `총 ${endX - startX}px 독시야가 넓어졌습니다. 수고하셨습니다!`
          : `9개 연속 정답을 달성하면 다음 스테이지로 올라갑니다.`;

      dom.sessionStat1Label.textContent = "정답 / 시도";
      dom.sessionStat2Label.textContent = "성공률";
      dom.sessionStat3Label.textContent = "승급 스테이지";
      dom.sessionScore.textContent = `${correct} / ${total}`;
      dom.sessionRate.textContent = `${rate}%`;
      dom.sessionStages.textContent = `${stages}회`;
    }

    dom.sessionStartX.textContent = `${startX} px`;
    dom.sessionEndX.textContent = `${endX} px`;

    dom.sessionOverlay.classList.remove("hidden");
  }

  function exitTrainingToStart() {
    if (
      (state.activeFormat === "timed" || state.activeFormat === "sprint") &&
      state.phase !== "IDLE" &&
      state.phase !== "SESSION_COMPLETE"
    ) {
      finishTimedSession(true);
      return;
    }
    returnToStartScreen();
  }

  function returnToStartScreen() {
    clearAllTimers();
    clearDots();
    hideWordQuadrants();
    clearFeedback();
    state.combo = 0;
    state.wasFever = false;
    updateComboUI();
    state.phase = "IDLE";

    dom.hudLeft.classList.add("hidden");
    dom.answerBar.classList.add("hidden");
    dom.sessionOverlay.classList.add("hidden");
    dom.guideLayer.innerHTML = "";

    refreshStartScreen();
    dom.startOverlay.classList.remove("hidden");
  }

  /* =========================================================
     Rendering Helpers
     ========================================================= */

  function showWordQuadrants(trial) {
    if (!trial || !trial.choices || !dom.wordQuadrants) return;
    const btns = dom.wordQuadrants.querySelectorAll(".word-quad-btn");
    btns.forEach((btn, i) => {
      btn.classList.remove("choice-correct", "choice-wrong", "choice-dim");
      const span = btn.querySelector("span");
      if (span) {
        span.textContent = trial.choices[i] || "-";
      }
    });
    dom.wordQuadrants.classList.remove("hidden");
  }

  function hideWordQuadrants() {
    if (!dom.wordQuadrants) return;
    dom.wordQuadrants.classList.add("hidden");
    dom.wordQuadrants.querySelectorAll(".word-quad-btn").forEach((btn) => {
      btn.classList.remove("choice-correct", "choice-wrong", "choice-dim");
    });
  }

  function syncAnswerBarForMode(mode, trial) {
    const isDuel = mode === "duel";
    const isWord = mode === "word";

    dom.answerButtons.classList.toggle("hidden", isDuel || isWord);
    dom.duelButtons.classList.toggle("hidden", !isDuel);
    // Word mode now uses 4-quadrant choices around the center fixation dot instead of bottom bar
    dom.wordButtons.classList.add("hidden");

    if (isDuel) {
      dom.answerHint.innerHTML =
        "중앙 점에 시선을 고정한 채 <strong>← / →</strong> 방향키 (또는 A / D)를 누르세요";
    } else if (isWord) {
      const flashSec = (getWordExposureMs() / 1000).toFixed(1).replace(/\.0$/, "");
      dom.answerHint.innerHTML =
        `단어 <strong>${flashSec}초</strong> 노출 후 중앙점 주변 <strong>1~4분면</strong> 보기가 뜹니다 (숫자키 <strong>1~4</strong>)`;
    } else if (mode === "decoy") {
      dom.answerHint.innerHTML =
        "파란 미끼 점은 무시하고 <strong>검은 점 개수(1~9)</strong>만 입력하세요";
    } else {
      dom.answerHint.innerHTML =
        "중앙 점에 시선을 고정한 채 숫자키 <strong>1~9</strong> 또는 버튼을 누르세요";
    }
  }

  function renderStimulus(trial, revealClass) {
    if (!trial) return;

    if (trial.mode === "decoy") {
      const frag = document.createDocumentFragment();
      const dotSize = state.settings.dotSize;

      // Render blue decoy dots first (faded during reveal so target dots stand out)
      for (const pt of trial.decoyDots) {
        const el = document.createElement("div");
        el.className = revealClass
          ? "peripheral-dot decoy-dot decoy-faded"
          : "peripheral-dot decoy-dot";
        el.style.width = `${dotSize}px`;
        el.style.height = `${dotSize}px`;
        el.style.left = `${pt.x}px`;
        el.style.top = `${pt.y}px`;
        frag.appendChild(el);
      }

      // Render black target dots (numbered & highlighted during reveal)
      const orderedTargets = revealClass
        ? [...trial.targetDots].sort((a, b) => a.y - b.y || a.x - b.x)
        : trial.targetDots;

      orderedTargets.forEach((pt, idx) => {
        const el = document.createElement("div");
        el.className = revealClass ? `peripheral-dot ${revealClass}` : "peripheral-dot";
        el.style.width = `${dotSize}px`;
        el.style.height = `${dotSize}px`;
        el.style.left = `${pt.x}px`;
        el.style.top = `${pt.y}px`;
        if (revealClass) {
          const tag = document.createElement("span");
          tag.className = "dot-index-tag";
          tag.textContent = String(idx + 1);
          el.appendChild(tag);
        }
        frag.appendChild(el);
      });

      dom.dotsLayer.innerHTML = "";
      dom.dotsLayer.appendChild(frag);
      return;
    }

    if (trial.mode === "word") {
      const el = document.createElement("div");
      el.className = revealClass ? `peripheral-word ${revealClass}` : "peripheral-word";
      el.style.left = `${trial.position.x}px`;
      el.style.top = `${trial.position.y}px`;
      el.textContent = trial.targetWord;
      dom.dotsLayer.innerHTML = "";
      dom.dotsLayer.appendChild(el);
      return;
    }

    if (trial.mode === "duel") {
      const frag = document.createDocumentFragment();
      const dotSize = state.settings.dotSize;

      const appendCluster = (dots, side) => {
        const isWinner = side === trial.answerSide;
        const dotClass = !revealClass
          ? "peripheral-dot"
          : isWinner
          ? "peripheral-dot reveal-correct"
          : revealClass === "reveal-wrong"
          ? "peripheral-dot reveal-wrong"
          : "peripheral-dot";

        for (const pt of dots) {
          const el = document.createElement("div");
          el.className = dotClass;
          el.style.width = `${dotSize}px`;
          el.style.height = `${dotSize}px`;
          el.style.left = `${pt.x}px`;
          el.style.top = `${pt.y}px`;
          frag.appendChild(el);
        }

        if (revealClass && dots.length > 0) {
          const avgX = dots.reduce((s, p) => s + p.x, 0) / dots.length;
          const minY = Math.min(...dots.map((p) => p.y));
          const badge = document.createElement("div");
          badge.className = isWinner ? "duel-count-badge winner" : "duel-count-badge";
          badge.style.left = `${avgX}px`;
          badge.style.top = `${Math.max(46, minY - 26)}px`;
          badge.textContent = `${side === "left" ? "왼쪽" : "오른쪽"} ${dots.length}개`;
          frag.appendChild(badge);
        }
      };

      appendCluster(trial.leftDots, "left");
      appendCluster(trial.rightDots, "right");

      dom.dotsLayer.innerHTML = "";
      dom.dotsLayer.appendChild(frag);
      return;
    }

    renderDots(trial.dots, state.settings.dotSize, revealClass);
  }

  function renderDots(dots, dotSize, revealClass) {
    const frag = document.createDocumentFragment();
    const orderedDots = revealClass
      ? [...dots].sort((a, b) => a.y - b.y || a.x - b.x)
      : dots;

    orderedDots.forEach((pt, idx) => {
      const el = document.createElement("div");
      el.className = revealClass ? `peripheral-dot ${revealClass}` : "peripheral-dot";
      el.style.width = `${dotSize}px`;
      el.style.height = `${dotSize}px`;
      el.style.left = `${pt.x}px`;
      el.style.top = `${pt.y}px`;
      if (revealClass) {
        const tag = document.createElement("span");
        tag.className = "dot-index-tag";
        tag.textContent = String(idx + 1);
        el.appendChild(tag);
      }
      frag.appendChild(el);
    });
    dom.dotsLayer.innerHTML = "";
    dom.dotsLayer.appendChild(frag);
  }

  function clearDots() {
    dom.dotsLayer.innerHTML = "";
  }

  function showFeedback(isCorrect, text) {
    dom.feedbackRing.className = `feedback-ring ${isCorrect ? "correct" : "wrong"}`;
    if (isCorrect) {
      dom.feedbackLabel.className = "feedback-label show-correct";
      dom.feedbackLabel.textContent = text || "정답!";
    } else {
      dom.feedbackLabel.className = "feedback-label show-wrong";
      dom.feedbackLabel.textContent = text || "오답";
    }
  }

  function clearFeedback() {
    dom.feedbackRing.className = "feedback-ring";
    dom.feedbackLabel.className = "feedback-label";
    dom.feedbackLabel.textContent = "";
  }

  function updateHUD(trialMode) {
    const maxSafe = Generator.getMaxSafeRadius(
      window.innerWidth,
      window.innerHeight,
      state.settings.dotSize
    );
    const effective = Math.min(state.currentRadiusX, maxSafe);

    dom.hudStage.textContent = `Stage ${state.stageNumber}`;
    dom.hudRadius.textContent =
      effective < state.currentRadiusX
        ? `${state.currentRadiusX}px (제한 ${effective}px)`
        : `${state.currentRadiusX}px`;

    if (state.activeFormat === "sprint") {
      dom.hudProgress.textContent = `연속 ${state.streak} / ${SPRINT_STREAK_TARGET}`;
      dom.hudScore.textContent = `${state.sprintScore.toLocaleString()}점`;
    } else if (state.activeFormat === "timed") {
      dom.hudProgress.textContent = `연속 ${state.streak} / ${TIMED_STREAK_TARGET}`;
    } else {
      dom.hudProgress.textContent = `${Math.min(state.trialIndex + 1, TRIALS_PER_ROUND)} / ${TRIALS_PER_ROUND}`;
    }

    const modeKey = trialMode || state.settings.mode;
    dom.hudModeTag.textContent = Stats.MODE_LABELS[modeKey] || modeKey;
  }

  function renderGuideLayer() {
    if (!state.settings.showGuide || state.phase === "IDLE") {
      dom.guideLayer.innerHTML = "";
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    const cx = w / 2;
    const cy = h / 2;
    const maxSafe = Generator.getMaxSafeRadius(w, h, state.settings.dotSize);
    const r = Math.min(state.currentRadiusX, maxSafe);

    dom.guideLayer.setAttribute("viewBox", `0 0 ${w} ${h}`);
    dom.guideLayer.innerHTML = `
      <rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}"
        fill="none" stroke="rgba(37, 99, 235, 0.16)" stroke-width="1" stroke-dasharray="5 5" />
      <circle cx="${cx}" cy="${cy}" r="${r}"
        fill="none" stroke="rgba(22, 163, 74, 0.16)" stroke-width="1" stroke-dasharray="4 4" />
    `;
  }

  /* =========================================================
     Modals, Fullscreen & Keyboard
     ========================================================= */

  function syncStatsTabs() {
    dom.statsModeTabs.querySelectorAll(".filter-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.filter === state.statsModeFilter);
    });
  }

  function openStatsModal(initialFilter) {
    state.statsOpen = true;
    state.statsModeFilter = initialFilter || "all";
    toggleSettings(false);
    syncStatsTabs();
    Stats.renderStatsModal(state.rounds, state.statsModeFilter);
    dom.statsOverlay.classList.remove("hidden");
  }

  function closeStatsModal() {
    state.statsOpen = false;
    dom.statsOverlay.classList.add("hidden");
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  function handleKeyDown(e) {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") {
      if (e.key === "Escape") {
        document.activeElement.blur();
      }
      return;
    }

    if (ChunkReader && ChunkReader.handleKeyDown(e)) {
      return;
    }

    if (e.key === "Escape") {
      if (state.settingsOpen) {
        toggleSettings(false);
      } else if (state.statsOpen) {
        closeStatsModal();
      } else if (state.phase !== "IDLE") {
        exitTrainingToStart();
      }
      return;
    }

    if (state.statsOpen) return;

    if (state.phase === "IDLE") {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        startFromStartScreen();
      }
      return;
    }

    if (state.phase === "SESSION_COMPLETE") {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        startSession(state.sessionStartRadiusX);
      }
      return;
    }

    if (state.phase === "FEEDBACK") {
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        const fn = state.feedbackNextAction;
        clearTrialTimers();
        if (fn) fn();
      }
      return;
    }

    // Active trial inputs by mode
    if (state.phase === "STIMULUS" || state.phase === "WAITING_ANSWER") {
      const mode = state.currentTrial?.mode;

      if (mode === "duel") {
        if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A" || e.key === "1") {
          e.preventDefault();
          handleAnswer("left");
        } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D" || e.key === "2") {
          e.preventDefault();
          handleAnswer("right");
        }
        return;
      }

      let digit = null;
      if (e.key >= "1" && e.key <= "9") {
        digit = Number(e.key);
      } else if (e.code && e.code.startsWith("Numpad")) {
        const n = Number(e.code.replace("Numpad", ""));
        if (n >= 1 && n <= 9) digit = n;
      }

      if (mode === "word") {
        if (digit !== null && digit >= 1 && digit <= 4) {
          e.preventDefault();
          handleAnswer(digit);
        }
        return;
      }

      if (digit !== null) {
        e.preventDefault();
        handleAnswer(digit);
      }
    }
  }

  function clearTrialTimers() {
    if (state.exposureTimer) {
      clearTimeout(state.exposureTimer);
      state.exposureTimer = null;
    }
    if (state.phaseTimer) {
      clearTimeout(state.phaseTimer);
      state.phaseTimer = null;
    }
    state.feedbackNextAction = null;
  }

  function clearAllTimers() {
    clearTrialTimers();
    if (state.timedTimerInterval) {
      clearInterval(state.timedTimerInterval);
      state.timedTimerInterval = null;
    }
  }

  init();
})(window);
