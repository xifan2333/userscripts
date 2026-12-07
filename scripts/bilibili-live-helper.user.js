// ==UserScript==
// @name         B站推流码获取工具
// @namespace    https://github.com/smathsp
// @version      3.1.1
// @description  获取 B 站第三方推流码（RTMP/SRT），支持直播姬 APP 签名、标题/分区修改、房间状态、pixelcn 像素风界面
// @author       xifan
// @license      GPL-3.0
// @match        *://*.bilibili.com/*
// @icon         https://www.bilibili.com/favicon.ico
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_notification
// @grant        GM_cookie
// @grant        GM_info
// @connect      api.live.bilibili.com
// @connect      api.bilibili.com
// @connect      passport.bilibili.com
// @connect      bilibili.com
// @require      https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js
// @run-at       document-end
// @downloadURL  https://raw.githubusercontent.com/xifan2333/userscripts/main/scripts/bilibili-live-helper.user.js
// @updateURL    https://raw.githubusercontent.com/xifan2333/userscripts/main/scripts/bilibili-live-helper.user.js
// ==/UserScript==

/*
 * 接口与签名实现参考：
 *   - Rsplwe/bili-live-hime (GPL-3.0)：直播姬 appkey/sign 签名、startLive/updateRoom 参数
 *   - SocialSisterYi/bilibili-API-collect：接口字段说明
 * 界面：
 *   - pixelcn 0.4.0（像素风 CSS，Shadow DOM 隔离）：https://pixelcn.vercel.app
 *   - Pixelarticons 1.8.1（24x24 像素图标，内联 SVG）
 *   - Fusion Pixel 12px 字体（fontsource CDN）
 */

