(function (global) {
  "use strict";

  const SAMPLE_TEXTS = {
    speed:
      "빠른 독서의 핵심은 눈동자를 바쁘게 움직이는 것이 아니라 한 번의 시선 고정으로 받아들이는 정보의 폭을 넓히는 것입니다. " +
      "일반적인 독자는 한 번에 한 단어씩 머릿속으로 소리 내어 읽지만, 숙련된 독자는 두세 개의 어절을 하나의 의미 덩어리로 묶어 순간적으로 인식합니다. " +
      "주변시야 훈련을 통해 중심점 바깥의 글자 윤곽에 익숙해지면 문장 전체의 흐름이 훨씬 부드럽고 빠르게 머릿속에 그려집니다. " +
      "처음에는 다소 빠르게 느껴지더라도 시선을 중앙에 편안히 두고 리듬에 몸을 맡기며 의미 덩어리를 흘려보듯 받아들여 보세요.",
    space:
      "맑은 밤하늘을 올려다보면 수억 광년 떨어진 별에서 출발한 빛이 지금 이 순간 우리의 망막에 닿고 있습니다. " +
      "빛은 1초에 지구를 일곱 바퀴 반이나 돌 만큼 빠르지만, 우주의 거대한 규모 앞에서는 그 빛조차 수천 년을 여행해야 비로소 우리에게 도착합니다. " +
      "그러므로 우리가 밤하늘을 바라본다는 것은 현재의 우주가 아니라 아득히 먼 과거의 시간을 동시에 들여다보는 경이로운 경험입니다. " +
      "작은 점 하나처럼 보이는 별빛 속에도 수많은 행성과 은하의 이야기가 조용히 숨 쉬고 있습니다.",
    habit:
      "거대한 변화는 언제나 아주 작고 지루해 보이는 매일의 반복에서 시작됩니다. " +
      "하루에 단 몇 분이라도 시선을 고정하고 집중하는 연습을 이어가면 뇌는 그 자극을 중요한 신호로 받아들이고 신경 회로를 조금씩 재배선합니다. " +
      "처음 사흘은 어색하고 효과가 있는지 의심이 들지만, 일주일과 한 달이 쌓이면 어느새 이전과는 다른 시야로 세상을 읽고 있는 자신을 발견하게 됩니다. " +
      "완벽한 하루보다 중요한 것은 오늘도 멈추지 않고 한 걸음을 남기는 꾸준함입니다.",
  };

  const state = {
    open: false,
    running: false,
    paused: false,
    completed: false,
    config: null,
    chunks: [],
    index: 0,
    timer: null,
    startedAt: 0,
    totalWords: 0,
    onExitCallback: null,
    onRecordSaved: null,
  };

  let dom = null;

  function cacheDom() {
    dom = {
      modal: document.getElementById("chunk-setup-overlay"),
      btnClose: document.getElementById("btn-close-chunk"),
      textarea: document.getElementById("chunk-textarea"),
      sampleBtns: document.querySelectorAll(".chunk-sample-btn"),
      wpmSlider: document.getElementById("chunk-wpm-slider"),
      wpmValue: document.getElementById("chunk-wpm-value"),
      sizeGroup: document.getElementById("chunk-size-group"),
      layoutGroup: document.getElementById("chunk-layout-group"),
      gapRow: document.getElementById("chunk-gap-row"),
      gapSlider: document.getElementById("chunk-gap-slider"),
      gapValue: document.getElementById("chunk-gap-value"),
      wordCountHint: document.getElementById("chunk-word-count"),
      btnStart: document.getElementById("btn-start-chunk"),

      stage: document.getElementById("chunk-stage"),
      centerGuide: document.getElementById("chunk-center-guide"),
      singleText: document.getElementById("chunk-single-text"),
      splitWrap: document.getElementById("chunk-split-wrap"),
      splitLeft: document.getElementById("chunk-split-left"),
      splitRight: document.getElementById("chunk-split-right"),
      progressFill: document.getElementById("chunk-progress-fill"),
      hudInfo: document.getElementById("chunk-hud-info"),
      btnPause: document.getElementById("btn-chunk-pause"),
      btnRestart: document.getElementById("btn-chunk-restart"),
      btnSlower: document.getElementById("btn-chunk-slower"),
      btnFaster: document.getElementById("btn-chunk-faster"),
      btnEdit: document.getElementById("btn-chunk-edit"),
      btnExit: document.getElementById("btn-chunk-exit"),

      doneBanner: document.getElementById("chunk-done-banner"),
      doneSummary: document.getElementById("chunk-done-summary"),
      btnDoneReplay: document.getElementById("btn-chunk-done-replay"),
      btnDoneEdit: document.getElementById("btn-chunk-done-edit"),
      btnDoneHome: document.getElementById("btn-chunk-done-home"),
    };
  }

  function splitIntoChunks(rawText, chunkSize) {
    const words = rawText
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .filter(Boolean);

    const chunks = [];
    let buf = [];
    for (const w of words) {
      buf.push(w);
      const endsSentence = /[.!?。?!]$/.test(w);
      if (buf.length >= chunkSize || endsSentence) {
        chunks.push({
          words: buf,
          text: buf.join(" "),
          endsSentence,
        });
        buf = [];
      }
    }
    if (buf.length > 0) {
      chunks.push({
        words: buf,
        text: buf.join(" "),
        endsSentence: true,
      });
    }
    return { chunks, totalWords: words.length };
  }

  function init(options) {
    const { Storage } = global.FastReading;
    cacheDom();
    state.config = Storage.loadChunkConfig();
    state.onExitCallback = options?.onExit || null;
    state.onRecordSaved = options?.onRecordSaved || null;

    if (!state.config.text.trim()) {
      state.config.text = SAMPLE_TEXTS.speed;
    }

    syncSetupUI();
    bindEvents();
  }

  function bindEvents() {
    const { Storage } = global.FastReading;

    dom.btnClose.addEventListener("click", closeSetupModal);
    dom.modal.addEventListener("click", (e) => {
      if (e.target === dom.modal) closeSetupModal();
    });

    dom.sampleBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.sample;
        if (SAMPLE_TEXTS[key]) {
          state.config.text = SAMPLE_TEXTS[key];
          dom.textarea.value = state.config.text;
          Storage.saveChunkConfig(state.config);
          updateWordCountHint();
        }
      });
    });

    dom.textarea.addEventListener("input", () => {
      state.config.text = dom.textarea.value;
      Storage.saveChunkConfig(state.config);
      updateWordCountHint();
    });

    dom.wpmSlider.addEventListener("input", () => {
      state.config.wpm = Number(dom.wpmSlider.value);
      dom.wpmValue.textContent = `${state.config.wpm} WPM`;
      Storage.saveChunkConfig(state.config);
    });

    dom.sizeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.chunkSize = Number(btn.dataset.size);
        Storage.saveChunkConfig(state.config);
        syncSetupUI();
      });
    });

    dom.layoutGroup.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.config.layout = btn.dataset.layout;
        Storage.saveChunkConfig(state.config);
        syncSetupUI();
      });
    });

    dom.gapSlider.addEventListener("input", () => {
      state.config.splitGap = Number(dom.gapSlider.value);
      dom.gapValue.textContent = `${state.config.splitGap} px`;
      Storage.saveChunkConfig(state.config);
    });

    dom.btnStart.addEventListener("click", startReading);

    // Stage controls
    dom.btnPause.addEventListener("click", togglePause);
    dom.btnRestart.addEventListener("click", restartReading);
    dom.btnSlower.addEventListener("click", () => adjustWpm(-50));
    dom.btnFaster.addEventListener("click", () => adjustWpm(50));
    dom.btnEdit.addEventListener("click", () => {
      stopReading(false);
      openSetupModal();
    });
    dom.btnExit.addEventListener("click", () => stopReading(true));

    dom.btnDoneReplay.addEventListener("click", restartReading);
    dom.btnDoneEdit.addEventListener("click", () => {
      stopReading(false);
      openSetupModal();
    });
    dom.btnDoneHome.addEventListener("click", () => stopReading(true));
  }

  function syncSetupUI() {
    dom.textarea.value = state.config.text;
    dom.wpmSlider.value = state.config.wpm;
    dom.wpmValue.textContent = `${state.config.wpm} WPM`;
    dom.gapSlider.value = state.config.splitGap;
    dom.gapValue.textContent = `${state.config.splitGap} px`;
    dom.gapRow.classList.toggle("hidden", state.config.layout !== "split");

    dom.sizeGroup.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.size) === state.config.chunkSize);
    });
    dom.layoutGroup.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.layout === state.config.layout);
    });

    updateWordCountHint();
  }

  function updateWordCountHint() {
    const { chunks, totalWords } = splitIntoChunks(dom.textarea.value || "", state.config.chunkSize);
    const estSec = Math.max(1, Math.round((totalWords / Math.max(100, state.config.wpm)) * 60));
    dom.wordCountHint.textContent = `총 ${totalWords}어절 · ${chunks.length}청크 · 예상 약 ${estSec}초`;
  }

  function openSetupModal() {
    state.open = true;
    syncSetupUI();
    dom.modal.classList.remove("hidden");
  }

  function closeSetupModal() {
    state.open = false;
    dom.modal.classList.add("hidden");
  }

  function startReading() {
    const raw = (dom.textarea.value || "").trim();
    if (!raw) {
      dom.textarea.focus();
      return;
    }

    const { Storage } = global.FastReading;
    state.config.text = raw;
    Storage.saveChunkConfig(state.config);

    const parsed = splitIntoChunks(raw, state.config.chunkSize);
    if (parsed.chunks.length === 0) return;

    state.chunks = parsed.chunks;
    state.totalWords = parsed.totalWords;
    state.index = 0;
    state.paused = false;
    state.completed = false;
    state.running = true;
    state.startedAt = Date.now();

    closeSetupModal();
    document.getElementById("start-overlay")?.classList.add("hidden");
    dom.doneBanner.classList.add("hidden");
    dom.stage.classList.remove("hidden");

    renderCurrentChunk();
    scheduleNextChunk();
  }

  function restartReading() {
    clearTimer();
    state.index = 0;
    state.paused = false;
    state.completed = false;
    state.running = true;
    state.startedAt = Date.now();
    dom.doneBanner.classList.add("hidden");
    renderCurrentChunk();
    scheduleNextChunk();
  }

  function stopReading(notifyExit) {
    clearTimer();
    state.running = false;
    state.paused = false;
    state.completed = false;
    dom.stage.classList.add("hidden");
    dom.doneBanner.classList.add("hidden");
    if (notifyExit && state.onExitCallback) {
      state.onExitCallback();
    }
  }

  function clearTimer() {
    if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
    }
  }

  function renderCurrentChunk() {
    const chunk = state.chunks[state.index];
    if (!chunk) return;

    const isSplit = state.config.layout === "split";
    dom.singleText.classList.toggle("hidden", isSplit);
    dom.splitWrap.classList.toggle("hidden", !isSplit);
    dom.centerGuide.classList.toggle("split-mode", isSplit);

    if (isSplit) {
      const words = chunk.words;
      let leftText = "";
      let rightText = "";
      if (words.length === 1) {
        if (state.index % 2 === 0) leftText = words[0];
        else rightText = words[0];
      } else {
        const mid = Math.ceil(words.length / 2);
        leftText = words.slice(0, mid).join(" ");
        rightText = words.slice(mid).join(" ");
      }
      dom.splitLeft.textContent = leftText;
      dom.splitRight.textContent = rightText;
      dom.splitLeft.style.paddingRight = `${state.config.splitGap}px`;
      dom.splitRight.style.paddingLeft = `${state.config.splitGap}px`;
    } else {
      dom.singleText.textContent = chunk.text;
    }

    const pct = Math.round(((state.index + 1) / state.chunks.length) * 100);
    dom.progressFill.style.width = `${pct}%`;
    dom.hudInfo.textContent = `${state.index + 1} / ${state.chunks.length} 청크 · ${state.config.wpm} WPM${
      state.paused ? " (일시정지)" : ""
    }`;
    dom.btnPause.textContent = state.paused ? "▶ 재개" : "⏸ 일시정지";
  }

  function scheduleNextChunk() {
    clearTimer();
    if (!state.running || state.paused || state.completed) return;

    const chunk = state.chunks[state.index];
    const wordsCount = Math.max(1, chunk.words.length);
    const baseMs = (60000 / state.config.wpm) * wordsCount;
    const pauseFactor = chunk.endsSentence ? 1.25 : 1.0;
    const delayMs = Math.max(140, Math.round(baseMs * pauseFactor));

    state.timer = setTimeout(() => {
      if (!state.running || state.paused) return;
      if (state.index + 1 >= state.chunks.length) {
        completeReading();
      } else {
        state.index++;
        renderCurrentChunk();
        scheduleNextChunk();
      }
    }, delayMs);
  }

  function completeReading() {
    clearTimer();
    state.completed = true;
    state.paused = false;

    const elapsedSec = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
    const { Storage, Sound } = global.FastReading;
    const settings = Storage.loadSettings();
    if (settings.soundEnabled && Sound) {
      Sound.playStageUp();
    }

    const record = {
      id: Date.now(),
      format: "chunk",
      mode: "chunk",
      timestamp: new Date().toISOString(),
      dateKey: Storage.getLocalDateKey(),
      radiusX: state.config.layout === "split" ? state.config.splitGap : 0,
      wpm: state.config.wpm,
      chunkSize: state.config.chunkSize,
      layout: state.config.layout,
      wordsRead: state.totalWords,
      elapsedSec,
      correct: state.chunks.length,
      total: state.chunks.length,
      rate: 100,
      passed: true,
      perfect: true,
    };

    const updatedRounds = Storage.saveRound(record);
    if (state.onRecordSaved) {
      state.onRecordSaved(updatedRounds);
    }

    dom.doneSummary.textContent = `${state.totalWords}어절 완독 · ${state.config.wpm} WPM · 소요 ${elapsedSec}초`;
    dom.doneBanner.classList.remove("hidden");
  }

  function togglePause() {
    if (!state.running || state.completed) return;
    state.paused = !state.paused;
    renderCurrentChunk();
    if (!state.paused) {
      scheduleNextChunk();
    } else {
      clearTimer();
    }
  }

  function stepChunk(delta) {
    if (!state.running) return;
    clearTimer();
    state.completed = false;
    dom.doneBanner.classList.add("hidden");
    state.index = Math.min(state.chunks.length - 1, Math.max(0, state.index + delta));
    renderCurrentChunk();
    if (!state.paused) scheduleNextChunk();
  }

  function adjustWpm(delta) {
    const { Storage } = global.FastReading;
    state.config.wpm = Storage.clampNumber(state.config.wpm + delta, 120, 1200, 350);
    Storage.saveChunkConfig(state.config);
    renderCurrentChunk();
    if (!state.paused && !state.completed) scheduleNextChunk();
  }

  function handleKeyDown(e) {
    if (state.open) {
      if (e.key === "Escape") {
        closeSetupModal();
        return true;
      }
      return false;
    }

    if (!state.running) return false;

    if (e.key === "Escape") {
      e.preventDefault();
      stopReading(true);
      return true;
    }
    if (e.key === " ") {
      e.preventDefault();
      if (state.completed) restartReading();
      else togglePause();
      return true;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      stepChunk(-1);
      return true;
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      stepChunk(1);
      return true;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      adjustWpm(50);
      return true;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      adjustWpm(-50);
      return true;
    }
    return false;
  }

  global.FastReading = global.FastReading || {};
  global.FastReading.ChunkReader = {
    init,
    openSetupModal,
    closeSetupModal,
    handleKeyDown,
    isActive: () => state.open || state.running,
  };
})(window);
