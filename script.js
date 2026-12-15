import "mathlive/fonts.css";
import { MathfieldElement } from "mathlive";
import { compileMathFunction } from "./mathParser.js";
import { multiplyPitch } from "./audioProcessor.js";

// Fonts are bundled via mathlive/fonts.css; disable external font & sound fetches
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

const mainEl = document.querySelector("main");
const fileInput = document.getElementById("file-input");
const dropzone = document.getElementById("dropzone");
const dropzoneText = document.getElementById("dropzone-text");
const inputPlayer = document.getElementById("input-player");

const desmosShell = document.getElementById("desmos-shell");
const desmosRow = document.getElementById("desmos-row");
const desmosEditorArea = document.getElementById("desmos-editor-area");
const desmosCurveIcon = document.getElementById("desmos-curve-icon");
const desmosErrorIcon = document.getElementById("desmos-error-icon");
const desmosErrorMsg = document.getElementById("desmos-error-msg");
const desmosClearBtn = document.getElementById("desmos-clear-btn");
const mathInput = document.getElementById("math-input");
const graphCanvas = document.getElementById("desmos-graph");

const keypadToggle = document.getElementById("keypad-toggle");
const desmosKeypad = document.getElementById("desmos-keypad");

const repeatEnabledInput = document.getElementById("repeat-enabled");
const repeatPeriodInput = document.getElementById("repeat-period");
const repeatPeriodWrap = document.getElementById("repeat-period-wrap");
const smoothLoopInput = document.getElementById("smooth-loop");
const smoothLoopLabel = document.getElementById("smooth-loop-label");
const keepDurationInput = document.getElementById("keep-duration");
const durationEngineWrap = document.getElementById("duration-engine-wrap");
const durationEngineSelect = document.getElementById("duration-engine");

const boundsEnabledInput = document.getElementById("bounds-enabled");
const boundsGrid = document.getElementById("bounds-grid");
const minFreqInput = document.getElementById("min-freq");
const maxFreqInput = document.getElementById("max-freq");
const maxFreqKhz = document.getElementById("max-freq-khz");

const multiplyBtn = document.getElementById("multiply-btn");
const progressWrap = document.getElementById("progress-wrap");
const progressFill = document.getElementById("progress-fill");
const progressText = document.getElementById("progress-text");

const outputPlaceholder = document.getElementById("output-placeholder");
const outputPlayer = document.getElementById("output-player");
const downloadLink = document.getElementById("download-link");

let currentFile = null;
let decodedBuffer = null;
let inputUrl = null;
let outputUrl = null;
let compiledFn = null;
let isProcessing = false;

// Configure MathLive to behave like Desmos
mathInput.mathVirtualKeyboardPolicy = "manual";
mathInput.smartFence = true;
mathInput.smartSuperscript = true;
mathInput.inlineShortcuts = {
  ...mathInput.inlineShortcuts,
  pi: "\\pi",
  tau: "\\tau",
  sqrt: "\\sqrt{#0}",
  cbrt: "\\cbrt{#0}",
  abs: "\\left|#0\\right|",
  sin: "\\sin\\left(#0\\right)",
  cos: "\\cos\\left(#0\\right)",
  tan: "\\tan\\left(#0\\right)",
  csc: "\\csc\\left(#0\\right)",
  sec: "\\sec\\left(#0\\right)",
  cot: "\\cot\\left(#0\\right)",
  arcsin: "\\arcsin\\left(#0\\right)",
  arccos: "\\arccos\\left(#0\\right)",
  arctan: "\\arctan\\left(#0\\right)",
  sinh: "\\sinh\\left(#0\\right)",
  cosh: "\\cosh\\left(#0\\right)",
  tanh: "\\tanh\\left(#0\\right)",
  ln: "\\ln\\left(#0\\right)",
  log: "\\log\\left(#0\\right)",
  exp: "\\exp\\left(#0\\right)",
  min: "\\operatorname{min}\\left(#0\\right)",
  max: "\\operatorname{max}\\left(#0\\right)",
  mod: "\\operatorname{mod}\\left(#0\\right)",
  round: "\\operatorname{round}\\left(#0\\right)",
  floor: "\\lfloor #0 \\rfloor",
  ceil: "\\lceil #0 \\rceil",
  clamp: "\\operatorname{clamp}\\left(#0\\right)",
  lerp: "\\operatorname{lerp}\\left(#0\\right)",
  sign: "\\operatorname{sign}\\left(#0\\right)",
  frac: "\\operatorname{frac}\\left(#0\\right)",
  trunc: "\\operatorname{trunc}\\left(#0\\right)",
  step: "\\operatorname{step}\\left(#0\\right)",
  smoothstep: "\\operatorname{smoothstep}\\left(#0\\right)",
  mean: "\\operatorname{mean}\\left(#0\\right)",
  median: "\\operatorname{median}\\left(#0\\right)",
  hypot: "\\operatorname{hypot}\\left(#0\\right)",
  atan2: "\\operatorname{atan2}\\left(#0\\right)",
};

