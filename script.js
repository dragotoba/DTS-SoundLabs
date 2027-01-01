import "mathlive/fonts.css";
import { MathfieldElement } from "mathlive";
import { compileMathFunction } from "./mathParser.js";
import { multiplyPitch, synthesizeFunctionAudio, subtractAudio } from "./audioProcessor.js";

// Fonts are bundled via mathlive/fonts.css; disable external font & sound fetches
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;

const mainEl = document.querySelector("main");
const appModeSelect = document.getElementById("app-mode");
const uploadCard = document.getElementById("upload-card");
const multiplyCard = document.getElementById("multiply-card");
const subtractCard = document.getElementById("subtract-card");
const multiplyTitle = document.getElementById("multiply-title");
const multiplyHint = document.getElementById("multiply-hint");
const durationSection = document.getElementById("duration-section");
const createDurationSection = document.getElementById("create-duration-section");
const createDurationInput = document.getElementById("create-duration");
const createPitchModeSelect = document.getElementById("create-pitch-mode");
const fitBoundsRow = document.getElementById("fit-bounds-row");
const fitBoundsBtn = document.getElementById("fit-bounds-btn");
const outputTitle = document.getElementById("output-title");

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
const fitRow = document.getElementById("fit-row");
const fitExprText = document.getElementById("fit-expr-text");
const fitClearBtn = document.getElementById("fit-clear-btn");
const graphFnBar = document.getElementById("graph-fn-bar");
const graphFnSelect = document.getElementById("graph-fn-select");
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

const sub1Input = document.getElementById("sub1-input");
const sub1Dropzone = document.getElementById("sub1-dropzone");
const sub1DropzoneText = document.getElementById("sub1-dropzone-text");
const sub1Player = document.getElementById("sub1-player");

const sub2Input = document.getElementById("sub2-input");
const sub2Dropzone = document.getElementById("sub2-dropzone");
const sub2DropzoneText = document.getElementById("sub2-dropzone-text");
const sub2Player = document.getElementById("sub2-player");

const subtractBtn = document.getElementById("subtract-btn");
const subSyncInput = document.getElementById("sub-sync");
const subProgressWrap = document.getElementById("sub-progress-wrap");
const subProgressFill = document.getElementById("sub-progress-fill");
const subProgressText = document.getElementById("sub-progress-text");

let currentFile = null;
let decodedBuffer = null;
let inputUrl = null;
let outputUrl = null;
let compiledFn = null;
let fitTransform = null; // { a, b } when o(t) = a*f(t) + b is active
let isProcessing = false;

let sub1File = null;
let sub1Buffer = null;
let sub1Url = null;
let sub2File = null;
let sub2Buffer = null;
let sub2Url = null;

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

function isCreateMode() {
  return appModeSelect.value === "create";
}

function formatCoeff(num) {
  if (Math.abs(num) < 1e-9) return "0";
  return Number(num.toFixed(4)).toString();
}

function clearFitTransform() {
  fitTransform = null;
  fitRow.hidden = true;
  fitExprText.innerHTML = "";
  graphFnBar.hidden = true;
  graphFnSelect.value = "f";
}

function updateCreatePitchControls() {
  const showFit = isCreateMode() && createPitchModeSelect.value === "hz";
  fitBoundsRow.hidden = !showFit;
  if (!showFit) {
    clearFitTransform();
  }
}

function updateAppMode() {
  const mode = appModeSelect.value;
  const create = mode === "create";
  const subtract = mode === "subtract";

  uploadCard.hidden = create || subtract;
  multiplyCard.hidden = subtract;
  subtractCard.hidden = !subtract;

  durationSection.hidden = create || subtract;
  createDurationSection.hidden = !create;

  if (create) {
    multiplyTitle.textContent = "1. Create Sound";
    multiplyHint.innerHTML =
      "Generates audio where the pitch at time <em>t</em> (seconds) follows <em>f</em>(<em>t</em>)";
    multiplyBtn.textContent = "Create Sound";
    outputTitle.textContent = "2. Output";
    outputPlaceholder.textContent = "Your created sound will appear here.";
  } else if (subtract) {
    outputTitle.textContent = "2. Output";
    outputPlaceholder.textContent = "Your subtracted audio will appear here.";
  } else {
    multiplyTitle.textContent = "2. Multiply";
    multiplyHint.innerHTML =
      "Pitch at time <em>t</em> (seconds) is multiplied by <em>f</em>(<em>t</em>)";
    multiplyBtn.textContent = "Multiply";
    outputTitle.textContent = "3. Output";
    outputPlaceholder.textContent = "Your modified file will appear here.";
  }

  updateCreatePitchControls();
  resetOutput();
  if (!subtract) drawGraph();
  updateMultiplyButtonState();
}

