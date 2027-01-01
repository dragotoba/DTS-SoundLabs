// Dynamic Pitch Cap + WSOLA time-varying pitch multiplier

const N = 2048;
const HOP = 512;
const HALF = N / 2;

const HARSH_LO = 2000.0;
const HARSH_HI = 8000.0;
const L_LO = -35.0;
const L_HI = -15.0;
const D_LO = 0.40;
const D_HI = 0.80;
const T_LO = 0.30;
const T_HI = 0.05;
const ON = 0.30;
const FULL = 0.70;
const ATTACK_MS = 20.0;
const RELEASE_MS = 400.0;

/**
 * In-place radix-2 Cooley-Tukey FFT.
 */
function fft(re, im, inverse = false) {
  const n = re.length;

  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      let tmp = re[i];
      re[i] = re[j];
      re[j] = tmp;
      tmp = im[i];
      im[i] = im[j];
      im[j] = tmp;
    }
  }

  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (sign * 2 * Math.PI) / len;
    const wStepRe = Math.cos(angle);
    const wStepIm = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextWRe = wRe * wStepRe - wIm * wStepIm;
        wIm = wRe * wStepIm + wIm * wStepRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

function aWeightPower(f) {
  const fm = f > 1.0 ? f : 1.0;
  const f2 = fm * fm;
  const num = 12194 * 12194 * f2 * f2;
  const den =
    (f2 + 20.6 * 20.6) *
    Math.sqrt((f2 + 107.7 * 107.7) * (f2 + 737.9 * 737.9)) *
    (f2 + 12194 * 12194);
  const r = num / den;
  return r * r * (1.2589 * 1.2589);
}

function lin(x, lo, hi) {
  const v = (x - lo) / (hi - lo);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

/**
 * Dynamically detects grating/tonal high-frequency content in the 2-8 kHz band
 * and smoothly pulls the effective pitch ratio down in log-frequency space
 * so the dominant pitch stays capped at capHz.
 */
class DynamicPitchCap {
  constructor(sampleRate, capHz) {
    this.sr = sampleRate;
    this.capHz = capHz;
    this.s = 0.0;

    const hopS = HOP / sampleRate;
    this.aAtt = 1 - Math.exp(-hopS / (ATTACK_MS / 1000));
    this.aRel = 1 - Math.exp(-hopS / (RELEASE_MS / 1000));

    this.freqs = new Float32Array(HALF + 1);
    this.baseW = new Float32Array(HALF + 1);
    for (let k = 0; k <= HALF; k++) {
      this.freqs[k] = (k * sampleRate) / N;
      this.baseW[k] = aWeightPower(this.freqs[k]);
    }

    this.win = new Float32Array(N);
    let winSum = 0;
    for (let i = 0; i < N; i++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
      this.win[i] = w;
      winSum += w;
    }
    this.winNorm = (winSum / 2) * (winSum / 2);

    this.re = new Float32Array(N);
    this.im = new Float32Array(N);
    this.power = new Float32Array(HALF + 1);
  }

  analyzeFrame(mono, centerIdx, minFreq) {
    const start = centerIdx - HALF;
    const len = mono.length;
    for (let i = 0; i < N; i++) {
      const idx = start + i;
      this.re[i] = idx >= 0 && idx < len ? mono[idx] * this.win[i] : 0;
      this.im[i] = 0;
    }

    fft(this.re, this.im);

    const invNorm = 1 / this.winNorm;
    let bestBin = 0;
    let bestScore = 0;
    const minPeakHz = Math.max(40, minFreq);
    const maxPeakHz = 0.45 * this.sr;

    for (let k = 0; k <= HALF; k++) {
      const r = this.re[k];
      const m = this.im[k];
      const p = (r * r + m * m) * invNorm;
      this.power[k] = p;

      const f = this.freqs[k];
      if (f >= minPeakHz && f <= maxPeakHz) {
        const score = p * this.baseW[k];
        if (score > bestScore) {
          bestScore = score;
          bestBin = k;
        }
      }
    }

    // Parabolic interpolation around the dominant peak for f_ref
    let fRef = 440.0;
    if (bestBin > 0 && bestBin < HALF && bestScore > 1e-12) {
      const pL = Math.log(this.power[bestBin - 1] + 1e-15);
      const pC = Math.log(this.power[bestBin] + 1e-15);
      const pR = Math.log(this.power[bestBin + 1] + 1e-15);
      const denom = pL - 2 * pC + pR;
      const offset = Math.abs(denom) > 1e-12 ? (0.5 * (pL - pR)) / denom : 0;
      const clampedOffset = Math.max(-0.5, Math.min(0.5, offset));
      fRef = ((bestBin + clampedOffset) * this.sr) / N;
    }

    return fRef;
  }

  gratingScore(ratio) {
    const maxValidHz = 0.45 * this.sr;
    let totalW = 0;
    let harshW = 0;
    let bandPowerSum = 0;
    let bandLogSum = 0;
    let bandCount = 0;

    for (let k = 0; k <= HALF; k++) {
      const fNew = this.freqs[k] * ratio;
      if (fNew >= maxValidHz) continue;

      const p = this.power[k];
      const w = p * aWeightPower(fNew);
      totalW += w;

      if (fNew >= HARSH_LO && fNew <= HARSH_HI) {
        harshW += w;
        bandPowerSum += p;
        bandLogSum += Math.log(p + 1e-12);
        bandCount++;
      }
    }

    totalW += 1e-12;
    const levelDb = 10 * Math.log10(bandPowerSum + 1e-12);
    const dominance = harshW / totalW;
    const flat =
      bandCount > 0
        ? Math.exp(bandLogSum / bandCount) / (bandPowerSum / bandCount + 1e-12)
        : 1.0;

    return lin(levelDb, L_LO, L_HI) * lin(dominance, D_LO, D_HI) * lin(flat, T_LO, T_HI);
  }

  process(mono, centerIdx, ratio, minFreq) {
    const fRef = this.analyzeFrame(mono, centerIdx, minFreq);
    const g = this.gratingScore(ratio);
    const a = g > this.s ? this.aAtt : this.aRel;
    this.s += a * (g - this.s);

    const capAmt = smoothstep(lin(this.s, ON, FULL));
    const fTarget = Math.max(1e-6, fRef * ratio);
    const fCapped = Math.min(fTarget, this.capHz);

    // Log-domain blend for perceptually even pitch capping
    let fOut = Math.exp(
      Math.log(fTarget) + capAmt * (Math.log(fCapped) - Math.log(fTarget))
    );

    // Respect optional lower frequency bound
    if (minFreq > 0 && fOut < minFreq && fRef >= minFreq) {
      fOut = minFreq;
    }

    return { ratio: fOut / fRef, capAmt };
  }
}

/**
 * Catmull-Rom cubic interpolation for clean fractional sample reads.
 */
function sampleCubic(buf, pos) {
  const len = buf.length;
  if (pos < 0 || pos >= len - 1) {
    if (pos < 0 || pos >= len) return 0;
    return buf[len - 1];
  }
  const i1 = pos | 0;
  const frac = pos - i1;
  const y0 = i1 > 0 ? buf[i1 - 1] : buf[0];
  const y1 = buf[i1];
  const y2 = buf[i1 + 1];
  const y3 = i1 + 2 < len ? buf[i1 + 2] : y2;

  const c0 = y1;
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);

  return ((c3 * frac + c2) * frac + c1) * frac + c0;
}

