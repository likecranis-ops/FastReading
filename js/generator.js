(function (global) {
  "use strict";

  function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function randomFloat(min, max) {
    return Math.random() * (max - min) + min;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function getMaxSafeRadius(viewportW, viewportH, dotSize) {
    const halfMin = Math.min(viewportW, viewportH) / 2;
    // Leave room for cluster spread + bottom answer bar clearance
    const margin = Math.max(54, dotSize * 5 + 16);
    return Math.max(60, Math.floor(halfMin - margin));
  }

  /**
   * Mode A: Cluster 1~9 dots around a single random point on the
   * invisible square boundary (half-side = radiusX).
   */
  function generateClusterDots(count, radiusX, cx, cy, dotSize, viewportW, viewportH) {
    // Pick one of 4 sides of the square uniformly: 0=top, 1=right, 2=bottom, 3=left
    const side = randomInt(0, 3);
    const offset = randomFloat(-radiusX, radiusX);
    let ax = cx;
    let ay = cy;

    if (side === 0) {
      ax = cx + offset;
      ay = cy - radiusX;
    } else if (side === 1) {
      ax = cx + radiusX;
      ay = cy + offset;
    } else if (side === 2) {
      ax = cx + offset;
      ay = cy + radiusX;
    } else {
      ax = cx - radiusX;
      ay = cy + offset;
    }

    const minDist = dotSize * 2.15;
    const spread = count <= 1 ? 0 : dotSize * (2.6 + Math.sqrt(count) * 0.75);
    const edgeMargin = dotSize + 14;

    // Clamp anchor slightly inside viewport so cluster doesn't clip off-screen
    ax = Math.min(viewportW - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ax));
    ay = Math.min(viewportH - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ay));

    if (count === 1) {
      return [{ x: ax, y: ay }];
    }

    const dots = [];
    const maxAttempts = 500;
    let attempts = 0;

    while (dots.length < count && attempts < maxAttempts) {
      attempts++;
      const angle = randomFloat(0, Math.PI * 2);
      const dist = Math.sqrt(Math.random()) * spread;
      const x = ax + Math.cos(angle) * dist;
      const y = ay + Math.sin(angle) * dist;

      // Stay inside viewport
      if (x < edgeMargin || x > viewportW - edgeMargin || y < edgeMargin || y > viewportH - edgeMargin) {
        continue;
      }

      // Avoid center fixation dot
      if (Math.hypot(x - cx, y - cy) < 28) {
        continue;
      }

      // Avoid overlap with existing dots
      let overlaps = false;
      for (let i = 0; i < dots.length; i++) {
        if (Math.hypot(x - dots[i].x, y - dots[i].y) < minDist) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        dots.push({ x, y });
      }
    }

    // Guaranteed non-overlapping fallback: jittered 3x3 micro-grid around (ax, ay)
    if (dots.length < count) {
      const spacing = dotSize * 2.35;
      const jitter = dotSize * 0.35;
      const slots = [];
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          slots.push({
            x: ax + c * spacing + randomFloat(-jitter, jitter),
            y: ay + r * spacing + randomFloat(-jitter, jitter),
          });
        }
      }
      shuffle(slots);
      return slots.slice(0, count);
    }

    return dots;
  }

  /**
   * Mode B: Scatter 1~9 dots randomly along the circumference
   * of the circle of radius X centered at (cx, cy).
   */
  function generateCircleDots(count, radiusX, cx, cy, dotSize) {
    const minAngle = Math.max(0.24, (dotSize * 2.6) / Math.max(radiusX, 40));
    const angles = [];
    const maxAttempts = 500;
    let attempts = 0;

    while (angles.length < count && attempts < maxAttempts) {
      attempts++;
      const theta = randomFloat(0, Math.PI * 2);
      let tooClose = false;
      for (let i = 0; i < angles.length; i++) {
        let diff = Math.abs(theta - angles[i]);
        if (diff > Math.PI) diff = Math.PI * 2 - diff;
        if (diff < minAngle) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        angles.push(theta);
      }
    }

    // Fallback: jittered evenly spaced angles
    if (angles.length < count) {
      angles.length = 0;
      const base = randomFloat(0, Math.PI * 2);
      const step = (Math.PI * 2) / count;
      const maxJitter = Math.max(0, (step - minAngle) * 0.4);
      for (let i = 0; i < count; i++) {
        angles.push(base + i * step + randomFloat(-maxJitter, maxJitter));
      }
    }

    return angles.map((theta) => ({
      x: cx + Math.cos(theta) * radiusX,
      y: cy + Math.sin(theta) * radiusX,
    }));
  }

  /**
   * Helper: Generate a localized cluster around an explicit anchor (ax, ay).
   */
  function generateClusterAroundAnchor(count, ax, ay, cx, cy, dotSize, viewportW, viewportH) {
    const minDist = dotSize * 2.15;
    const spread = count <= 1 ? 0 : dotSize * (2.6 + Math.sqrt(count) * 0.75);
    const edgeMargin = dotSize + 14;

    const clampedAx = Math.min(viewportW - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ax));
    const clampedAy = Math.min(viewportH - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ay));

    if (count === 1) {
      return [{ x: clampedAx, y: clampedAy }];
    }

    const dots = [];
    const maxAttempts = 500;
    let attempts = 0;

    while (dots.length < count && attempts < maxAttempts) {
      attempts++;
      const angle = randomFloat(0, Math.PI * 2);
      const dist = Math.sqrt(Math.random()) * spread;
      const x = clampedAx + Math.cos(angle) * dist;
      const y = clampedAy + Math.sin(angle) * dist;

      if (x < edgeMargin || x > viewportW - edgeMargin || y < edgeMargin || y > viewportH - edgeMargin) {
        continue;
      }
      if (Math.hypot(x - cx, y - cy) < 28) {
        continue;
      }

      let overlaps = false;
      for (let i = 0; i < dots.length; i++) {
        if (Math.hypot(x - dots[i].x, y - dots[i].y) < minDist) {
          overlaps = true;
          break;
        }
      }
      if (!overlaps) {
        dots.push({ x, y });
      }
    }

    if (dots.length < count) {
      const spacing = dotSize * 2.35;
      const jitter = dotSize * 0.35;
      const slots = [];
      for (let r = -1; r <= 1; r++) {
        for (let c = -1; c <= 1; c++) {
          slots.push({
            x: clampedAx + c * spacing + randomFloat(-jitter, jitter),
            y: clampedAy + r * spacing + randomFloat(-jitter, jitter),
          });
        }
      }
      shuffle(slots);
      return slots.slice(0, count);
    }

    return dots;
  }

  /**
   * Mode C: Left vs Right Duel — two clusters on opposite sides, pick the side with more dots.
   */
  function generateDuelData(radiusX, cx, cy, dotSize, viewportW, viewportH) {
    const base = randomInt(2, 7);
    const diff = randomInt(1, 3);
    const higher = Math.min(9, base + diff);
    const lower = Math.max(1, higher - diff);

    const leftWins = Math.random() < 0.5;
    const leftCount = leftWins ? higher : lower;
    const rightCount = leftWins ? lower : higher;

    const maxHorizR = Math.max(60, Math.floor(viewportW / 2 - Math.max(70, dotSize * 6)));
    const horizR = Math.min(radiusX, maxHorizR);
    const maxYOffset = Math.min(horizR * 0.45, Math.max(20, viewportH * 0.22));
    const leftAy = cy + randomFloat(-maxYOffset, maxYOffset);
    const rightAy = cy + randomFloat(-maxYOffset, maxYOffset);

    const leftAnchor = { x: cx - horizR, y: leftAy };
    const rightAnchor = { x: cx + horizR, y: rightAy };

    const leftDots = generateClusterAroundAnchor(
      leftCount,
      leftAnchor.x,
      leftAnchor.y,
      cx,
      cy,
      dotSize,
      viewportW,
      viewportH
    );
    const rightDots = generateClusterAroundAnchor(
      rightCount,
      rightAnchor.x,
      rightAnchor.y,
      cx,
      cy,
      dotSize,
      viewportW,
      viewportH
    );

    return {
      leftCount,
      rightCount,
      answerSide: leftWins ? "left" : "right",
      leftAnchor,
      rightAnchor,
      leftDots,
      rightDots,
      dots: [...leftDots, ...rightDots],
    };
  }

  /**
   * Mode D: Peripheral Word Recognition (2~3 syllable Korean words grouped by visual/phonetic similarity)
   */
  const WORD_GROUPS = [
    ["사과", "사자", "사진", "사전", "사랑", "사탕", "사막", "사다리"],
    ["바다", "바람", "바위", "바늘", "바퀴", "바나나", "바구니"],
    ["하늘", "하루", "하마", "하나", "하얀", "하모니"],
    ["구름", "구두", "구슬", "구멍", "구급차", "구석"],
    ["나무", "나비", "나라", "나침반", "나들이", "나뭇잎"],
    ["별빛", "별명", "별자리", "벽돌", "벽지", "변화"],
    ["시간", "시계", "시선", "시장", "시원", "시냇물"],
    ["마음", "마을", "마차", "마법", "마루", "마지막"],
    ["우주", "우산", "우유", "우표", "우정", "우체국"],
    ["기차", "기린", "기억", "기분", "기적", "기념품"],
    ["도서", "도시", "도장", "도구", "도전", "도서관"],
    ["연필", "연기", "연못", "연주", "연결", "연습장"],
    ["가방", "가을", "가위", "가면", "가게", "가로등"],
    ["모자", "모래", "모습", "모험", "모임", "모니터"],
    ["소리", "소나무", "소풍", "소설", "소식", "소나기"],
    ["물결", "물감", "물병", "물고기", "물방울", "물음표"],
    ["초록", "초대", "촛불", "초원", "초콜릿", "초승달"],
    ["달빛", "달력", "달리기", "달팽이", "달콤", "달걀"],
    ["책상", "책장", "책갈피", "채소", "창문", "창고"],
    ["겨울", "계절", "계단", "계획", "경험", "결정"],
    ["눈꽃", "눈사람", "눈물", "눈썹", "느낌", "느티나무"],
    ["꽃잎", "꽃병", "꽃다발", "꿀벌", "꿈나라", "꼬리"],
    ["햇살", "햇빛", "해변", "해바라기", "행복", "행성"],
    ["음악", "음식", "음료", "은하수", "의자", "의미"],
    ["포도", "포장", "폭포", "풍선", "풍경", "파도"],
    ["거울", "거북이", "거리", "거품", "건물", "건강"],
    ["토끼", "토마토", "통로", "태양", "태풍", "택시"],
    ["호수", "호랑이", "호박", "화분", "화산", "화면"],
  ];

  const ALL_WORDS = WORD_GROUPS.flat();

  function generateWordData(radiusX, cx, cy, viewportW, viewportH) {
    const groupIdx = randomInt(0, WORD_GROUPS.length - 1);
    const group = WORD_GROUPS[groupIdx];
    const targetWord = group[randomInt(0, group.length - 1)];

    // Prefer visually/phonetically similar distractors from the same group
    const distractors = [];
    const sameGroupPool = shuffle(group.filter((w) => w !== targetWord));
    for (const w of sameGroupPool) {
      if (distractors.length < 2) {
        distractors.push(w);
      }
    }
    // Add 1~2 distractors of similar length from other groups
    const otherPool = shuffle(
      ALL_WORDS.filter((w) => w !== targetWord && !distractors.includes(w) && w.length === targetWord.length)
    );
    for (const w of otherPool) {
      if (distractors.length < 3) {
        distractors.push(w);
      }
    }
    while (distractors.length < 3) {
      const candidate = ALL_WORDS[randomInt(0, ALL_WORDS.length - 1)];
      if (candidate !== targetWord && !distractors.includes(candidate)) {
        distractors.push(candidate);
      }
    }

    const choices = shuffle([targetWord, ...distractors.slice(0, 3)]);
    const correctIndex = choices.indexOf(targetWord) + 1; // 1~4

    // Position word at radiusX around center (favor horizontal & diagonal directions like reading)
    const angleChoices = [
      randomFloat(-0.35, 0.35),               // right
      Math.PI + randomFloat(-0.35, 0.35),     // left
      randomFloat(0, Math.PI * 2),            // any direction
    ];
    const theta = angleChoices[randomInt(0, angleChoices.length - 1)];
    const marginX = 76;
    const marginY = 90;
    const rawX = cx + Math.cos(theta) * radiusX;
    const rawY = cy + Math.sin(theta) * radiusX;
    const x = Math.min(viewportW - marginX, Math.max(marginX, rawX));
    const y = Math.min(viewportH - marginY, Math.max(marginY, rawY));

    return {
      targetWord,
      choices,
      correctIndex,
      position: { x, y },
    };
  }

  /**
   * Mode E: Decoy Color Filtering — black target dots (1~9) mixed with blue decoy dots (2~5).
   * User must count ONLY the black dots.
   */
  function generateDecoyData(radiusX, cx, cy, dotSize, viewportW, viewportH) {
    const count = randomInt(1, 9);
    const decoyCount = randomInt(2, Math.min(5, 13 - count));
    const total = count + decoyCount;
    const useCluster = Math.random() < 0.5;

    let allDots;
    if (useCluster) {
      const side = randomInt(0, 3);
      const offset = randomFloat(-radiusX, radiusX);
      let ax = cx;
      let ay = cy;
      if (side === 0) {
        ax = cx + offset;
        ay = cy - radiusX;
      } else if (side === 1) {
        ax = cx + radiusX;
        ay = cy + offset;
      } else if (side === 2) {
        ax = cx + offset;
        ay = cy + radiusX;
      } else {
        ax = cx - radiusX;
        ay = cy + offset;
      }

      const minDist = dotSize * 2.15;
      const spread = dotSize * (2.8 + Math.sqrt(total) * 0.85);
      const edgeMargin = dotSize + 14;
      ax = Math.min(viewportW - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ax));
      ay = Math.min(viewportH - edgeMargin - spread * 0.5, Math.max(edgeMargin + spread * 0.5, ay));

      allDots = [];
      let attempts = 0;
      while (allDots.length < total && attempts < 700) {
        attempts++;
        const angle = randomFloat(0, Math.PI * 2);
        const dist = Math.sqrt(Math.random()) * spread;
        const x = ax + Math.cos(angle) * dist;
        const y = ay + Math.sin(angle) * dist;
        if (x < edgeMargin || x > viewportW - edgeMargin || y < edgeMargin || y > viewportH - edgeMargin) {
          continue;
        }
        if (Math.hypot(x - cx, y - cy) < 28) continue;
        let overlaps = false;
        for (let i = 0; i < allDots.length; i++) {
          if (Math.hypot(x - allDots[i].x, y - allDots[i].y) < minDist) {
            overlaps = true;
            break;
          }
        }
        if (!overlaps) allDots.push({ x, y });
      }

      if (allDots.length < total) {
        const spacing = dotSize * 2.3;
        const jitter = dotSize * 0.3;
        const slots = [];
        for (let r = -1.5; r <= 1.5; r += 1) {
          for (let c = -1.5; c <= 1.5; c += 1) {
            slots.push({
              x: ax + c * spacing + randomFloat(-jitter, jitter),
              y: ay + r * spacing + randomFloat(-jitter, jitter),
            });
          }
        }
        shuffle(slots);
        allDots = slots.slice(0, total);
      }
    } else {
      allDots = generateCircleDots(total, radiusX, cx, cy, dotSize);
    }

    shuffle(allDots);
    const targetDots = allDots.slice(0, count);
    const decoyDots = allDots.slice(count);

    return {
      count,
      decoyCount,
      subStyle: useCluster ? "cluster" : "circle",
      targetDots,
      decoyDots,
      dots: allDots,
    };
  }

  /**
   * Main entry point to generate a single trial stimulus.
   */
  function generateTrial(options) {
    const {
      radiusX,
      modeSetting, // "mixed" | "cluster" | "circle" | "duel" | "word" | "decoy"
      dotSize,
      viewportW,
      viewportH,
    } = options;

    const cx = viewportW / 2;
    const cy = viewportH / 2;
    const maxSafe = getMaxSafeRadius(viewportW, viewportH, dotSize);
    const effectiveRadius = Math.min(radiusX, maxSafe);

    if (modeSetting === "decoy") {
      const decoyData = generateDecoyData(effectiveRadius, cx, cy, dotSize, viewportW, viewportH);
      return {
        mode: "decoy",
        requestedRadius: radiusX,
        effectiveRadius,
        isCapped: radiusX > maxSafe,
        maxSafeRadius: maxSafe,
        ...decoyData,
      };
    }

    if (modeSetting === "duel") {
      const duel = generateDuelData(radiusX, cx, cy, dotSize, viewportW, viewportH);
      return {
        mode: "duel",
        requestedRadius: radiusX,
        effectiveRadius,
        isCapped: radiusX > maxSafe,
        maxSafeRadius: maxSafe,
        ...duel,
      };
    }

    if (modeSetting === "word") {
      const wordData = generateWordData(effectiveRadius, cx, cy, viewportW, viewportH);
      return {
        mode: "word",
        requestedRadius: radiusX,
        effectiveRadius,
        isCapped: radiusX > maxSafe,
        maxSafeRadius: maxSafe,
        dots: [],
        ...wordData,
      };
    }

    const actualMode =
      modeSetting === "mixed"
        ? Math.random() < 0.5
          ? "cluster"
          : "circle"
        : modeSetting;

    const count = randomInt(1, 9);
    const dots =
      actualMode === "cluster"
        ? generateClusterDots(count, effectiveRadius, cx, cy, dotSize, viewportW, viewportH)
        : generateCircleDots(count, effectiveRadius, cx, cy, dotSize);

    return {
      count,
      mode: actualMode,
      requestedRadius: radiusX,
      effectiveRadius,
      isCapped: radiusX > maxSafe,
      maxSafeRadius: maxSafe,
      dots,
    };
  }

  global.FastReading = global.FastReading || {};
  global.FastReading.Generator = {
    getMaxSafeRadius,
    generateTrial,
  };
})(window);
