// Desmos-compatible LaTeX math parser & compiler for f(t)

const CONSTANTS = {
  pi: Math.PI,
  e: Math.E,
  tau: Math.PI * 2,
};

const UNARY_FUNCS = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  csc: (x) => 1 / Math.sin(x),
  sec: (x) => 1 / Math.cos(x),
  cot: (x) => 1 / Math.tan(x),
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  floor: Math.floor,
  ceil: Math.ceil,
  trunc: Math.trunc,
  frac: (x) => x - Math.floor(x),
  sign: Math.sign,
  sgn: Math.sign,
};

const MULTI_FUNCS = {
  min: Math.min,
  max: Math.max,
  mod: (a, b) => ((a % b) + b) % b,
  round: (x, decimals = 0) => {
    if (!decimals) return Math.round(x);
    const factor = Math.pow(10, decimals);
    return Math.round(x * factor) / factor;
  },
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi),
  lerp: (a, b, t) => a + (b - a) * t,
  step: (edge, x) => (x < edge ? 0 : 1),
  smoothstep: (lo, hi, x) => {
    const t = Math.min(Math.max((x - lo) / (hi - lo), 0), 1);
    return t * t * (3 - 2 * t);
  },
  atan2: Math.atan2,
  hypot: Math.hypot,
  mean: (...vals) => vals.reduce((a, b) => a + b, 0) / vals.length,
  median: (...vals) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  },
};

function stripFormatting(raw) {
  let s = raw.trim();
  // Strip optional leading "f(t) =" or "y =" if the user typed it
  s = s.replace(/^(?:[fy]\s*(?:\(\s*[tx]\s*\))?\s*=\s*)/i, "");
  // Remove spacing & sizing commands emitted by MathLive
  s = s
    .replace(/\\left\s*/g, "")
    .replace(/\\right\s*/g, "")
    .replace(/\\big[lrm]?\s*/gi, "")
    .replace(/\\[,;:! ]/g, " ")
    .replace(/\\quad|\\qquad/g, " ")
    .replace(/\\placeholder\{[^}]*\}/g, "")
    .replace(/\\operatorname\{([^}]+)\}/g, " $1 ")
    .replace(/\\mathrm\{([^}]+)\}/g, "$1")
    .replace(/\\text\{([^}]+)\}/g, "$1")
    .replace(/\\dfrac/g, "\\frac")
    .replace(/\\tfrac/g, "\\frac")
    .replace(/\\cdot/g, "*")
    .replace(/\\times/g, "*")
    .replace(/\\div/g, "/")
    .replace(/\\vert/g, "|")
    .replace(/\\lvert/g, "|")
    .replace(/\\rvert/g, "|");
  return s.trim();
}