/**
 * Anti-aliased sample read when pitch ratio > 1.25 via lightweight supersampling.
 */
function sampleResampled(buf, pos, ratio) {
  if (ratio <= 1.25) {
    return sampleCubic(buf, pos);
  }
  const taps = ratio > 3 ? 4 : ratio > 2 ? 3 : 2;
  const span = ratio * 0.5;
  const step = (2 * span) / (taps - 1);
  let acc = 0;
  for (let i = 0; i < taps; i++) {
    acc += sampleCubic(buf, pos - span + i * step);
  }
  return acc / taps;
}

/**
 * Multiplies the pitch of an AudioBuffer at time t by evalFn(t),
 * using DynamicPitchCap to prevent harshness and WSOLA for clean audio quality.
 */
export async function multiplyPitch(audioBuffer, evalFn, bounds, onProgress) {
  const sampleRate = audioBuffer.sampleRate;
  const numChannels = audioBuffer.numberOfChannels;
  const length = audioBuffer.length;
  const nyquist = sampleRate / 2;

  const minFreq = Math.max(0, Math.min(nyquist, bounds.minFreq ?? 20));
  const maxFreq = Math.max(Math.max(100, minFreq), Math.min(nyquist, bounds.maxFreq ?? 4000));

  // Build mono mix for DynamicPitchCap analysis & stereo-locked WSOLA alignment
  const inputChannels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    inputChannels.push(audioBuffer.getChannelData(ch));
  }
  const mono = new Float32Array(length);
  const invCh = 1 / numChannels;
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += inputChannels[ch][i];
    }
    mono[i] = sum * invCh;
  }

  const outputChannels = Array.from({ length: numChannels }, () => new Float32Array(length));
  const monoOut = new Float32Array(length);
  const norm = new Float32Array(length);

  // Synthesis Hann window (N = 2048, HOP = 512 -> 75% overlap)
  const synWin = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    synWin[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / N));
  }

  const boundsEnabled = bounds?.enabled !== false;
  const keepDuration = bounds?.keepDuration !== false;
  const cap = boundsEnabled ? new DynamicPitchCap(sampleRate, maxFreq) : null;

  if (!keepDuration) {
    return multiplyPitchVarispeed(
      inputChannels,
      mono,
      sampleRate,
      evalFn,
      cap,
      minFreq,
      onProgress
    );
  }

  if (bounds?.engine === "vocoder-hq") {
    return multiplyPitchVocoderHQ(
      inputChannels,
      mono,
      sampleRate,
      evalFn,
      cap,
      minFreq,
      onProgress
    );
  }

  const totalFrames = Math.ceil(length / HOP);

  const searchRadius = 256;
  const corrLen = 256;

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const outStart = frameIdx * HOP;
    const centerIdx = outStart + HALF;
    const t = Math.min(length - 1, centerIdx) / sampleRate;

    let rawRatio;
    try {
      rawRatio = evalFn(t);
    } catch {
      rawRatio = NaN;
    }

    if (!Number.isFinite(rawRatio) || rawRatio <= 0) {
      for (let i = 0; i < N; i++) {
        const idx = outStart + i - HALF;
        if (idx >= 0 && idx < length) {
          norm[idx] += synWin[i];
        }
      }
      continue;
    }

    const effRatio = cap ? cap.process(mono, centerIdx, rawRatio, minFreq).ratio : rawRatio;
    const ratio = Math.max(0.05, Math.min(16.0, effRatio));

    // WSOLA: find best input alignment offset around nominal center to keep waveforms in phase
    let bestOffset = 0;
    const needsSearch = frameIdx > 0 && Math.abs(ratio - 1.0) > 1e-4;
    if (needsSearch) {
      const refStart = Math.max(0, outStart - HALF);
      const maxCheck = Math.min(corrLen, length - refStart);

      if (maxCheck >= 64) {
        let bestCorr = -Infinity;
        // Coarse search (step 4)
        for (let delta = -searchRadius; delta <= searchRadius; delta += 4) {
          let num = 0;
          let denA = 0;
          let denB = 0;
          const baseRead = centerIdx + delta - HALF * ratio;
          for (let j = 0; j < maxCheck; j += 2) {
            const outIdx = refStart + j;
            const nVal = norm[outIdx];
            const a = nVal > 1e-5 ? monoOut[outIdx] / nVal : 0;
            const b = sampleCubic(mono, baseRead + j * ratio);
            num += a * b;
            denA += a * a;
            denB += b * b;
          }
          const score = num / (Math.sqrt(denA * denB) + 1e-9);
          if (score > bestCorr) {
            bestCorr = score;
            bestOffset = delta;
          }
        }

        // Fine search around coarse winner
        const fineCenter = bestOffset;
        for (let delta = fineCenter - 3; delta <= fineCenter + 3; delta++) {
          if (delta < -searchRadius || delta > searchRadius) continue;
          let num = 0;
          let denA = 0;
          let denB = 0;
          const baseRead = centerIdx + delta - HALF * ratio;
          for (let j = 0; j < maxCheck; j += 2) {
            const outIdx = refStart + j;
            const nVal = norm[outIdx];
            const a = nVal > 1e-5 ? monoOut[outIdx] / nVal : 0;
            const b = sampleCubic(mono, baseRead + j * ratio);
            num += a * b;
            denA += a * a;
            denB += b * b;
          }
          const score = num / (Math.sqrt(denA * denB) + 1e-9);
          if (score > bestCorr) {
            bestCorr = score;
            bestOffset = delta;
          }
        }
      }
    }

    // Overlap-add resampled grain across all channels using the same stereo-locked offset
    const readCenter = centerIdx + bestOffset;
    const isUnity = Math.abs(ratio - 1.0) < 1e-4 && bestOffset === 0;

    for (let i = 0; i < N; i++) {
      const outIdx = outStart + i - HALF;
      if (outIdx < 0 || outIdx >= length) continue;

      const w = synWin[i];
      norm[outIdx] += w;

      if (isUnity) {
        for (let ch = 0; ch < numChannels; ch++) {
          outputChannels[ch][outIdx] += inputChannels[ch][outIdx] * w;
        }
        monoOut[outIdx] += mono[outIdx] * w;
      } else {
        const readPos = readCenter + (i - HALF) * ratio;
        let mSum = 0;
        for (let ch = 0; ch < numChannels; ch++) {
          const s = sampleResampled(inputChannels[ch], readPos, ratio);
          outputChannels[ch][outIdx] += s * w;
          mSum += s;
        }
        monoOut[outIdx] += mSum * invCh * w;
      }
    }

    if (frameIdx % 40 === 0) {
      if (onProgress) onProgress(frameIdx / totalFrames);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  // Normalize overlap-add and prevent clipping
  let peak = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const out = outputChannels[ch];
    for (let i = 0; i < length; i++) {
      if (norm[i] > 1e-6) {
        out[i] /= norm[i];
      }
      const abs = Math.abs(out[i]);
      if (abs > peak) peak = abs;
    }
  }

  if (peak > 0.99) {
    const gain = 0.99 / peak;
    for (let ch = 0; ch < numChannels; ch++) {
      const out = outputChannels[ch];
      for (let i = 0; i < length; i++) {
        out[i] *= gain;
      }
    }
  }

  if (onProgress) onProgress(1);
  return encodeWav(outputChannels, sampleRate);
}

