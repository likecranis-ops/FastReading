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
   * Main entry point to generate a single trial stimulus.
   */
  function generateTrial(options) {
    const {
      radiusX,
      modeSetting, // "mixed" | "cluster" | "circle"
      dotSize,
      viewportW,
      viewportH,
    } = options;

    const cx = viewportW / 2;
    const cy = viewportH / 2;
    const maxSafe = getMaxSafeRadius(viewportW, viewportH, dotSize);
    const effectiveRadius = Math.min(radiusX, maxSafe);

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