function tokenize(src) {
  const tokens = [];
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];

    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Numbers
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let hasDot = ch === ".";
      i++;
      while (i < n && (/[0-9]/.test(src[i]) || (!hasDot && src[i] === "."))) {
        if (src[i] === ".") hasDot = true;
        i++;
      }
      const raw = src.slice(start, i);
      if (raw === ".") throw new Error("Unexpected decimal point");
      tokens.push({ type: "number", value: parseFloat(raw) });
      continue;
    }

    // LaTeX commands (\sin, \frac, \sqrt, \pi, \lfloor, etc.)
    if (ch === "\\") {
      i++;
      let start = i;
      while (i < n && /[a-zA-Z]/.test(src[i])) i++;
      const cmd = src.slice(start, i);
      if (!cmd) {
        // Escaped single symbol like \{ or \}
        if (i < n) i++;
        continue;
      }
      if (cmd === "frac") {
        tokens.push({ type: "frac" });
      } else if (cmd === "bmod" || cmd === "pmod") {
        tokens.push({ type: "op", value: "%" });
      } else if (cmd === "sqrt") {
        tokens.push({ type: "sqrt" });
      } else if (cmd === "lfloor") {
        tokens.push({ type: "lfloor" });
      } else if (cmd === "rfloor") {
        tokens.push({ type: "rfloor" });
      } else if (cmd === "lceil") {
        tokens.push({ type: "lceil" });
      } else if (cmd === "rceil") {
        tokens.push({ type: "rceil" });
      } else if (cmd in CONSTANTS) {
        tokens.push({ type: "number", value: CONSTANTS[cmd] });
      } else if (cmd in UNARY_FUNCS || cmd in MULTI_FUNCS) {
        tokens.push({ type: "func", value: cmd });
      } else {
        throw new Error(`Unknown command "\\${cmd}"`);
      }
      continue;
    }

    // Unicode symbols
    if (ch === "π") {
      tokens.push({ type: "number", value: Math.PI });
      i++;
      continue;
    }
    if (ch === "×" || ch === "·") {
      tokens.push({ type: "op", value: "*" });
      i++;
      continue;
    }
    if (ch === "÷") {
      tokens.push({ type: "op", value: "/" });
      i++;
      continue;
    }
    if (ch === "−") {
      tokens.push({ type: "op", value: "-" });
      i++;
      continue;
    }

    // Identifiers (variables, plain function names like sin, pi, etc.)
    if (/[a-zA-Z]/.test(ch)) {
      let start = i;
      while (i < n && /[a-zA-Z]/.test(src[i])) i++;
      const word = src.slice(start, i);
      const lower = word.toLowerCase();

      if (lower in UNARY_FUNCS || lower in MULTI_FUNCS) {
        tokens.push({ type: "func", value: lower });
      } else if (lower in CONSTANTS) {
        tokens.push({ type: "number", value: CONSTANTS[lower] });
      } else {
        // Split letter-by-letter for implicit multiplication (e.g. "et" -> e * t)
        for (const letter of word) {
          const l = letter.toLowerCase();
          if (l === "t" || l === "x") {
            tokens.push({ type: "var", value: "t" });
          } else if (l in CONSTANTS) {
            tokens.push({ type: "number", value: CONSTANTS[l] });
          } else {
            throw new Error(`Unknown variable "${letter}" (use t for time)`);
          }
        }
      }
      continue;
    }

    // Single-character operators and delimiters
    if ("+-*/^%".includes(ch)) {
      tokens.push({ type: "op", value: ch });
      i++;
      continue;
    }
    if (ch === "(" || ch === "[") {
      tokens.push({ type: "lparen", value: ch });
      i++;
      continue;
    }
    if (ch === ")" || ch === "]") {
      tokens.push({ type: "rparen", value: ch });
      i++;
      continue;
    }
    if (ch === "{") {
      tokens.push({ type: "lbrace" });
      i++;
      continue;
    }
    if (ch === "}") {
      tokens.push({ type: "rbrace" });
      i++;
      continue;
    }
    if (ch === "|") {
      tokens.push({ type: "bar" });
      i++;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "comma" });
      i++;
      continue;
    }
    if (ch === "_") {
      tokens.push({ type: "underscore" });
      i++;
      continue;
    }

    throw new Error(`Unexpected character "${ch}"`);
  }

  return tokens;
}

/**
 * Compiles a LaTeX math expression into a fast evaluator `(t) => number`.
 * Throws a descriptive Error if the expression is invalid.
 */
