/**
 * SquadPanel Web Shell Plugin — Full PTY + VT100/xterm-256color/TrueColor TUI Terminal Emulator
 * Supports htop, btop, vim, nvim, nano, less, tmux, mc, nmtui, alsamixer, etc.
 * Runs as the logged-in Linux user on the selected local or remote server.
 */
window.SquadPanel?.definePlugin("web-shell", {
  badges: [
    {
      collector: "status",
      render: (s) => (s && s.active_sessions > 0 ? { text: `${s.active_sessions} shell`, tone: "accent" } : null),
    },
  ],

  pages: [
    {
      id: "web-shell-page",
      label: "Shell",
      icon: "terminal",
      mount(el, ctx) {
        const { kit } = ctx;
        const { h, icon, toast } = kit;

        // ---- ANSI 256-Color Palette (Graphite & Cobalt dark theme) ----
        const DEFAULT_BG = "#141416";
        const DEFAULT_FG = "#f4f4f5";
        const ANSI_16 = [
          "#18181b", "#ef4444", "#22c55e", "#eab308", "#3b82f6", "#a855f7", "#06b6d4", "#e4e4e7",
          "#52525b", "#f87171", "#4ade80", "#facc15", "#60a5fa", "#c084fc", "#22d3ee", "#ffffff",
        ];
        const PALETTE_256 = ANSI_16.slice();
        const STEPS = [0, 95, 135, 175, 215, 255];
        for (let r = 0; r < 6; r++) {
          for (let g = 0; g < 6; g++) {
            for (let b = 0; b < 6; b++) {
              PALETTE_256.push(`rgb(${STEPS[r]},${STEPS[g]},${STEPS[b]})`);
            }
          }
        }
        for (let i = 0; i < 24; i++) {
          const v = 8 + i * 10;
          PALETTE_256.push(`rgb(${v},${v},${v})`);
        }

        // DEC Special Graphics Line-Drawing Charset (ESC ( 0)
        const DEC_GRAPHICS = {
          "`": "◆", a: "▒", b: "␉", c: "␌", d: "␍", e: "␊", f: "°", g: "±",
          h: "␤", i: "␋", j: "┘", k: "┐", l: "┌", m: "└", n: "┼", o: "⎺",
          p: "⎻", q: "─", r: "⎼", s: "⎽", t: "├", u: "┤", v: "┴", w: "┬",
          x: "│", y: "≤", z: "≥", "{": "π", "|": "≠", "}": "£", "~": "·",
        };

        // Unicode Block Elements (U+2580..U+259F) & Box Drawing (U+2500..U+257F) geometric renderer
        // Quadrant bitmask for U+2596..U+259F: TL=1, TR=2, BL=4, BR=8
        const QUADRANT_MASKS = [4, 8, 1, 13, 9, 7, 11, 2, 6, 14];
        // Box drawing arms: [up, right, down, left], weight: 0=none, 1=light, 2=heavy, 3=double
        const BOX_ARMS = {
          0x2500: [0, 1, 0, 1], 0x2501: [0, 2, 0, 2], 0x2502: [1, 0, 1, 0], 0x2503: [2, 0, 2, 0],
          0x250c: [0, 1, 1, 0], 0x250d: [0, 2, 1, 0], 0x250e: [0, 1, 2, 0], 0x250f: [0, 2, 2, 0],
          0x2510: [0, 0, 1, 1], 0x2511: [0, 0, 1, 2], 0x2512: [0, 0, 2, 1], 0x2513: [0, 0, 2, 2],
          0x2514: [1, 1, 0, 0], 0x2515: [1, 2, 0, 0], 0x2516: [2, 1, 0, 0], 0x2517: [2, 2, 0, 0],
          0x2518: [1, 0, 0, 1], 0x2519: [1, 0, 0, 2], 0x251a: [2, 0, 0, 1], 0x251b: [2, 0, 0, 2],
          0x251c: [1, 1, 1, 0], 0x251d: [1, 2, 1, 0], 0x251e: [2, 1, 1, 0], 0x251f: [1, 1, 2, 0],
          0x2520: [2, 1, 2, 0], 0x2521: [2, 2, 1, 0], 0x2522: [1, 2, 2, 0], 0x2523: [2, 2, 2, 0],
          0x2524: [1, 0, 1, 1], 0x2525: [1, 0, 1, 2], 0x2526: [2, 0, 1, 1], 0x2527: [1, 0, 2, 1],
          0x2528: [2, 0, 2, 1], 0x2529: [2, 0, 1, 2], 0x252a: [1, 0, 2, 2], 0x252b: [2, 0, 2, 2],
          0x252c: [0, 1, 1, 1], 0x252d: [0, 1, 1, 2], 0x252e: [0, 2, 1, 1], 0x252f: [0, 2, 1, 2],
          0x2530: [0, 1, 2, 1], 0x2531: [0, 1, 2, 2], 0x2532: [0, 2, 2, 1], 0x2533: [0, 2, 2, 2],
          0x2534: [1, 1, 0, 1], 0x2535: [1, 1, 0, 2], 0x2536: [1, 2, 0, 1], 0x2537: [1, 2, 0, 2],
          0x2538: [2, 1, 0, 1], 0x2539: [2, 1, 0, 2], 0x253a: [2, 2, 0, 1], 0x253b: [2, 2, 0, 2],
          0x253c: [1, 1, 1, 1], 0x253d: [1, 1, 1, 2], 0x253e: [1, 2, 1, 1], 0x253f: [1, 2, 1, 2],
          0x2540: [2, 1, 1, 1], 0x2541: [1, 1, 2, 1], 0x2542: [2, 1, 2, 1], 0x2543: [2, 1, 1, 2],
          0x2544: [2, 2, 1, 1], 0x2545: [1, 1, 2, 2], 0x2546: [1, 2, 2, 1], 0x2547: [2, 2, 1, 2],
          0x2548: [1, 2, 2, 2], 0x2549: [2, 1, 2, 2], 0x254a: [2, 2, 2, 1], 0x254b: [2, 2, 2, 2],
          0x2550: [0, 3, 0, 3], 0x2551: [3, 0, 3, 0],
          0x2552: [0, 3, 1, 0], 0x2553: [0, 1, 3, 0], 0x2554: [0, 3, 3, 0],
          0x2555: [0, 0, 1, 3], 0x2556: [0, 0, 3, 1], 0x2557: [0, 0, 3, 3],
          0x2558: [1, 3, 0, 0], 0x2559: [3, 1, 0, 0], 0x255a: [3, 3, 0, 0],
          0x255b: [1, 0, 0, 3], 0x255c: [3, 0, 0, 1], 0x255d: [3, 0, 0, 3],
          0x255e: [1, 3, 1, 0], 0x255f: [3, 1, 3, 0], 0x2560: [3, 3, 3, 0],
          0x2561: [1, 0, 1, 3], 0x2562: [3, 0, 3, 1], 0x2563: [3, 0, 3, 3],
          0x2564: [0, 3, 1, 3], 0x2565: [0, 1, 3, 1], 0x2566: [0, 3, 3, 3],
          0x2567: [1, 3, 0, 3], 0x2568: [3, 1, 0, 1], 0x2569: [3, 3, 0, 3],
          0x256a: [1, 3, 1, 3], 0x256b: [3, 1, 3, 1], 0x256c: [3, 3, 3, 3],
          0x2574: [0, 0, 0, 1], 0x2575: [1, 0, 0, 0], 0x2576: [0, 1, 0, 0], 0x2577: [0, 0, 1, 0],
          0x2578: [0, 0, 0, 2], 0x2579: [2, 0, 0, 0], 0x257a: [0, 2, 0, 0], 0x257b: [0, 0, 2, 0],
          0x257c: [0, 2, 0, 1], 0x257d: [1, 0, 2, 0], 0x257e: [0, 1, 0, 2], 0x257f: [2, 0, 1, 0],
        };

        function isCombiningCode(cp) {
          return (
            (cp >= 0x0300 && cp <= 0x036f) ||
            (cp >= 0x1ab0 && cp <= 0x1aff) ||
            (cp >= 0x1dc0 && cp <= 0x1dff) ||
            (cp >= 0x20d0 && cp <= 0x20ff) ||
            (cp >= 0xfe00 && cp <= 0xfe0f) ||
            (cp >= 0xfe20 && cp <= 0xfe2f) ||
            cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff
          );
        }

        function isWideCode(cp) {
          if (cp < 0x1100) return false;
          return (
            (cp >= 0x1100 && cp <= 0x115f) ||
            cp === 0x2329 || cp === 0x232a ||
            (cp >= 0x2e80 && cp <= 0x303e) ||
            (cp >= 0x3040 && cp <= 0xa4cf) ||
            (cp >= 0xac00 && cp <= 0xd7a3) ||
            (cp >= 0xf900 && cp <= 0xfaff) ||
            (cp >= 0xfe10 && cp <= 0xfe19) ||
            (cp >= 0xfe30 && cp <= 0xfe6f) ||
            (cp >= 0xff00 && cp <= 0xff60) ||
            (cp >= 0xffe0 && cp <= 0xffe6) ||
            (cp >= 0x1f300 && cp <= 0x1faff) ||
            (cp >= 0x20000 && cp <= 0x3fffd)
          );
        }

        function drawCustomGlyph(c, cp, x0, y0, w, h, fg, dpr) {
          const snap = (v) => Math.round(v * dpr) / dpr;
          const x1 = x0 + w;
          const y1 = y0 + h;

          // Unicode Block Elements U+2580..U+259F
          if (cp >= 0x2580 && cp <= 0x259f) {
            c.fillStyle = fg;
            if (cp === 0x2588) {
              // Full block █
              c.fillRect(x0, y0, w, h);
              return true;
            }
            if (cp === 0x2580) {
              // Upper half ▀
              const ym = snap(y0 + h / 2);
              c.fillRect(x0, y0, w, ym - y0);
              return true;
            }
            if (cp >= 0x2581 && cp <= 0x2587) {
              // Lower 1/8..7/8 ▁..▇
              const frac = (cp - 0x2580) / 8;
              const yt = snap(y1 - h * frac);
              c.fillRect(x0, yt, w, y1 - yt);
              return true;
            }
            if (cp >= 0x2589 && cp <= 0x258f) {
              // Left 7/8..1/8 ▉..▏
              const frac = (0x2590 - cp) / 8;
              const xr = snap(x0 + w * frac);
              c.fillRect(x0, y0, Math.max(1 / dpr, xr - x0), h);
              return true;
            }
            if (cp === 0x2590) {
              // Right half ▐
              const xm = snap(x0 + w / 2);
              c.fillRect(xm, y0, x1 - xm, h);
              return true;
            }
            if (cp >= 0x2591 && cp <= 0x2593) {
              // Shades ░ ▒ ▓
              const prevA = c.globalAlpha;
              c.globalAlpha = prevA * (cp === 0x2591 ? 0.25 : cp === 0x2592 ? 0.5 : 0.75);
              c.fillRect(x0, y0, w, h);
              c.globalAlpha = prevA;
              return true;
            }
            if (cp === 0x2594) {
              // Upper 1/8 ▔
              const yb = snap(y0 + h / 8);
              c.fillRect(x0, y0, w, Math.max(1 / dpr, yb - y0));
              return true;
            }
            if (cp === 0x2595) {
              // Right 1/8 ▕
              const xl = snap(x1 - w / 8);
              c.fillRect(xl, y0, Math.max(1 / dpr, x1 - xl), h);
              return true;
            }
            // Quadrants U+2596..U+259F
            const mask = QUADRANT_MASKS[cp - 0x2596];
            const xm = snap(x0 + w / 2);
            const ym = snap(y0 + h / 2);
            if (mask & 1) c.fillRect(x0, y0, xm - x0, ym - y0);
            if (mask & 2) c.fillRect(xm, y0, x1 - xm, ym - y0);
            if (mask & 4) c.fillRect(x0, ym, xm - x0, y1 - ym);
            if (mask & 8) c.fillRect(xm, ym, x1 - xm, y1 - ym);
            return true;
          }

          // Rounded Box Corners ╭ ╮ ╯ ╰ (U+256D..U+2570)
          if (cp >= 0x256d && cp <= 0x2570) {
            const lw = Math.max(1, Math.round(dpr)) / dpr;
            const cx = snap(x0 + w / 2);
            const cy = snap(y0 + h / 2);
            const r = Math.min(w / 2, h / 2);
            c.strokeStyle = fg;
            c.lineWidth = lw;
            c.beginPath();
            if (cp === 0x256d) {
              c.moveTo(x1, cy);
              c.arcTo(cx, cy, cx, y1, r);
              c.lineTo(cx, y1);
            } else if (cp === 0x256e) {
              c.moveTo(x0, cy);
              c.arcTo(cx, cy, cx, y1, r);
              c.lineTo(cx, y1);
            } else if (cp === 0x256f) {
              c.moveTo(x0, cy);
              c.arcTo(cx, cy, cx, y0, r);
              c.lineTo(cx, y0);
            } else {
              c.moveTo(x1, cy);
              c.arcTo(cx, cy, cx, y0, r);
              c.lineTo(cx, y0);
            }
            c.stroke();
            return true;
          }

          // Straight / Heavy / Double Box Drawing U+2500..U+257F
          const arms = BOX_ARMS[cp];
          if (!arms) return false;
          const [up, right, down, left] = arms;
          const tLight = Math.max(1, Math.round(1 * dpr)) / dpr;
          const tHeavy = Math.max(2, Math.round(2 * dpr)) / dpr;
          const gap = Math.max(1, Math.round(1 * dpr)) / dpr;
          const cx = snap(x0 + w / 2);
          const cy = snap(y0 + h / 2);
          c.fillStyle = fg;

          const drawArm = (dir, weight) => {
            if (!weight) return;
            if (weight === 3) {
              // Double line
              const off = tLight + gap / 2;
              if (dir === 0) {
                c.fillRect(snap(cx - off), y0, tLight, cy - y0 + tLight);
                c.fillRect(snap(cx + off - tLight), y0, tLight, cy - y0 + tLight);
              } else if (dir === 2) {
                c.fillRect(snap(cx - off), cy, tLight, y1 - cy);
                c.fillRect(snap(cx + off - tLight), cy, tLight, y1 - cy);
              } else if (dir === 1) {
                c.fillRect(cx, snap(cy - off), x1 - cx, tLight);
                c.fillRect(cx, snap(cy + off - tLight), x1 - cx, tLight);
              } else {
                c.fillRect(x0, snap(cy - off), cx - x0 + tLight, tLight);
                c.fillRect(x0, snap(cy + off - tLight), cx - x0 + tLight, tLight);
              }
              return;
            }
            const t = weight === 2 ? tHeavy : tLight;
            const half = snap(t / 2);
            if (dir === 0) c.fillRect(cx - half, y0, t, cy - y0 + half);
            else if (dir === 2) c.fillRect(cx - half, cy - half, t, y1 - cy + half);
            else if (dir === 1) c.fillRect(cx - half, cy - half, x1 - cx + half, t);
            else c.fillRect(x0, cy - half, cx - x0 + half, t);
          };

          drawArm(0, up);
          drawArm(1, right);
          drawArm(2, down);
          drawArm(3, left);
          return true;
        }

        // ---- VT100 / xterm-256color / TUI Emulator + HiDPI Canvas Renderer ----
        class MiniXterm {
          constructor(canvas, { onData, onTitle, onResize }) {
            this.canvas = canvas;
            this.ctx2d = canvas.getContext("2d", { alpha: false });
            this.onData = onData;
            this.onTitle = onTitle;
            this.onResize = onResize;

            this.fontSize = 13;
            this.fontFamily = '"JetBrains Mono", "Fira Code", "Cascadia Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
            this.cellW = 8;
            this.cellH = 18;
            this.cols = 80;
            this.rows = 24;
            this.maxScrollback = 2000;

            this.decoder = new TextDecoder("utf-8");
            this.focused = false;
            this.blinkOn = true;
            this.dirty = true;
            this.rafId = 0;
            this.selection = null; // { startCol, startRow, endCol, endRow } in viewport coords
            this._syncTimer = null;

            this.reset();
            this._measureFont();

            this._blinkTimer = setInterval(() => {
              this.blinkOn = !this.blinkOn;
              if (this.focused && this.cursorVisible && this.cursorBlink) this.dirty = true;
            }, 560);

            const tick = () => {
              try {
                if (this.dirty && !this.syncOutput) {
                  this.dirty = false;
                  this.render();
                }
              } catch (err) {
                console.error("[SquadPanel web-shell] render error:", err);
              }
              this.rafId = requestAnimationFrame(tick);
            };
            this.rafId = requestAnimationFrame(tick);
          }

          destroy() {
            clearInterval(this._blinkTimer);
            clearTimeout(this._syncTimer);
            cancelAnimationFrame(this.rafId);
          }

          reset() {
            this.attr = this._defaultAttr();
            this.scrollTop = 0;
            this.scrollBottom = this.rows - 1;
            this.cx = 0;
            this.cy = 0;
            this.wrapPending = false;
            this.autoWrap = true;
            this.cursorVisible = true;
            this.cursorStyle = "block"; // "block" | "underline" | "bar"
            this.cursorBlink = true;
            this.appCursor = false;
            this.bracketedPaste = false;
            this.focusReporting = false;
            this.syncOutput = false;
            this.kittyStack = [];
            this.kittyFlags = 0;
            this.mouseMode = 0; // 0, 1000, 1002, 1003
            this.mouseSgr = false;
            this.isAlt = false;
            this.g0 = "B";
            this.g1 = "B";
            this.gl = 0;
            this.lastChar = " ";
            this.savedMain = null;
            this.savedCursor = null;

            this.scrollback = [];
            this.viewOffset = 0;
            this.screen = this._makeScreen(this.rows, this.cols);
            this.altScreen = null;

            // Parser state machine
            this.pState = 0; // 0=normal, 1=ESC, 2=CSI, 3=OSC, 4=DCS/APC/PM, 5=CHARSET
            this.pBuf = "";
            this.pEsc = false;
            this.pCharsetTarget = 0;
            this.dirty = true;
          }

          _defaultAttr() {
            return { fg: null, bg: null, bold: false, dim: false, italic: false, underline: 0, underlineColor: null, inverse: false, hidden: false, strike: false };
          }

          _cloneAttr(a) {
            return { fg: a.fg, bg: a.bg, bold: a.bold, dim: a.dim, italic: a.italic, underline: a.underline, underlineColor: a.underlineColor, inverse: a.inverse, hidden: a.hidden, strike: a.strike };
          }

          _blankCell(useBg = false) {
            return { ch: " ", fg: null, bg: useBg ? this.attr.bg : null, bold: false, dim: false, italic: false, underline: 0, underlineColor: null, inverse: false, hidden: false, strike: false, wide: 0 };
          }

          _makeRow(cols, useBg = false) {
            const row = new Array(cols);
            for (let i = 0; i < cols; i++) row[i] = this._blankCell(useBg);
            return row;
          }

          _makeScreen(rows, cols) {
            const s = new Array(rows);
            for (let r = 0; r < rows; r++) s[r] = this._makeRow(cols, false);
            return s;
          }

          _measureFont() {
            const c = this.ctx2d;
            const dpr = window.devicePixelRatio || 1;
            c.font = `${this.fontSize}px ${this.fontFamily}`;
            const rawW = c.measureText("MMMMMMMMMM").width / 10;
            // Snap cellW to an exact physical pixel multiple so adjacent cells never leave sub-pixel seams
            this.cellW = Math.max(6, Math.round(rawW * dpr) / dpr);
            this.cellH = Math.ceil(this.fontSize * 1.38);
          }

          fitToContainer(width, height) {
            if (width < 40 || height < 40) return false;
            this._measureFont();
            const dpr = window.devicePixelRatio || 1;
            const cssW = Math.max(40, Math.floor(width));
            const cssH = Math.max(40, Math.floor(height));
            const newCols = Math.max(20, Math.floor(cssW / this.cellW));
            const newRows = Math.max(5, Math.floor(cssH / this.cellH));

            // Lock explicit integer CSS size matching backing store to prevent browser resampling bands
            this.canvas.style.width = `${cssW}px`;
            this.canvas.style.height = `${cssH}px`;
            this.canvas.width = Math.max(1, Math.round(cssW * dpr));
            this.canvas.height = Math.max(1, Math.round(cssH * dpr));
            this.ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

            const changed = newCols !== this.cols || newRows !== this.rows;
            if (changed) {
              this._resizeGrid(newCols, newRows);
              if (this.onResize) this.onResize(this.cols, this.rows);
            }
            this.dirty = true;
            return changed;
          }

          _resizeScreen(scr, newRows, newCols) {
            const out = new Array(newRows);
            for (let r = 0; r < newRows; r++) {
              const old = scr[r];
              const row = this._makeRow(newCols, false);
              if (old) {
                const lim = Math.min(old.length, newCols);
                for (let c = 0; c < lim; c++) row[c] = old[c];
              }
              out[r] = row;
            }
            return out;
          }

          _resizeGrid(newCols, newRows) {
            this.screen = this._resizeScreen(this.screen, newRows, newCols);
            if (this.altScreen) this.altScreen = this._resizeScreen(this.altScreen, newRows, newCols);
            this.cols = newCols;
            this.rows = newRows;
            this.scrollTop = 0;
            this.scrollBottom = newRows - 1;
            this.cx = Math.min(this.cx, newCols - 1);
            this.cy = Math.min(this.cy, newRows - 1);
            this.wrapPending = false;
            this.selection = null;
          }

          writeBytes(u8) {
            const text = this.decoder.decode(u8, { stream: true });
            if (text) this.writeText(text);
          }

          writeText(str) {
            for (let i = 0; i < str.length; ) {
              const code = str.codePointAt(i);
              const step = code > 0xffff ? 2 : 1;
              const ch = step === 2 ? str.slice(i, i + 2) : str[i];
              i += step;

              if (this.pState === 0) {
                if (code === 0x1b) {
                  this.pState = 1;
                } else if (code === 0x9b) {
                  this.pState = 2;
                  this.pBuf = "";
                } else if (code === 0x9d) {
                  this.pState = 3;
                  this.pBuf = "";
                  this.pEsc = false;
                } else if (code < 0x20 || code === 0x7f) {
                  this._handleCtrl(code);
                } else {
                  this._putChar(ch, code);
                }
              } else if (this.pState === 1) {
                // ESC
                if (ch === "[") {
                  this.pState = 2;
                  this.pBuf = "";
                } else if (ch === "]") {
                  this.pState = 3;
                  this.pBuf = "";
                  this.pEsc = false;
                } else if (ch === "P" || ch === "_" || ch === "^") {
                  this.pState = 4;
                  this.pBuf = "";
                  this.pEsc = false;
                } else if (ch === "(" || ch === ")" || ch === "*" || ch === "+") {
                  this.pState = 5;
                  this.pCharsetTarget = ch === ")" ? 1 : 0;
                } else {
                  this._handleEsc(ch);
                  this.pState = 0;
                }
              } else if (this.pState === 2) {
                // CSI
                if (code >= 0x40 && code <= 0x7e) {
                  this._handleCsi(this.pBuf, ch);
                  this.pState = 0;
                } else if (code === 0x1b) {
                  this.pState = 1;
                } else if (code < 0x20) {
                  this._handleCtrl(code);
                } else if (this.pBuf.length < 128) {
                  this.pBuf += ch;
                }
              } else if (this.pState === 3) {
                // OSC terminated by BEL (\x07), ST (ESC \), or 8-bit ST (0x9c)
                if (code === 0x07 || code === 0x9c) {
                  this._handleOsc(this.pBuf);
                  this.pState = 0;
                  this.pEsc = false;
                } else if (this.pEsc) {
                  if (ch === "\\") {
                    this._handleOsc(this.pBuf);
                    this.pState = 0;
                    this.pEsc = false;
                  } else {
                    if (this.pBuf.length < 512) this.pBuf += "\x1b" + ch;
                    this.pEsc = ch === "\x1b";
                  }
                } else if (code === 0x1b) {
                  this.pEsc = true;
                } else if (this.pBuf.length < 512) {
                  this.pBuf += ch;
                }
              } else if (this.pState === 4) {
                // DCS / APC / PM terminated by ST (ESC \), 8-bit ST (0x9c), or BEL
                if (code === 0x07 || code === 0x9c || (this.pEsc && ch === "\\")) {
                  this.pState = 0;
                  this.pEsc = false;
                } else {
                  this.pEsc = code === 0x1b;
                }
              } else if (this.pState === 5) {
                if (this.pCharsetTarget === 0) this.g0 = ch;
                else this.g1 = ch;
                this.pState = 0;
              }
            }
            this.dirty = true;
          }

          _handleCtrl(code) {
            if (code === 0x0a || code === 0x0b || code === 0x0c) {
              this.wrapPending = false;
              this._lineFeed();
            } else if (code === 0x0d) {
              this.cx = 0;
              this.wrapPending = false;
            } else if (code === 0x08) {
              this.wrapPending = false;
              if (this.cx > 0) this.cx--;
            } else if (code === 0x09) {
              this.wrapPending = false;
              this.cx = Math.min(this.cols - 1, (Math.floor(this.cx / 8) + 1) * 8);
            } else if (code === 0x0e) {
              this.gl = 1;
            } else if (code === 0x0f) {
              this.gl = 0;
            }
          }

          _handleEsc(ch) {
            if (ch === "M") {
              // Reverse Index
              this.wrapPending = false;
              if (this.cy === this.scrollTop) this._scrollDown(this.scrollTop, this.scrollBottom, 1);
              else if (this.cy > 0) this.cy--;
            } else if (ch === "D") {
              this.wrapPending = false;
              this._lineFeed();
            } else if (ch === "E") {
              this.cx = 0;
              this.wrapPending = false;
              this._lineFeed();
            } else if (ch === "7") {
              this.savedCursor = { cx: this.cx, cy: this.cy, attr: this._cloneAttr(this.attr), wrapPending: this.wrapPending };
            } else if (ch === "8" && this.savedCursor) {
              this.cx = Math.min(this.cols - 1, this.savedCursor.cx);
              this.cy = Math.min(this.rows - 1, this.savedCursor.cy);
              this.attr = this._cloneAttr(this.savedCursor.attr);
              this.wrapPending = false;
            } else if (ch === "c") {
              this.reset();
            }
          }

          _handleOsc(payload) {
            const sep = payload.indexOf(";");
            if (sep === -1) return;
            const code = payload.slice(0, sep);
            const val = payload.slice(sep + 1);
            if ((code === "0" || code === "2") && this.onTitle) {
              this.onTitle(val);
            } else if (code === "10" && val === "?" && this.onData) {
              this.onData("\x1b]10;rgb:f4f4/f4f4/f5f5\x1b\\");
            } else if (code === "11" && val === "?" && this.onData) {
              this.onData("\x1b]11;rgb:1414/1414/1616\x1b\\");
            }
          }

          _putChar(ch, code = ch.codePointAt(0)) {
            if (isCombiningCode(code)) {
              // Attach combining mark to previous cell without advancing cursor
              const prevCol = this.wrapPending ? this.cx : this.cx - 1;
              if (prevCol >= 0 && this.cy >= 0 && this.cy < this.rows) {
                let targetCol = prevCol;
                if (this.screen[this.cy][targetCol]?.wide === 2 && targetCol > 0) targetCol--;
                const prev = this.screen[this.cy][targetCol];
                if (prev && prev.ch && prev.ch.length < 8) prev.ch += ch;
              }
              return;
            }

            const activeCharset = this.gl === 0 ? this.g0 : this.g1;
            const outCh = activeCharset === "0" && DEC_GRAPHICS[ch] ? DEC_GRAPHICS[ch] : ch;
            const wide = isWideCode(code);
            this.lastChar = outCh;

            if (this.wrapPending || (wide && this.cx === this.cols - 1 && this.autoWrap)) {
              if (this.autoWrap) {
                this.cx = 0;
                this._lineFeed();
              }
              this.wrapPending = false;
            }

            this.cy = Math.max(0, Math.min(this.rows - 1, this.cy));
            this.cx = Math.max(0, Math.min(this.cols - 1, this.cx));
            const row = this.screen[this.cy];
            // Clean broken half of any previously wide cell
            if (row[this.cx]?.wide === 2 && this.cx > 0) row[this.cx - 1] = this._blankCell(true);
            if (row[this.cx]?.wide === 1 && this.cx + 1 < this.cols) row[this.cx + 1] = this._blankCell(true);

            const a = this.attr;
            row[this.cx] = {
              ch: outCh,
              fg: a.fg,
              bg: a.bg,
              bold: a.bold,
              dim: a.dim,
              italic: a.italic,
              underline: a.underline,
              underlineColor: a.underlineColor,
              inverse: a.inverse,
              hidden: a.hidden,
              strike: a.strike,
              wide: wide ? 1 : 0,
            };

            if (wide && this.cx + 1 < this.cols) {
              if (row[this.cx + 1]?.wide === 1 && this.cx + 2 < this.cols) row[this.cx + 2] = this._blankCell(true);
              row[this.cx + 1] = {
                ch: "",
                fg: a.fg,
                bg: a.bg,
                bold: a.bold,
                dim: a.dim,
                italic: a.italic,
                underline: a.underline,
                underlineColor: a.underlineColor,
                inverse: a.inverse,
                hidden: a.hidden,
                strike: a.strike,
                wide: 2,
              };
              if (this.cx + 1 === this.cols - 1) {
                if (this.autoWrap) this.wrapPending = true;
                this.cx = this.cols - 1;
              } else {
                this.cx += 2;
              }
            } else if (this.cx === this.cols - 1) {
              if (this.autoWrap) this.wrapPending = true;
            } else {
              this.cx++;
            }
            if (!this.isAlt && this.viewOffset > 0) this.viewOffset = 0;
          }

          _lineFeed() {
            if (this.cy === this.scrollBottom) {
              this._scrollUp(this.scrollTop, this.scrollBottom, 1);
            } else if (this.cy < this.rows - 1) {
              this.cy++;
            }
          }

          _scrollUp(top, bottom, count) {
            const n = Math.min(count, bottom - top + 1);
            for (let i = 0; i < n; i++) {
              const evicted = this.screen[top];
              if (!this.isAlt && top === 0 && bottom === this.rows - 1) {
                this.scrollback.push(evicted);
                if (this.scrollback.length > this.maxScrollback) this.scrollback.shift();
              }
              for (let r = top; r < bottom; r++) this.screen[r] = this.screen[r + 1];
              this.screen[bottom] = this._makeRow(this.cols, true);
            }
          }

          _scrollDown(top, bottom, count) {
            const n = Math.min(count, bottom - top + 1);
            for (let i = 0; i < n; i++) {
              for (let r = bottom; r > top; r--) this.screen[r] = this.screen[r - 1];
              this.screen[top] = this._makeRow(this.cols, true);
            }
          }

          _handleCsi(rawParams, cmd) {
            let prefix = "";
            let body = rawParams;
            if (body.length && (body[0] === "?" || body[0] === ">" || body[0] === "=" || body[0] === "<" || body[0] === "!")) {
              prefix = body[0];
              body = body.slice(1);
            }
            // Extract intermediate bytes (0x20..0x2f, e.g. space in DECSCUSR, '$' in DECRQM)
            let inter = "";
            const interMatch = body.match(/([\x20-\x2f]+)$/);
            if (interMatch) {
              inter = interMatch[1];
              body = body.slice(0, -inter.length);
            }
            const parts = body === "" ? [] : body.split(";");
            const p = (idx, def = 0) => {
              const v = parseInt(parts[idx], 10);
              return Number.isNaN(v) ? def : v;
            };

            if (prefix === "?") {
              if (cmd === "h" || cmd === "l") {
                const on = cmd === "h";
                for (const item of parts) this._setPrivateMode(parseInt(item, 10), on);
              } else if (cmd === "p" && inter === "$") {
                // DECRQM — Request DEC Private Mode
                const mode = p(0, 0);
                const pm = this._queryPrivateMode(mode);
                if (this.onData) this.onData(`\x1b[?${mode};${pm}$y`);
              } else if (cmd === "u" && !inter) {
                // Kitty keyboard protocol query
                if (this.onData) this.onData(`\x1b[?${this.kittyFlags}u`);
              }
              return;
            }

            if (prefix === ">") {
              if (cmd === "c" && this.onData) this.onData("\x1b[>0;276;0c");
              else if (cmd === "q" && this.onData) this.onData("\x1bP>|SquadPanel(1.0)\x1b\\");
              else if (cmd === "u" && !inter) {
                // Kitty keyboard push flags
                this.kittyStack.push(this.kittyFlags);
                if (this.kittyStack.length > 16) this.kittyStack.shift();
                this.kittyFlags = p(0, 0);
              }
              return;
            }

            if (prefix === "<") {
              if (cmd === "u" && !inter) {
                // Kitty keyboard pop flags
                const n = Math.max(1, p(0, 1));
                for (let k = 0; k < n; k++) {
                  this.kittyFlags = this.kittyStack.length ? this.kittyStack.pop() : 0;
                }
              }
              return;
            }

            if (prefix === "=") {
              if (cmd === "u" && !inter) {
                const flags = p(0, 0);
                const mode = p(1, 1);
                if (mode === 1) this.kittyFlags = flags;
                else if (mode === 2) this.kittyFlags |= flags;
                else if (mode === 3) this.kittyFlags &= ~flags;
              }
              return;
            }

            // DECSCUSR — Set Cursor Style (CSI Ps SP q)
            if (inter === " " && cmd === "q") {
              const style = p(0, 0);
              if (style === 0 || style === 1) {
                this.cursorStyle = "block";
                this.cursorBlink = true;
              } else if (style === 2) {
                this.cursorStyle = "block";
                this.cursorBlink = false;
              } else if (style === 3) {
                this.cursorStyle = "underline";
                this.cursorBlink = true;
              } else if (style === 4) {
                this.cursorStyle = "underline";
                this.cursorBlink = false;
              } else if (style === 5) {
                this.cursorStyle = "bar";
                this.cursorBlink = true;
              } else if (style === 6) {
                this.cursorStyle = "bar";
                this.cursorBlink = false;
              }
              this.blinkOn = true;
              return;
            }

            switch (cmd) {
              case "A":
                this.wrapPending = false;
                this.cy = Math.max(this.scrollTop, this.cy - Math.max(1, p(0, 1)));
                break;
              case "B":
              case "e":
                this.wrapPending = false;
                this.cy = Math.min(this.scrollBottom, this.cy + Math.max(1, p(0, 1)));
                break;
              case "C":
              case "a":
                this.wrapPending = false;
                this.cx = Math.min(this.cols - 1, this.cx + Math.max(1, p(0, 1)));
                break;
              case "D":
                this.wrapPending = false;
                this.cx = Math.max(0, this.cx - Math.max(1, p(0, 1)));
                break;
              case "E":
                this.wrapPending = false;
                this.cx = 0;
                this.cy = Math.min(this.rows - 1, this.cy + Math.max(1, p(0, 1)));
                break;
              case "F":
                this.wrapPending = false;
                this.cx = 0;
                this.cy = Math.max(0, this.cy - Math.max(1, p(0, 1)));
                break;
              case "G":
              case "`":
                this.wrapPending = false;
                this.cx = Math.max(0, Math.min(this.cols - 1, p(0, 1) - 1));
                break;
              case "d":
                this.wrapPending = false;
                this.cy = Math.max(0, Math.min(this.rows - 1, p(0, 1) - 1));
                break;
              case "H":
              case "f":
                this.wrapPending = false;
                this.cy = Math.max(0, Math.min(this.rows - 1, p(0, 1) - 1));
                this.cx = Math.max(0, Math.min(this.cols - 1, p(1, 1) - 1));
                break;
              case "J": {
                const mode = p(0, 0);
                if (mode === 0) {
                  for (let c = this.cx; c < this.cols; c++) this.screen[this.cy][c] = this._blankCell(true);
                  for (let r = this.cy + 1; r < this.rows; r++) this.screen[r] = this._makeRow(this.cols, true);
                } else if (mode === 1) {
                  for (let r = 0; r < this.cy; r++) this.screen[r] = this._makeRow(this.cols, true);
                  for (let c = 0; c <= this.cx; c++) this.screen[this.cy][c] = this._blankCell(true);
                } else if (mode === 2 || mode === 3) {
                  for (let r = 0; r < this.rows; r++) this.screen[r] = this._makeRow(this.cols, true);
                  if (mode === 3) this.scrollback = [];
                }
                break;
              }
              case "K": {
                const mode = p(0, 0);
                const row = this.screen[this.cy];
                if (mode === 0) {
                  for (let c = this.cx; c < this.cols; c++) row[c] = this._blankCell(true);
                } else if (mode === 1) {
                  for (let c = 0; c <= this.cx; c++) row[c] = this._blankCell(true);
                } else if (mode === 2) {
                  for (let c = 0; c < this.cols; c++) row[c] = this._blankCell(true);
                }
                break;
              }
              case "X": {
                const n = Math.max(1, p(0, 1));
                const row = this.screen[this.cy];
                for (let c = this.cx; c < Math.min(this.cols, this.cx + n); c++) row[c] = this._blankCell(true);
                break;
              }
              case "L": {
                if (this.cy >= this.scrollTop && this.cy <= this.scrollBottom) {
                  this._scrollDown(this.cy, this.scrollBottom, Math.max(1, p(0, 1)));
                }
                break;
              }
              case "M": {
                if (this.cy >= this.scrollTop && this.cy <= this.scrollBottom) {
                  this._scrollUp(this.cy, this.scrollBottom, Math.max(1, p(0, 1)));
                }
                break;
              }
              case "@": {
                const n = Math.min(this.cols - this.cx, Math.max(1, p(0, 1)));
                const row = this.screen[this.cy];
                for (let c = this.cols - 1; c >= this.cx + n; c--) row[c] = row[c - n];
                for (let c = this.cx; c < this.cx + n; c++) row[c] = this._blankCell(true);
                break;
              }
              case "P": {
                const n = Math.min(this.cols - this.cx, Math.max(1, p(0, 1)));
                const row = this.screen[this.cy];
                for (let c = this.cx; c < this.cols - n; c++) row[c] = row[c + n];
                for (let c = this.cols - n; c < this.cols; c++) row[c] = this._blankCell(true);
                break;
              }
              case "S":
                this._scrollUp(this.scrollTop, this.scrollBottom, Math.max(1, p(0, 1)));
                break;
              case "T":
                this._scrollDown(this.scrollTop, this.scrollBottom, Math.max(1, p(0, 1)));
                break;
              case "r": {
                const top = Math.max(1, p(0, 1)) - 1;
                const bot = Math.min(this.rows, p(1, this.rows)) - 1;
                if (top < bot) {
                  this.scrollTop = top;
                  this.scrollBottom = bot;
                } else {
                  this.scrollTop = 0;
                  this.scrollBottom = this.rows - 1;
                }
                this.cx = 0;
                this.cy = 0;
                this.wrapPending = false;
                break;
              }
              case "b": {
                const n = Math.min(this.cols, Math.max(1, p(0, 1)));
                for (let k = 0; k < n; k++) this._putChar(this.lastChar);
                break;
              }
              case "s":
                this.savedCursor = { cx: this.cx, cy: this.cy, attr: this._cloneAttr(this.attr) };
                break;
              case "u":
                if (this.savedCursor) {
                  this.cx = Math.min(this.cols - 1, this.savedCursor.cx);
                  this.cy = Math.min(this.rows - 1, this.savedCursor.cy);
                  this.attr = this._cloneAttr(this.savedCursor.attr);
                  this.wrapPending = false;
                }
                break;
              case "m":
                this._handleSgr(parts);
                break;
              case "n":
                if (p(0, 0) === 6 && this.onData) this.onData(`\x1b[${this.cy + 1};${this.cx + 1}R`);
                else if (p(0, 0) === 5 && this.onData) this.onData("\x1b[0n");
                break;
              case "c":
                if (this.onData) this.onData("\x1b[?62;22c");
                break;
              case "t": {
                // XTWINOPS size queries
                const op = p(0, 0);
                if (op === 14 && this.onData) this.onData(`\x1b[4;${Math.round(this.rows * this.cellH)};${Math.round(this.cols * this.cellW)}t`);
                else if (op === 16 && this.onData) this.onData(`\x1b[6;${Math.round(this.cellH)};${Math.round(this.cellW)}t`);
                else if (op === 18 && this.onData) this.onData(`\x1b[8;${this.rows};${this.cols}t`);
                break;
              }
            }
          }

          _queryPrivateMode(mode) {
            if (mode === 1) return this.appCursor ? 1 : 2;
            if (mode === 7) return this.autoWrap ? 1 : 2;
            if (mode === 25) return this.cursorVisible ? 1 : 2;
            if (mode === 47 || mode === 1047 || mode === 1049) return this.isAlt ? 1 : 2;
            if (mode === 1000 || mode === 1002 || mode === 1003) return this.mouseMode === mode ? 1 : 2;
            if (mode === 1004) return this.focusReporting ? 1 : 2;
            if (mode === 1006) return this.mouseSgr ? 1 : 2;
            if (mode === 2004) return this.bracketedPaste ? 1 : 2;
            if (mode === 2026) return this.syncOutput ? 1 : 2;
            return 0;
          }

          _setPrivateMode(mode, on) {
            if (mode === 1) this.appCursor = on;
            else if (mode === 7) this.autoWrap = on;
            else if (mode === 25) this.cursorVisible = on;
            else if (mode === 1004) this.focusReporting = on;
            else if (mode === 2004) this.bracketedPaste = on;
            else if (mode === 2026) {
              // Synchronized output (BSU/ESU) — eliminates mid-frame flicker in TUIs like opencode/nvim
              this.syncOutput = on;
              clearTimeout(this._syncTimer);
              if (on) {
                this._syncTimer = setTimeout(() => {
                  this.syncOutput = false;
                  this.dirty = true;
                }, 120);
              } else {
                this.dirty = true;
              }
            } else if (mode === 1000 || mode === 1002 || mode === 1003) {
              this.mouseMode = on ? mode : 0;
            } else if (mode === 1006) {
              this.mouseSgr = on;
            } else if (mode === 47 || mode === 1047 || mode === 1049) {
              if (on && !this.isAlt) {
                if (mode === 1049) {
                  this.savedMain = { cx: this.cx, cy: this.cy, attr: this._cloneAttr(this.attr) };
                }
                this.altScreen = this.screen;
                this.screen = this._makeScreen(this.rows, this.cols);
                this.isAlt = true;
                this.viewOffset = 0;
                this.selection = null;
                this.scrollTop = 0;
                this.scrollBottom = this.rows - 1;
                if (mode === 1049) {
                  this.cx = 0;
                  this.cy = 0;
                  this.wrapPending = false;
                }
              } else if (!on && this.isAlt) {
                this.screen = this.altScreen || this._makeScreen(this.rows, this.cols);
                this.altScreen = null;
                this.isAlt = false;
                this.scrollTop = 0;
                this.scrollBottom = this.rows - 1;
                if (mode === 1049 && this.savedMain) {
                  this.cx = Math.min(this.cols - 1, this.savedMain.cx);
                  this.cy = Math.min(this.rows - 1, this.savedMain.cy);
                  this.attr = this._cloneAttr(this.savedMain.attr);
                  this.savedMain = null;
                }
                this.wrapPending = false;
              }
            }
          }

          _handleSgr(parts) {
            if (!parts.length) {
              this.attr = this._defaultAttr();
              return;
            }
            let a = this.attr;
            for (let i = 0; i < parts.length; i++) {
              const raw = parts[i];
              if (raw.includes(":")) {
                const sub = raw.split(":").map((x) => (x === "" ? NaN : parseInt(x, 10)));
                const head = Number.isNaN(sub[0]) ? 0 : sub[0];
                if (head === 4) {
                  const style = Number.isNaN(sub[1]) ? 1 : sub[1];
                  a.underline = style > 0 ? style : 0;
                } else if (head === 38 || head === 48 || head === 58) {
                  const target = head === 38 ? "fg" : head === 48 ? "bg" : "underlineColor";
                  if (sub[1] === 5 && !Number.isNaN(sub[2])) {
                    a[target] = PALETTE_256[Math.max(0, Math.min(255, sub[2]))];
                  } else if (sub[1] === 2) {
                    // ITU T.416 allows 38:2:colorspace:r:g:b (6 parts) or 38:2:r:g:b (5 parts)
                    const off = sub.length >= 6 ? 3 : 2;
                    a[target] = `rgb(${(sub[off] || 0) & 255},${(sub[off + 1] || 0) & 255},${(sub[off + 2] || 0) & 255})`;
                  }
                }
                continue;
              }

              const v = raw === "" ? 0 : parseInt(raw, 10);
              if (Number.isNaN(v) || v === 0) {
                a = this.attr = this._defaultAttr();
              } else if (v === 1) a.bold = true;
              else if (v === 2) a.dim = true;
              else if (v === 3) a.italic = true;
              else if (v === 4) a.underline = 1;
              else if (v === 7) a.inverse = true;
              else if (v === 8) a.hidden = true;
              else if (v === 9) a.strike = true;
              else if (v === 22) { a.bold = false; a.dim = false; }
              else if (v === 23) a.italic = false;
              else if (v === 24) a.underline = 0;
              else if (v === 27) a.inverse = false;
              else if (v === 28) a.hidden = false;
              else if (v === 29) a.strike = false;
              else if (v >= 30 && v <= 37) a.fg = ANSI_16[v - 30];
              else if (v === 39) a.fg = null;
              else if (v >= 40 && v <= 47) a.bg = ANSI_16[v - 40];
              else if (v === 49) a.bg = null;
              else if (v === 59) a.underlineColor = null;
              else if (v >= 90 && v <= 97) a.fg = ANSI_16[v - 90 + 8];
              else if (v >= 100 && v <= 107) a.bg = ANSI_16[v - 100 + 8];
              else if (v === 38 || v === 48 || v === 58) {
                const target = v === 38 ? "fg" : v === 48 ? "bg" : "underlineColor";
                const mode = parseInt(parts[i + 1], 10);
                if (mode === 5 && i + 2 < parts.length) {
                  const idx = parseInt(parts[i + 2], 10) || 0;
                  a[target] = PALETTE_256[Math.max(0, Math.min(255, idx))];
                  i += 2;
                } else if (mode === 2 && i + 4 < parts.length) {
                  const r = (parseInt(parts[i + 2], 10) || 0) & 255;
                  const g = (parseInt(parts[i + 3], 10) || 0) & 255;
                  const b = (parseInt(parts[i + 4], 10) || 0) & 255;
                  a[target] = `rgb(${r},${g},${b})`;
                  i += 4;
                }
              }
            }
          }

          scrollViewport(deltaLines) {
            if (this.isAlt) return;
            this.viewOffset = Math.max(0, Math.min(this.scrollback.length, this.viewOffset + deltaLines));
            this.dirty = true;
          }

          getRowAtViewport(vr) {
            if (this.isAlt || this.viewOffset === 0) return this.screen[vr];
            const total = this.scrollback.length;
            const idx = total - this.viewOffset + vr;
            if (idx < total) return this.scrollback[idx];
            return this.screen[idx - total];
          }

          getSelectedText() {
            if (!this.selection) return "";
            let { startCol: sc, startRow: sr, endCol: ec, endRow: er } = this.selection;
            if (sr > er || (sr === er && sc > ec)) {
              [sc, sr, ec, er] = [ec, er, sc, sr];
            }
            const lines = [];
            for (let r = sr; r <= er; r++) {
              const row = this.getRowAtViewport(r);
              if (!row) continue;
              const c0 = r === sr ? sc : 0;
              const c1 = r === er ? ec : this.cols - 1;
              let s = "";
              for (let c = c0; c <= c1 && c < row.length; c++) s += row[c].ch;
              lines.push(s.replace(/\s+$/, ""));
            }
            return lines.join("\n").trimEnd();
          }

          _inSelection(r, c) {
            if (!this.selection) return false;
            let { startCol: sc, startRow: sr, endCol: ec, endRow: er } = this.selection;
            if (sr > er || (sr === er && sc > ec)) {
              [sc, sr, ec, er] = [ec, er, sc, sr];
            }
            if (r < sr || r > er) return false;
            if (r === sr && r === er) return c >= sc && c <= ec;
            if (r === sr) return c >= sc;
            if (r === er) return c <= ec;
            return true;
          }

          render() {
            const c = this.ctx2d;
            const cw = this.cellW;
            const ch = this.cellH;
            const dpr = window.devicePixelRatio || 1;
            const w = this.canvas.width / dpr;
            const hPx = this.canvas.height / dpr;

            // Match canvas edge & stage padding fill to full-screen TUI background (e.g. opencode/btop/vim)
            let baseBg = DEFAULT_BG;
            if (this.isAlt && this.screen[0]?.[0]?.bg && this.screen[this.rows - 1]?.[this.cols - 1]?.bg === this.screen[0][0].bg) {
              baseBg = this.screen[0][0].bg;
            }
            if (this._lastStageBg !== baseBg && this.canvas.parentElement) {
              this._lastStageBg = baseBg;
              this.canvas.parentElement.style.backgroundColor = baseBg;
            }

            c.setTransform(dpr, 0, 0, dpr, 0, 0);
            c.fillStyle = baseBg;
            c.fillRect(0, 0, w, hPx);
            c.textBaseline = "middle";

            let lastFont = "";
            const textMidY = ch * 0.52;

            for (let r = 0; r < this.rows; r++) {
              const row = this.getRowAtViewport(r);
              if (!row) continue;
              const y = r * ch;

              // Pass 1: Coalesce consecutive cells sharing the same background into a single seamless fillRect
              let runBg = null;
              let runStart = 0;
              for (let col = 0; col <= this.cols; col++) {
                let bg = null;
                if (col < this.cols) {
                  const cell = row[col];
                  if (cell) {
                    const selected = this._inSelection(r, col);
                    if (selected) {
                      bg = "rgba(59, 130, 246, 0.38)";
                    } else if (cell.inverse) {
                      bg = cell.fg || (cell.bold ? "#ffffff" : DEFAULT_FG);
                    } else {
                      bg = cell.bg || DEFAULT_BG;
                    }
                  }
                }
                if (bg !== runBg) {
                  if (runBg && runBg !== baseBg && col > runStart) {
                    c.fillStyle = runBg;
                    c.fillRect(runStart * cw, y, (col - runStart) * cw, ch);
                  }
                  runBg = bg;
                  runStart = col;
                }
              }

              // Pass 2: Glyphs, block/box art & decorations
              for (let col = 0; col < this.cols; col++) {
                const cell = row[col];
                if (!cell || cell.wide === 2) continue;
                const x = col * cw;
                const cellSpanW = cell.wide === 1 ? cw * 2 : cw;
                const selected = this._inSelection(r, col);

                let fg = cell.fg || DEFAULT_FG;
                let bg = cell.bg || DEFAULT_BG;
                if (cell.bold && !cell.fg) fg = "#ffffff";
                if (cell.inverse) {
                  const tmp = fg;
                  fg = bg;
                  bg = tmp;
                }
                if (selected) fg = "#ffffff";

                if (!cell.hidden && cell.ch && cell.ch !== " ") {
                  const cp = cell.ch.codePointAt(0);
                  c.globalAlpha = cell.dim ? 0.58 : 1;
                  if (cell.ch.length === 1 && cp >= 0x2500 && cp <= 0x259f && drawCustomGlyph(c, cp, x, y, cellSpanW, ch, fg, dpr)) {
                    // Rendered geometrically with zero seams
                  } else {
                    const font = `${cell.italic ? "italic " : ""}${cell.bold ? "600 " : ""}${this.fontSize}px ${this.fontFamily}`;
                    if (font !== lastFont) {
                      c.font = font;
                      lastFont = font;
                    }
                    c.fillStyle = fg;
                    c.fillText(cell.ch, x, y + textMidY);
                  }
                  c.globalAlpha = 1;
                }

                if (cell.underline) {
                  const uColor = cell.underlineColor || fg;
                  const uy = y + ch - 2;
                  c.fillStyle = uColor;
                  if (cell.underline === 3) {
                    // Curly underline (e.g. diagnostics in nvim/opencode)
                    c.strokeStyle = uColor;
                    c.lineWidth = 1;
                    c.beginPath();
                    c.moveTo(x, uy);
                    c.quadraticCurveTo(x + cellSpanW * 0.25, uy - 1.5, x + cellSpanW * 0.5, uy);
                    c.quadraticCurveTo(x + cellSpanW * 0.75, uy + 1.5, x + cellSpanW, uy);
                    c.stroke();
                  } else if (cell.underline === 2) {
                    c.fillRect(x, uy - 2, cellSpanW, 1);
                    c.fillRect(x, uy, cellSpanW, 1);
                  } else {
                    c.fillRect(x, uy, cellSpanW, 1);
                  }
                }
                if (cell.strike) {
                  c.fillStyle = fg;
                  c.fillRect(x, y + Math.floor(ch / 2), cellSpanW, 1);
                }
              }
            }

            // Cursor (supports DECSCUSR block / underline / bar + steady/blinking)
            if (this.cursorVisible && this.viewOffset === 0) {
              const x = this.cx * cw;
              const y = this.cy * ch;
              const under = this.screen[this.cy]?.[this.cx];
              const curW = under?.wide === 1 ? cw * 2 : cw;
              if (this.focused) {
                if (!this.cursorBlink || this.blinkOn) {
                  c.fillStyle = "rgba(244, 244, 245, 0.9)";
                  if (this.cursorStyle === "bar") {
                    c.fillRect(x, y + 1, Math.max(2, Math.round(2 * dpr) / dpr), ch - 2);
                  } else if (this.cursorStyle === "underline") {
                    c.fillRect(x, y + ch - 2, curW, 2);
                  } else {
                    c.fillRect(x, y, curW, ch);
                    if (under && under.ch && under.ch !== " " && under.wide !== 2) {
                      const cp = under.ch.codePointAt(0);
                      const invFg = under.bg || baseBg;
                      if (under.ch.length === 1 && cp >= 0x2500 && cp <= 0x259f && drawCustomGlyph(c, cp, x, y, curW, ch, invFg, dpr)) {
                        // drawn geometrically
                      } else {
                        c.font = `${under.italic ? "italic " : ""}${under.bold ? "600 " : ""}${this.fontSize}px ${this.fontFamily}`;
                        c.fillStyle = invFg;
                        c.fillText(under.ch, x, y + textMidY);
                      }
                    }
                  }
                }
              } else {
                const lw = 1 / dpr;
                c.strokeStyle = "rgba(244, 244, 245, 0.45)";
                c.lineWidth = lw;
                if (this.cursorStyle === "bar") {
                  c.fillStyle = "rgba(244, 244, 245, 0.45)";
                  c.fillRect(x, y + 1, Math.max(1.5, lw * 2), ch - 2);
                } else if (this.cursorStyle === "underline") {
                  c.fillStyle = "rgba(244, 244, 245, 0.45)";
                  c.fillRect(x, y + ch - 2, curW, 2);
                } else {
                  c.strokeRect(x + lw * 0.5, y + lw * 0.5, curW - lw, ch - lw);
                }
              }
            }
          }

          keyToSequence(e) {
            if (e.isComposing || e.keyCode === 229) return null;
            const ctrl = e.ctrlKey;
            const alt = e.altKey;
            const shift = e.shiftKey;
            const mod = (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0) + 1;
            const modStr = mod > 1 ? `;${mod}` : "";
            const key = e.key;
            const kitty = (this.kittyFlags & 1) !== 0;

            if (key === "Enter") {
              if (kitty && mod > 1) return `\x1b[13;${mod}u`;
              if (alt) return "\x1b\r";
              if (shift) return "\x1b[13;2u";
              return "\r";
            }
            if (key === "Backspace") {
              if (kitty && mod > 1) return `\x1b[127;${mod}u`;
              if (ctrl) return "\x17";
              return alt ? "\x1b\x7f" : "\x7f";
            }
            if (key === "Tab") {
              if (kitty && mod > 1) return `\x1b[9;${mod}u`;
              return shift ? "\x1b[Z" : "\t";
            }
            if (key === "Escape") {
              if (kitty) return mod > 1 ? `\x1b[27;${mod}u` : "\x1b[27u";
              return "\x1b";
            }

            const arrowMap = { ArrowUp: "A", ArrowDown: "B", ArrowRight: "C", ArrowLeft: "D" };
            if (arrowMap[key]) {
              if (mod > 1) return `\x1b[1${modStr}${arrowMap[key]}`;
              return (this.appCursor ? "\x1bO" : "\x1b[") + arrowMap[key];
            }

            if (key === "Home") return mod > 1 ? `\x1b[1${modStr}H` : (this.appCursor ? "\x1bOH" : "\x1b[H");
            if (key === "End") return mod > 1 ? `\x1b[1${modStr}F` : (this.appCursor ? "\x1bOF" : "\x1b[F");
            if (key === "Insert") return `\x1b[2${modStr}~`;
            if (key === "Delete") return `\x1b[3${modStr}~`;
            if (key === "PageUp") return `\x1b[5${modStr}~`;
            if (key === "PageDown") return `\x1b[6${modStr}~`;

            const fnMap = {
              F1: "OP", F2: "OQ", F3: "OR", F4: "OS",
              F5: "[15~", F6: "[17~", F7: "[18~", F8: "[19~",
              F9: "[20~", F10: "[21~", F11: "[23~", F12: "[24~",
            };
            if (fnMap[key]) return `\x1b${fnMap[key]}`;

            if (e.getModifierState && e.getModifierState("AltGraph") && key.length === 1) {
              return key;
            }
            if (ctrl && alt && key.length === 1) {
              return key;
            }

            if (ctrl && !alt && key.length === 1) {
              const lower = key.toLowerCase();
              const lowerCode = lower.charCodeAt(0);
              if (kitty && lowerCode >= 32 && lowerCode <= 126) {
                return `\x1b[${lowerCode};${mod}u`;
              }
              const upper = key.toUpperCase();
              const code = upper.charCodeAt(0);
              if (code >= 65 && code <= 90) return String.fromCharCode(code - 64);
              if (key === " " || key === "@") return "\x00";
              if (key === "[") return "\x1b";
              if (key === "\\") return "\x1c";
              if (key === "]") return "\x1d";
              if (key === "^") return "\x1e";
              if (key === "_") return "\x1f";
            }

            if (alt && !ctrl && key.length === 1) {
              if (kitty) {
                const cp = key.toLowerCase().codePointAt(0);
                return `\x1b[${cp};${mod}u`;
              }
              return `\x1b${key}`;
            }
            if (!ctrl && !e.metaKey && key.length === 1) return key;
            return null;
          }

          cellFromMouseEvent(e) {
            const rect = this.canvas.getBoundingClientRect();
            const col = Math.max(0, Math.min(this.cols - 1, Math.floor((e.clientX - rect.left) / this.cellW)));
            const row = Math.max(0, Math.min(this.rows - 1, Math.floor((e.clientY - rect.top) / this.cellH)));
            return { col, row };
          }
        }

        // ---- Page UI & PTY Session Lifecycle ----
        let sessionId = null;
        let sessionNodeId = null;
        let sessionGen = 0;
        let seq = 0;
        let destroyed = false;
        let fullscreen = false;
        let outQueue = "";
        let flushing = false;
        let resizeTimer = null;

        const statusDot = h("span", { class: "status-dot offline" });
        const titleText = h("span", { class: "spk-term-title-text", text: "Connexion au shell…" });
        const sizeChip = h("span", { class: "spk-log-chip", text: "80×24" });

        const pasteBtn = h("button", {
          type: "button",
          class: "spk-log-tool-btn",
          title: "Coller depuis le presse-papiers",
          html: `${icon("clipboard-paste", 12)}<span>Coller</span>`,
        });
        const clearBtn = h("button", {
          type: "button",
          class: "spk-log-tool-btn",
          title: "Effacer l'écran (Ctrl+L)",
          html: `${icon("trash-2", 12)}<span>Effacer</span>`,
        });
        const restartBtn = h("button", {
          type: "button",
          class: "spk-log-tool-btn",
          title: "Redémarrer une session shell",
          html: `${icon("refresh-cw", 12)}<span>Nouveau</span>`,
        });
        const fsBtn = h("button", {
          type: "button",
          class: "spk-log-tool-btn",
          title: "Plein écran",
          html: `${icon("maximize-2", 12)}<span>Plein écran</span>`,
        });

        const canvas = h("canvas", { class: "spk-term-canvas" });
        const stage = h("div", { class: "spk-term-stage", tabindex: "0", role: "application", "aria-label": "Terminal Linux interactif" }, canvas);

        // Quick helper keys (especially useful on mobile/tablet or for TUIs)
        const QUICK_KEYS = [
          { label: "Esc", seq: () => ((term.kittyFlags & 1) ? "\x1b[27u" : "\x1b") },
          { label: "Tab", seq: "\t" },
          { label: "Shift+Tab", seq: () => ((term.kittyFlags & 1) ? "\x1b[9;2u" : "\x1b[Z") },
          { label: "Ctrl+C", seq: "\x03" },
          { label: "Ctrl+D", seq: "\x04" },
          { label: "Ctrl+Z", seq: "\x1a" },
          { label: "Ctrl+L", seq: "\x0c" },
          { label: "↑", seq: () => (term.appCursor ? "\x1bOA" : "\x1b[A") },
          { label: "↓", seq: () => (term.appCursor ? "\x1bOB" : "\x1b[B") },
          { label: "←", seq: () => (term.appCursor ? "\x1bOD" : "\x1b[D") },
          { label: "→", seq: () => (term.appCursor ? "\x1bOC" : "\x1b[C") },
        ];
        const keyBar = h(
          "div",
          { class: "spk-term-keys" },
          QUICK_KEYS.map((k) =>
            h("button", {
              type: "button",
              class: "spk-term-key",
              text: k.label,
              onClick() {
                sendInput(typeof k.seq === "function" ? k.seq() : k.seq);
                stage.focus();
              },
            })
          )
        );

        const shellEl = h(
          "div",
          { class: "spk-term-shell" },
          h(
            "div",
            { class: "spk-term-bar" },
            h("div", { class: "spk-term-title" }, statusDot, titleText, sizeChip),
            h("div", { class: "spk-log-tools" }, pasteBtn, clearBtn, restartBtn, fsBtn)
          ),
          stage,
          keyBar
        );
        el.appendChild(kit.card(shellEl, { pad: false }));

        function apiForSession(subpath, opts = {}) {
          const nid = sessionNodeId || ctx.node()?.id || "local";
          return window.SquadPanel.nodeApi(nid, `/plugins/web-shell${subpath}`, opts);
        }

        function b64ToU8(b64) {
          const bin = atob(b64);
          const u8 = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
          return u8;
        }

        function sendInput(text) {
          if (!sessionId || !text) return;
          outQueue += text;
          flushInput();
        }

        async function flushInput() {
          if (flushing || !outQueue || !sessionId) return;
          flushing = true;
          const sid = sessionId;
          while (outQueue && sessionId === sid) {
            const batch = outQueue;
            outQueue = "";
            try {
              await apiForSession("/sessions/input", { method: "POST", body: { id: sid, data: batch } });
            } catch {
              break;
            }
          }
          flushing = false;
        }

        function scheduleResize(cols, rows) {
          sizeChip.textContent = `${cols}×${rows}`;
          if (!sessionId) return;
          clearTimeout(resizeTimer);
          resizeTimer = setTimeout(() => {
            if (!sessionId) return;
            apiForSession("/sessions/resize", { method: "POST", body: { id: sessionId, cols, rows } }).catch(() => {});
          }, 90);
        }

        let baseTitle = "";
        const term = new MiniXterm(canvas, {
          onData: (reply) => sendInput(reply),
          onTitle: (t) => {
            titleText.textContent = t ? `${baseTitle} — ${t}` : baseTitle;
          },
          onResize: (cols, rows) => scheduleResize(cols, rows),
        });

        function measureAndFit() {
          const cs = getComputedStyle(stage);
          const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
          const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
          const innerW = stage.clientWidth - padX;
          const innerH = stage.clientHeight - padY;
          if (innerW >= 40 && innerH >= 40) {
            term.fitToContainer(innerW, innerH);
          }
        }

        const ro = new ResizeObserver(() => measureAndFit());
        ro.observe(stage);
        document.fonts?.ready?.then(() => {
          if (!destroyed && el.isConnected) measureAndFit();
        });

        async function closeCurrentSession() {
          const sid = sessionId;
          sessionGen++;
          sessionId = null;
          outQueue = "";
          if (sid) {
            apiForSession(`/sessions?id=${encodeURIComponent(sid)}`, { method: "DELETE" }).catch(() => {});
          }
        }

        async function startSession() {
          await closeCurrentSession();
          const myGen = sessionGen;
          const node = ctx.node();
          if (!node) return;
          sessionNodeId = node.id;

          measureAndFit();
          term.reset();
          statusDot.className = "status-dot error";
          titleText.textContent = `Ouverture du shell sur ${node.name}…`;

          try {
            const meta = await apiForSession("/sessions", {
              method: "POST",
              body: { cols: term.cols, rows: term.rows },
            });
            if (destroyed || !el.isConnected || myGen !== sessionGen) {
              apiForSession(`/sessions?id=${encodeURIComponent(meta.id)}`, { method: "DELETE" }).catch(() => {});
              return;
            }
            sessionId = meta.id;
            seq = 0;
            baseTitle = `${meta.user}@${meta.hostname} (${meta.shell.split("/").pop()})`;
            titleText.textContent = baseTitle;
            sizeChip.textContent = `${meta.cols}×${meta.rows}`;
            statusDot.className = "status-dot online";
            stage.focus();
            term.blinkOn = true;
            term.dirty = true;
            pollLoop(meta.id, myGen);
          } catch (err) {
            statusDot.className = "status-dot offline";
            titleText.textContent = `Erreur (${node.name})`;
            term.writeText(`\r\n\x1b[31mImpossible d'ouvrir la session PTY : ${err.message}\x1b[0m\r\n`);
          }
        }

        async function pollLoop(sid, myGen) {
          let errCount = 0;
          while (!destroyed && el.isConnected && sessionId === sid && myGen === sessionGen) {
            try {
              const res = await apiForSession(`/sessions/poll?id=${encodeURIComponent(sid)}&seq=${seq}&timeout=1.5`);
              if (sessionId !== sid || myGen !== sessionGen) break;
              errCount = 0;
              if (res.seq > seq) seq = res.seq;
              if (res.data_b64) {
                term.writeBytes(b64ToU8(res.data_b64));
                term.blinkOn = true;
              }
              if (!res.alive) {
                statusDot.className = "status-dot offline";
                term.writeText(`\r\n\x1b[33m[Session terminée · code ${res.exit_code ?? 0} — cliquez sur "Nouveau" pour relancer]\x1b[0m\r\n`);
                sessionId = null;
                break;
              }
            } catch (err) {
              if (sessionId !== sid || destroyed || !el.isConnected || myGen !== sessionGen) break;
              console.error("[SquadPanel web-shell] poll error:", err);
              if (err.status === 404) {
                statusDot.className = "status-dot offline";
                term.writeText(`\r\n\x1b[31m[Session expirée — cliquez sur "Nouveau"]\x1b[0m\r\n`);
                sessionId = null;
                break;
              }
              errCount++;
              if (errCount === 3) {
                statusDot.className = "status-dot error";
                term.writeText(`\r\n\x1b[31m[Erreur flux shell : ${err.message}]\x1b[0m\r\n`);
              }
              await new Promise((r) => setTimeout(r, 600));
            }
          }
        }

        // ---- Keyboard, Clipboard & Mouse Handling ----
        stage.addEventListener("focus", () => {
          term.focused = true;
          term.blinkOn = true;
          term.dirty = true;
          if (term.focusReporting) sendInput("\x1b[I");
        });
        stage.addEventListener("blur", () => {
          term.focused = false;
          term.dirty = true;
          if (term.focusReporting) sendInput("\x1b[O");
        });

        stage.addEventListener("keydown", async (e) => {
          // Ctrl+Shift+C => copy selection
          if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "c") {
            const sel = term.getSelectedText();
            if (sel) {
              e.preventDefault();
              try {
                await navigator.clipboard.writeText(sel);
                toast("Sélection copiée", "ok", 1400);
              } catch {}
            }
            return;
          }
          // Ctrl+Shift+V => paste
          if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "v") {
            e.preventDefault();
            doPaste();
            return;
          }
          // Allow browser DevTools on F12 and Command Palette on Ctrl+K only if not inside app?
          // Keep full shell compatibility: intercept Ctrl+K too inside focused terminal (bash kill-to-EOL!)
          if (e.key === "F12") return;

          const seqOut = term.keyToSequence(e);
          if (seqOut !== null) {
            e.preventDefault();
            e.stopPropagation();
            term.selection = null;
            term.viewOffset = 0;
            sendInput(seqOut);
          }
        });

        stage.addEventListener("paste", (e) => {
          const text = e.clipboardData?.getData("text");
          if (!text) return;
          e.preventDefault();
          sendPasted(text);
        });

        function sendPasted(text) {
          const normalized = text.replace(/\r?\n/g, "\r");
          sendInput(term.bracketedPaste ? `\x1b[200~${normalized}\x1b[201~` : normalized);
        }

        async function doPaste() {
          try {
            const text = await navigator.clipboard.readText();
            if (text) sendPasted(text);
            stage.focus();
          } catch {
            toast("Utilisez Ctrl+V dans le terminal", "info", 1800);
          }
        }

        // Mouse selection OR SGR/X10 mouse forwarding to TUI
        let dragging = false;
        let mousePressedBtn = null;
        let lastMouseCell = "";
        let lastHoverAt = 0;

        function mouseModBits(e) {
          return (e.shiftKey ? 4 : 0) + (e.altKey ? 8 : 0) + (e.ctrlKey ? 16 : 0);
        }

        function emitMouse(btnCode, col, row, release = false) {
          if (term.mouseSgr) {
            sendInput(`\x1b[<${btnCode};${col + 1};${row + 1}${release ? "m" : "M"}`);
          } else if (col < 223 && row < 223) {
            const code = release ? 3 : btnCode;
            sendInput(`\x1b[M${String.fromCharCode(32 + code, 33 + col, 33 + row)}`);
          }
        }

        stage.addEventListener("mousedown", (e) => {
          stage.focus();
          const { col, row } = term.cellFromMouseEvent(e);
          if (term.mouseMode && !e.shiftKey) {
            const btnCode = (e.button === 0 ? 0 : e.button === 1 ? 1 : 2) | mouseModBits(e);
            mousePressedBtn = btnCode;
            lastMouseCell = `${col},${row}`;
            emitMouse(btnCode, col, row, false);
            return;
          }
          dragging = true;
          term.selection = { startCol: col, startRow: row, endCol: col, endRow: row };
          term.dirty = true;
        });

        const onMouseMove = (e) => {
          if (dragging) {
            const { col, row } = term.cellFromMouseEvent(e);
            if (term.selection) {
              term.selection.endCol = col;
              term.selection.endRow = row;
              term.dirty = true;
            }
            return;
          }
          if (!term.mouseMode || e.shiftKey) return;
          if (mousePressedBtn !== null && (term.mouseMode === 1002 || term.mouseMode === 1003)) {
            const { col, row } = term.cellFromMouseEvent(e);
            const key = `${col},${row}`;
            if (key !== lastMouseCell) {
              lastMouseCell = key;
              emitMouse(mousePressedBtn | 32, col, row, false);
            }
          } else if (mousePressedBtn === null && term.mouseMode === 1003 && e.target === canvas) {
            const now = performance.now();
            if (now - lastHoverAt < 45) return;
            const { col, row } = term.cellFromMouseEvent(e);
            const key = `${col},${row}`;
            if (key !== lastMouseCell) {
              lastHoverAt = now;
              lastMouseCell = key;
              emitMouse(35 | mouseModBits(e), col, row, false);
            }
          }
        };

        const onMouseUp = (e) => {
          if (mousePressedBtn !== null) {
            const btn = mousePressedBtn;
            mousePressedBtn = null;
            lastMouseCell = "";
            if (term.mouseMode) {
              const { col, row } = term.cellFromMouseEvent(e);
              emitMouse(btn, col, row, true);
            }
            return;
          }
          if (!dragging) return;
          dragging = false;
          if (term.selection && term.selection.startCol === term.selection.endCol && term.selection.startRow === term.selection.endRow) {
            term.selection = null;
            term.dirty = true;
          }
        };

        window.addEventListener("mousemove", onMouseMove);
        window.addEventListener("mouseup", onMouseUp);

        stage.addEventListener(
          "wheel",
          (e) => {
            e.preventDefault();
            if (term.mouseMode && !e.shiftKey) {
              const { col, row } = term.cellFromMouseEvent(e);
              const btnCode = e.deltaY < 0 ? 64 : 65;
              if (term.mouseSgr) sendInput(`\x1b[<${btnCode};${col + 1};${row + 1}M`);
              else if (col < 223 && row < 223) sendInput(`\x1b[M${String.fromCharCode(32 + btnCode, 33 + col, 33 + row)}`);
              return;
            }
            term.scrollViewport(e.deltaY < 0 ? 3 : -3);
          },
          { passive: false }
        );

        // Toolbar button actions
        pasteBtn.addEventListener("click", doPaste);
        clearBtn.addEventListener("click", () => {
          sendInput("\x0c");
          stage.focus();
        });
        restartBtn.addEventListener("click", () => startSession());
        fsBtn.addEventListener("click", () => {
          fullscreen = !fullscreen;
          shellEl.classList.toggle("is-fullscreen", fullscreen);
          fsBtn.classList.toggle("is-active", fullscreen);
          fsBtn.innerHTML = fullscreen
            ? `${icon("minimize-2", 12)}<span>Réduire</span>`
            : `${icon("maximize-2", 12)}<span>Plein écran</span>`;
          stage.focus();
        });

        // Clean up when leaving the Shell page
        const unsubPage = window.SquadPanel.on("page:change", (nextPage) => {
          if (nextPage !== "web-shell-page" && !destroyed) {
            destroyed = true;
            unsubPage();
            window.removeEventListener("mousemove", onMouseMove);
            window.removeEventListener("mouseup", onMouseUp);
            ro.disconnect();
            term.destroy();
            closeCurrentSession();
          }
        });

        ctx.onNodeChange(() => {
          if (!destroyed) startSession();
        });

        startSession();
      },
    },
  ],
});