(function () {
  "use strict";

  /* ========================================================================
   * 常量
   * ===================================================================== */

  const STORAGE_KEYS = {
    LAST_ROOM_ID: "bili_last_roomid",
    DARK_MODE: "bili_dark_mode",
    IS_LIVE_STARTED: "isLiveStarted",
    STREAM_INFO: "streamInfo",
    LAST_GROUP_ID: "bili_last_groupid",
    LAST_AREA_ID: "bili_last_areaid",
    AREA_LIST: "bili_area_list",
    AREA_LIST_TIME: "bili_area_list_time",
    LAST_TITLE: "bili_last_title",
    VERSION_CACHE: "bili_livehime_version",
    PREV_ADDR: "bili_prev_rtmp_addr",
    PREV_CODE: "bili_prev_rtmp_code",
    PANEL_POS: "bili_panel_pos",
  };

  const API_BASE = "https://api.live.bilibili.com";
  const API = {
    AREA_LIST: `${API_BASE}/room/v1/Area/getList?show_pinyin=1`,
    ROOM_INFO: `${API_BASE}/room/v1/Room/get_info?room_id=`,
    ROOM_ID_BY_UID: `${API_BASE}/room/v2/Room/room_id_by_uid?uid=`,
    START_LIVE: `${API_BASE}/room/v1/Room/startLive`,
    STOP_LIVE: `${API_BASE}/room/v1/Room/stopLive`,
    UPDATE_ROOM: `${API_BASE}/room/v1/Room/update`,
    FACE_AUTH: `${API_BASE}/xlive/app-blink/v1/preLive/IsUserIdentifiedByFaceAuth`,
    LIVE_VERSION: `${API_BASE}/xlive/app-blink/v1/liveVersionInfo/getHomePageLiveVersion`,
    NAV: "https://api.bilibili.com/x/web-interface/nav",
    DANMU_INFO: `${API_BASE}/xlive/web-room/v1/index/getDanmuInfo`,
    ONLINE_RANK: `${API_BASE}/xlive/general-interface/v1/rank/queryContributionRank`,
    SEND_MSG: `${API_BASE}/msg/send`,
    ONLINE_GOLD_RANK: `${API_BASE}/xlive/general-interface/v1/rank/getOnlineGoldRank`,
  };

  // 直播姬 APP 签名常量（与 bili-live-hime 一致）
  const APP_KEY = "aae92bc66f3edfab";
  const APP_SECRET = "af125a0d5279fd576c1b4418a3e8276d";
  // 版本接口取不到时的兜底值
  const FALLBACK_VERSION = "7.63.0.10783";
  const FALLBACK_BUILD = "10783";

  // pixelcn 像素风 CSS（带 @layer base，只能放 Shadow DOM 里）
  const PIXELCN_CSS_URL =
    "https://cdn.jsdelivr.net/npm/pixelcn@0.4.0/dist/pixelcn.css";

  // Fusion Pixel 12px（fontsource CDN，全量字形含中文；@font-face 须声明在 document.head）
  const FONT_PROPORTIONAL_URL =
    "https://cdn.jsdelivr.net/npm/@fontsource/fusion-pixel-12px-proportional-sc@5.3.1/files/fusion-pixel-12px-proportional-sc-latin-400-normal.woff2";
  const FONT_MONO_URL =
    "https://cdn.jsdelivr.net/npm/@fontsource/fusion-pixel-12px-monospaced-sc@5.3.1/files/fusion-pixel-12px-monospaced-sc-latin-400-normal.woff2";

  const FALLBACK_SCRIPT_VERSION = "3.1.1";

  function scriptVersion() {
    try {
      return (
        (typeof GM_info !== "undefined" && GM_info.script && GM_info.script.version) ||
        FALLBACK_SCRIPT_VERSION
      );
    } catch (error) {
      return FALLBACK_SCRIPT_VERSION;
    }
  }

  const REQUEST_HEADERS = {
    accept: "application/json, text/plain, */*",
    "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
    "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
    origin: "https://link.bilibili.com",
    referer: "https://link.bilibili.com/p/center/index",
    "user-agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  };

  /* ========================================================================
   * MD5（仅用于直播姬签名，内联实现避免依赖外部 CDN）
   * ===================================================================== */

  const MD5 = (function () {
    const SHIFT = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14,
      20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16,
      23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10,
      15, 21, 6, 10, 15, 21,
    ];
    const TABLE = new Uint32Array(64);
    for (let i = 0; i < 64; i++) {
      TABLE[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;
    }

    function toHex(a, b, c, d) {
      const bytes = new Uint8Array(16);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, a, true);
      view.setUint32(4, b, true);
      view.setUint32(8, c, true);
      view.setUint32(12, d, true);
      let out = "";
      for (let i = 0; i < 16; i++) {
        out += bytes[i].toString(16).padStart(2, "0");
      }
      return out;
    }

    return function md5(input) {
      const src =
        typeof input === "string"
          ? new TextEncoder().encode(input)
          : new Uint8Array(input);
      const len = src.length;
      const bitLen = len * 8;
      const total = (((len + 8) >> 6) + 1) * 64;
      const buf = new Uint8Array(total);
      buf.set(src);
      buf[len] = 0x80;
      const view = new DataView(buf.buffer);
      view.setUint32(total - 8, bitLen >>> 0, true);
      view.setUint32(total - 4, Math.floor(bitLen / 4294967296), true);

      let a0 = 0x67452301;
      let b0 = 0xefcdab89;
      let c0 = 0x98badcfe;
      let d0 = 0x10325476;
      const m = new Uint32Array(16);

      for (let offset = 0; offset < total; offset += 64) {
        for (let i = 0; i < 16; i++) {
          m[i] = view.getUint32(offset + i * 4, true);
        }
        let a = a0;
        let b = b0;
        let c = c0;
        let d = d0;
        for (let i = 0; i < 64; i++) {
          let f;
          let g;
          if (i < 16) {
            f = (b & c) | (~b & d);
            g = i;
          } else if (i < 32) {
            f = (d & b) | (~d & c);
            g = (5 * i + 1) % 16;
          } else if (i < 48) {
            f = b ^ c ^ d;
            g = (3 * i + 5) % 16;
          } else {
            f = c ^ (b | ~d);
            g = (7 * i) % 16;
          }
          const sum = (a + f + TABLE[i] + m[g]) >>> 0;
          const rot = ((sum << SHIFT[i]) | (sum >>> (32 - SHIFT[i]))) >>> 0;
          a = d;
          d = c;
          c = b;
          b = (b + rot) >>> 0;
        }
        a0 = (a0 + a) >>> 0;
        b0 = (b0 + b) >>> 0;
        c0 = (c0 + c) >>> 0;
        d0 = (d0 + d) >>> 0;
      }
      return toHex(a0, b0, c0, d0);
    };
  })();

  // 直播姬 APP 签名：参数 + appkey 排序后拼接 sign
  function appSign(params) {
    const search = new URLSearchParams();
    Object.keys(params).forEach((key) => {
      const value = params[key];
      if (value === undefined || value === null) return;
      search.append(key, String(value));
    });
    search.append("appkey", APP_KEY);
    search.sort();
    const query = search.toString();
    return `${query}&sign=${MD5(query + APP_SECRET)}`;
  }

  /* ========================================================================
   * 像素图标（Pixelarticons 1.8.1，24x24 内联 SVG，MIT）
   * ===================================================================== */

  const ICON_PATHS = {
    "device-tv":
      "M2 20h20V6h-7V4h-2v2h-2V4H9v2H2v14zM9 4V2H7v2h2zm6 0h2V2h-2v2zm5 4v10H4V8h16z",
    "radio-signal":
      "M19 2h2v2h-2V2Zm2 14V4h2v12h-2Zm0 0v2h-2v-2h2ZM1 4h2v12H1V4Zm2 12h2v2H3v-2ZM3 4h2V2H3v2Zm2 2h2v8H5V6Zm2 8h2v2H7v-2Zm0-8h2V4H7v2Zm10 0h2v8h-2V6Zm0 0h-2V4h2v2Zm0 8v2h-2v-2h2Zm-6-7h4v6h-2v9h-2v-9H9V7h2Zm0 4h2V9h-2v2Z",
    play: "M10 20H8V4h2v2h2v3h2v2h2v2h-2v2h-2v3h-2v2z",
    stop: "M7 7h10v10H7z",
    sun: "M13 3h-2v2h2V3zm4 2h2v2h-2V5zm-6 6h2v2h-2v-2zm-8 0h2v2H3v-2zm18 0h-2v2h2v-2zM5 5h2v2H5V5zm14 14h-2v-2h2v2zm-8 2h2v-2h-2v2zm-4-2H5v-2h2v2zM9 7h6v2H9V7zm0 8H7V9h2v6zm0 0v2h6v-2h2V9h-2v6H9z",
    moon: "M6 2h8v2h-2v2h-2V4H6V2ZM4 6V4h2v2H4Zm0 10H2V6h2v10Zm2 2H4v-2h2v2Zm2 2H6v-2h2v2Zm10 0v2H8v-2h10Zm2-2v2h-2v-2h2Zm-2-4h2v4h2v-8h-2v2h-2v2Zm-6 0v2h6v-2h-6Zm-2-2h2v2h-2v-2Zm0 0V6H8v6h2Z",
    close:
      "M5 5h2v2H5V5zm4 4H7V7h2v2zm2 2H9V9h2v2zm2 0h-2v2H9v2H7v2H5v2h2v-2h2v-2h2v-2h2v2h2v2h2v2h2v-2h-2v-2h-2v-2h-2v-2zm2-2v2h-2V9h2zm2-2v2h-2V7h2zm0 0V5h2v2h-2z",
    copy: "M4 2h11v2H6v13H4V2zm4 4h12v16H8V6zm2 2v12h8V8h-8z",
    check:
      "M18 6h2v2h-2V6zm-2 4V8h2v2h-2zm-2 2v-2h2v2h-2zm-2 2h2v-2h-2v2zm-2 2h2v-2h-2v2zm-2 0v2h2v-2H8zm-2-2h2v2H6v-2zm0 0H4v-2h2v2z",
    lock: "M15 2H9v2H7v4H4v14h16V8h-3V4h-2V2zm0 2v4H9V4h6zm-6 6h9v10H6V10h3zm4 3h-2v4h2v-4z",
    edit: "M18 2h-2v2h-2v2h-2v2h-2v2H8v2H6v2H4v2H2v6h6v-2h2v-2h2v-2h2v-2h2v-2h2v-2h2V8h2V6h-2V4h-2V2zm0 8h-2v2h-2v2h-2v2h-2v2H8v-2H6v-2h2v-2h2v-2h2V8h2V6h2v2h2v2zM6 16H4v4h4v-2H6v-2z",
    reload:
      "M16 2h-2v2h2v2H4v2H2v5h2V8h12v2h-2v2h2v-2h2V8h2V6h-2V4h-2V2zM6 20h2v2h2v-2H8v-2h12v-2h2v-5h-2v5H8v-2h2v-2H8v2H6v2H4v2h2v2z",
    eye: "M8 6h8v2H8V6zm-4 4V8h4v2H4zm-2 2v-2h2v2H2zm0 2v-2H0v2h2zm2 2H2v-2h2v2zm4 2H4v-2h4v2zm8 0v2H8v-2h8zm4-2v2h-4v-2h4zm2-2v2h-2v-2h2zm0-2h2v2h-2v-2zm-2-2h2v2h-2v-2zm0 0V8h-4v2h4zm-10 1h4v4h-4v-4z",
    "eye-closed":
      "M0 7h2v2H0V7zm4 4H2V9h2v2zm4 2v-2H4v2H2v2h2v-2h4zm8 0H8v2H6v2h2v-2h8v2h2v-2h-2v-2zm4-2h-4v2h4v2h2v-2h-2v-2zm2-2v2h-2V9h2zm0 0V7h2v2h-2z",
    "warning-box":
      "M3 3h16v2H5v14h14v2H3V3zm18 0h-2v18h2V3zM11 15h2v2h-2v-2zm2-8h-2v6h2V7z",
    "info-box": "M3 3h2v18H3V3zm16 0H5v2h14v14H5v2h16V3h-2zm-8 6h2V7h-2v2zm2 8h-2v-6h2v6z",
    heart:
      "M9 2H5v2H3v2H1v6h2v2h2v2h2v2h2v2h2v-2h2v-2h2v-2h2v-2h2v-2h2V6h-2V4h-2V2h-4v2h-2v2h-2V4H9V2zm0 2v2h2v2h2V6h2V4h4v2h2v6h-2v2h-2v2h-2v2h-2v2h-2v-2H9v-2H7v-2H5v-2H3V6h2V4h4z",
    "chevron-down":
      "M7 8H5v2h2v2h2v2h2v2h2v-2h2v-2h2v-2h2V8h-2v2h-2v2h-2v2h-2v-2H9v-2H7V8z",
  };

  function icon(name, size = 16) {
    const d = ICON_PATHS[name] || "";
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  }

  // select 下拉箭头（chevron-down，CSS mask 用，颜色跟随 currentColor）
  const CHEVRON_MASK_URL =
    "url(\"data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M7 8H5v2h2v2h2v2h2v2h2v-2h2v-2h2v-2h2V8h-2v2h-2v2h-2v2h-2v-2H9v-2H7V8z'/%3E%3C/svg%3E\")";

  /* ========================================================================
   * 字体（@font-face 声明在 document.head，Shadow DOM 里声明不可靠）
   * ===================================================================== */

  function insertFontFace() {
    if (document.getElementById("blh-font-face")) return;
    const style = document.createElement("style");
    style.id = "blh-font-face";
    style.textContent = `
      @font-face {
        font-family: "Fusion Pixel 12px Proportional SC";
        src: url("${FONT_PROPORTIONAL_URL}") format("woff2");
        font-weight: 400;
        font-style: normal;
        font-display: swap;
      }
      @font-face {
        font-family: "Fusion Pixel 12px Monospaced SC";
        src: url("${FONT_MONO_URL}") format("woff2");
        font-weight: 400;
        font-style: normal;
        font-display: swap;
      }
    `;
    document.head.appendChild(style);
  }

  /* ========================================================================
   * Shadow DOM 内自定义样式（pixelcn.css 通过 <link> 另载）
   * ===================================================================== */

  const SHADOW_CSS = `
    .blh-root {
      --blh-font: "Fusion Pixel 12px Proportional SC", "Fusion Pixel 12px Monospaced SC",
        "Zpix", ui-monospace, "Microsoft YaHei", monospace;
      --blh-mono: "Fusion Pixel 12px Monospaced SC", "Fusion Pixel 12px Proportional SC",
        ui-monospace, monospace;
      font-family: var(--blh-font);
      font-synthesis: none;
      font-size: 12px;
      line-height: 1.6;
      color: var(--foreground);
      text-rendering: geometricPrecision;
    }
    .blh-root *, .blh-root *::before, .blh-root *::after { box-sizing: border-box; }
    .blh-root svg { display: inline-block; vertical-align: -2px; }

    /* ---------- 悬浮按钮 ---------- */
    .blh-fab {
      position: fixed;
      right: 20px;
      bottom: 20px;
      z-index: 99998;
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--primary);
      color: var(--primary-foreground);
      cursor: pointer;
      user-select: none;
    }
    .blh-fab:active { transform: translate(2px, 2px); box-shadow: none; }
    .blh-fab-dot {
      position: absolute;
      top: -4px;
      right: -4px;
      width: 10px;
      height: 10px;
      background: #3fbf5f;
      border: 2px solid var(--foreground);
      display: none;
    }
    .blh-fab-dot.blh-on { display: block; }

    /* ---------- 主面板 ---------- */
    .blh-panel {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 99999;
      width: 360px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 40px);
      display: flex;
      flex-direction: column;
      background: var(--card);
      color: var(--card-foreground);
      /* pixel-raised 的投影 reach 约 2~4px，fixed 元素不会被裁切 */
    }
    .blh-titlebar {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 6px 8px;
      background: var(--primary);
      color: var(--primary-foreground);
      cursor: move;
      user-select: none;
      font-size: 14px;
      letter-spacing: 1px;
    }
    .blh-titlebar .blh-ver {
      font-size: 12px;
      padding: 0 4px;
      border: 2px solid currentColor;
      line-height: 1.3;
      opacity: 0.85;
    }
    .blh-titlebar-actions { margin-left: auto; display: flex; gap: 4px; }
    .blh-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 24px;
      padding: 0;
      background: transparent;
      color: inherit;
      border: 2px solid transparent;
      cursor: pointer;
    }
    .blh-icon-btn:hover { border-color: currentColor; background: rgba(0, 0, 0, 0.15); }

    /* ---------- Tabs ---------- */
    .blh-tabs { display: flex; background: var(--muted); }
    .blh-tab {
      flex: 1;
      padding: 6px 4px;
      text-align: center;
      font-size: 12px;
      color: var(--muted-foreground);
      background: transparent;
      border: none;
      border-bottom: 3px solid transparent;
      cursor: pointer;
      font-family: var(--blh-font);
      font-synthesis: none;
    }
    .blh-tab.blh-active {
      color: var(--foreground);
      background: var(--card);
      border-bottom-color: var(--primary);
    }

    /* ---------- 状态区 ---------- */
    .blh-status {
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 8px;
      margin-bottom: 0;
      padding: 5px 8px;
      background: var(--muted);
      color: var(--muted-foreground);
      font-size: 12px;
      min-height: 30px;
    }
    .blh-badge {
      flex: 0 0 auto;
      padding: 1px 6px;
      font-size: 12px;
      letter-spacing: 1px;
      border: 2px solid var(--foreground);
      background: var(--secondary);
      color: var(--secondary-foreground);
    }
    .blh-badge.blh-onair { background: var(--destructive); color: var(--destructive-foreground); }
    .blh-status-text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .blh-status .blh-icon-btn { width: 22px; height: 22px; color: var(--foreground); }
    .blh-status .blh-icon-btn:hover { border-color: var(--foreground); }

    /* ---------- 消息条 ---------- */
    .blh-notice {
      display: none;
      margin: 6px 8px 0;
      padding: 5px 8px;
      border: 2px solid var(--foreground);
      font-size: 12px;
      line-height: 1.5;
    }
    .blh-notice.blh-show { display: flex; gap: 5px; align-items: flex-start; }
    .blh-notice.blh-ok { background: var(--accent); color: var(--accent-foreground); }
    .blh-notice.blh-err { background: var(--destructive); color: var(--destructive-foreground); }
    .blh-notice.blh-info { background: var(--secondary); color: var(--secondary-foreground); }
    .blh-notice svg { flex: 0 0 auto; margin-top: 2px; }

    /* ---------- 主体 ---------- */
    .blh-body { padding: 8px; overflow-y: auto; }
    .blh-body::-webkit-scrollbar { width: 10px; }
    .blh-body::-webkit-scrollbar-track { background: var(--muted); }
    .blh-body::-webkit-scrollbar-thumb { background: var(--primary); border: 2px solid var(--foreground); }

    .blh-field { display: flex; flex-direction: column; gap: 3px; margin-bottom: 8px; }
    .blh-field:last-child { margin-bottom: 0; }
    .blh-label { color: var(--muted-foreground); font-size: 12px; display: flex; align-items: center; gap: 4px; }
    .blh-row { display: flex; gap: 6px; align-items: stretch; }
    .blh-row > .blh-input, .blh-row > .blh-select-wrap { flex: 1; min-width: 0; }

    .blh-input {
      width: 100%;
      padding: 5px 7px;
      font-family: var(--blh-mono);
      font-synthesis: none;
      font-size: 12px;
      color: var(--foreground);
      background: var(--background);
      border: 2px solid var(--border);
      border-radius: 0;
      outline: none;
      box-shadow: inset 2px 2px 0 var(--muted);
    }
    .blh-input:focus { border-color: var(--ring); }
    .blh-input[readonly] { color: var(--muted-foreground); }
    .blh-input::placeholder { color: var(--muted-foreground); opacity: 0.7; }

    .blh-select-wrap { position: relative; }
    .blh-select-wrap::after {
      content: "";
      position: absolute;
      right: 8px;
      top: 50%;
      width: 12px;
      height: 12px;
      transform: translateY(-50%);
      background: currentColor;
      -webkit-mask: ${CHEVRON_MASK_URL} no-repeat center / contain;
      mask: ${CHEVRON_MASK_URL} no-repeat center / contain;
      pointer-events: none;
    }
    .blh-select {
      width: 100%;
      padding: 5px 24px 5px 7px;
      font-family: var(--blh-font);
      font-synthesis: none;
      font-size: 12px;
      color: var(--foreground);
      background: var(--background);
      border: 2px solid var(--border);
      border-radius: 0;
      outline: none;
      appearance: none;
      -webkit-appearance: none;
      box-shadow: inset 2px 2px 0 var(--muted);
    }
    .blh-select:focus { border-color: var(--ring); }
    .blh-select option { background: var(--background); color: var(--foreground); }

    /* ---------- 按钮 ---------- */
    .blh-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px 10px;
      font-family: var(--blh-font);
      font-synthesis: none;
      font-size: 12px;
      letter-spacing: 0.5px;
      cursor: pointer;
      user-select: none;
      white-space: nowrap;
    }
    .blh-btn.tone-primary { background: var(--primary); color: var(--primary-foreground); }
    .blh-btn.tone-secondary { background: var(--secondary); color: var(--secondary-foreground); }
    .blh-btn.tone-destructive { background: var(--destructive); color: var(--destructive-foreground); }
    .blh-btn:active:not(:disabled) { transform: translate(2px, 2px); box-shadow: none; }
    .blh-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .blh-btn.wide { width: 100%; }
    .blh-btn.half { flex: 1; }
    .blh-btn.sm { padding: 4px 6px; }
    .blh-btn-row { display: flex; gap: 6px; margin-bottom: 8px; }
    .blh-btn-row:last-child { margin-bottom: 0; }

    /* ---------- 推流信息 / 凭证 ---------- */
    .blh-block {
      margin-top: 8px;
      padding: 8px;
      background: var(--background);
    }
    .blh-block-title {
      display: flex;
      align-items: center;
      gap: 5px;
      margin: 0 0 6px;
      font-size: 12px;
      letter-spacing: 1px;
      color: var(--foreground);
    }
    .blh-block-title::after {
      content: "";
      flex: 1;
      height: 2px;
      background: repeating-linear-gradient(90deg, var(--border) 0 3px, transparent 3px 6px);
    }
    .blh-proto-tabs { display: flex; gap: 6px; margin-bottom: 6px; }
    .blh-proto-tab {
      flex: 1;
      padding: 3px 4px;
      font-size: 12px;
      font-family: var(--blh-mono);
      text-align: center;
      cursor: pointer;
      border: 2px solid var(--border);
      background: var(--muted);
      color: var(--muted-foreground);
    }
    .blh-proto-tab.blh-active {
      background: var(--primary);
      color: var(--primary-foreground);
      border-color: var(--foreground);
    }
    .blh-secret-row { display: flex; gap: 6px; align-items: stretch; margin-bottom: 6px; }
    .blh-secret-row > .blh-input { flex: 1; min-width: 0; }

    .blh-tip {
      display: flex;
      gap: 5px;
      align-items: flex-start;
      margin-top: 6px;
      padding: 6px 7px;
      border: 2px solid var(--foreground);
      font-size: 12px;
      line-height: 1.6;
    }
    .blh-tip svg { flex: 0 0 auto; margin-top: 2px; }
    .blh-tip.warn { background: var(--destructive); color: var(--destructive-foreground); }
    .blh-tip.info { background: var(--secondary); color: var(--secondary-foreground); }
    .blh-tip-body { flex: 1; min-width: 0; }

    /* ---------- 二维码弹窗 ---------- */
    .blh-qr-overlay {
      position: fixed;
      inset: 0;
      z-index: 100001;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(0, 0, 0, 0.6);
    }
    .blh-qr-card {
      width: 300px;
      max-width: 92vw;
      padding: 14px;
      text-align: center;
      background: var(--popover);
      color: var(--popover-foreground);
    }
    .blh-qr-card h3 {
      margin: 0 0 6px;
      font-size: 16px;
      letter-spacing: 1px;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
    }
    .blh-qr-card p { margin: 0 0 10px; font-size: 12px; color: var(--muted-foreground); }
    .blh-qr-box {
      display: flex;
      align-items: center;
      justify-content: center;
      margin: 8px auto;
      padding: 8px;
      width: 216px;
      height: 216px;
      background: #fff;
      border: 2px solid var(--foreground);
    }
    .blh-qr-box a { color: var(--primary); word-break: break-all; font-size: 12px; }
    .blh-qr-count { font-size: 12px; color: var(--muted-foreground); margin-bottom: 8px; font-family: var(--blh-mono); }

    /* ---------- 观众 / 弹幕 ---------- */
    .blh-aud-section { margin-bottom: 10px; }
    .blh-aud-section:last-child { margin-bottom: 0; }
    .blh-aud-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-bottom: 4px;
      font-size: 12px;
      color: var(--muted-foreground);
    }
    .blh-aud-list, .blh-dm-list { overflow-y: auto; padding: 4px 6px; font-size: 12px; line-height: 1.7; }
    .blh-aud-list { max-height: 150px; min-height: 40px; }
    .blh-dm-list { height: 200px; }
    .blh-aud-item { display: flex; gap: 6px; align-items: baseline; }
    .blh-aud-rank { flex: 0 0 22px; color: var(--muted-foreground); font-family: var(--blh-mono); }
    .blh-aud-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .blh-aud-score { color: var(--muted-foreground); font-family: var(--blh-mono); }
    .blh-aud-empty { color: var(--muted-foreground); }
    .blh-dm-line { word-break: break-all; }
    .blh-dm-name { color: var(--primary); }
    .blh-dm-line.sys { color: var(--muted-foreground); }
    .blh-dm-line.gift .blh-dm-name { color: var(--destructive); }

    .blh-dm-line.clickable { cursor: pointer; }
    .blh-dm-line.clickable:hover { background: var(--muted); }
    .blh-reply-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      margin-top: 6px;
      padding: 2px 6px;
      border: 2px solid var(--foreground);
      background: var(--secondary);
      color: var(--secondary-foreground);
      font-size: 12px;
    }
    .blh-reply-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* ---------- 确认弹窗 ---------- */
    .blh-confirm-card { width: 280px; }
    .blh-confirm-card .blh-confirm-body { margin: 0 0 12px; font-size: 14px; line-height: 1.5; color: var(--popover-foreground); }
    .blh-confirm-card .blh-confirm-room { font-family: var(--blh-mono); color: var(--destructive); }

    [hidden] { display: none !important; }
  `;

  /* ========================================================================
   * 通用工具
   * ===================================================================== */

  function gmRequest(options) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        timeout: 20000,
        ...options,
        onload: resolve,
        onerror: reject,
        ontimeout: () => reject(new Error("请求超时")),
        onabort: () => reject(new Error("请求已取消")),
      });
    });
  }

  async function biliApi(url, options = {}) {
    const { method = "GET", data = null, signed = false, headers = null } = options;
    const request = { method, url, headers: { ...REQUEST_HEADERS, ...(headers || {}) } };
    if (data) {
      request.data = signed ? appSign(data) : new URLSearchParams(data).toString();
    }
    const response = await gmRequest(request);
    try {
      return JSON.parse(response.responseText);
    } catch (error) {
      throw new Error("接口响应解析失败");
    }
  }

  function notify(text, isError = false) {
    try {
      GM_notification({
        text,
        title: isError ? "出错啦" : "B站推流码获取工具",
        timeout: 4000,
      });
    } catch (error) {
      /* 通知失败不影响主流程 */
    }
  }

  function getCookie(name) {
    return new Promise((resolve) => {
      if (typeof GM_cookie === "function") {
        GM_cookie("list", { url: "https://www.bilibili.com", name }, (list, error) => {
          if (!error && list && list.length > 0) {
            resolve(list[0].value);
            return;
          }
          resolve(readDocumentCookie(name));
        });
        return;
      }
      resolve(readDocumentCookie(name));
    });
  }

  function readDocumentCookie(name) {
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
    return match ? decodeURIComponent(match[1]) : null;
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        }[char])
    );
  }

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.keys(props).forEach((key) => {
      const value = props[key];
      if (value === undefined || value === null) return;
      if (key === "class") node.className = value;
      else if (key === "html") node.innerHTML = value;
      else if (key === "text") node.textContent = value;
      else if (key === "style") node.style.cssText = value;
      else if (key.startsWith("on")) node[key] = value;
      else if (key.startsWith("data-")) node.setAttribute(key, value);
      else node[key] = value;
    });
    (Array.isArray(children) ? children : [children]).forEach((child) => {
      if (!child) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  /* ========================================================================
   * 全局状态
   * ===================================================================== */

  let host = null; // #bili-live-helper-host
  let shadow = null;
  let rootEl = null; // .blh-root（pixelcn 属性挂这里）
  let panelEl = null;
  let fabEl = null;
  let fabDotEl = null;
  let noticeEl = null;

  let roomId = "";
  let csrf = "";
  let isLiveStarted = GM_getValue(STORAGE_KEYS.IS_LIVE_STARTED, false);
  let streamInfo = GM_getValue(STORAGE_KEYS.STREAM_INFO, null);
  let areaList = null;
  let startLiveButton = null;
  let stopLiveButton = null;
  let faceAuthCancelled = false;

  const $ = (selector) => (shadow ? shadow.querySelector(selector) : null);

  /* ========================================================================
   * Shadow DOM 骨架
   * ===================================================================== */

  function init() {
    try {
      insertFontFace();
      buildShadow();
      restoreLiveState();
    } catch (error) {
      console.error("[BiliLive] 初始化失败:", error);
    }
  }

  function buildShadow() {
    if (host && document.body.contains(host)) return;
    removeHost();

    host = el("div", { id: "bili-live-helper-host" });
    shadow = host.attachShadow({ mode: "open" });

    const link = el("link", { rel: "stylesheet", href: PIXELCN_CSS_URL });
    const style = el("style", { text: SHADOW_CSS });
    shadow.appendChild(link);
    shadow.appendChild(style);

    rootEl = el("div", { class: "blh-root" });
    rootEl.setAttribute("data-theme", "nintendo");
    rootEl.setAttribute("data-size", "32");
    rootEl.setAttribute("data-radius", "sm");
    rootEl.setAttribute("data-shading", "bevel");
    rootEl.setAttribute("data-border", "solid");
    applyColorMode(GM_getValue(STORAGE_KEYS.DARK_MODE, false));

    fabEl = createFab();
    panelEl = createPanel();
    rootEl.appendChild(fabEl);
    rootEl.appendChild(panelEl);

    shadow.appendChild(rootEl);
    document.body.appendChild(host);

    setupClickOutsideHandler();
    loadAreaList();
  }

  function removeHost() {
    const old = document.getElementById("bili-live-helper-host");
    if (old) old.remove();
    host = null;
    shadow = null;
    rootEl = null;
    panelEl = null;
    fabEl = null;
    fabDotEl = null;
    noticeEl = null;
    startLiveButton = null;
    stopLiveButton = null;
  }

  function createFab() {
    fabDotEl = el("span", { class: `blh-fab-dot${isLiveStarted ? " blh-on" : ""}` });
    const fab = el("div", {
      class: "blh-fab pixel-raised pixel-tone-primary",
      title: "哔哩推流台",
      html: icon("device-tv", 24),
      onclick: togglePanel,
    });
    fab.appendChild(fabDotEl);
    return fab;
  }

  /* ========================================================================
   * 面板
   * ===================================================================== */

  function createPanel() {
    const panel = el("div", { class: "blh-panel pixel-raised", hidden: true });

    // 位置记忆
    const savedPos = GM_getValue(STORAGE_KEYS.PANEL_POS);
    if (savedPos && savedPos.left && savedPos.top) {
      panel.style.left = savedPos.left;
      panel.style.top = savedPos.top;
      panel.style.right = "auto";
    }

    panel.appendChild(createTitlebar(panel));
    panel.appendChild(createTabs());

    // 状态区
    const statusBar = el("div", { class: "blh-status pixel-sunken" }, [
      el("span", { class: "blh-badge", id: "blh-live-badge", text: "STANDBY" }),
      el("span", { class: "blh-status-text", id: "blh-status-text", text: "未获取房间信息" }),
      el("button", {
        class: "blh-icon-btn",
        type: "button",
        title: "刷新房间状态",
        html: icon("reload", 14),
        onclick: () => refreshRoomStatus(true),
      }),
    ]);
    panel.appendChild(statusBar);

    // 消息条
    noticeEl = el("div", { class: "blh-notice", id: "blh-notice" });
    panel.appendChild(noticeEl);

    // Tab 内容
    const body = el("div", { class: "blh-body" });
    body.appendChild(createConsoleTab());
    body.appendChild(createAudienceTab());
    body.appendChild(createAccountTab());
    panel.appendChild(body);

    makeDraggable(panel, panel.querySelector(".blh-titlebar"));
    return panel;
  }

  function createTitlebar(panel) {
    const modeButton = el("button", {
      class: "blh-icon-btn",
      type: "button",
      title: "切换亮/暗模式",
      onclick: () => {
        const next = !GM_getValue(STORAGE_KEYS.DARK_MODE, false);
        GM_setValue(STORAGE_KEYS.DARK_MODE, next);
        applyColorMode(next);
        renderModeButton(modeButton, next);
      },
    });
    renderModeButton(modeButton, GM_getValue(STORAGE_KEYS.DARK_MODE, false));

    const closeButton = el("button", {
      class: "blh-icon-btn",
      type: "button",
      title: "关闭面板",
      html: icon("close", 14),
      onclick: hidePanel,
    });

    return el("div", { class: "blh-titlebar" }, [
      el("span", { html: icon("device-tv", 16) }),
      el("span", { text: "哔哩推流台" }),
      el("span", { class: "blh-ver", text: `v${scriptVersion()}` }),
      el("div", { class: "blh-titlebar-actions" }, [modeButton, closeButton]),
    ]);
  }

  function renderModeButton(button, isDark) {
    button.innerHTML = icon(isDark ? "sun" : "moon", 14);
    button.title = isDark ? "切换为亮色模式" : "切换为暗色模式";
  }

  function applyColorMode(isDark) {
    if (!rootEl) return;
    // pixelcn：无 data-mode = 暗色主题，data-mode="light" = 亮色
    if (isDark) rootEl.removeAttribute("data-mode");
    else rootEl.setAttribute("data-mode", "light");
  }

  function createTabs() {
    const tabConsole = el("button", {
      class: "blh-tab blh-active",
      type: "button",
      text: "推流控制台",
      onclick: () => switchTab("console"),
    });
    const tabAccount = el("button", {
      class: "blh-tab",
      type: "button",
      text: "账号凭证",
      onclick: () => switchTab("account"),
    });
    const tabAudience = el("button", {
      class: "blh-tab",
      type: "button",
      text: "观众弹幕",
      onclick: () => switchTab("audience"),
    });
    const bar = el("div", { class: "blh-tabs" }, [tabConsole, tabAudience, tabAccount]);
    bar._tabs = { console: tabConsole, audience: tabAudience, account: tabAccount };
    return bar;
  }

  function switchTab(name) {
    const tabs = $(".blh-tabs")._tabs;
    Object.keys(tabs).forEach((key) => {
      tabs[key].classList.toggle("blh-active", key === name);
      $(`#blh-tab-${key}`).hidden = key !== name;
    });
    if (name === "account") loadAndRenderCookies();
    if (name === "audience") startAudienceAutoRefresh();
  }

  /* ---------- 推流控制台 Tab ---------- */

  function createConsoleTab() {
    const tab = el("div", { id: "blh-tab-console" });
    tab.appendChild(createRoomIdField());
    tab.appendChild(createAreaField());
    tab.appendChild(createTitleField());
    tab.appendChild(createActionButtons());
    tab.appendChild(el("div", { id: "blh-stream-info", hidden: true }));
    return tab;
  }

  function createRoomIdField() {
    const input = el("input", {
      class: "blh-input",
      id: "blh-room-id",
      type: "text",
      placeholder: "请输入房间ID",
      onblur: () => {
        const value = input.value.trim();
        GM_setValue(STORAGE_KEYS.LAST_ROOM_ID, value);
        roomId = value;
        updateButtonsForLive(isLiveStarted);
        refreshRoomStatus();
      },
    });

    const autoFillButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "按当前登录账号自动获取房间号",
      html: `${icon("reload", 12)}<span>自动获取</span>`,
      onclick: () => autoFillRoomIdByAccount(autoFillButton),
    });

    return el("div", { class: "blh-field" }, [
      el("label", { class: "blh-label", text: "房间ID" }),
      el("div", { class: "blh-row" }, [input, autoFillButton]),
    ]);
  }

  function createAreaField() {
    const groupSelect = el("select", {
      class: "blh-select",
      id: "blh-area-group",
      onchange: () => {
        const index = Number(groupSelect.selectedOptions[0]?.dataset.index || 0);
        GM_setValue(STORAGE_KEYS.LAST_GROUP_ID, groupSelect.value);
        fillAreaOptions(index);
      },
    });
    const areaSelect = el("select", {
      class: "blh-select",
      id: "blh-area",
      onchange: () => GM_setValue(STORAGE_KEYS.LAST_AREA_ID, areaSelect.value),
    });
    const loading = el("div", {
      class: "blh-label",
      id: "blh-area-loading",
      text: "正在加载分区列表…",
    });

    const updateButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      id: "blh-update-area",
      hidden: true,
      html: `${icon("edit", 12)}<span>更新分区</span>`,
      onclick: editLiveArea,
    });

    return el("div", { class: "blh-field" }, [
      el("label", { class: "blh-label", text: "直播分区" }),
      el("div", { class: "blh-select-wrap" }, [groupSelect]),
      el("div", { class: "blh-row" }, [
        el("div", { class: "blh-select-wrap" }, [areaSelect]),
        updateButton,
      ]),
      loading,
    ]);
  }

  function createTitleField() {
    const input = el("input", {
      class: "blh-input",
      id: "blh-title",
      type: "text",
      placeholder: "请输入直播标题",
      onblur: () => GM_setValue(STORAGE_KEYS.LAST_TITLE, input.value.trim()),
    });
    const updateButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      id: "blh-update-title",
      hidden: true,
      html: `${icon("edit", 12)}<span>更新标题</span>`,
      onclick: editLiveTitle,
    });
    return el("div", { class: "blh-field" }, [
      el("label", { class: "blh-label", text: "直播标题" }),
      el("div", { class: "blh-row" }, [input, updateButton]),
    ]);
  }

  function createActionButtons() {
    startLiveButton = el("button", {
      class: "blh-btn half tone-primary pixel-raised pixel-tone-primary",
      type: "button",
      html: `${icon("play", 14)}<span>获取推流并开播</span>`,
      onclick: startLive,
    });
    stopLiveButton = el("button", {
      class: "blh-btn half tone-destructive pixel-raised pixel-tone-destructive",
      type: "button",
      disabled: true,
      html: `${icon("stop", 14)}<span>结束直播</span>`,
      onclick: stopLive,
    });
    return el("div", { class: "blh-btn-row", style: "margin-top:10px" }, [
      startLiveButton,
      stopLiveButton,
    ]);
  }

  /* ---------- 账号凭证 Tab ---------- */

  function createAccountTab() {
    const tab = el("div", { id: "blh-tab-account", hidden: true });
    tab.appendChild(el("div", { id: "blh-cookie-list" }));
    return tab;
  }

  async function loadAndRenderCookies() {
    const list = $("#blh-cookie-list");
    if (!list) return;
    list.innerHTML = `<div class="blh-label">正在读取 Cookies…</div>`;
    const names = ["buvid3", "SESSDATA", "bili_jct"];
    const values = {};
    for (const name of names) {
      values[name] = await getCookie(name);
    }
    const missing = names.filter((name) => !values[name]);
    if (missing.length > 0) {
      list.innerHTML = `
        <div class="blh-tip warn" style="margin-top:0">
          ${icon("warning-box", 14)}
          <div class="blh-tip-body">缺少 Cookie：${escapeHtml(missing.join("、"))}<br>请先登录 B 站后重试。</div>
        </div>`;
      return;
    }
    list.innerHTML = "";
    const cookieString = names.map((name) => `${name}=${values[name]}`).join("; ");
    list.appendChild(createSecretRow("Cookie（buvid3; SESSDATA; bili_jct）", cookieString));
  }

  function createSecretRow(label, value) {
    const input = el("input", {
      class: "blh-input",
      type: "password",
      readonly: true,
      value,
      title: label,
    });
    const eyeButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "显示/隐藏",
      html: icon("eye", 12),
      onclick: () => {
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        eyeButton.innerHTML = icon(show ? "eye-closed" : "eye", 12);
      },
    });
    const copyButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: `复制 ${label}`,
      html: icon("copy", 12),
      onclick: () => copyWithButton(value, copyButton),
    });
    return el("div", { class: "blh-field" }, [
      el("label", { class: "blh-label", html: `${icon("lock", 12)}<span>${escapeHtml(label)}</span>` }),
      el("div", { class: "blh-secret-row" }, [input, eyeButton, copyButton]),
    ]);
  }

  /* ========================================================================
   * 在线观众（高能榜）/ 实时弹幕（WebSocket）
   * ===================================================================== */

  const LIVE_WEB_HEADERS = {
    origin: "https://live.bilibili.com",
    referer: "https://live.bilibili.com/",
  };
  const WBI_MIXIN_TAB = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
    33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61,
    26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36,
    20, 34, 44, 52,
  ];
  const DANMAKU_MAX = 200;
  let wbiKeys = null;
  let danmakuWs = null;
  let danmakuHeartbeat = null;
  let danmakuWanted = false;
  let audienceTimer = null;
  let danmakuRoomId = 0; // 弹幕连接用的真实房间号（发送弹幕时复用）
  let replyTarget = null; // { uid, name, dmid }

  async function getWbiKeys() {
    if (wbiKeys && Date.now() - wbiKeys.ts < 60 * 60 * 1000) return wbiKeys;
    const nav = await biliApi(API.NAV);
    const img = nav?.data?.wbi_img;
    if (!img?.img_url || !img?.sub_url) throw new Error("无法获取 WBI 密钥");
    const keyOf = (url) => url.slice(url.lastIndexOf("/") + 1, url.lastIndexOf("."));
    wbiKeys = { img: keyOf(img.img_url), sub: keyOf(img.sub_url), ts: Date.now() };
    return wbiKeys;
  }

  // WBI 签名（与 bili-live-hime 的 encWbi 一致），返回带 w_rid 的 query 串
  async function encWbi(params) {
    const { img, sub } = await getWbiKeys();
    const raw = img + sub;
    const mixin = WBI_MIXIN_TAB.map((n) => raw[n]).join("").slice(0, 32);
    const all = { ...params, wts: Math.round(Date.now() / 1000) };
    const query = Object.keys(all)
      .sort()
      .map((key) => {
        const value = String(all[key]).replace(/[!'()*]/g, "");
        return `${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
      })
      .join("&");
    return `${query}&w_rid=${MD5(query + mixin)}`;
  }

  function currentRoomTarget() {
    return $("#blh-room-id")?.value.trim() || String(roomId || "");
  }

  function createAudienceTab() {
    const tab = el("div", { id: "blh-tab-audience", hidden: true });

    const refreshBtn = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "刷新在线观众",
      html: icon("reload", 12),
      onclick: () => refreshOnlineRank(),
    });
    tab.appendChild(
      el("div", { class: "blh-aud-section" }, [
        el("div", { class: "blh-aud-head" }, [
          el("span", { id: "blh-aud-title", text: "在线观众" }),
          refreshBtn,
        ]),
        el("div", { class: "blh-aud-list pixel-sunken", id: "blh-aud-list", text: "点击右上角刷新" }),
      ])
    );

    const dmBtn = el("button", {
      class: "blh-btn sm tone-primary pixel-raised pixel-tone-primary",
      type: "button",
      id: "blh-dm-btn",
      html: `${icon("play", 12)}<span>连接弹幕</span>`,
      onclick: toggleDanmaku,
    });
    tab.appendChild(
      el("div", { class: "blh-aud-section" }, [
        el("div", { class: "blh-aud-head" }, [
          el("span", { id: "blh-dm-status", text: "实时弹幕 · 未连接" }),
          dmBtn,
        ]),
        el("div", { class: "blh-dm-list pixel-sunken", id: "blh-dm-list" }),
        ...createReplyComposer(),
      ])
    );
    return tab;
  }

  // 回复 / 发送弹幕输入区：返回 [回复提示条, 输入行]
  function createReplyComposer() {
    const label = el("span", { class: "blh-reply-label", id: "blh-reply-label" });
    const clear = el("button", {
      class: "blh-icon-btn",
      type: "button",
      title: "取消回复",
      html: icon("close", 12),
      onclick: () => setReplyTarget(null),
    });
    const bar = el("div", { class: "blh-reply-bar", id: "blh-reply-bar", hidden: true }, [label, clear]);

    // 输入框内的按键不要漏给 B 站页面的快捷键
    const stop = (event) => event.stopPropagation();
    const input = el("input", {
      class: "blh-input",
      id: "blh-reply-input",
      type: "text",
      maxLength: 40,
      placeholder: "发弹幕（点上方弹幕可回复）",
      onkeydown: (event) => {
        event.stopPropagation();
        if (event.key === "Enter" && !event.isComposing) {
          event.preventDefault();
          sendDanmaku();
        }
      },
      onkeyup: stop,
      onkeypress: stop,
    });
    const send = el("button", {
      class: "blh-btn sm tone-primary pixel-raised pixel-tone-primary",
      type: "button",
      id: "blh-reply-send",
      text: "发送",
      onclick: sendDanmaku,
    });
    const row = el("div", { class: "blh-secret-row", style: "margin-top:6px;margin-bottom:0" }, [input, send]);
    return [bar, row];
  }

  function setReplyTarget(target) {
    replyTarget = target || null;
    const bar = $("#blh-reply-bar");
    const label = $("#blh-reply-label");
    if (bar) bar.hidden = !replyTarget;
    if (label && replyTarget) label.textContent = `回复 @${replyTarget.name || replyTarget.uid}`;
    if (replyTarget) $("#blh-reply-input")?.focus();
  }

  // 发送弹幕 / 回复弹幕：POST /msg/send（参数参考 PiliPlus 与公开接口文档）
  async function sendDanmaku() {
    const input = $("#blh-reply-input");
    const button = $("#blh-reply-send");
    const text = input ? input.value.trim() : "";
    if (!text) return;
    const target = currentRoomTarget();
    if (!target) return showMessage("请先填写房间 ID", true);
    if (!csrf) csrf = (await getCsrfToken()) || "";
    if (!csrf) return showMessage("无法获取 CSRF 令牌，请确认已登录 B 站", true);

    if (button) button.disabled = true;
    try {
      let realId = danmakuRoomId;
      if (!realId) {
        const info = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(target)}`);
        realId = info?.data?.room_id;
        if (!realId) throw new Error(info?.message || "无法获取房间信息");
      }
      const reply = replyTarget;
      const query = await encWbi({ web_location: "444.8" });
      const res = await biliApi(`${API.SEND_MSG}?${query}`, {
        method: "POST",
        headers: LIVE_WEB_HEADERS,
        data: {
          bubble: 0,
          msg: text,
          color: 16777215,
          mode: 1,
          room_type: 0,
          jumpfrom: 0,
          reply_mid: reply ? reply.uid : 0,
          reply_attr: 0,
          replay_dmid: reply ? reply.dmid || "" : "",
          statistics: '{"appId":100,"platform":5}',
          fontsize: 25,
          rnd: Math.round(Date.now() / 1000),
          roomid: realId,
          csrf,
          csrf_token: csrf,
        },
      });
      console.info("[BiliLive] 发送弹幕响应:", res.code, res.message);
      if (res.code === 0) {
        if (input) input.value = "";
        setReplyTarget(null);
        showMessage(reply ? `已回复 @${reply.name || reply.uid}` : "弹幕已发送");
      } else {
        showMessage(`发送失败: ${res.message || res.msg || "未知错误"} (${res.code})`, true);
      }
    } catch (error) {
      console.error("[BiliLive] 发送弹幕失败:", error);
      showMessage(error.message || "发送弹幕失败", true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function startAudienceAutoRefresh() {
    refreshOnlineRank();
    if (audienceTimer) clearInterval(audienceTimer);
    audienceTimer = setInterval(() => {
      const visible = $("#blh-tab-audience") && !$("#blh-tab-audience").hidden && panelEl && !panelEl.hidden;
      if (!visible) {
        clearInterval(audienceTimer);
        audienceTimer = null;
        return;
      }
      refreshOnlineRank();
    }, 30000);
  }

  // 在线观众接口 getOnlineGoldRank：按 pageSize=50 翻页，直到凑够 onlineNum 或没有更多数据
  async function fetchOnlineGoldRank(ruid, targetRoomId) {
    const pageSize = 50;
    const maxPages = 10; // 实测接口最多返回约 450 人（9 页），第 10 页起为空
    const seen = new Map();
    let onlineNum = null;
    for (let page = 1; page <= maxPages; page++) {
      const query = new URLSearchParams({ ruid, roomId: targetRoomId, page, pageSize }).toString();
      const res = await biliApi(`${API.ONLINE_GOLD_RANK}?${query}`, { headers: LIVE_WEB_HEADERS });
      if (page === 1) {
        console.info(
          "[BiliLive] getOnlineGoldRank 响应:",
          res.code,
          res.message,
          "onlineNum=",
          res.data?.onlineNum,
          res.data ? Object.keys(res.data) : null
        );
      }
      if (res.code !== 0) throw new Error(`${res.message || "请求失败"} (${res.code})`);
      const data = res.data || {};
      if (page === 1 && typeof data.onlineNum === "number") onlineNum = data.onlineNum;
      const items = data.OnlineRankItem || [];
      items.forEach((item) => {
        if (item && item.uid && !seen.has(item.uid)) seen.set(item.uid, item);
      });
      if (items.length < pageSize) break;
      if (onlineNum !== null && seen.size >= onlineNum) break;
    }
    return { onlineNum, items: Array.from(seen.values()) };
  }

  function renderAudienceList(list, items) {
    list.innerHTML = "";
    if (!items.length) {
      list.appendChild(el("div", { class: "blh-aud-empty", text: "暂无在线观众（未开播或榜单为空）" }));
      return;
    }
    items.forEach((item, index) => {
      list.appendChild(
        el("div", { class: "blh-aud-item" }, [
          el("span", { class: "blh-aud-rank", text: String(item.userRank ?? index + 1) }),
          el("span", { class: "blh-aud-name", text: item.name || "", title: `UID ${item.uid}` }),
          el("span", { class: "blh-aud-score", text: item.score !== undefined ? String(item.score) : "" }),
        ])
      );
    });
  }

  async function refreshOnlineRank() {
    const list = $("#blh-aud-list");
    const title = $("#blh-aud-title");
    if (!list || !title) return;
    const target = currentRoomTarget();
    if (!target) {
      list.textContent = "请先在「推流控制台」填写房间 ID";
      return;
    }
    try {
      const info = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(target)}`);
      const data = info?.data;
      if (!data?.uid) throw new Error(info?.message || "无法获取房间信息");
      const { onlineNum, items } = await fetchOnlineGoldRank(data.uid, data.room_id);
      const total = onlineNum ?? items.length;
      const partial = onlineNum !== null && items.length < onlineNum ? "，接口仅返回榜单前列" : "";
      title.textContent = `在线观众 ${total}（列表 ${items.length} 位${partial} · 人气 ${data.online ?? "-"}）`;
      renderAudienceList(list, items);
    } catch (error) {
      console.warn("[BiliLive] getOnlineGoldRank 失败，回退 queryContributionRank:", error);
      await refreshOnlineRankLegacy();
    }
  }

  async function refreshOnlineRankLegacy() {
    const list = $("#blh-aud-list");
    const title = $("#blh-aud-title");
    if (!list || !title) return;
    const target = currentRoomTarget();
    if (!target) {
      list.textContent = "请先在「推流控制台」填写房间 ID";
      return;
    }
    try {
      const info = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(target)}`);
      const data = info?.data;
      if (!data?.uid) throw new Error(info?.message || "无法获取房间信息");
      const query = await encWbi({
        ruid: data.uid,
        room_id: data.room_id,
        page: 1,
        page_size: 50,
        type: "online_rank",
        switch: "contribution_rank",
        platform: "web",
        web_location: "444.8",
      });
      const res = await biliApi(`${API.ONLINE_RANK}?${query}`, { headers: LIVE_WEB_HEADERS });
      console.info("[BiliLive] 在线榜响应:", res.code, res.message, res.data ? Object.keys(res.data) : null);
      if (res.code !== 0) throw new Error(`${res.message || "请求失败"} (${res.code})`);
      const items = res.data?.item || [];
      title.textContent = `在线观众 ${res.data?.count ?? items.length}（列表 ${items.length} 位 · 人气 ${data.online ?? "-"}）`;
      list.innerHTML = "";
      if (!items.length) {
        list.appendChild(el("div", { class: "blh-aud-empty", text: "暂无在线观众（未开播或榜单为空）" }));
        return;
      }
      items.forEach((item) => {
        list.appendChild(
          el("div", { class: "blh-aud-item" }, [
            el("span", { class: "blh-aud-rank", text: String(item.rank ?? "") }),
            el("span", { class: "blh-aud-name", text: item.name || "", title: `UID ${item.uid}` }),
            el("span", { class: "blh-aud-score", text: item.score !== undefined ? String(item.score) : "" }),
          ])
        );
      });
    } catch (error) {
      console.warn("[BiliLive] 在线观众获取失败:", error);
      list.textContent = `获取失败：${error.message || error}`;
    }
  }

  function setDanmakuState(text, active) {
    const status = $("#blh-dm-status");
    const button = $("#blh-dm-btn");
    if (status) status.textContent = `实时弹幕 · ${text}`;
    if (button) {
      button.innerHTML = active
        ? `${icon("stop", 12)}<span>断开</span>`
        : `${icon("play", 12)}<span>连接弹幕</span>`;
    }
  }

  function appendDanmaku(name, text, kind, meta) {
    const log = $("#blh-dm-list");
    if (!log) return;
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.appendChild(
      el("div", {
        class: `blh-dm-line${kind ? ` ${kind}` : ""}${meta?.uid ? " clickable" : ""}`,
        title: meta?.uid ? "点击回复" : undefined,
        onclick: meta?.uid
          ? () => setReplyTarget({ uid: meta.uid, name: name || "", dmid: meta.dmid || "" })
          : undefined,
      }, [
        el("span", { class: "blh-dm-name", text: name ? `${name}：` : "" }),
        el("span", { text }),
      ])
    );
    while (log.children.length > DANMAKU_MAX) log.firstChild.remove();
    if (stick) log.scrollTop = log.scrollHeight;
  }

  function packDanmakuPacket(op, text) {
    const body = new TextEncoder().encode(text);
    const buffer = new ArrayBuffer(16 + body.length);
    const view = new DataView(buffer);
    view.setUint32(0, 16 + body.length);
    view.setUint16(4, 16);
    view.setUint16(6, 1);
    view.setUint32(8, op);
    view.setUint32(12, 1);
    new Uint8Array(buffer, 16).set(body);
    return buffer;
  }

  async function inflateZlib(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function toggleDanmaku() {
    if (danmakuWs || danmakuWanted) disconnectDanmaku();
    else await connectDanmaku();
  }

  function disconnectDanmaku() {
    danmakuWanted = false;
    if (danmakuHeartbeat) clearInterval(danmakuHeartbeat);
    danmakuHeartbeat = null;
    const ws = danmakuWs;
    danmakuWs = null;
    if (ws) {
      try {
        ws.close();
      } catch (error) {
        /* 忽略 */
      }
    }
    setDanmakuState("未连接", false);
  }

  async function connectDanmaku() {
    const target = currentRoomTarget();
    if (!target) return showMessage("请先填写房间 ID", true);
    danmakuWanted = true;
    setDanmakuState("连接中…", true);
    try {
      const info = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(target)}`);
      const realId = info?.data?.room_id;
      if (!realId) throw new Error(info?.message || "无法获取房间信息");
      const query = await encWbi({ id: realId, type: 0, web_location: "444.8" });
      const res = await biliApi(`${API.DANMU_INFO}?${query}`, { headers: LIVE_WEB_HEADERS });
      console.info("[BiliLive] getDanmuInfo 响应:", res.code, res.message, res.data ? Object.keys(res.data) : null);
      if (res.code !== 0 || !res.data?.token) {
        throw new Error(`${res.message || "获取弹幕服务器失败"} (${res.code})`);
      }
      if (!danmakuWanted) return;
      const host = (res.data.host_list || [])[0];
      const url = host
        ? `wss://${host.host}:${host.wss_port || 443}/sub`
        : "wss://broadcastlv.chat.bilibili.com/sub";
      danmakuRoomId = Number(realId);
      const uid = Number(await getCurrentUid()) || 0;
      const buvid = (await getCookie("buvid3")) || "";
      const log = $("#blh-dm-list");
      if (log) log.innerHTML = "";
      openDanmakuSocket(url, {
        uid,
        roomid: Number(realId),
        protover: 2,
        buvid,
        platform: "web",
        type: 2,
        key: res.data.token,
      });
    } catch (error) {
      console.error("[BiliLive] 弹幕连接失败:", error);
      danmakuWanted = false;
      setDanmakuState("未连接", false);
      showMessage(error.message || "弹幕连接失败", true);
    }
  }

  function openDanmakuSocket(url, auth) {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    danmakuWs = ws;
    ws.onopen = () => ws.send(packDanmakuPacket(7, JSON.stringify(auth)));
    ws.onmessage = (event) => {
      handleDanmakuBuffer(new Uint8Array(event.data)).catch((error) => {
        console.warn("[BiliLive] 弹幕数据解析失败:", error);
      });
    };
    ws.onerror = () => console.warn("[BiliLive] 弹幕 WebSocket 出错");
    ws.onclose = () => {
      if (danmakuWs !== ws) return;
      if (danmakuHeartbeat) clearInterval(danmakuHeartbeat);
      danmakuHeartbeat = null;
      danmakuWs = null;
      danmakuWanted = false;
      setDanmakuState("已断开", false);
      appendDanmaku("", "连接已断开", "sys");
    };
  }

  async function handleDanmakuBuffer(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const decoder = new TextDecoder();
    let offset = 0;
    while (offset + 16 <= bytes.length) {
      const len = view.getUint32(offset);
      const headerLen = view.getUint16(offset + 4);
      const ver = view.getUint16(offset + 6);
      const op = view.getUint32(offset + 8);
      if (len < 16 || offset + len > bytes.length) break;
      const body = bytes.subarray(offset + headerLen, offset + len);
      offset += len;

      if (op === 8) {
        let code = -1;
        try {
          code = JSON.parse(decoder.decode(body)).code;
        } catch (error) {
          /* 忽略 */
        }
        if (code === 0) {
          setDanmakuState("已连接", true);
          appendDanmaku("", "已连接弹幕服务器", "sys");
          if (danmakuHeartbeat) clearInterval(danmakuHeartbeat);
          const ws = danmakuWs;
          danmakuHeartbeat = setInterval(() => {
            if (ws && ws.readyState === 1) ws.send(packDanmakuPacket(2, ""));
          }, 30000);
          if (ws) ws.send(packDanmakuPacket(2, ""));
        } else {
          appendDanmaku("", `弹幕服务器认证失败 (${code})`, "sys");
          disconnectDanmaku();
        }
      } else if (op === 3) {
        if (body.length >= 4) {
          const popularity = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint32(0);
          setDanmakuState(`已连接 · 人气 ${popularity}`, true);
        }
      } else if (op === 5) {
        if (ver === 2) {
          await handleDanmakuBuffer(await inflateZlib(body));
        } else if (ver === 3) {
          appendDanmaku("", "服务器返回了 brotli 压缩数据，当前版本暂不支持", "sys");
        } else {
          try {
            handleDanmakuCommand(JSON.parse(decoder.decode(body)));
          } catch (error) {
            /* 忽略无法解析的包 */
          }
        }
      }
    }
  }

  function handleDanmakuCommand(msg) {
    const cmd = String(msg?.cmd || "");
    if (cmd.startsWith("DANMU_MSG")) {
      const name = msg.info?.[2]?.[1];
      const text = msg.info?.[1];
      const senderUid = msg.info?.[2]?.[0];
      let dmid = "";
      try {
        dmid = JSON.parse(msg.info?.[0]?.[15]?.extra || "{}").id_str || "";
      } catch (error) {
        /* 取不到弹幕 ID 时仍可按 UID @ 对方 */
      }
      if (text) appendDanmaku(name || "", String(text), "", { uid: senderUid, dmid });
    } else if (cmd === "SEND_GIFT" && msg.data) {
      appendDanmaku(msg.data.uname || "", `赠送 ${msg.data.giftName || "礼物"} x${msg.data.num || 1}`, "gift");
    }
  }

  /* ---------- 拖动 / 外部点击 ---------- */

  function makeDraggable(panel, handle) {
    let drag = null;
    handle.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      if (event.target.closest("button, a, input, select")) return;
      const rect = panel.getBoundingClientRect();
      drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
      const onMove = (ev) => {
        if (!drag) return;
        const x = Math.min(Math.max(ev.clientX - drag.dx, 0), window.innerWidth - 60);
        const y = Math.min(Math.max(ev.clientY - drag.dy, 0), window.innerHeight - 40);
        panel.style.left = `${x}px`;
        panel.style.top = `${y}px`;
        panel.style.right = "auto";
      };
      const onUp = () => {
        if (drag) {
          GM_setValue(STORAGE_KEYS.PANEL_POS, {
            left: panel.style.left,
            top: panel.style.top,
          });
        }
        drag = null;
        document.removeEventListener("mousemove", onMove, true);
        document.removeEventListener("mouseup", onUp, true);
      };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
      event.preventDefault();
    });
  }

  function setupClickOutsideHandler() {
    // Shadow DOM 事件 retarget：用 composedPath 判断点击是否落在 host 内
    document.addEventListener(
      "click",
      (event) => {
        if (!panelEl || panelEl.hidden || !host) return;
        const path = event.composedPath ? event.composedPath() : [];
        if (path.includes(host)) return;
        hidePanel();
      },
      true
    );
  }

  function hidePanel() {
    if (panelEl) panelEl.hidden = true;
  }

  async function togglePanel() {
    if (!panelEl) return;
    const willShow = panelEl.hidden;
    panelEl.hidden = !willShow;
    if (willShow) {
      await loadAreaList();
      await autoFillForm();
      checkActualLiveStatus();
    }
  }

  /* ========================================================================
   * 分区列表
   * ===================================================================== */

  function getCachedAreaList() {
    const timeStamp = GM_getValue(STORAGE_KEYS.AREA_LIST_TIME);
    const raw = GM_getValue(STORAGE_KEYS.AREA_LIST);
    if (!timeStamp || !raw) return null;
    if (Date.now() - timeStamp > 24 * 60 * 60 * 1000) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function cacheAreaList(list) {
    GM_setValue(STORAGE_KEYS.AREA_LIST, JSON.stringify(list));
    GM_setValue(STORAGE_KEYS.AREA_LIST_TIME, Date.now());
  }

  async function loadAreaList(force = false) {
    if (areaList && !force) {
      renderAreaSelectors();
      return areaList;
    }
    const cached = !force && getCachedAreaList();
    if (cached) {
      areaList = cached;
      renderAreaSelectors();
      return areaList;
    }
    const loading = $("#blh-area-loading");
    if (loading) {
      loading.style.display = "block";
      loading.style.color = "";
      loading.textContent = "正在加载分区列表…";
    }
    try {
      const result = await biliApi(API.AREA_LIST);
      if (result.code !== 0 || !Array.isArray(result.data)) {
        throw new Error(result.message || `分区接口返回 ${result.code}`);
      }
      areaList = result.data;
      cacheAreaList(areaList);
      renderAreaSelectors();
      return areaList;
    } catch (error) {
      console.error("[BiliLive] 分区列表加载失败:", error);
      if (loading) {
        loading.textContent = "分区列表加载失败，点击此处重试";
        loading.style.color = "var(--destructive)";
        loading.style.cursor = "pointer";
        loading.onclick = () => loadAreaList(true);
      }
      return null;
    }
  }

  function renderAreaSelectors() {
    const loading = $("#blh-area-loading");
    const groupSelect = $("#blh-area-group");
    const areaSelect = $("#blh-area");
    if (!loading || !groupSelect || !areaSelect || !areaList) return;

    loading.style.display = "none";
    groupSelect.innerHTML = "";
    areaList.forEach((group, index) => {
      const option = el("option", { value: group.id, text: group.name });
      option.dataset.index = index;
      groupSelect.appendChild(option);
    });

    const lastGroupId = GM_getValue(STORAGE_KEYS.LAST_GROUP_ID);
    let groupIndex = 0;
    if (lastGroupId) {
      Array.from(groupSelect.options).forEach((option, index) => {
        if (String(option.value) === String(lastGroupId)) groupIndex = index;
      });
    }
    groupSelect.selectedIndex = groupIndex;
    fillAreaOptions(groupIndex);
  }

  function fillAreaOptions(groupIndex) {
    const areaSelect = $("#blh-area");
    if (!areaSelect || !areaList || !areaList[groupIndex]) return;
    areaSelect.innerHTML = "";
    (areaList[groupIndex].list || []).forEach((area) => {
      areaSelect.appendChild(el("option", { value: area.id, text: area.name }));
    });
    const lastAreaId = GM_getValue(STORAGE_KEYS.LAST_AREA_ID);
    if (lastAreaId) {
      Array.from(areaSelect.options).forEach((option, index) => {
        if (String(option.value) === String(lastAreaId)) areaSelect.selectedIndex = index;
      });
    }
  }

  /* ========================================================================
   * 表单回填 / 房间状态
   * ===================================================================== */

  async function autoFillForm() {
    const roomInput = $("#blh-room-id");
    const titleInput = $("#blh-title");

    const savedRoom = streamInfo?.roomId || GM_getValue(STORAGE_KEYS.LAST_ROOM_ID);
    if (roomInput && !roomInput.value && savedRoom) {
      roomInput.value = savedRoom;
    }
    if (roomInput?.value) roomId = roomInput.value.trim();

    const savedTitle = streamInfo?.title || GM_getValue(STORAGE_KEYS.LAST_TITLE);
    if (titleInput && !titleInput.value && savedTitle) {
      titleInput.value = savedTitle;
    }

    csrf = (await getCsrfToken()) || csrf;
    updateButtonsForLive(isLiveStarted);
    refreshRoomStatus();
  }

  async function getCsrfToken() {
    return await getCookie("bili_jct");
  }

  async function getCurrentUid() {
    const nav = await biliApi(API.NAV);
    if (!nav || nav.code !== 0 || !nav.data?.mid) return "";
    return String(nav.data.mid);
  }

  const FACE_AUTH_PAGE = "https://www.bilibili.com/blackboard/live/face-auth-middle.html?source_event=400&mid=";

  async function autoFillRoomIdByAccount(button) {
    const original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `${icon("reload", 12)}<span>…</span>`;
    try {
      const nav = await biliApi(API.NAV);
      if (!nav || nav.code !== 0 || !nav.data?.mid) {
        throw new Error("未登录或无法获取账号信息");
      }
      const uid = nav.data.mid;
      const result = await biliApi(`${API.ROOM_ID_BY_UID}${uid}`);
      const found = result?.data?.room_id;
      if (!found) throw new Error(result?.message || "该账号还没有直播间");
      const roomInput = $("#blh-room-id");
      if (roomInput) roomInput.value = found;
      roomId = String(found);
      GM_setValue(STORAGE_KEYS.LAST_ROOM_ID, roomId);
      updateButtonsForLive(isLiveStarted);
      showMessage(`已自动填入房间号 ${roomId}`);
      refreshRoomStatus();
    } catch (error) {
      showMessage(error.message || "自动获取房间号失败", true);
    } finally {
      button.disabled = false;
      button.innerHTML = original;
    }
  }

  async function refreshRoomStatus(silent = false) {
    const target = $("#blh-room-id")?.value?.trim() || roomId;
    if (!target) return;
    try {
      const result = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(target)}`);
      if (!result || result.code !== 0 || !result.data) return;
      const data = result.data;
      updateStatusBar(data, target);
      const titleInput = $("#blh-title");
      if (titleInput && !titleInput.value && data.title) {
        titleInput.value = data.title;
      }
    } catch (error) {
      if (!silent) console.warn("[BiliLive] 房间状态获取失败:", error);
    }
  }

  function updateStatusBar(data, fallbackId) {
    const badge = $("#blh-live-badge");
    const text = $("#blh-status-text");
    if (!badge || !text) return;
    const onAir = data.live_status === 1;
    badge.textContent = onAir ? "ON AIR" : "STANDBY";
    badge.classList.toggle("blh-onair", onAir);
    const areaName = data.area_name ? ` · ${data.area_name}` : "";
    const online = data.online ?? "-";
    text.textContent = `房间 ${data.room_id ?? fallbackId}${areaName} · 人气 ${online}`;
    text.title = text.textContent;
    if (fabDotEl) fabDotEl.classList.toggle("blh-on", onAir || isLiveStarted);
  }

  async function checkActualLiveStatus() {
    if (!roomId) return;
    try {
      const result = await biliApi(`${API.ROOM_INFO}${encodeURIComponent(roomId)}`);
      if (!result || result.code !== 0 || !result.data) return;
      const actual = result.data.live_status;
      if (isLiveStarted && actual !== 1) {
        isLiveStarted = false;
        streamInfo = null;
        GM_setValue(STORAGE_KEYS.IS_LIVE_STARTED, false);
        GM_setValue(STORAGE_KEYS.STREAM_INFO, null);
        updateButtonsForLive(false);
        renderStreamInfo(null);
        showMessage("检测到直播已结束，状态已同步");
      } else if (!isLiveStarted && actual === 1) {
        showMessage("该房间正在直播中（可能由其他工具开启）");
      }
    } catch (error) {
      console.warn("[BiliLive] 直播状态检查失败:", error);
    }
  }

  /* ========================================================================
   * 直播姬版本 / 开播
   * ===================================================================== */

  async function getLivehimeVersion() {
    const cached = GM_getValue(STORAGE_KEYS.VERSION_CACHE);
    if (cached?.version && cached?.build && Date.now() - cached.ts < 6 * 60 * 60 * 1000) {
      return cached;
    }
    try {
      const query = appSign({ system_version: "2", ts: String(Date.now()) });
      const result = await biliApi(`${API.LIVE_VERSION}?${query}`);
      const data = result?.data || result;
      const version = data?.curr_version;
      const build = data?.build;
      if (result.code === 0 && version && build) {
        const fresh = { version: String(version), build: String(build), ts: Date.now() };
        GM_setValue(STORAGE_KEYS.VERSION_CACHE, fresh);
        return fresh;
      }
    } catch (error) {
      console.warn("[BiliLive] 直播姬版本获取失败，使用兜底版本:", error);
    }
    return { version: FALLBACK_VERSION, build: FALLBACK_BUILD, ts: 0 };
  }

  function buildStartLiveBody(targetRoomId, areaId, version, build) {
    return {
      room_id: String(targetRoomId),
      platform: "pc_link",
      backup_stream: "0",
      csrf,
      csrf_token: csrf,
      area_v2: String(areaId || ""),
      version: String(version),
      build: String(build),
      ts: String(Date.now()),
    };
  }

  async function requestStartLive(targetRoomId, areaId) {
    const { version, build } = await getLivehimeVersion();
    const body = buildStartLiveBody(targetRoomId, areaId, version, build);
    return await biliApi(API.START_LIVE, { method: "POST", data: body, signed: true });
  }

  async function startLive() {
    const roomInput = $("#blh-room-id");
    const areaSelect = $("#blh-area");
    const titleInput = $("#blh-title");

    roomId = roomInput ? roomInput.value.trim() : "";
    const areaId = areaSelect ? areaSelect.value : "";
    const title = titleInput ? titleInput.value.trim() : "";

    if (!roomId) return showMessage("请先填写房间ID", true);
    if (!title) return showMessage("请先填写直播标题", true);
    if (!csrf) csrf = (await getCsrfToken()) || "";
    if (!csrf) return showMessage("无法获取 CSRF 令牌，请确认已登录 B 站", true);

    startLiveButton.disabled = true;
    showMessage("正在设置标题并发起开播…");
    try {
      const ok = await updateLiveTitle(roomId, title);
      if (!ok) {
        startLiveButton.disabled = false;
        return showMessage("设置直播标题失败，请确认登录状态与直播间权限", true);
      }

      const result = await requestStartLive(roomId, areaId);
      if (result.code === 0) {
        handleStartLiveSuccess(result.data, title, areaId);
        return;
      }
      const respData = result.data || {};
      console.info("[BiliLive] startLive 响应:", result.code, result.message, {
        keys: Object.keys(respData),
        need_face_auth: respData.need_face_auth,
        qr: respData.qr,
        risk_extra: respData.risk_extra,
        notice: respData.notice,
        status: respData.status,
        change: respData.change,
      });
      if (result.code === 60024 || result.code === 60043 || result.data?.qr) {
        let qrUrl = result.data?.qr || "";
        if (result.code === 60043) {
          // 60043 不带 data.qr，需自行用账号 uid 拼人脸验证页链接（与 bili-live-hime 一致）
          const uid = await getCurrentUid();
          if (!uid) {
            startLiveButton.disabled = false;
            return showMessage("需要人脸验证，但无法获取账号 UID，请确认已登录", true);
          }
          qrUrl = `${FACE_AUTH_PAGE}${uid}`;
        }
        showMessage("需要人脸验证，请用 B 站客户端扫码");
        await handleFaceAuth(qrUrl, roomId, title, areaId, result.code);
        return;
      }
      startLiveButton.disabled = false;
      console.error("[BiliLive] startLive 失败:", result);
      showMessage(`获取推流码失败: ${result.message || "未知错误"} (${result.code})`, true);
    } catch (error) {
      startLiveButton.disabled = false;
      console.error("[BiliLive] startLive 请求异常:", error);
      showMessage(error.message || "网络请求失败", true);
    }
  }

  async function retryStartLive(targetRoomId, title, areaId) {
    try {
      const result = await requestStartLive(targetRoomId, areaId);
      if (result.code === 0) {
        handleStartLiveSuccess(result.data, title, areaId);
        return;
      }
      startLiveButton.disabled = false;
      showMessage(`重试开播失败: ${result.message || "未知错误"} (${result.code})`, true);
    } catch (error) {
      startLiveButton.disabled = false;
      showMessage("重试开播请求失败", true);
    }
  }

  /* ========================================================================
   * 60024 人脸验证（二维码 + 轮询 + 倒计时）
   * ===================================================================== */

  async function handleFaceAuth(qrUrl, targetRoomId, title, areaId, authCode = 60024) {
    if (!qrUrl) {
      startLiveButton.disabled = false;
      return showMessage("未获取到人脸验证二维码", true);
    }
    faceAuthCancelled = false;
    showQRCode(qrUrl);
    const data = {
      room_id: targetRoomId,
      face_auth_code: String(authCode),
      csrf_token: csrf,
      csrf,
      visit_id: "",
    };
    const maxAttempts = 120;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (faceAuthCancelled) return;
      updateQRCountdown(maxAttempts - attempt);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (faceAuthCancelled) return;
      try {
        const result = await biliApi(API.FACE_AUTH, { method: "POST", data });
        if (result.code === 0 && result.data?.is_identified) {
          hideQRCode();
          showMessage("人脸验证成功，正在重新获取推流码…");
          await retryStartLive(targetRoomId, title, areaId);
          return;
        }
      } catch (error) {
        console.warn("[BiliLive] 人脸验证状态查询失败:", error);
      }
    }
    hideQRCode();
    startLiveButton.disabled = false;
    showMessage("人脸验证超时，请重试", true);
  }

  function showQRCode(qrUrl) {
    hideQRCode();
    const qrBox = el("div", { class: "blh-qr-box", id: "blh-qr-box" });
    const countdown = el("div", {
      class: "blh-qr-count",
      id: "blh-qr-countdown",
      text: "等待扫码…",
    });
    const cancel = () => {
      faceAuthCancelled = true;
      hideQRCode();
      if (startLiveButton) startLiveButton.disabled = false;
      showMessage("已取消人脸验证", true);
    };
    const overlay = el("div", {
      class: "blh-qr-overlay",
      id: "blh-qr-overlay",
      onclick: (event) => {
        if (event.target === overlay) cancel();
      },
    });
    const card = el("div", { class: "blh-qr-card pixel-raised", "data-slot": "dialog-content" }, [
      el("h3", { html: `${icon("warning-box", 16)}<span>人脸验证</span>` }),
      el("p", { text: "请使用 B 站客户端扫码完成验证" }),
      qrBox,
      countdown,
      el("button", {
        class: "blh-btn tone-destructive pixel-raised pixel-tone-destructive",
        type: "button",
        text: "取消",
        onclick: cancel,
      }),
    ]);
    overlay.appendChild(card);
    rootEl.appendChild(overlay);

    const fallback = () =>
      (qrBox.innerHTML = `<a href="${escapeHtml(qrUrl)}" target="_blank" rel="noreferrer">二维码生成失败，点击手动打开验证页</a>`);

    try {
      if (typeof QRCode !== "undefined") {
        new QRCode(qrBox, {
          text: qrUrl,
          width: 200,
          height: 200,
          correctLevel: QRCode.CorrectLevel?.M,
        });
        setTimeout(() => {
          if (!qrBox.querySelector("img, canvas")) fallback();
        }, 400);
      } else {
        fallback();
      }
    } catch (error) {
      console.error("[BiliLive] 二维码生成失败:", error);
      fallback();
    }
  }

  function updateQRCountdown(secondsLeft) {
    const node = $("#blh-qr-countdown");
    if (node) node.textContent = `轮询中，剩余 ${secondsLeft}s（点击空白处取消）`;
  }

  function hideQRCode() {
    $("#blh-qr-overlay")?.remove();
  }

  /* ========================================================================
   * 开播成功 / 推流信息（RTMP/SRT 切换 + 推流码遮罩）
   * ===================================================================== */

  function handleStartLiveSuccess(data, title, areaId) {
    const rtmp = data?.rtmp || {};
    const srt = Array.isArray(data?.protocols)
      ? data.protocols.find((item) => String(item.protocol).toLowerCase() === "srt")
      : null;

    const prevAddr = GM_getValue(STORAGE_KEYS.PREV_ADDR);
    const prevCode = GM_getValue(STORAGE_KEYS.PREV_CODE);
    let changeTip = "";
    if (prevAddr && prevCode) {
      changeTip =
        prevAddr !== rtmp.addr || prevCode !== rtmp.code
          ? "warn:推流信息与上次不同，记得同步更新到 OBS"
          : "info:推流信息与上次一致";
    }
    GM_setValue(STORAGE_KEYS.PREV_ADDR, rtmp.addr || "");
    GM_setValue(STORAGE_KEYS.PREV_CODE, rtmp.code || "");

    isLiveStarted = true;
    streamInfo = { rtmpAddr: rtmp.addr, rtmpCode: rtmp.code, srt, roomId, areaId, title };
    GM_setValue(STORAGE_KEYS.IS_LIVE_STARTED, true);
    GM_setValue(STORAGE_KEYS.STREAM_INFO, streamInfo);

    renderStreamInfo(streamInfo, changeTip);
    updateButtonsForLive(true);
    notify("已获取推流码，直播开始");
    refreshRoomStatus(true);
  }

  function renderStreamInfo(info, changeTip = "") {
    const container = $("#blh-stream-info");
    if (!container) return;
    if (!info) {
      container.hidden = true;
      container.innerHTML = "";
      return;
    }

    const hasSrt = Boolean(info.srt && info.srt.addr);
    const addrInput = el("input", {
      class: "blh-input",
      readonly: true,
      value: info.rtmpAddr || "",
    });
    const codeInput = el("input", {
      class: "blh-input",
      type: "password",
      readonly: true,
      value: info.rtmpCode || "",
    });

    const copyAddrButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "复制服务器地址",
      html: icon("copy", 12),
      onclick: () => copyWithButton(addrInput.value, copyAddrButton),
    });
    const eyeButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "显示/隐藏推流码",
      html: icon("eye", 12),
      onclick: () => {
        const show = codeInput.type === "password";
        codeInput.type = show ? "text" : "password";
        eyeButton.innerHTML = icon(show ? "eye-closed" : "eye", 12);
      },
    });
    const copyCodeButton = el("button", {
      class: "blh-btn sm tone-secondary pixel-raised pixel-tone-secondary",
      type: "button",
      title: "复制推流码",
      html: icon("copy", 12),
      onclick: () => copyWithButton(codeInput.value, copyCodeButton),
    });

    const applyProtocol = (proto) => {
      const useSrt = proto === "srt" && hasSrt;
      addrInput.value = useSrt ? info.srt.addr : info.rtmpAddr || "";
      codeInput.value = useSrt ? info.srt.code : info.rtmpCode || "";
      container.querySelectorAll(".blh-proto-tab").forEach((tab) => {
        tab.classList.toggle("blh-active", tab.dataset.proto === (useSrt ? "srt" : "rtmp"));
      });
    };

    container.innerHTML = "";
    container.appendChild(
      el("div", { class: "blh-block-title", html: `${icon("radio-signal", 14)}<span>推流信息</span>` })
    );

    if (hasSrt) {
      const rtmpTab = el("button", {
        class: "blh-proto-tab blh-active",
        type: "button",
        text: "RTMP",
        "data-proto": "rtmp",
        onclick: () => applyProtocol("rtmp"),
      });
      const srtTab = el("button", {
        class: "blh-proto-tab",
        type: "button",
        text: "SRT",
        "data-proto": "srt",
        onclick: () => applyProtocol("srt"),
      });
      container.appendChild(el("div", { class: "blh-proto-tabs" }, [rtmpTab, srtTab]));
    }

    container.appendChild(
      el("div", { class: "blh-field" }, [
        el("label", { class: "blh-label", text: "服务器地址" }),
        el("div", { class: "blh-secret-row" }, [addrInput, copyAddrButton]),
      ])
    );
    container.appendChild(
      el("div", { class: "blh-field" }, [
        el("label", { class: "blh-label", text: "推流码（默认遮罩）" }),
        el("div", { class: "blh-secret-row" }, [codeInput, eyeButton, copyCodeButton]),
      ])
    );

    if (changeTip) {
      const [kind, text] = changeTip.split(":");
      container.appendChild(
        el("div", { class: `blh-tip ${kind === "warn" ? "warn" : "info"}` }, [
          el("span", { html: icon(kind === "warn" ? "warning-box" : "info-box", 14) }),
          el("div", { class: "blh-tip-body", text }),
        ])
      );
    }
    container.appendChild(
      el("div", { class: "blh-tip info" }, [
        el("span", { html: icon("info-box", 14) }),
        el("div", {
          class: "blh-tip-body",
          text: "长时间无信号会由平台自动关闭直播；推流码变动时这里会提示。",
        }),
      ])
    );
    container.hidden = false;
  }

  function copyWithButton(text, button) {
    GM_setClipboard(text, "text");
    if (!button) return;
    // 连点时保留第一次保存的原始内容，避免把「已复制」状态当成原始内容存下来
    if (button._copyTimer) clearTimeout(button._copyTimer);
    else button._copyOrig = button.innerHTML;
    // 只替换图标；有文字的按钮保留文字位置并改成「已复制」，不禁用、不变淡
    const hasLabel = Boolean(button.querySelector("span"));
    button.innerHTML = hasLabel
      ? `${icon("check", 12)}<span>已复制</span>`
      : icon("check", 12);
    button._copyTimer = setTimeout(() => {
      button.innerHTML = button._copyOrig;
      button._copyTimer = null;
    }, 1200);
  }

  /* ========================================================================
   * 直播中修改 / 结束
   * ===================================================================== */

  async function updateLiveTitle(targetRoomId, title) {
    try {
      const result = await biliApi(API.UPDATE_ROOM, {
        method: "POST",
        data: {
          room_id: String(targetRoomId),
          platform: "pc_link",
          title,
          csrf,
          csrf_token: csrf,
        },
      });
      if (result.code !== 0) console.error("[BiliLive] 修改标题失败:", result);
      return result.code === 0;
    } catch (error) {
      console.error("[BiliLive] 修改标题请求失败:", error);
      return false;
    }
  }

  async function updateLiveArea(targetRoomId, areaId) {
    try {
      const result = await biliApi(API.UPDATE_ROOM, {
        method: "POST",
        data: {
          room_id: String(targetRoomId),
          platform: "pc_link",
          area_id: String(areaId),
          csrf,
          csrf_token: csrf,
        },
      });
      if (result.code !== 0) console.error("[BiliLive] 修改分区失败:", result);
      return result.code === 0;
    } catch (error) {
      console.error("[BiliLive] 修改分区请求失败:", error);
      return false;
    }
  }

  async function editLiveTitle() {
    if (!isLiveStarted || !roomId) return showMessage("请先开始直播", true);
    const title = $("#blh-title")?.value.trim();
    if (!title) return showMessage("请先填写直播标题", true);
    const ok = await updateLiveTitle(roomId, title);
    if (ok) {
      if (streamInfo) {
        streamInfo.title = title;
        GM_setValue(STORAGE_KEYS.STREAM_INFO, streamInfo);
      }
      GM_setValue(STORAGE_KEYS.LAST_TITLE, title);
      showMessage("直播标题已更新");
    } else {
      showMessage("修改标题失败，请检查登录状态与权限", true);
    }
  }

  async function editLiveArea() {
    if (!isLiveStarted || !roomId) return showMessage("请先开始直播", true);
    const areaId = $("#blh-area")?.value;
    if (!areaId) return showMessage("请先选择分区", true);
    const ok = await updateLiveArea(roomId, areaId);
    if (ok) {
      if (streamInfo) {
        streamInfo.areaId = areaId;
        GM_setValue(STORAGE_KEYS.STREAM_INFO, streamInfo);
      }
      GM_setValue(STORAGE_KEYS.LAST_AREA_ID, areaId);
      showMessage("分区已更新，直播继续");
    } else {
      showMessage("修改分区失败，请检查登录状态与权限", true);
    }
  }

  /**
   * 面板内确认弹窗（Shadow DOM 内，像素风）。返回 Promise<boolean>。
   * 点击遮罩空白处、按 Esc、点「取消」都视为取消；默认焦点在「取消」。
   */
  function confirmDialog({ title, bodyHtml, confirmText = "确定", cancelText = "取消" }) {
    return new Promise((resolve) => {
      $("#blh-confirm-overlay")?.remove();
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        overlay.remove();
        resolve(value);
      };

      const cancelBtn = el("button", {
        class: "blh-btn half tone-secondary pixel-raised pixel-tone-secondary",
        type: "button",
        text: cancelText,
        onclick: () => finish(false),
      });
      const okBtn = el("button", {
        class: "blh-btn half tone-destructive pixel-raised pixel-tone-destructive",
        type: "button",
        text: confirmText,
        onclick: () => finish(true),
      });

      const overlay = el("div", {
        class: "blh-qr-overlay",
        id: "blh-confirm-overlay",
        onclick: (event) => {
          if (event.target === overlay) finish(false);
        },
        onkeydown: (event) => {
          // 弹窗打开期间不让按键漏到 B 站页面的快捷键
          event.stopPropagation();
          if (event.key === "Escape") {
            event.preventDefault();
            finish(false);
          }
        },
      }, [
        el("div", { class: "blh-qr-card blh-confirm-card pixel-raised", "data-slot": "dialog-content", role: "alertdialog" }, [
          el("h3", { html: `${icon("warning-box", 16)}<span>${escapeHtml(title)}</span>` }),
          el("p", { class: "blh-confirm-body", html: bodyHtml }),
          el("div", { class: "blh-btn-row" }, [cancelBtn, okBtn]),
        ]),
      ]);
      rootEl.appendChild(overlay);
      cancelBtn.focus();
    });
  }

  async function stopLive() {
    if (!isLiveStarted) return;
    const target = String(roomId || $("#blh-room-id")?.value.trim() || "");
    const confirmed = await confirmDialog({
      title: "结束直播？",
      bodyHtml: `房间 <span class="blh-confirm-room">${escapeHtml(target)}</span> 的推流会立即中断。`,
      confirmText: "结束直播",
    });
    if (!confirmed) return;

    const originalHtml = stopLiveButton ? stopLiveButton.innerHTML : "";
    if (stopLiveButton) {
      stopLiveButton.disabled = true;
      stopLiveButton.innerHTML = `${icon("reload", 14)}<span>结束中…</span>`;
    }
    try {
      await doStopLive();
    } finally {
      if (stopLiveButton) {
        stopLiveButton.innerHTML = originalHtml;
        stopLiveButton.disabled = !(roomId || $("#blh-room-id")?.value.trim());
      }
    }
  }

  async function doStopLive() {
    if (!csrf) csrf = (await getCsrfToken()) || "";
    try {
      const result = await biliApi(API.STOP_LIVE, {
        method: "POST",
        data: {
          room_id: String(roomId),
          platform: "pc_link",
          csrf,
          csrf_token: csrf,
        },
      });
      if (result.code === 0) {
        isLiveStarted = false;
        streamInfo = null;
        GM_setValue(STORAGE_KEYS.IS_LIVE_STARTED, false);
        GM_setValue(STORAGE_KEYS.STREAM_INFO, null);
        updateButtonsForLive(false);
        renderStreamInfo(null);
        showMessage("直播已结束");
        notify("直播已结束");
        refreshRoomStatus(true);
      } else {
        showMessage(`结束直播失败: ${result.message || "未知错误"}`, true);
      }
    } catch (error) {
      showMessage(error.message || "结束直播请求失败", true);
    }
  }

  function updateButtonsForLive(isLive) {
    if (startLiveButton) startLiveButton.disabled = Boolean(isLive);
    if (stopLiveButton) {
      stopLiveButton.disabled = !(roomId || $("#blh-room-id")?.value.trim());
    }
    const updateTitle = $("#blh-update-title");
    const updateArea = $("#blh-update-area");
    if (updateTitle) updateTitle.hidden = !isLive;
    if (updateArea) updateArea.hidden = !isLive;
    if (fabDotEl) fabDotEl.classList.toggle("blh-on", Boolean(isLive));
  }

  function restoreLiveState() {
    if (!isLiveStarted || !streamInfo) return;
    setTimeout(() => {
      if (!panelEl) return;
      updateButtonsForLive(true);
      renderStreamInfo(streamInfo);
    }, 300);
  }

  /* ========================================================================
   * 消息条
   * ===================================================================== */

  function showMessage(message, isError = false) {
    if (noticeEl) {
      noticeEl.className = `blh-notice blh-show ${isError ? "blh-err" : "blh-ok"}`;
      noticeEl.innerHTML = `${icon(isError ? "warning-box" : "check", 12)}<span>${escapeHtml(
        message
      )}</span>`;
      clearTimeout(noticeEl._hideTimer);
      noticeEl._hideTimer = setTimeout(() => {
        noticeEl.className = "blh-notice";
      }, 4000);
    }
    // 只在出错时弹系统通知，避免正常流程刷屏
    if (isError) notify(message, true);
  }

  /* ========================================================================
   * 启动
   * ===================================================================== */

  window.addEventListener("popstate", init);
  window.addEventListener("hashchange", init);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (!document.getElementById("bili-live-helper-host")) init();
    }
  });

  // DOM 变化频繁（直播页弹幕、礼物等），节流后再检查宿主节点
  let hostCheckTimer = null;
  const observer = new MutationObserver(() => {
    if (hostCheckTimer) return;
    hostCheckTimer = setTimeout(() => {
      hostCheckTimer = null;
      if (!document.getElementById("bili-live-helper-host")) init();
    }, 1000);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  setTimeout(init, 400);
})();