export function compileMathFunction(latex) {
  const cleaned = stripFormatting(latex);
  if (!cleaned) {
    throw new Error("Enter a function of t");
  }

  const tokens = tokenize(cleaned);
  if (tokens.length === 0) {
    throw new Error("Enter a function of t");
  }

  let pos = 0;
  let insideAbs = 0;

  const peek = () => tokens[pos] || null;
  const consume = () => tokens[pos++];

  function canStartImplicitMul(tok) {
    if (!tok) return false;
    return (
      tok.type === "number" ||
      tok.type === "var" ||
      tok.type === "func" ||
      tok.type === "frac" ||
      tok.type === "sqrt" ||
      tok.type === "lparen" ||
      tok.type === "lfloor" ||
      tok.type === "lceil" ||
      (tok.type === "bar" && insideAbs === 0)
    );
  }

  function parseExpression() {
    let left = parseTerm();
    while (peek() && peek().type === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = consume().value;
      const right = parseTerm();
      const l = left;
      const r = right;
      left = op === "+" ? (t) => l(t) + r(t) : (t) => l(t) - r(t);
    }
    return left;
  }

  function parseTerm() {
    let left = parseUnary();
    while (true) {
      const tok = peek();
      if (tok && tok.type === "op" && (tok.value === "*" || tok.value === "/" || tok.value === "%")) {
        const op = consume().value;
        const right = parseUnary();
        const l = left;
        const r = right;
        if (op === "*") {
          left = (t) => l(t) * r(t);
        } else if (op === "/") {
          left = (t) => l(t) / r(t);
        } else {
          left = (t) => {
            const b = r(t);
            return ((l(t) % b) + b) % b;
          };
        }
      } else if (canStartImplicitMul(tok)) {
        const right = parseUnary();
        const l = left;
        const r = right;
        left = (t) => l(t) * r(t);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary() {
    const tok = peek();
    if (tok && tok.type === "op" && (tok.value === "+" || tok.value === "-")) {
      consume();
      const operand = parseUnary();
      return tok.value === "-" ? (t) => -operand(t) : operand;
    }
    return parsePower();
  }

  function parsePower() {
    const base = parsePrimary();
    if (peek() && peek().type === "op" && peek().value === "^") {
      consume();
      const exp = parseUnary();
      return (t) => Math.pow(base(t), exp(t));
    }
    return base;
  }

  function parseBraceGroup() {
    if (peek() && peek().type === "lbrace") {
      consume();
      const expr = parseExpression();
      if (!peek() || peek().type !== "rbrace") {
        throw new Error("Missing closing brace");
      }
      consume();
      return expr;
    }
    return parsePrimary();
  }

  function parseFunctionCall(name) {
    // Support \log_{base}(x)
    let logBase = null;
    if (name === "log" && peek() && peek().type === "underscore") {
      consume();
      logBase = parseBraceGroup();
    }

    // Support \sin^2(t) or \sin^{-1}(t)
    let powerExp = null;
    if (peek() && peek().type === "op" && peek().value === "^") {
      consume();
      powerExp = parseBraceGroup();
    }

    let args = [];
    if (peek() && peek().type === "lparen") {
      consume();
      args.push(parseExpression());
      while (peek() && peek().type === "comma") {
        consume();
        args.push(parseExpression());
      }
      if (!peek() || peek().type !== "rparen") {
        throw new Error(`Missing closing parenthesis after ${name}(`);
      }
      consume();
    } else if (peek() && peek().type === "lbrace") {
      args.push(parseBraceGroup());
    } else {
      // Allow sin t, cos 2t, etc.
      args.push(parseUnary());
    }

    let fn;
    if (name in MULTI_FUNCS) {
      const minArgs =
        name === "clamp" || name === "lerp" || name === "smoothstep"
          ? 3
          : name === "mod" || name === "step" || name === "atan2"
            ? 2
            : 1;
      if (args.length < minArgs) {
        throw new Error(`${name} requires at least ${minArgs} argument${minArgs > 1 ? "s" : ""}`);
      }
      const mf = MULTI_FUNCS[name];
      fn = (t) => mf(...args.map((a) => a(t)));
    } else {
      const uf = UNARY_FUNCS[name];
      const arg = args[0];
      if (logBase) {
        fn = (t) => Math.log(arg(t)) / Math.log(logBase(t));
      } else {
        fn = (t) => uf(arg(t));
      }
    }

    if (powerExp) {
      // Check if it's -1 for inverse trig like \sin^{-1}(t)
      const invMap = { sin: Math.asin, cos: Math.acos, tan: Math.atan };
      if (name in invMap && powerExp(0) === -1 && powerExp(1) === -1) {
        const arg = args[0];
        const inv = invMap[name];
        return (t) => inv(arg(t));
      }
      const baseFn = fn;
      return (t) => Math.pow(baseFn(t), powerExp(t));
    }

    return fn;
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) {
      throw new Error("Incomplete expression");
    }

    if (tok.type === "number") {
      consume();
      const val = tok.value;
      return () => val;
    }

    if (tok.type === "var") {
      consume();
      return (t) => t;
    }

    if (tok.type === "func") {
      consume();
      return parseFunctionCall(tok.value);
    }

    if (tok.type === "frac") {
      consume();
      const num = parseBraceGroup();
      const den = parseBraceGroup();
      return (t) => num(t) / den(t);
    }

    if (tok.type === "sqrt") {
      consume();
      let degree = null;
      if (peek() && peek().type === "lparen" && peek().value === "[") {
        consume();
        degree = parseExpression();
        if (!peek() || peek().type !== "rparen") {
          throw new Error("Missing closing bracket in root degree");
        }
        consume();
      }
      const radicand = parseBraceGroup();
      if (degree) {
        return (t) => Math.pow(radicand(t), 1 / degree(t));
      }
      return (t) => Math.sqrt(radicand(t));
    }

    if (tok.type === "lparen") {
      consume();
      const expr = parseExpression();
      if (!peek() || peek().type !== "rparen") {
        throw new Error("Missing closing parenthesis");
      }
      consume();
      return expr;
    }

    if (tok.type === "lbrace") {
      return parseBraceGroup();
    }

    if (tok.type === "bar") {
      consume();
      insideAbs++;
      const expr = parseExpression();
      insideAbs--;
      if (!peek() || peek().type !== "bar") {
        throw new Error("Missing closing | for absolute value");
      }
      consume();
      return (t) => Math.abs(expr(t));
    }

    if (tok.type === "lfloor") {
      consume();
      const expr = parseExpression();
      if (!peek() || peek().type !== "rfloor") {
        throw new Error("Missing closing floor bracket");
      }
      consume();
      return (t) => Math.floor(expr(t));
    }

    if (tok.type === "lceil") {
      consume();
      const expr = parseExpression();
      if (!peek() || peek().type !== "rceil") {
        throw new Error("Missing closing ceil bracket");
      }
      consume();
      return (t) => Math.ceil(expr(t));
    }

    throw new Error(`Unexpected token "${tok.value || tok.type}"`);
  }

  const fn = parseExpression();
  if (pos < tokens.length) {
    throw new Error(`Unexpected "${tokens[pos].value || tokens[pos].type}"`);
  }

  return fn;
}