function getEffectiveEvalFn() {
  if (!compiledFn) return null;
  if (!repeatEnabledInput.checked) return compiledFn;

  const period = parseFloat(repeatPeriodInput.value);
  if (!Number.isFinite(period) || period <= 0) return compiledFn;

  const smooth = smoothLoopInput.checked;
  const baseFn = compiledFn;
  return (t) => {
    const cycle = Math.floor(t / period);
    const rem = t - cycle * period;
    const wrappedT = smooth && cycle % 2 === 1 ? period - rem : rem;
    return baseFn(wrappedT);
  };
}

function updateRepeatControls() {
  const enabled = repeatEnabledInput.checked;
  repeatPeriodInput.disabled = !enabled;
  smoothLoopInput.disabled = !enabled;
  repeatPeriodWrap.classList.toggle("is-disabled", !enabled);
  smoothLoopLabel.classList.toggle("is-disabled", !enabled);
  drawGraph();
}

function updateMultiplyButtonState() {
  multiplyBtn.disabled = isProcessing || !decodedBuffer || !compiledFn;
}

function resetOutput() {
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = null;
  outputPlayer.hidden = true;
  outputPlayer.removeAttribute("src");
  downloadLink.hidden = true;
  outputPlaceholder.hidden = false;
}

/**
 * Dynamically expands the Desmos expression space (both vertically and
 * horizontally) as the user writes longer or taller formulas.
 */
function adjustExpressionSpace() {
  const latexLen = (mathInput.value || "").length;

  // Widen the layout smoothly when the formula grows long
  if (latexLen > 34 || mathInput.scrollWidth > mathInput.clientWidth + 4) {
    mainEl.classList.add("expanded");
  } else if (latexLen < 24) {
    mainEl.classList.remove("expanded");
  }

  // Grow vertical space smoothly as formula height or length increases
  const contentHeight = mathInput.scrollHeight || 54;
  const extraPadding = latexLen > 45 ? 24 : 0;
  const targetHeight = Math.max(112, contentHeight + 58 + extraPadding);
  desmosRow.style.minHeight = `${targetHeight}px`;
}

/**
 * Draws a crisp Desmos-style live preview graph of f(t).
 */
