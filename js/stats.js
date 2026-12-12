(function (global) {
  "use strict";

  const MODE_LABELS = {
    all: "전체",
    mixed: "혼합",
    cluster: "경계 집중",
    circle: "원주 분산",
    duel: "좌우 대결",
    word: "단어 포착",
    decoy: "미끼 필터",
    chunk: "문장 청크",
  };

  const DAY_LABELS = ["일", "월", "화", "수", "목", "금", "토"];

  function parseDateKey(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function shiftDateKey(dateObj, deltaDays) {
    const Storage = global.FastReading.Storage;
    const copy = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate() + deltaDays);
    return Storage.getLocalDateKey(copy);
  }

  function computeAttendanceStreak(allRounds) {
    const Storage = global.FastReading.Storage;
    const dateSet = new Set();
    for (const r of allRounds || []) {
      const key = r.dateKey || (r.timestamp ? Storage.getLocalDateKey(new Date(r.timestamp)) : null);
      if (key) dateSet.add(key);
    }

    const now = new Date();
    const todayKey = Storage.getLocalDateKey(now);
    const yesterdayKey = shiftDateKey(now, -1);
    const todayDone = dateSet.has(todayKey);

    // Current consecutive attendance streak
    let currentStreak = 0;
    if (todayDone || dateSet.has(yesterdayKey)) {
      let offset = todayDone ? 0 : -1;
      while (dateSet.has(shiftDateKey(now, offset))) {
        currentStreak++;
        offset--;
      }
    }

    // All-time best consecutive streak
    const sortedKeys = Array.from(dateSet).sort();
    let bestStreak = 0;
    let run = 0;
    let prevDate = null;
    for (const key of sortedKeys) {
      const dt = parseDateKey(key);
      if (prevDate) {
        const diffDays = Math.round((dt - prevDate) / 86400000);
        run = diffDays === 1 ? run + 1 : 1;
      } else {
        run = 1;
      }
      if (run > bestStreak) bestStreak = run;
      prevDate = dt;
    }

    // Last 7 days calendar strip (oldest -> today)
    const last7Days = [];
    for (let offset = -6; offset <= 0; offset++) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      const key = Storage.getLocalDateKey(dt);
      last7Days.push({
        dateKey: key,
        dayLabel: DAY_LABELS[dt.getDay()],
        done: dateSet.has(key),
        isToday: offset === 0,
      });
    }

    return {
      currentStreak,
      bestStreak,
      todayDone,
      totalDays: dateSet.size,
      last7Days,
    };
  }

  function filterRoundsByMode(rounds, modeFilter) {
    if (!modeFilter || modeFilter === "all") return rounds;
    return rounds.filter((r) => r.mode === modeFilter);
  }

  function getBest100OfRecord(r) {
    if (r.format === "timed" || r.format === "sprint") {
      return r.best100Px || null;
    }
    return r.perfect ? r.radiusX : null;
  }

  function getStartRadiusOfRecord(r) {
    return r.format === "timed" || r.format === "sprint"
      ? r.startRadiusX || r.radiusX
      : r.radiusX;
  }

  function computeSummary(allRounds, modeFilter) {
    const Storage = global.FastReading.Storage;
    const rounds = filterRoundsByMode(allRounds || [], modeFilter || "all");
    const todayKey = Storage.getLocalDateKey();

    const todayRounds = rounds.filter((r) => r.dateKey === todayKey);
    const passedRounds = rounds.filter((r) => r.passed);
    const todayPassed = todayRounds.filter((r) => r.passed);

    // Today's accuracy across all trials
    const todayCorrect = todayRounds.reduce((sum, r) => sum + (r.correct || 0), 0);
    const todayTotal = todayRounds.reduce((sum, r) => sum + (r.total || 0), 0);
    const todayRate = todayTotal > 0 ? Math.round((todayCorrect / todayTotal) * 100) : null;

    // Today's best passed px
    const todayBestPassedPx = todayPassed.length
      ? Math.max(...todayPassed.map((r) => r.radiusX))
      : null;

    // Today's gain
    let todayGainPx = 0;
    if (todayPassed.length > 0 && todayRounds.length > 0) {
      const todayStartPx = getStartRadiusOfRecord(todayRounds[0]);
      const todayBestNextPx = Math.max(...todayPassed.map((r) => r.nextRadiusX || r.radiusX));
      todayGainPx = Math.max(0, todayBestNextPx - todayStartPx);
    }

    // Overall cumulative gain
    const allTimeBestPassedPx = passedRounds.length
      ? Math.max(...passedRounds.map((r) => r.radiusX))
      : null;

    let totalGainPx = 0;
    let firstPx = null;
    if (rounds.length > 0) {
      firstPx = getStartRadiusOfRecord(rounds[0]);
      if (passedRounds.length > 0) {
        const allTimeBestNextPx = Math.max(...passedRounds.map((r) => r.nextRadiusX || r.radiusX));
        totalGainPx = Math.max(0, allTimeBestNextPx - firstPx);
      }
    }

    const candidates = Storage.getStartCandidates(allRounds, modeFilter || "all");

    // Daily aggregation
    const dailyMap = new Map();
    for (const r of rounds) {
      const key = r.dateKey || Storage.getLocalDateKey(new Date(r.timestamp));
      if (!dailyMap.has(key)) {
        dailyMap.set(key, {
          dateKey: key,
          roundsCount: 0,
          correct: 0,
          total: 0,
          bestPassedPx: null,
          best100Px: null,
        });
      }
      const d = dailyMap.get(key);
      d.roundsCount++;
      d.correct += r.correct || 0;
      d.total += r.total || 0;
      if (r.passed) {
        d.bestPassedPx = d.bestPassedPx === null ? r.radiusX : Math.max(d.bestPassedPx, r.radiusX);
      }
      const b100 = getBest100OfRecord(r);
      if (b100 !== null) {
        d.best100Px = d.best100Px === null ? b100 : Math.max(d.best100Px, b100);
      }
    }

    const dailyRows = Array.from(dailyMap.values()).sort((a, b) =>
      b.dateKey.localeCompare(a.dateKey)
    );

    // Per-dot-count (1~9) accuracy aggregation
    const countStats = {};
    for (let n = 1; n <= 9; n++) {
      countStats[n] = { correct: 0, total: 0 };
    }
    for (const r of rounds) {
      if (r.countStats && typeof r.countStats === "object") {
        for (let n = 1; n <= 9; n++) {
          const entry = r.countStats[n] || r.countStats[String(n)];
          if (entry) {
            countStats[n].correct += entry.correct || 0;
            countStats[n].total += entry.total || 0;
          }
        }
      }
    }

    return {
      modeFilter: modeFilter || "all",
      filteredRounds: rounds,
      todayKey,
      todayRoundsCount: todayRounds.length,
      todayCorrect,
      todayTotal,
      todayRate,
      todayBestPassedPx,
      todayGainPx,
      allTimeBestPassedPx,
      firstPx,
      totalGainPx,
      last100Px: candidates.last100Px,
      lastAttemptPx: candidates.lastAttemptPx,
      dailyRows,
      countStats,
    };
  }

  function renderCountStats(container, countStats) {
    if (!container) return;
    let html = "";
    for (let n = 1; n <= 9; n++) {
      const s = countStats[n] || { correct: 0, total: 0 };
      const hasData = s.total > 0;
      const rate = hasData ? Math.round((s.correct / s.total) * 100) : null;
      const tier = !hasData ? "" : rate >= 90 ? "high" : rate >= 70 ? "mid" : "low";

      html += `
        <div class="count-stat-card">
          <span class="count-stat-num">${n}개</span>
          <strong class="count-stat-rate ${tier}">${hasData ? `${rate}%` : "-"}</strong>
          <div class="count-stat-bar">
            <div class="count-stat-fill ${tier}" style="width: ${hasData ? rate : 0}%"></div>
          </div>
          <span class="count-stat-ratio">${s.correct}/${s.total}</span>
        </div>
      `;
    }
    container.innerHTML = html;
  }

  function renderChart(container, rounds, modeFilter) {
    const chartRounds = (rounds || []).filter((r) => r.format !== "chunk");
    if (chartRounds.length === 0) {
      const modeName = MODE_LABELS[modeFilter] || "전체";
      container.innerHTML = `<div class="empty-state">[${modeName}] 모드에 아직 저장된 반지름 기록이 없습니다.</div>`;
      return;
    }

    const recent = chartRounds.slice(-30);
    const width = 680;
    const height = 155;
    const padL = 44;
    const padR = 18;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const values = recent.map((r) =>
      r.format === "timed" || r.format === "sprint" ? r.nextRadiusX || r.radiusX : r.radiusX
    );
    const minVal = Math.max(0, Math.min(...values) - 20);
    const maxVal = Math.max(...values) + 20;
    const range = Math.max(20, maxVal - minVal);

    const getX = (i) =>
      recent.length === 1 ? padL + plotW / 2 : padL + (i / (recent.length - 1)) * plotW;
    const getY = (val) => padT + plotH - ((val - minVal) / range) * plotH;

    const ticks = [minVal, Math.round((minVal + maxVal) / 2), maxVal];
    const gridSvg = ticks
      .map((t) => {
        const y = getY(t);
        return `
          <line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#f1f5f9" stroke-width="1" />
          <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="#667085">${t}px</text>
        `;
      })
      .join("");

    const polyPoints = recent.map((r, i) => `${getX(i).toFixed(1)},${getY(values[i]).toFixed(1)}`).join(" ");

    const areaPoints =
      recent.length > 1
        ? `${padL},${padT + plotH} ${polyPoints} ${getX(recent.length - 1).toFixed(1)},${padT + plotH}`
        : "";

    const dotsSvg = recent
      .map((r, i) => {
        const cx = getX(i).toFixed(1);
        const cy = getY(values[i]).toFixed(1);
        const isPerfect =
          r.format === "timed" || r.format === "sprint" ? r.stagesCleared > 0 : r.perfect;
        const fill = isPerfect ? "#2563eb" : r.passed ? "#16a34a" : "#ffffff";
        const stroke = isPerfect ? "#2563eb" : r.passed ? "#16a34a" : "#94a3b8";
        const modeTxt = MODE_LABELS[r.mode] || r.mode;
        const label = `${r.dateKey} · ${modeTxt} · ${values[i]}px (${r.rate}%)`;
        return `
          <circle cx="${cx}" cy="${cy}" r="4.2" fill="${fill}" stroke="${stroke}" stroke-width="2">
            <title>${label}</title>
          </circle>
        `;
      })
      .join("");

    const legendSvg = `
      <g transform="translate(${padL}, ${height - 6})">
        <circle cx="4" cy="-3" r="3.5" fill="#2563eb" />
        <text x="12" y="0" font-size="10" fill="#667085">100% / 9연속 승급</text>
        <circle cx="116" cy="-3" r="3.5" fill="#16a34a" />
        <text x="124" y="0" font-size="10" fill="#667085">90% 승급</text>
        <circle cx="186" cy="-3" r="3.5" fill="#ffffff" stroke="#94a3b8" stroke-width="1.8" />
        <text x="194" y="0" font-size="10" fill="#667085">재도전</text>
      </g>
    `;

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="독시야 반지름 추이 그래프">
        ${gridSvg}
        ${areaPoints ? `<polygon points="${areaPoints}" fill="rgba(37, 99, 235, 0.07)" />` : ""}
        ${recent.length > 1 ? `<polyline points="${polyPoints}" fill="none" stroke="#2563eb" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />` : ""}
        ${dotsSvg}
        ${legendSvg}
      </svg>
    `;
  }

  function renderStatsModal(allRounds, modeFilter) {
    const filter = modeFilter || "all";
    const summary = computeSummary(allRounds, filter);
    const rounds = summary.filteredRounds;

    // KPI Cards
    document.getElementById("kpi-today-best").textContent =
      summary.todayBestPassedPx !== null ? `${summary.todayBestPassedPx} px` : "-";
    document.getElementById("kpi-today-gain").textContent =
      summary.todayGainPx > 0 ? `오늘 +${summary.todayGainPx} px 상승` : "오늘 상승 기록 대기";

    document.getElementById("kpi-total-gain").textContent = `+${summary.totalGainPx} px`;
    document.getElementById("kpi-first-to-best").textContent =
      summary.firstPx !== null && summary.allTimeBestPassedPx !== null
        ? `첫 ${summary.firstPx}px → 최고 성공 ${summary.allTimeBestPassedPx}px`
        : "첫 기록 대비 누적";

    document.getElementById("kpi-today-rate").textContent =
      summary.todayRate !== null ? `${summary.todayRate}%` : "-";
    document.getElementById("kpi-today-trials").textContent = `${summary.todayCorrect} / ${summary.todayTotal} 회`;

    document.getElementById("kpi-last-100").textContent =
      summary.last100Px !== null ? `${summary.last100Px} px` : "-";
    document.getElementById("kpi-alltime-best").textContent =
      summary.allTimeBestPassedPx !== null ? `역대 최고 성공 ${summary.allTimeBestPassedPx}px` : "역대 기록 없음";

    // Per-dot-count accuracy (1~9)
    renderCountStats(document.getElementById("stats-count-grid"), summary.countStats);

    // Chart
    renderChart(document.getElementById("stats-chart"), rounds, filter);

    // Daily table
    const dailyBody = document.getElementById("daily-table-body");
    if (summary.dailyRows.length === 0) {
      dailyBody.innerHTML = `<tr><td colspan="5" class="empty-state">기록이 없습니다.</td></tr>`;
    } else {
      dailyBody.innerHTML = summary.dailyRows
        .map((d) => {
          const rate = d.total > 0 ? Math.round((d.correct / d.total) * 100) : 0;
          const isToday = d.dateKey === summary.todayKey ? " (오늘)" : "";
          return `
            <tr>
              <td><strong>${d.dateKey}</strong>${isToday}</td>
              <td>${d.roundsCount}회 (${d.total}문제)</td>
              <td>${d.bestPassedPx !== null ? `<strong>${d.bestPassedPx} px</strong>` : "-"}</td>
              <td>${d.best100Px !== null ? `${d.best100Px} px` : "-"}</td>
              <td>${rate}% (${d.correct}/${d.total})</td>
            </tr>
          `;
        })
        .join("");
    }

    // Recent records table (newest first)
    const roundsBody = document.getElementById("rounds-table-body");
    if (rounds.length === 0) {
      roundsBody.innerHTML = `<tr><td colspan="6" class="empty-state">기록이 없습니다.</td></tr>`;
    } else {
      const recentDesc = rounds.slice(-30).reverse();
      roundsBody.innerHTML = recentDesc
        .map((r) => {
          const dt = new Date(r.timestamp);
          const timeStr = `${r.dateKey.slice(5)} ${String(dt.getHours()).padStart(2, "0")}:${String(
            dt.getMinutes()
          ).padStart(2, "0")}`;
          const modeLabel = MODE_LABELS[r.mode] || r.mode;
          const isTimed = r.format === "timed";
          const isSprint = r.format === "sprint";
          const isChunk = r.format === "chunk";
          const formatLabel = isChunk
            ? "문장 청크"
            : isSprint
            ? "60초 어택"
            : isTimed
            ? `시간제 ${r.durationMin || 10}분`
            : "10회 라운드";
          const radiusText = isChunk
            ? `<strong>${r.wpm || 350} WPM</strong>`
            : (isTimed || isSprint) && r.startRadiusX && r.nextRadiusX && r.nextRadiusX !== r.startRadiusX
            ? `<strong>${r.startRadiusX}→${r.nextRadiusX}px</strong>`
            : `<strong>${r.radiusX} px</strong>`;

          let badge;
          if (isChunk) {
            badge = `<span class="pill-pass">${r.wordsRead || 0}어절 완독</span>`;
          } else if (isSprint) {
            badge = `<span class="pill-perfect">${(r.score || 0).toLocaleString()}점${
              r.isNewBest ? " 🏆" : ""
            }</span>`;
          } else if (isTimed) {
            badge =
              r.stagesCleared > 0
                ? `<span class="pill-perfect">${r.stagesCleared}단계 상승</span>`
                : r.demotedCount > 0
                ? `<span class="pill-demote">${r.demotedCount}회 강등</span>`
                : `<span class="pill-retry">유지</span>`;
          } else {
            badge = r.demoted
              ? `<span class="pill-demote">3연속 오답 강등</span>`
              : r.perfect
              ? `<span class="pill-perfect">100% 상승</span>`
              : r.passed
              ? `<span class="pill-pass">90% 상승</span>`
              : `<span class="pill-retry">재도전</span>`;
          }

          const resultText = isChunk
            ? `${r.chunkSize || 2}어절 · ${r.layout === "split" ? "좌우분리" : "중앙"}`
            : `${r.correct}/${r.total} (${r.rate}%)`;

          return `
            <tr>
              <td>${timeStr}</td>
              <td>${formatLabel}</td>
              <td>${modeLabel}</td>
              <td>${radiusText}</td>
              <td>${resultText}</td>
              <td>${badge}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  global.FastReading = global.FastReading || {};
  global.FastReading.Stats = {
    MODE_LABELS,
    computeSummary,
    computeAttendanceStreak,
    renderStatsModal,
  };
})(window);
