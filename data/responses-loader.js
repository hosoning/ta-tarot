/**
 * 传讯文案按意图分片加载器（v1.4.1）
 * 文案按 71 个细意图拆分为 data/responses/<intent>.json（每片约 26–46 KB），
 * 首屏零加载，选主题/输问题时预取，抽牌时读取，Service Worker 在首屏打开后于后台缓存全部回答，general.json 仅用于内容尚未缓存时的离线兜底。
 */
const THEME_TO_INTENT_FALLBACK = {
  missing: "miss",
  relationship: "relationship",
  companionship: "companionship",
  communication: "communication",
  date: "meet",
  comfort: "comfort",
  future: "future",
  free: "general"
};

const _intentCache = Object.create(null);
const _intentInflight = Object.create(null);

function resolveIntent(themeId, questionText) {
  const q = (questionText || "").trim();
  const classify = (typeof classifyQuestion === "function")
    ? classifyQuestion
    : (typeof require === "function" ? require("./intents.js").classifyQuestion : null);
  const themeMap = (typeof THEME_TO_INTENT !== "undefined")
    ? THEME_TO_INTENT
    : THEME_TO_INTENT_FALLBACK;

  if (q && classify) {
    return classify(q) || "general";
  }
  return themeMap[themeId] || "general";
}

function _loadIntentSyncNode(intent) {
  if (_intentCache[intent]) return _intentCache[intent];
  if (typeof require === "function") {
    try {
      const fs = require("fs");
      const path = require("path");
      const fp = path.join(__dirname, "responses", intent + ".json");
      if (fs.existsSync(fp)) {
        const parsed = JSON.parse(fs.readFileSync(fp, "utf8"));
        _intentCache[intent] = parsed;
        return parsed;
      }
    } catch (_) {}
  }
  return null;
}

function preloadIntent(intent) {
  const key = intent || "general";
  if (_intentCache[key]) return Promise.resolve(_intentCache[key]);
  if (_intentInflight[key]) return _intentInflight[key];

  if (typeof fetch !== "function") {
    return Promise.resolve(_loadIntentSyncNode(key));
  }

  _intentInflight[key] = fetch("data/responses/" + encodeURIComponent(key) + ".json")
    .then((res) => {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then((data) => {
      _intentCache[key] = data;
      delete _intentInflight[key];
      return data;
    })
    .catch(() => {
      delete _intentInflight[key];
      return null;
    });

  return _intentInflight[key];
}

function _pickFromEntry(entry, isReversed, toneId) {
  if (!entry) return null;
  // 紧凑格式：[uprightText, reversedText]
  if (Array.isArray(entry)) {
    const val = entry[isReversed ? 1 : 0];
    if (typeof val === "string" && val) return val;
    if (Array.isArray(val) && val.length) {
      const tagged = val.filter((x) => x && typeof x === "object" && x.tone === toneId && x.text);
      if (tagged.length) return tagged[Math.floor(Math.random() * tagged.length)].text;
      const flat = val.map((x) => (typeof x === "string" ? x : x && x.text)).filter(Boolean);
      if (flat.length) return flat[Math.floor(Math.random() * flat.length)];
    }
    return null;
  }
  // 兼容对象格式：{ upright: [...], reversed: [...] }
  const arr = entry[isReversed ? "reversed" : "upright"];
  if (typeof arr === "string" && arr) return arr;
  if (Array.isArray(arr) && arr.length) {
    const flat = arr.map((x) => (typeof x === "string" ? x : x && x.text)).filter(Boolean);
    if (flat.length) return flat[Math.floor(Math.random() * flat.length)];
  }
  return null;
}

function fallbackFromCard(card, isReversed) {
  const meaning = card && (isReversed ? card.reversed : card.upright);
  const kws = (meaning && meaning.keywords) || [];
  const kwText = kws.length ? kws.join("、") : "此刻真实的心情";
  const img = meaning && meaning.meaning ? meaning.meaning.replace(/。$/, "") : "我就在这样的位置上";
  return "我这会儿大概就是这种状态：" + kwText + "。" + img + "。我想让你知道，我没有躲开你，人就在这儿。";
}

function _extractResponse(chunk, card, isReversed, toneId) {
  if (!chunk || !card) return null;
  return _pickFromEntry(chunk[card.id], isReversed, toneId);
}

/**
 * 同步获取传讯文案（浏览器需已预取；Node 环境自动按需读取分片）
 */
function getResponse(themeId, card, isReversed, toneId, questionText) {
  const intent = resolveIntent(themeId, questionText);
  let chunk = _intentCache[intent] || _loadIntentSyncNode(intent);
  let text = _extractResponse(chunk, card, isReversed, toneId);
  if (!text && intent !== "general") {
    chunk = _intentCache.general || _loadIntentSyncNode("general");
    text = _extractResponse(chunk, card, isReversed, toneId);
  }
  return text || fallbackFromCard(card, isReversed);
}

/**
 * 异步获取传讯文案（浏览器运行时推荐使用；离线时自动回退到已预缓存的 general.json）
 */
async function getResponseAsync(themeId, card, isReversed, toneId, questionText) {
  const intent = resolveIntent(themeId, questionText);
  let chunk = await preloadIntent(intent);
  let text = _extractResponse(chunk, card, isReversed, toneId);
  if (!text && intent !== "general") {
    chunk = await preloadIntent("general");
    text = _extractResponse(chunk, card, isReversed, toneId);
  }
  return text || fallbackFromCard(card, isReversed);
}

// Node 测试兼容：按需构建 RESPONSES 视图
function loadAllResponsesNode() {
  const fs = require("fs");
  const path = require("path");
  const dir = path.join(__dirname, "responses");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  const out = {};
  for (const f of files) {
    const intent = f.slice(0, -5);
    const chunk = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    _intentCache[intent] = chunk;
    for (const [cardId, pair] of Object.entries(chunk)) {
      if (!out[cardId]) out[cardId] = { upright: {}, reversed: {} };
      out[cardId].upright[intent] = [pair[0]];
      out[cardId].reversed[intent] = [pair[1]];
    }
  }
  return out;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    resolveIntent,
    preloadIntent,
    getResponse,
    getResponseAsync,
    fallbackFromCard,
    get RESPONSES() { return loadAllResponsesNode(); }
  };
}