function drawGraph() {
  const dpr = window.devicePixelRatio || 1;
  const rect = graphCanvas.getBoundingClientRect();
  const width = Math.max(300, Math.floor(rect.width));
  const height = Math.max(140, Math.floor(rect.height));

  if (graphCanvas.width !== width * dpr || graphCanvas.height !== height * dpr) {
    graphCanvas.width = width * dpr;
    graphCanvas.height = height * dpr;
  }

  const ctx = graphCanvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // White Desmos graph paper
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const duration = decodedBuffer ? decodedBuffer.duration : 10;
  const samples = Math.min(width * 2, 900);
  const ys = new Array(samples);

  let yMin = 0;
  let yMax = 2;

  const effectiveFn = getEffectiveEvalFn();
  if (effectiveFn) {
    let foundFinite = false;
    let minVal = Infinity;
    let maxVal = -Infinity;

    for (let i = 0; i < samples; i++) {
      const t = (i / (samples - 1)) * duration;
      let y;
      try {
        y = effectiveFn(t);
      } catch {
        y = NaN;
      }
      if (Number.isFinite(y) && Math.abs(y) < 1e6) {
        ys[i] = y;
        if (y < minVal) minVal = y;
        if (y > maxVal) maxVal = y;
        foundFinite = true;
      } else {
        ys[i] = NaN;
      }
    }

    if (foundFinite) {
      const span = Math.max(maxVal - minVal, 1);
      yMin = Math.min(0, minVal - span * 0.2);
      yMax = Math.max(2, maxVal + span * 0.2);
    }
  }

  const padLeft = 40;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const toX = (t) => padLeft + (t / duration) * plotW;
  const toY = (y) => padTop + ((yMax - y) / (yMax - yMin)) * plotH;

  // Grid lines
  const xStep = chooseNiceStep(duration, 7);
  const yStep = chooseNiceStep(yMax - yMin, 4);

  ctx.strokeStyle = "#efefef";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let t = 0; t <= duration + 1e-9; t += xStep) {
    const x = Math.round(toX(t)) + 0.5;
    ctx.moveTo(x, padTop);
    ctx.lineTo(x, padTop + plotH);
  }
  const yStart = Math.ceil(yMin / yStep) * yStep;
  for (let y = yStart; y <= yMax + 1e-9; y += yStep) {
    const py = Math.round(toY(y)) + 0.5;
    ctx.moveTo(padLeft, py);
    ctx.lineTo(padLeft + plotW, py);
  }
  ctx.stroke();

  // Reference dashed line at y = 1 (original pitch)
  if (1 >= yMin && 1 <= yMax) {
    const y1 = Math.round(toY(1)) + 0.5;
    ctx.save();
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, y1);
    ctx.lineTo(padLeft + plotW, y1);
    ctx.stroke();
    ctx.restore();
  }

  // Axes
  ctx.strokeStyle = "#9ca3af";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  // Y-axis at t = 0
  ctx.moveTo(padLeft + 0.5, padTop);
  ctx.lineTo(padLeft + 0.5, padTop + plotH);
  // X-axis at y = 0 (or bottom if 0 is out of range)
  const axisY = yMin <= 0 && yMax >= 0 ? Math.round(toY(0)) + 0.5 : padTop + plotH + 0.5;
  ctx.moveTo(padLeft, axisY);
  ctx.lineTo(padLeft + plotW, axisY);
  ctx.stroke();

  // Tick labels
  ctx.fillStyle = "#6b7280";
  ctx.font = "11px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  for (let t = 0; t <= duration + 1e-9; t += xStep) {
    const x = toX(t);
    ctx.fillText(`${formatTick(t)}s`, x, padTop + plotH + 5);
  }

  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let y = yStart; y <= yMax + 1e-9; y += yStep) {
    const py = toY(y);
    ctx.fillText(`${formatTick(y)}×`, padLeft - 6, py);
  }

  // Plot f(t) curve in signature blue
  if (effectiveFn) {
    const hardRepeat =
      repeatEnabledInput.checked &&
      !smoothLoopInput.checked &&
      parseFloat(repeatPeriodInput.value) > 0;
    const repeatPeriod = parseFloat(repeatPeriodInput.value);

    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();

    ctx.strokeStyle = "#1a73e8";
    ctx.lineWidth = 2.4;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    let drawing = false;
    let prevCycle = -1;
    ctx.beginPath();
    for (let i = 0; i < samples; i++) {
      const y = ys[i];
      if (!Number.isFinite(y)) {
        drawing = false;
        continue;
      }
      const t = (i / (samples - 1)) * duration;
      const cycle = hardRepeat ? Math.floor(t / repeatPeriod) : 0;
      const x = toX(t);
      const py = toY(y);
      if (!drawing || (hardRepeat && cycle !== prevCycle)) {
        ctx.moveTo(x, py);
        drawing = true;
      } else {
        ctx.lineTo(x, py);
      }
      prevCycle = cycle;
    }
    ctx.stroke();
    ctx.restore();
  }
}

function chooseNiceStep(range, targetTicks) {
  const rough = range / Math.max(1, targetTicks);
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / pow;
  let nice;
  if (norm < 1.5) nice = 1;
  else if (norm < 3) nice = 2;
  else if (norm < 7) nice = 5;
  else nice = 10;
  return nice * pow;
}

function formatTick(val) {
  if (Math.abs(val) < 1e-9) return "0";
  return Number(val.toFixed(2)).toString();
}

function validateMathInput() {
  const latex = mathInput.value || "";
  try {
    const fn = compileMathFunction(latex);
    // Sanity check at t = 0
    fn(0);
    compiledFn = fn;
    desmosShell.classList.remove("has-error");
    desmosCurveIcon.hidden = false;
    desmosErrorIcon.hidden = true;
    desmosErrorMsg.hidden = true;
    desmosErrorMsg.textContent = "";
  } catch (err) {
    compiledFn = null;
    desmosShell.classList.add("has-error");
    desmosCurveIcon.hidden = true;
    desmosErrorIcon.hidden = false;
    desmosErrorMsg.hidden = false;
    desmosErrorMsg.textContent = err.message || "Invalid expression";
  }

  adjustExpressionSpace();
  drawGraph();
  updateMultiplyButtonState();
}

// Clicking anywhere in the expression editor focuses the math field
desmosEditorArea.addEventListener("click", (e) => {
  if (e.target !== mathInput) {
    mathInput.focus();
  }
});

mathInput.addEventListener("input", validateMathInput);

desmosClearBtn.addEventListener("click", () => {
  mathInput.value = "";
  mathInput.focus();
  validateMathInput();
});

// Collapsible Desmos keypad
keypadToggle.addEventListener("click", () => {
  const expanded = keypadToggle.getAttribute("aria-expanded") === "true";
  keypadToggle.setAttribute("aria-expanded", String(!expanded));
  desmosKeypad.hidden = expanded;
});

desmosKeypad.addEventListener("click", (e) => {
  const btn = e.target.closest(".kp-btn");
  if (!btn) return;
  const snippet = btn.dataset.insert;
  if (!snippet) return;
  mathInput.executeCommand(["insert", snippet, { insertionMode: "replaceSelection", selectionMode: "placeholder" }]);
  mathInput.focus();
  validateMathInput();
});