function updateMultiplyButtonState() {
  if (isCreateMode()) {
    const dur = parseFloat(createDurationInput.value);
    const validDur = Number.isFinite(dur) && dur > 0;
    multiplyBtn.disabled = isProcessing || !compiledFn || !validDur;
    fitBoundsBtn.disabled = isProcessing || !compiledFn || !validDur;
  } else {
    multiplyBtn.disabled = isProcessing || !decodedBuffer || !compiledFn;
  }
  subtractBtn.disabled = isProcessing || !sub1Buffer || !sub2Buffer;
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

  const create = isCreateMode();
  const createDur = Math.max(0.1, Math.min(120, parseFloat(createDurationInput.value) || 3));
  const duration = create ? createDur : decodedBuffer ? decodedBuffer.duration : 10;
  const samples = Math.min(width * 2, 900);
  const ys = new Array(samples);

  let yMin = 0;
  let yMax = 2;

  const baseEffectiveFn = getEffectiveEvalFn();
  const showFitted = Boolean(fitTransform && graphFnSelect.value === "o");
  const effectiveFn =
    baseEffectiveFn && showFitted
      ? (t) => fitTransform.a * baseEffectiveFn(t) + fitTransform.b
      : baseEffectiveFn;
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

  // Reference dashed line at y = 1 (original pitch in Multiply mode)
  if (!create && 1 >= yMin && 1 <= yMax) {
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
  const ySuffix = create ? (createPitchModeSelect.value === "hz" ? " Hz" : "") : "×";
  for (let y = yStart; y <= yMax + 1e-9; y += yStep) {
    const py = toY(y);
    ctx.fillText(`${formatTick(y)}${ySuffix}`, padLeft - 6, py);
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

appModeSelect.addEventListener("change", updateAppMode);
createDurationInput.addEventListener("input", () => {
  drawGraph();
  updateMultiplyButtonState();
});
createPitchModeSelect.addEventListener("change", () => {
  updateCreatePitchControls();
  drawGraph();
});
graphFnSelect.addEventListener("change", drawGraph);

fitClearBtn.addEventListener("click", () => {
  clearFitTransform();
  drawGraph();
});

fitBoundsBtn.addEventListener("click", () => {
  const effectiveFn = getEffectiveEvalFn();
  if (!effectiveFn || !isCreateMode() || createPitchModeSelect.value !== "hz") return;

  const duration = Math.max(0.1, Math.min(120, parseFloat(createDurationInput.value) || 3));
  const L = Math.max(1, parseFloat(minFreqInput.value) || 20);
  const U = Math.max(L + 1, parseFloat(maxFreqInput.value) || 4000);

  const scanSteps = 2000;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < scanSteps; i++) {
    const t = (i / (scanSteps - 1)) * duration;
    let y;
    try {
      y = effectiveFn(t);
    } catch {
      y = NaN;
    }
    if (Number.isFinite(y) && Math.abs(y) < 1e9) {
      if (y < yMin) yMin = y;
      if (y > yMax) yMax = y;
    }
  }

  if (!Number.isFinite(yMin) || !Number.isFinite(yMax)) {
    alert("Could not evaluate f(t) over the duration.");
    return;
  }

  let a;
  let b;
  if (Math.abs(yMax - yMin) > 1e-9) {
    a = (U - L) / (yMax - yMin);
    b = L - a * yMin;
  } else {
    a = 0;
    b = (L + U) / 2;
  }

  fitTransform = { a, b };

  const aStr = formatCoeff(a);
  const bAbs = Math.abs(b);
  const bStr = formatCoeff(bAbs);
  const bPart = bStr === "0" ? "" : b >= 0 ? ` + ${bStr}` : ` - ${bStr}`;
  fitExprText.innerHTML = `${aStr} &middot; <i>f</i>(<i>t</i>)${bPart}`;

  fitRow.hidden = false;
  graphFnBar.hidden = false;
  graphFnSelect.value = "o";
  drawGraph();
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

// Subtract Sounds file upload & decode helpers
async function loadSubtractFile(slot, file) {
  const isAudio =
    file && (file.type.startsWith("audio/") || /\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(file.name));
  if (!isAudio) {
    alert("Please choose an audio file (MP3, WAV, etc.).");
    return;
  }

  const isFirst = slot === 1;
  const dz = isFirst ? sub1Dropzone : sub2Dropzone;
  const dzText = isFirst ? sub1DropzoneText : sub2DropzoneText;
  const player = isFirst ? sub1Player : sub2Player;

  if (isFirst) {
    sub1File = file;
    sub1Buffer = null;
    if (sub1Url) URL.revokeObjectURL(sub1Url);
    sub1Url = URL.createObjectURL(file);
    player.src = sub1Url;
  } else {
    sub2File = file;
    sub2Buffer = null;
    if (sub2Url) URL.revokeObjectURL(sub2Url);
    sub2Url = URL.createObjectURL(file);
    player.src = sub2Url;
  }

  player.hidden = false;
  resetOutput();
  updateMultiplyButtonState();

  dzText.textContent = `${file.name} (decoding…)`;
  dz.classList.add("has-file");

  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const decoded = await audioCtx.decodeAudioData(arrayBuffer);
    await audioCtx.close();

    if (isFirst) sub1Buffer = decoded;
    else sub2Buffer = decoded;

    dzText.textContent = `${file.name} (${decoded.duration.toFixed(1)}s)`;
    updateMultiplyButtonState();
  } catch (err) {
    dzText.textContent = `Could not decode ${file.name}`;
    alert("Failed to decode audio: " + err.message);
  }
}

function bindSubtractDropzone(slot, inputEl, dzEl) {
  inputEl.addEventListener("change", () => {
    if (inputEl.files[0]) loadSubtractFile(slot, inputEl.files[0]);
  });
  ["dragenter", "dragover"].forEach((evt) =>
    dzEl.addEventListener(evt, (e) => {
      e.preventDefault();
      dzEl.classList.add("dragover");
    })
  );
  ["dragleave", "drop"].forEach((evt) =>
    dzEl.addEventListener(evt, (e) => {
      e.preventDefault();
      dzEl.classList.remove("dragover");
    })
  );
  dzEl.addEventListener("drop", (e) => {
    if (e.dataTransfer.files[0]) loadSubtractFile(slot, e.dataTransfer.files[0]);
  });
}

bindSubtractDropzone(1, sub1Input, sub1Dropzone);
bindSubtractDropzone(2, sub2Input, sub2Dropzone);

subtractBtn.addEventListener("click", async () => {
  if (!sub1Buffer || !sub2Buffer || isProcessing) return;

  isProcessing = true;
  updateMultiplyButtonState();
  subProgressWrap.hidden = false;
  subProgressFill.style.width = "0%";
  subProgressText.textContent = "Processing… 0%";

  try {
    let syncedMs = null;
    const wavBlob = await subtractAudio(
      sub1Buffer,
      sub2Buffer,
      {
        sync: subSyncInput.checked,
        onSync: (ms) => {
          syncedMs = ms;
        },
      },
      (pct) => {
        const percent = Math.round(pct * 100);
        subProgressFill.style.width = `${percent}%`;
        subProgressText.textContent = `Processing… ${percent}%`;
      }
    );

    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(wavBlob);

    outputPlayer.src = outputUrl;
    outputPlayer.hidden = false;
    outputPlaceholder.hidden = true;

    const baseName = (sub1File?.name || "audio").replace(/\.[^.]+$/, "");
    downloadLink.href = outputUrl;
    downloadLink.download = `${baseName}-subtracted.wav`;
    downloadLink.hidden = false;
    if (subSyncInput.checked && syncedMs !== null) {
      const sign = syncedMs >= 0 ? "+" : "";
      subProgressText.textContent =
        Math.abs(syncedMs) < 0.05
          ? "Done! (no offset needed)"
          : `Done! (synced ${sign}${syncedMs.toFixed(1)} ms)`;
    } else {
      subProgressText.textContent = "Done!";
    }
  } catch (err) {
    alert("Error subtracting audio: " + err.message);
    subProgressText.textContent = "Error";
  } finally {
    isProcessing = false;
    updateMultiplyButtonState();
    setTimeout(() => {
      if (!isProcessing) subProgressWrap.hidden = true;
    }, 1200);
  }
});

// Apply pitch multiplication or sound creation
multiplyBtn.addEventListener("click", async () => {
  const evalFn = getEffectiveEvalFn();
  const create = isCreateMode();
  if (!evalFn || isProcessing) return;
  if (!create && !decodedBuffer) return;

  const minFreq = Math.max(0, parseFloat(minFreqInput.value) || 0);
  const maxFreq = Math.max(minFreq + 10, parseFloat(maxFreqInput.value) || 4000);

  isProcessing = true;
  updateMultiplyButtonState();
  progressWrap.hidden = false;
  progressFill.style.width = "0%";
  progressText.textContent = "Processing… 0%";

  try {
    const onProgress = (pct) => {
      const percent = Math.round(pct * 100);
      progressFill.style.width = `${percent}%`;
      progressText.textContent = `Processing… ${percent}%`;
    };

    const createEvalFn =
      create && createPitchModeSelect.value === "hz" && fitTransform
        ? (t) => fitTransform.a * evalFn(t) + fitTransform.b
        : evalFn;

    const wavBlob = create
      ? await synthesizeFunctionAudio(
          createEvalFn,
          {
            duration: parseFloat(createDurationInput.value) || 3,
            pitchMode: createPitchModeSelect.value,
            bounds: {
              enabled: boundsEnabledInput.checked,
              minFreq,
              maxFreq,
            },
          },
          onProgress
        )
      : await multiplyPitch(
          decodedBuffer,
          evalFn,
          {
            enabled: boundsEnabledInput.checked,
            minFreq,
            maxFreq,
            keepDuration: keepDurationInput.checked,
            engine: durationEngineSelect.value,
          },
          onProgress
        );

    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(wavBlob);

    outputPlayer.src = outputUrl;
    outputPlayer.hidden = false;
    outputPlaceholder.hidden = true;

    downloadLink.href = outputUrl;
    downloadLink.download = create
      ? "dts-sound.wav"
      : currentFile.name.replace(/\.mp3$/i, "") + "-multiplied.wav";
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
updateAppMode();
updateBoundsDisplay();
validateMathInput();
