(function (root) {
  'use strict';

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function roundTo(val, step) {
    const inv = 1 / step;
    return Math.round(val * inv) / inv;
  }

  function percentile(sortedArr, p) {
    if (!sortedArr || sortedArr.length === 0) return 0;
    const idx = Math.min(sortedArr.length - 1, Math.max(0, Math.floor((sortedArr.length - 1) * p)));
    return sortedArr[idx];
  }

  function binEventsToFrames(samples, phaseFilter) {
    const filtered = phaseFilter
      ? samples.filter((s) => s.phase === phaseFilter)
      : samples;

    if (filtered.length === 0) return [];

    const frames = [];
    let currentBucket = Math.floor(filtered[0].tMs / 16.67);
    let sumDx = 0;
    let sumDy = 0;

    for (let i = 0; i < filtered.length; i++) {
      const s = filtered[i];
      const bucket = Math.floor(s.tMs / 16.67);
      if (bucket !== currentBucket) {
        const mag = Math.hypot(sumDx, sumDy);
        if (mag > 0.25) {
          frames.push({ dx: sumDx, dy: sumDy, mag });
        }
        currentBucket = bucket;
        sumDx = 0;
        sumDy = 0;
      }
      sumDx += s.dx;
      sumDy += s.dy;
    }

    const tailMag = Math.hypot(sumDx, sumDy);
    if (tailMag > 0.25) {
      frames.push({ dx: sumDx, dy: sumDy, mag: tailMag });
    }
    return frames;
  }

  function estimatePollingRateHz(samples) {
    const intervals = [];
    for (let i = 1; i < samples.length; i++) {
      const dt = samples[i].tMs - samples[i - 1].tMs;
      if (dt >= 0.5 && dt <= 25) {
        intervals.push(dt);
      }
    }
    if (intervals.length < 5) return 125;
    intervals.sort((a, b) => a - b);
    const medDt = percentile(intervals, 0.35);
    const rawHz = 1000 / clamp(medDt, 0.8, 16);

    if (rawHz >= 800) return 1000;
    if (rawHz >= 400) return 500;
    if (rawHz >= 200) return 250;
    return 125;
  }

  function classifySpeedTier(p95FrameMag) {
    if (p95FrameMag < 40) return 'Low Speed / Low DPI';
    if (p95FrameMag < 85) return 'Medium Speed / Balanced DPI';
    if (p95FrameMag < 140) return 'High Speed / High DPI';
    return 'Ultra-High Speed / High DPI';
  }

  function analyzeCalibration(samples) {
    const valid = Array.isArray(samples)
      ? samples.filter((s) => s && Number.isFinite(s.dx) && Number.isFinite(s.dy) && Number.isFinite(s.tMs))
      : [];

    if (valid.length < 8) {
      throw new Error('Not enough mouse movement captured. Move your mouse along the arrows and try again.');
    }

    const allFrames = binEventsToFrames(valid, null);
    const hFrames = binEventsToFrames(valid, 'horizontal');
    const vFrames = binEventsToFrames(valid, 'vertical');
    const flickFrames = binEventsToFrames(valid, 'flick');
    const precFrames = binEventsToFrames(valid, 'precision');

    const speedSource = flickFrames.length >= 4
      ? flickFrames
      : (hFrames.length >= 4 ? hFrames : allFrames);

    if (speedSource.length === 0) {
      throw new Error('Could not detect steady mouse frames. Move slightly farther along the arrows.');
    }

    const speedMags = speedSource.map((f) => f.mag).sort((a, b) => a - b);
    const p95FrameMag = Math.max(12, percentile(speedMags, 0.95));
    const avgSpeedPxSec = Math.round(
      (allFrames.reduce((acc, f) => acc + f.mag, 0) / Math.max(1, allFrames.length)) * 60
    );

    const estimatedHz = estimatePollingRateHz(valid);

    // Target: P95 flick hits ~95% of maxDeltaPx (80px) => 76 / p95FrameMag
    const sensX = roundTo(clamp(76 / p95FrameMag, 0.30, 4.50), 0.05);

    // Compare horizontal vs vertical comfort velocity
    let yScale = 0.90;
    if (hFrames.length >= 3 && vFrames.length >= 3) {
      const hSorted = hFrames.map((f) => Math.abs(f.dx)).sort((a, b) => a - b);
      const vSorted = vFrames.map((f) => Math.abs(f.dy)).sort((a, b) => a - b);
      const h85 = percentile(hSorted, 0.85);
      const v85 = percentile(vSorted, 0.85);
      if (v85 > 4 && h85 > 4) {
        yScale = clamp((h85 / v85) * 0.90, 0.72, 1.15);
      }
    }
    const sensY = roundTo(clamp(sensX * yScale, 0.25, 4.50), 0.05);

    // Polling-rate-aware smoothing and frame-drop persistence
    let smoothing = 0.25;
    let persistence = 0.48;
    if (estimatedHz >= 800) {
      smoothing = 0.10;
      persistence = 0.30;
    } else if (estimatedHz >= 450) {
      smoothing = 0.15;
      persistence = 0.35;
    } else if (estimatedHz >= 200) {
      smoothing = 0.20;
      persistence = 0.40;
    }

    // Curve & ADS scale from precision-to-flick dynamic range
    let curve = 0.85;
    let adsScale = 0.70;
    if (precFrames.length >= 3) {
      const precMags = precFrames.map((f) => f.mag).sort((a, b) => a - b);
      const medPrec = Math.max(2, percentile(precMags, 0.50));
      const dynamicRatio = p95FrameMag / medPrec;
      if (dynamicRatio > 8) {
        curve = 0.80;
        adsScale = 0.65;
      } else if (dynamicRatio < 4) {
        curve = 0.95;
        adsScale = 0.80;
      }
    }

    const deadzone = estimatedHz <= 150 ? 0.14 : 0.12;
    const speedTier = classifySpeedTier(p95FrameMag);

    return {
      metrics: {
        sampleCount: valid.length,
        frameCount: allFrames.length,
        estimatedHz,
        p95FramePx: Math.round(p95FrameMag * 10) / 10,
        avgSpeedPxSec,
        speedTier
      },
      recommendedMouse: {
        enabled: true,
        sensitivityX: sensX,
        sensitivityY: sensY,
        adsScale,
        deadzone,
        curve,
        smoothing,
        persistence
      }
    };
  }

  const exportsObj = {
    binEventsToFrames,
    estimatePollingRateHz,
    classifySpeedTier,
    analyzeCalibration
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = exportsObj;
  } else {
    root.XPadCalibrator = exportsObj;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