// Repeat & smooth looping listeners
repeatEnabledInput.addEventListener("change", updateRepeatControls);
repeatPeriodInput.addEventListener("input", drawGraph);
smoothLoopInput.addEventListener("change", drawGraph);

// Bounds live kHz readout
function updateBoundsDisplay() {
  const hz = parseFloat(maxFreqInput.value);
  if (Number.isFinite(hz) && hz > 0) {
    maxFreqKhz.textContent = `(${(hz / 1000).toFixed(2)} kHz)`;
  } else {
    maxFreqKhz.textContent = "";
  }
}

function updateDurationControls() {
  const keep = keepDurationInput.checked;
  durationEngineSelect.disabled = !keep;
  durationEngineWrap.classList.toggle("is-disabled", !keep);
}

keepDurationInput.addEventListener("change", updateDurationControls);

function updateBoundsControls() {
  const enabled = boundsEnabledInput.checked;
  minFreqInput.disabled = !enabled;
  maxFreqInput.disabled = !enabled;
  boundsGrid.classList.toggle("is-disabled", !enabled);
}

boundsEnabledInput.addEventListener("change", updateBoundsControls);
maxFreqInput.addEventListener("input", updateBoundsDisplay);

// File upload & decode
async function setFile(file) {
  const isMp3 = file && (file.type === "audio/mpeg" || /\.mp3$/i.test(file.name));
  if (!isMp3) {
    alert("Please choose an MP3 file.");
    return;
  }

  currentFile = file;
  decodedBuffer = null;
  resetOutput();
  updateMultiplyButtonState();

  if (inputUrl) URL.revokeObjectURL(inputUrl);
  inputUrl = URL.createObjectURL(file);
  inputPlayer.src = inputUrl;
  inputPlayer.hidden = false;

  dropzoneText.textContent = `${file.name} (decoding…)`;
  dropzone.classList.add("has-file");

  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    decodedBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    await audioCtx.close();

    dropzoneText.textContent = `${file.name} (${decodedBuffer.duration.toFixed(1)}s)`;
    drawGraph();
    updateMultiplyButtonState();
  } catch (err) {
    dropzoneText.textContent = `Could not decode ${file.name}`;
    alert("Failed to decode MP3 audio: " + err.message);
  }
}

fileInput.addEventListener("change", () => {
  if (fileInput.files[0]) setFile(fileInput.files[0]);
});

["dragenter", "dragover"].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add("dragover");
  })
);

["dragleave", "drop"].forEach((evt) =>
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove("dragover");
  })
);

dropzone.addEventListener("drop", (e) => {
  if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
});

// Apply pitch multiplication
multiplyBtn.addEventListener("click", async () => {
  const evalFn = getEffectiveEvalFn();
  if (!decodedBuffer || !evalFn || isProcessing) return;

  const minFreq = Math.max(0, parseFloat(minFreqInput.value) || 0);
  const maxFreq = Math.max(minFreq + 10, parseFloat(maxFreqInput.value) || 4000);

  isProcessing = true;
  updateMultiplyButtonState();
  progressWrap.hidden = false;
  progressFill.style.width = "0%";
  progressText.textContent = "Processing… 0%";

  try {
    const wavBlob = await multiplyPitch(
      decodedBuffer,
      evalFn,
      {
        enabled: boundsEnabledInput.checked,
        minFreq,
        maxFreq,
        keepDuration: keepDurationInput.checked,
        engine: durationEngineSelect.value,
      },
      (pct) => {
        const percent = Math.round(pct * 100);
        progressFill.style.width = `${percent}%`;
        progressText.textContent = `Processing… ${percent}%`;
      }
    );

    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(wavBlob);

    outputPlayer.src = outputUrl;
    outputPlayer.hidden = false;
    outputPlaceholder.hidden = true;

    downloadLink.href = outputUrl;
    downloadLink.download = currentFile.name.replace(/\.mp3$/i, "") + "-multiplied.wav";
    downloadLink.hidden = false;
    progressText.textContent = "Done!";
  } catch (err) {
    alert("Error processing audio: " + err.message);
    progressText.textContent = "Error";
  } finally {
    isProcessing = false;
    updateMultiplyButtonState();
    setTimeout(() => {
      if (!isProcessing) progressWrap.hidden = true;
    }, 1200);
  }
});

// Observe size changes for auto-growing math field & graph resize
const resizeObserver = new ResizeObserver(() => {
  adjustExpressionSpace();
  drawGraph();
});
resizeObserver.observe(mathInput);
resizeObserver.observe(graphCanvas);

// Initial render
updateBoundsDisplay();
validateMathInput();