/**
 * Tape/vinyl-style time-varying resampling (changes duration, zero grain artifacts).
 */
async function multiplyPitchVarispeed(
  inputChannels,
  mono,
  sampleRate,
  evalFn,
  cap,
  minFreq,
  onProgress
) {
  const numChannels = inputChannels.length;
  const length = mono.length;
  const maxOutSamples = Math.min(length * 20, sampleRate * 600); // safety cap
  const chunkSize = 16384;

  const chunks = Array.from({ length: numChannels }, () => []);
  let currentChunk = Array.from({ length: numChannels }, () => new Float32Array(chunkSize));
  let chunkPos = 0;

  let readPos = 0;
  let lastCapPos = -HOP;
  let cachedCappedRatio = 1.0;
  let peak = 0;
  let outCount = 0;

  while (readPos < length && outCount < maxOutSamples) {
    const t = readPos / sampleRate;
    let rawRatio;
    try {
      rawRatio = evalFn(t);
    } catch {
      rawRatio = NaN;
    }

    let ratio;
    if (!Number.isFinite(rawRatio) || rawRatio <= 0) {
      ratio = 1.0;
    } else if (cap) {
      if (readPos - lastCapPos >= HOP) {
        cachedCappedRatio = cap.process(mono, Math.floor(readPos), rawRatio, minFreq).ratio;
        lastCapPos = readPos;
      }
      ratio = Math.max(0.05, Math.min(16.0, cachedCappedRatio));
    } else {
      ratio = Math.max(0.05, Math.min(16.0, rawRatio));
    }

    const silent = !Number.isFinite(rawRatio) || rawRatio <= 0;
    for (let ch = 0; ch < numChannels; ch++) {
      const s = silent ? 0 : sampleResampled(inputChannels[ch], readPos, ratio);
      currentChunk[ch][chunkPos] = s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
    }

    chunkPos++;
    outCount++;
    if (chunkPos === chunkSize) {
      for (let ch = 0; ch < numChannels; ch++) {
        chunks[ch].push(currentChunk[ch]);
        currentChunk[ch] = new Float32Array(chunkSize);
      }
      chunkPos = 0;

      if (onProgress) onProgress(Math.min(0.99, readPos / length));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    readPos += ratio;
  }

  // Merge chunks into final output Float32Arrays
  const outputChannels = Array.from({ length: numChannels }, (_, ch) => {
    const out = new Float32Array(outCount);
    let offset = 0;
    for (const c of chunks[ch]) {
      out.set(c, offset);
      offset += c.length;
    }
    if (chunkPos > 0) {
      out.set(currentChunk[ch].subarray(0, chunkPos), offset);
    }
    return out;
  });

  if (peak > 0.99) {
    const gain = 0.99 / peak;
    for (let ch = 0; ch < numChannels; ch++) {
      const out = outputChannels[ch];
      for (let i = 0; i < outCount; i++) {
        out[i] *= gain;
      }
    }
  }

  if (onProgress) onProgress(1);
  return encodeWav(outputChannels, sampleRate);
}

/**
 * High-quality STFT Phase Vocoder with Laroche-Dolson peak phase locking,
 * 87.5% overlap (hop = 256), and fftshift zero-phase window centering.
 */
async function multiplyPitchVocoderHQ(
  inputChannels,
  mono,
  sampleRate,
  evalFn,
  cap,
  minFreq,
  onProgress
) {
  const numChannels = inputChannels.length;
  const length = mono.length;
  const hqHop = 256; // 87.5% overlap for N = 2048
  const twoPi = 2 * Math.PI;

  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    win[i] = 0.5 * (1 - Math.cos((twoPi * i) / N));
  }

  const omega = new Float32Array(HALF + 1);
  for (let k = 0; k <= HALF; k++) {
    omega[k] = (twoPi * hqHop * k) / N;
  }

  const totalFrames = Math.ceil(length / hqHop);

  // Precompute per-frame pitch ratio on mono so stereo channels stay phase-coherent
  const frameRatios = new Float32Array(totalFrames);
  let lastCapPos = -HOP;
  let cachedRatio = 1.0;

  for (let f = 0; f < totalFrames; f++) {
    const centerIdx = f * hqHop + HALF;
    const t = Math.min(length - 1, centerIdx) / sampleRate;
    let rawRatio;
    try {
      rawRatio = evalFn(t);
    } catch {
      rawRatio = NaN;
    }

    if (!Number.isFinite(rawRatio) || rawRatio <= 0) {
      frameRatios[f] = 0;
    } else if (cap) {
      if (centerIdx - lastCapPos >= HOP) {
        cachedRatio = cap.process(mono, Math.min(length - 1, centerIdx), rawRatio, minFreq).ratio;
        lastCapPos = centerIdx;
      }
      frameRatios[f] = Math.max(0.05, Math.min(16.0, cachedRatio));
    } else {
      frameRatios[f] = Math.max(0.05, Math.min(16.0, rawRatio));
    }
  }

  const outputChannels = [];
  const totalWork = totalFrames * numChannels;
  let doneWork = 0;

  for (let ch = 0; ch < numChannels; ch++) {
    const input = inputChannels[ch];
    const output = new Float32Array(length);
    const norm = new Float32Array(length);

    const re = new Float32Array(N);
    const im = new Float32Array(N);
    const prevPhase = new Float32Array(HALF + 1);
    const synPhase = new Float32Array(HALF + 1);

    const anaMag = new Float32Array(HALF + 1);
    const anaPhase = new Float32Array(HALF + 1);
    const anaFreqBin = new Float32Array(HALF + 1);
    const peaks = new Int32Array(HALF + 1);
    const ownerPeak = new Int32Array(HALF + 1);
    const lockedPhase = new Float32Array(HALF + 1);

    const synRe = new Float32Array(HALF + 1);
    const synIm = new Float32Array(HALF + 1);

    for (let f = 0; f < totalFrames; f++) {
      const start = f * hqHop;
      const ratio = frameRatios[f];

      if (ratio <= 0) {
        for (let i = 0; i < N; i++) {
          const idx = start + i - HALF;
          if (idx >= 0 && idx < length) {
            norm[idx] += win[i] * win[i];
          }
        }
        doneWork++;
        continue;
      }

      // Zero-phase (fftshift) window centering
      for (let i = 0; i < N; i++) {
        const idx = start + i - HALF;
        const sample = idx >= 0 && idx < length ? input[idx] * win[i] : 0;
        const shifted = (i + HALF) & (N - 1);
        re[shifted] = sample;
        im[shifted] = 0;
      }

      fft(re, im, false);

      // Analysis
      for (let k = 0; k <= HALF; k++) {
        const r = re[k];
        const m = im[k];
        anaMag[k] = Math.hypot(r, m);
        const phase = Math.atan2(m, r);
        anaPhase[k] = phase;

        let delta = phase - prevPhase[k] - omega[k];
        delta -= twoPi * Math.round(delta / twoPi);
        prevPhase[k] = phase;

        anaFreqBin[k] = k + (delta * N) / (twoPi * hqHop);
      }

      // Find spectral peaks for Laroche-Dolson peak phase locking
      let peakCount = 0;
      for (let k = 1; k < HALF; k++) {
        if (anaMag[k] > 1e-7 && anaMag[k] > anaMag[k - 1] && anaMag[k] >= anaMag[k + 1]) {
          peaks[peakCount++] = k;
        }
      }

      if (peakCount === 0) {
        peaks[0] = 0;
        peakCount = 1;
      }

      // Assign each bin to its nearest spectral peak & propagate peak phases
      let pIdx = 0;
      for (let k = 0; k <= HALF; k++) {
        while (
          pIdx + 1 < peakCount &&
          Math.abs(peaks[pIdx + 1] - k) < Math.abs(peaks[pIdx] - k)
        ) {
          pIdx++;
        }
        ownerPeak[k] = peaks[pIdx];
      }

      for (let p = 0; p < peakCount; p++) {
        const pk = peaks[p];
        synPhase[pk] += (twoPi * hqHop * anaFreqBin[pk] * ratio) / N;
        // Keep wrapped to [-pi, pi]
        synPhase[pk] -= twoPi * Math.round(synPhase[pk] / twoPi);
      }

      for (let k = 0; k <= HALF; k++) {
        const pk = ownerPeak[k];
        lockedPhase[k] = synPhase[pk] + (anaPhase[k] - anaPhase[pk]);
      }

      // Smooth fractional bin mapping into synthesis spectrum
      synRe.fill(0);
      synIm.fill(0);

      for (let k = 0; k <= HALF; k++) {
        const mag = anaMag[k];
        if (mag === 0) continue;

        const targetBin = k * ratio;
        if (targetBin > HALF) break;

        const b0 = Math.floor(targetBin);
        const frac = targetBin - b0;
        const b1 = b0 + 1;

        const ph = lockedPhase[k];
        const cRe = mag * Math.cos(ph);
        const cIm = mag * Math.sin(ph);

        const w0 = 1 - frac;
        synRe[b0] += cRe * w0;
        synIm[b0] += cIm * w0;

        if (b1 <= HALF && frac > 0) {
          synRe[b1] += cRe * frac;
          synIm[b1] += cIm * frac;
        }
      }

      // Populate full Hermitian-symmetric spectrum for IFFT
      re[0] = synRe[0];
      im[0] = 0;
      for (let k = 1; k < HALF; k++) {
        re[k] = synRe[k];
        im[k] = synIm[k];
        re[N - k] = synRe[k];
        im[N - k] = -synIm[k];
      }
      re[HALF] = synRe[HALF];
      im[HALF] = 0;

      fft(re, im, true);

      // Unshift fftshift and overlap-add
      for (let i = 0; i < N; i++) {
        const idx = start + i - HALF;
        if (idx >= 0 && idx < length) {
          const shifted = (i + HALF) & (N - 1);
          const w = win[i];
          output[idx] += re[shifted] * w;
          norm[idx] += w * w;
        }
      }

      doneWork++;
      if (f % 80 === 0) {
        if (onProgress) onProgress(doneWork / totalWork);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    // Normalize overlap-add
    for (let i = 0; i < length; i++) {
      if (norm[i] > 1e-6) {
        output[i] /= norm[i];
      }
    }

    outputChannels.push(output);
  }

  // Prevent clipping across channels
  let peak = 0;
  for (let ch = 0; ch < numChannels; ch++) {
    const out = outputChannels[ch];
    for (let i = 0; i < length; i++) {
      const abs = Math.abs(out[i]);
      if (abs > peak) peak = abs;
    }
  }
  if (peak > 0.99) {
    const gain = 0.99 / peak;
    for (let ch = 0; ch < numChannels; ch++) {
      const out = outputChannels[ch];
      for (let i = 0; i < length; i++) {
        out[i] *= gain;
      }
    }
  }

  if (onProgress) onProgress(1);
  return encodeWav(outputChannels, sampleRate);
}

/**
 * Synthesizes audio from a math function f(t), similar to Desmos Audio Trace.
 * Supports "desmos" (auto-mapped 220-880 Hz over the function's y-range)
 * and "hz" (direct frequency in Hz), with optional frequency bounds.
 */
export async function synthesizeFunctionAudio(evalFn, options, onProgress) {
  const sampleRate = 44100;
  const duration = Math.max(0.1, Math.min(120, options?.duration ?? 3));
  const pitchMode = options?.pitchMode === "hz" ? "hz" : "desmos";
  const boundsEnabled = options?.bounds?.enabled !== false;
  const minFreq = Math.max(1, options?.bounds?.minFreq ?? 20);
  const maxFreq = Math.max(minFreq + 1, Math.min(sampleRate * 0.45, options?.bounds?.maxFreq ?? 4000));

  const totalSamples = Math.max(1, Math.round(duration * sampleRate));
  const output = new Float32Array(totalSamples);

  // In Desmos mode, scan the function across [0, duration] to determine its y-range
  let yMin = 0;
  let yMax = 1;
  if (pitchMode === "desmos") {
    const scanSteps = Math.min(2000, Math.max(200, Math.floor(duration * 100)));
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (let i = 0; i < scanSteps; i++) {
      const t = (i / (scanSteps - 1)) * duration;
      let y;
      try {
        y = evalFn(t);
      } catch {
        y = NaN;
      }
      if (Number.isFinite(y) && Math.abs(y) < 1e6) {
        if (y < minVal) minVal = y;
        if (y > maxVal) maxVal = y;
      }
    }
    if (Number.isFinite(minVal) && Number.isFinite(maxVal)) {
      if (Math.abs(maxVal - minVal) < 1e-6) {
        yMin = minVal - 1;
        yMax = maxVal + 1;
      } else {
        yMin = minVal;
        yMax = maxVal;
      }
    }
  }

  const twoPi = 2 * Math.PI;
  const fadeSamples = Math.min(Math.floor(sampleRate * 0.015), Math.floor(totalSamples / 4));
  const gateSmoothing = 1 - Math.exp(-1 / (sampleRate * 0.004));
  const baseAmp = 0.55;

  let phase = 0;
  let ampEnv = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    let y;
    try {
      y = evalFn(t);
    } catch {
      y = NaN;
    }

    let freq = 0;
    let valid = Number.isFinite(y);

    if (valid) {
      if (pitchMode === "desmos") {
        const norm = Math.max(0, Math.min(1, (y - yMin) / (yMax - yMin)));
        freq = 220 * Math.pow(2, norm * 2); // 220 Hz (A3) to 880 Hz (A5)
      } else {
        freq = y;
        if (freq <= 0) valid = false;
      }
    }

    if (valid && boundsEnabled) {
      freq = Math.max(minFreq, Math.min(maxFreq, freq));
    } else if (valid) {
      freq = Math.max(1, Math.min(sampleRate * 0.45, freq));
    }

    const targetGate = valid ? 1 : 0;
    ampEnv += gateSmoothing * (targetGate - ampEnv);

    let edgeFade = 1;
    if (i < fadeSamples) {
      edgeFade = i / fadeSamples;
    } else if (i >= totalSamples - fadeSamples) {
      edgeFade = (totalSamples - 1 - i) / fadeSamples;
    }

    if (valid) {
      phase += (twoPi * freq) / sampleRate;
      if (phase > twoPi) phase -= twoPi * Math.floor(phase / twoPi);
    }

    output[i] = baseAmp * edgeFade * ampEnv * Math.sin(phase);

    if (i % 65536 === 0 && i > 0) {
      if (onProgress) onProgress(i / totalSamples);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  if (onProgress) onProgress(1);
  return encodeWav([output], sampleRate);
}

/**
 * Finds the sample offset for `second` relative to `first` that cancels out
 * the most sound (minimizes squared residual energy sum((first[i] - second[i - offset])^2)).
 * Returns 0 if no tested offset improves cancellation over offset = 0.
 */
function findBestSyncOffset(firstMono, secondMono, sampleRate) {
  const lenA = firstMono.length;
  const lenB = secondMono.length;
  const maxLag = Math.min(Math.floor(sampleRate * 3), Math.max(lenA, lenB));
  if (maxLag < 1 || lenA < 64 || lenB < 64) return 0;

  // Pick a non-silent starting point in firstMono
  const segLen = Math.min(lenA, 65536);
  let startA = 0;
  for (let i = 0; i <= lenA - segLen; i += 2048) {
    let e = 0;
    for (let j = 0; j < 2048; j += 8) {
      const v = firstMono[i + j];
      e += v * v;
    }
    if (e > 0.01) {
      startA = i;
      break;
    }
  }

  // Choose power-of-2 FFT size >= segLen + 2 * maxLag
  const minFftLen = segLen + 2 * maxLag;
  let fftN = 1024;
  while (fftN < minFftLen && fftN < 524288) {
    fftN <<= 1;
  }

  const winStart = Math.max(0, startA - maxLag);
  const winEnd = Math.min(lenB, startA + segLen + maxLag);

  const reA = new Float32Array(fftN);
  const imA = new Float32Array(fftN);
  const reB = new Float32Array(fftN);
  const imB = new Float32Array(fftN);

  for (let i = 0; i < segLen && startA + i < lenA; i++) {
    reA[i] = firstMono[startA + i];
  }
  for (let i = winStart; i < winEnd && i - winStart < fftN; i++) {
    reB[i - winStart] = secondMono[i];
  }

  fft(reA, imA, false);
  fft(reB, imB, false);

  // Multiply FFT(A) * conj(FFT(B))
  for (let k = 0; k < fftN; k++) {
    const aR = reA[k];
    const aI = imA[k];
    const bR = reB[k];
    const bI = -imB[k];
    reA[k] = aR * bR - aI * bI;
    imA[k] = aR * bI + aI * bR;
  }

  fft(reA, imA, true);

  // Scan lags within [-maxLag, maxLag] for the highest cross-correlation peak
  let bestCorr = -Infinity;
  let bestOffset = 0;
  const baseShift = startA - winStart;

  for (let d = -maxLag; d <= maxLag; d++) {
    const offset = baseShift + d;
    if (offset < -maxLag || offset > maxLag) continue;
    const idx = d >= 0 ? d : fftN + d;
    if (reA[idx] > bestCorr) {
      bestCorr = reA[idx];
      bestOffset = offset;
    }
  }

  // Verify residual energy over a representative span vs offset = 0
  const evalResidual = (offset) => {
    const lo = Math.max(0, offset);
    const hi = Math.min(lenA, lenB + offset);
    if (hi <= lo) return Infinity;

    // Sample up to 100,000 points evenly across the overlap
    const span = hi - lo;
    const step = Math.max(1, Math.floor(span / 100000));
    let err = 0;
    let count = 0;
    for (let i = lo; i < hi; i += step) {
      const diff = firstMono[i] - secondMono[i - offset];
      err += diff * diff;
      count++;
    }
    // Also penalize non-overlapping uncancelled energy in firstMono
    const uncancelledBefore = Math.min(lo, lenA);
    const uncancelledAfter = Math.max(0, lenA - hi);
    for (let i = 0; i < uncancelledBefore; i += step) {
      err += firstMono[i] * firstMono[i];
      count++;
    }
    for (let i = hi; i < lenA; i += step) {
      err += firstMono[i] * firstMono[i];
      count++;
    }
    return count > 0 ? err / count : Infinity;
  };

  let bestErr = evalResidual(0);
  let chosenOffset = 0;

  // Fine-tune +-4 samples around bestOffset
  for (let o = bestOffset - 4; o <= bestOffset + 4; o++) {
    const e = evalResidual(o);
    if (e < bestErr - 1e-9) {
      bestErr = e;
      chosenOffset = o;
    }
  }

  return chosenOffset;
}

/**
 * Subtracts secondBuffer from firstBuffer sample-by-sample.
 * Output length always matches firstBuffer:
 * - If first is longer, excess samples remain unchanged.
 * - If second is longer, excess samples in second are ignored.
 * If options.sync is true, searches for a sample offset that cancels out more sound.
 */
export async function subtractAudio(firstBuffer, secondBuffer, optionsOrProgress, maybeProgress) {
  const options = typeof optionsOrProgress === "function" ? {} : optionsOrProgress || {};
  const onProgress = typeof optionsOrProgress === "function" ? optionsOrProgress : maybeProgress;

  const sampleRate = firstBuffer.sampleRate;
  const numChannels = firstBuffer.numberOfChannels;
  const length = firstBuffer.length;

  const secondRate = secondBuffer.sampleRate;
  const secondChannels = secondBuffer.numberOfChannels;
  const secondOrigLen = secondBuffer.length;
  const rateRatio = secondRate / sampleRate;

  // Resample secondBuffer to firstBuffer.sampleRate if sample rates differ
  const secondLength =
    Math.abs(rateRatio - 1) < 1e-6 ? secondOrigLen : Math.max(1, Math.round(secondOrigLen / rateRatio));

  const secondChannelData = [];
  for (let ch = 0; ch < secondChannels; ch++) {
    const raw = secondBuffer.getChannelData(ch);
    if (Math.abs(rateRatio - 1) < 1e-6) {
      secondChannelData.push(raw);
    } else {
      const resampled = new Float32Array(secondLength);
      for (let i = 0; i < secondLength; i++) {
        resampled[i] = sampleCubic(raw, i * rateRatio);
      }
      secondChannelData.push(resampled);
    }
  }

  // If first is mono and second is stereo, average second's channels
  let secondMono = null;
  if (numChannels === 1 && secondChannels > 1) {
    secondMono = new Float32Array(secondLength);
    const invCh = 1 / secondChannels;
    for (let i = 0; i < secondLength; i++) {
      let s = 0;
      for (let ch = 0; ch < secondChannels; ch++) {
        s += secondChannelData[ch][i];
      }
      secondMono[i] = s * invCh;
    }
  }

  let offset = 0;
  if (options.sync) {
    // Build mono mixes for fast, accurate sync detection
    const firstMono = new Float32Array(length);
    const invF = 1 / numChannels;
    for (let ch = 0; ch < numChannels; ch++) {
      const chData = firstBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        firstMono[i] += chData[i] * invF;
      }
    }

    let secMono = secondMono || secondChannelData[0];
    if (!secondMono && secondChannels > 1) {
      secMono = new Float32Array(secondLength);
      const invS = 1 / secondChannels;
      for (let ch = 0; ch < secondChannels; ch++) {
        const chData = secondChannelData[ch];
        for (let i = 0; i < secondLength; i++) {
          secMono[i] += chData[i] * invS;
        }
      }
    }

    offset = findBestSyncOffset(firstMono, secMono, sampleRate);
    if (options.onSync) {
      options.onSync((offset / sampleRate) * 1000);
    }
  }

  const outputChannels = [];
  let peak = 0;
  const totalWork = numChannels * length;
  let doneWork = 0;

  for (let ch = 0; ch < numChannels; ch++) {
    const first = firstBuffer.getChannelData(ch);
    const out = new Float32Array(length);
    const second = secondMono || secondChannelData[Math.min(ch, secondChannels - 1)];

    const lo = Math.max(0, offset);
    const hi = Math.min(length, secondLength + offset);

    for (let i = 0; i < lo; i++) {
      const val = first[i];
      out[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }

    for (let i = lo; i < hi; i++) {
      const val = first[i] - second[i - offset];
      out[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }

    for (let i = hi; i < length; i++) {
      const val = first[i];
      out[i] = val;
      const abs = Math.abs(val);
      if (abs > peak) peak = abs;
    }

    doneWork += length;
    outputChannels.push(out);
    if (onProgress) onProgress(doneWork / totalWork);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  if (peak > 0.99) {
    const gain = 0.99 / peak;
    for (let ch = 0; ch < numChannels; ch++) {
      const out = outputChannels[ch];
      for (let i = 0; i < length; i++) {
        out[i] *= gain;
      }
    }
  }

  if (onProgress) onProgress(1);
  return encodeWav(outputChannels, sampleRate);
}

/**
 * Encodes Float32Array PCM channels into a 16-bit PCM WAV Blob.
 */
function encodeWav(channels, sampleRate) {
  const numChannels = channels.length;
  const length = channels[0].length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  function writeStr(offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: "audio/wav" });
}
