(function (global) {
  "use strict";

  const { Storage, Generator, Stats } = global.FastReading;
  const TRIALS_PER_ROUND = 10;
  const PASS_THRESHOLD = 90; // 90% (9/10)
  const TIMED_STREAK_TARGET = 9; // 9 consecutive correct -> stage up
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
    activeFormat: "round", // "round" | "timed"
    stageNumber: 1,
    sessionStartRadiusX: Storage.DEFAULT_RADIUS,
    currentRadiusX: Storage.DEFAULT_RADIUS,
    wrongStreak: 0,

    // Round mode counters
    trialIndex: 0,
    trials: [],

    // Timed mode counters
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

    // Current trial
    currentTrial: null,
    trialShownAt: 0,
    exposureTimer: null,
    phaseTimer: null,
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
    feedbackRing: document.getElementById("feedback-ring"),
    feedbackLabel: document.getElementById("feedback-label"),
    toastContainer: document.getElementById("toast-container"),

    hudLeft: document.getElementById("hud-left"),
    hudStage: document.getElementById("hud-stage"),
    hudRadius: document.getElementById("hud-radius"),
    hudProgress: document.getElementById("hud-progress"),
    hudTimerSep: document.getElementById("hud-timer-sep"),
    hudTimer: document.getElementById("hud-timer"),
    hudModeTag: document.getElementById("hud-mode-tag"),

    btnHome: document.getElementById("btn-home"),
    btnFullscreen: document.getElementById("btn-fullscreen"),
    btnSettings: document.getElementById("btn-settings"),
    btnCloseSettings: document.getElementById("btn-close-settings"),
    settingsPanel: document.getElementById("settings-panel"),

    inputExposure: document.getElementById("input-exposure"),
    inputStepZ: document.getElementById("input-step-z"),
    inputTimedMin: document.getElementById("input-timed-min"),
    settingsModeGroup: document.getElementById("settings-mode-group"),
    settingsDotSizeGroup: document.getElementById("settings-dotsize-group"),
    toggleGuide: document.getElementById("toggle-guide"),

    answerBar: document.getElementById("answer-bar"),
    answerButtons: document.getElementById("answer-buttons"),

    startOverlay: document.getElementById("start-overlay"),
    startTodayBest: document.getElementById("start-today-best"),
    startTodayGain: document.getElementById("start-today-gain"),
    startTodayRate: document.getElementById("start-today-rate"),
    screenLimitHint: document.getElementById("screen-limit-hint"),

    startFormatCards: document.getElementById("start-format-cards"),
    formatTimedLabel: document.getElementById("format-timed-label"),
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
    btnOpenStats: document.getElementById("btn-open-stats"),

    sessionOverlay: document.getElementById("session-overlay"),
    sessionBadge: document.getElementById("session-badge"),
    sessionTitle: document.getElementById("session-title"),
    sessionDesc: document.getElementById("session-desc"),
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
    dom.btnHome.addEventListener("click", exitTrainingToStart);
    dom.btnSessionHome.addEventListener("click", returnToStartScreen);
    dom.btnSessionRestart.addEventListener("click", () => {
      startSession(state.sessionStartRadiusX);
    });

    // Answer pad buttons (M3)
    dom.answerButtons.querySelectorAll(".num-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const num = Number(btn.dataset.num);
        handleAnswer(num);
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
    dom.inputStepZ.value = s.stepZ;
    dom.inputTimedMin.value = s.timedMinutes;
    dom.summaryY.textContent = s.exposureY;
    dom.summaryZ.textContent = s.stepZ;
    dom.formatTimedLabel.textContent = s.timedMinutes;
    dom.toggleGuide.checked = Boolean(s.showGuide);

    // Highlight active chips
    dom.settingsPanel.querySelectorAll('.chip-row[data-target="input-exposure"] .chip').forEach((c) => {
      c.classList.toggle("active", Number(c.dataset.value) === Number(s.exposureY));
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

    // O1 quick strip (for currently selected mode)
    dom.startTodayBest.textContent =
      summary.todayBestPassedPx !== null ? `${summary.todayBestPassedPx} px` : "-";
    dom.startTodayGain.textContent = `+${summary.todayGainPx} px`;
    dom.startTodayRate.textContent =
      summary.todayRate !== null ? `${summary.todayRate}%` : "-";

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
      if (r.format === "timed") {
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
     Game Loop (10-Round Auto-Advance & Timed 9-Streak Mode)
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
    state.capNotified = false;

    // Reset round counters
    state.trialIndex = 0;
    state.trials = [];

    // Reset timed counters
    state.streak = 0;
    state.timedCorrect = 0;
    state.timedTotal = 0;
    state.timedResponseSumMs = 0;
    state.timedStagesCleared = 0;
    state.timedDemotedCount = 0;
    state.timedBestClearedPx = null;
    state.timedCountStats = createEmptyCountStats();

    dom.startOverlay.classList.add("hidden");
    dom.sessionOverlay.classList.add("hidden");
    dom.hudLeft.classList.remove("hidden");
    dom.answerBar.classList.remove("hidden");

    const isTimed = state.activeFormat === "timed";
    dom.hudTimerSep.classList.toggle("hidden", !isTimed);
    dom.hudTimer.classList.toggle("hidden", !isTimed);

    if (isTimed) {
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
    beginNextTrial(1250);
  }

  function updateTimedClock() {
    const remainingMs = Math.max(0, state.timedEndAt - Date.now());
    const totalSec = Math.ceil(remainingMs / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    dom.hudTimer.textContent = `${String(min).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
    dom.hudTimer.classList.toggle("low", totalSec <= 30);

    if (remainingMs <= 0) {
      finishTimedSession(false);
    }
  }

  function beginNextTrial(delayMs) {
    clearTrialTimers();
    clearDots();
    clearFeedback();

    state.phase = "FIXATION";
    updateHUD();

    state.phaseTimer = setTimeout(() => {
      showStimulus();
    }, delayMs || 420);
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

    if (trial.isCapped && !state.capNotified) {
      state.capNotified = true;
      showToast("화면 최대 권장 반지름 도달", "F11 전체화면으로 더 넓게 연습하세요", "info", 2400);
    }

    updateHUD(trial.mode);
    renderDots(trial.dots, state.settings.dotSize);

    // M2 + O3: Hide dots after Y seconds
    const exposureMs = Math.max(100, Math.round(state.settings.exposureY * 1000));
    state.exposureTimer = setTimeout(() => {
      if (state.phase === "STIMULUS") {
        clearDots();
        state.phase = "WAITING_ANSWER";
      }
    }, exposureMs);
  }

  function handleAnswer(num) {
    if (state.phase !== "STIMULUS" && state.phase !== "WAITING_ANSWER") return;
    if (!state.currentTrial) return;

    clearTrialTimers();
    clearDots();

    const responseMs = Math.max(1, Math.round(performance.now() - state.trialShownAt));
    const actual = state.currentTrial.count;
    const isCorrect = num === actual;

    // Brief visual press feedback on number button
    const btn = dom.answerButtons.querySelector(`.num-btn[data-num="${num}"]`);
    if (btn) {
      btn.classList.add("pressed");
      setTimeout(() => btn.classList.remove("pressed"), 140);
    }

    state.phase = "FEEDBACK";
    showFeedback(isCorrect, actual);

    if (state.activeFormat === "timed") {
      handleTimedAnswer(isCorrect, actual, responseMs);
    } else {
      handleRoundAnswer(isCorrect, actual, num, responseMs);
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

    // 3 consecutive wrong answers -> immediate demotion
    if (state.wrongStreak >= DEMOTE_WRONG_STREAK) {
      state.phaseTimer = setTimeout(() => {
        demoteRoundAndContinue();
      }, 450);
      return;
    }

    const delay = isCorrect ? 360 : 620;
    state.phaseTimer = setTimeout(() => {
      if (state.trialIndex >= TRIALS_PER_ROUND) {
        completeRoundAndAutoAdvance();
      } else {
        beginNextTrial();
      }
    }, delay);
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
    state.timedTotal++;
    state.timedResponseSumMs += responseMs;
    if (state.timedCountStats[actual]) {
      state.timedCountStats[actual].total++;
      if (isCorrect) state.timedCountStats[actual].correct++;
    }

    let transitionDelay = 0;
    if (isCorrect) {
      state.timedCorrect++;
      state.streak++;
      state.wrongStreak = 0;

      if (state.streak >= TIMED_STREAK_TARGET) {
        // 9 consecutive correct -> automatic stage up!
        const clearedPx = state.currentRadiusX;
        state.timedBestClearedPx =
          state.timedBestClearedPx === null
            ? clearedPx
            : Math.max(state.timedBestClearedPx, clearedPx);
        state.timedStagesCleared++;
        state.stageNumber++;
        state.streak = 0;
        state.currentRadiusX = clearedPx + state.settings.stepZ;
        renderGuideLayer();
        showToast(
          `Stage ${state.stageNumber} · ${state.currentRadiusX}px`,
          `${TIMED_STREAK_TARGET}연속 달성! +${state.settings.stepZ}px`,
          "stage-up",
          1200
        );
        transitionDelay = 1300;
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
        renderGuideLayer();
        showToast(
          `Stage ${state.stageNumber} · ${nextRadiusX}px 강등`,
          diff > 0 ? `3연속 오답 · -${diff}px` : `3연속 오답 · 최소 반지름 유지`,
          "demote",
          1250
        );
        transitionDelay = 1350;
      }
    }

    updateHUD();

    const delay = transitionDelay > 0 ? 400 : isCorrect ? 340 : 600;
    state.phaseTimer = setTimeout(() => {
      if (state.phase === "SESSION_COMPLETE" || state.phase === "IDLE") return;
      beginNextTrial(transitionDelay > 0 ? transitionDelay - 400 : 420);
    }, delay);
  }

  function finishTimedSession(endedEarly) {
    clearAllTimers();
    clearDots();
    clearFeedback();

    // Only save if at least 1 trial was answered
    let record = null;
    if (state.timedTotal > 0) {
      const rate = Math.round((state.timedCorrect / state.timedTotal) * 100);
      const avgResponseMs = Math.round(state.timedResponseSumMs / state.timedTotal);
      const bestPassedPx =
        state.timedBestClearedPx !== null ? state.timedBestClearedPx : state.sessionStartRadiusX;

      record = {
        id: Date.now(),
        format: "timed",
        durationMin: state.settings.timedMinutes,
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
      };
      state.rounds = Storage.saveRound(record);
    }

    if (endedEarly) {
      returnToStartScreen();
      return;
    }

    state.phase = "SESSION_COMPLETE";
    renderTimedSessionSummary(record);
  }

  function renderTimedSessionSummary(r) {
    const correct = r ? r.correct : 0;
    const total = r ? r.total : 0;
    const rate = r ? r.rate : 0;
    const stages = r ? r.stagesCleared : 0;
    const startX = state.sessionStartRadiusX;
    const endX = state.currentRadiusX;

    dom.sessionBadge.className = stages > 0 ? "result-badge success" : "result-badge retry";
    dom.sessionBadge.textContent =
      stages > 0 ? `${stages}단계 승급 완료!` : `${state.settings.timedMinutes}분 세션 종료`;
    dom.sessionTitle.textContent = `시간제한 트레이닝 완료`;
    dom.sessionDesc.textContent =
      stages > 0
        ? `총 ${endX - startX}px 독시야가 넓어졌습니다. 수고하셨습니다!`
        : `9개 연속 정답을 달성하면 다음 스테이지로 올라갑니다.`;

    dom.sessionScore.textContent = `${correct} / ${total}`;
    dom.sessionRate.textContent = `${rate}%`;
    dom.sessionStages.textContent = `${stages}회`;
    dom.sessionStartX.textContent = `${startX} px`;
    dom.sessionEndX.textContent = `${endX} px`;

    dom.sessionOverlay.classList.remove("hidden");
  }

  function exitTrainingToStart() {
    if (state.activeFormat === "timed" && state.phase !== "IDLE" && state.phase !== "SESSION_COMPLETE") {
      finishTimedSession(true);
      return;
    }
    returnToStartScreen();
  }

  function returnToStartScreen() {
    clearAllTimers();
    clearDots();
    clearFeedback();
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

  function renderDots(dots, dotSize) {
    const frag = document.createDocumentFragment();
    for (const pt of dots) {
      const el = document.createElement("div");
      el.className = "peripheral-dot";
      el.style.width = `${dotSize}px`;
      el.style.height = `${dotSize}px`;
      el.style.left = `${pt.x}px`;
      el.style.top = `${pt.y}px`;
      frag.appendChild(el);
    }
    dom.dotsLayer.innerHTML = "";
    dom.dotsLayer.appendChild(frag);
  }

  function clearDots() {
    dom.dotsLayer.innerHTML = "";
  }

  function showFeedback(isCorrect, actualCount) {
    dom.feedbackRing.className = `feedback-ring ${isCorrect ? "correct" : "wrong"}`;
    if (isCorrect) {
      dom.feedbackLabel.className = "feedback-label show-correct";
      dom.feedbackLabel.textContent = "";
    } else {
      dom.feedbackLabel.className = "feedback-label show-wrong";
      dom.feedbackLabel.textContent = `정답 ${actualCount}`;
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

    if (state.activeFormat === "timed") {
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

    // Active trial: 1~9 keys (top row + numpad)
    if (state.phase === "STIMULUS" || state.phase === "WAITING_ANSWER") {
      let digit = null;
      if (e.key >= "1" && e.key <= "9") {
        digit = Number(e.key);
      } else if (e.code && e.code.startsWith("Numpad")) {
        const n = Number(e.code.replace("Numpad", ""));
        if (n >= 1 && n <= 9) digit = n;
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
