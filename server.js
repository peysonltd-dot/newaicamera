require('dotenv').config();

const express = require('express');
const cors = require('cors');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
// Generated from the Unicode cmap of each bundled regular font.
const plateGlyphs = require('./plate-glyphs.json');

const app = express();
const PORT = Number(process.env.PORT || 10000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const FEIE_API_URL = process.env.FEIE_API_URL || 'https://api.jp.feieyun.com/Api/Open/';
const FEIE_USER = process.env.FEIE_USER || '';
const FEIE_UKEY = process.env.FEIE_UKEY || '';
const FEIE_SN_01 = process.env.FEIE_SN_01 || process.env.FEIE_SN || '';
const FEIE_SN_02 = process.env.FEIE_SN_02 || '961820754';
const PRINTERS = [
  { id: '01', name: '出票機 01', sn: FEIE_SN_01 },
  { id: '02', name: '出票機 02', sn: FEIE_SN_02 }
];

function findPrinter(id) {
  return PRINTERS.find((printer) => printer.id === String(id || '')) || PRINTERS[0];
}

function isPrinterConfigured(printer) {
  return Boolean(FEIE_USER && FEIE_UKEY && printer?.sn);
}

app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

function defaultFonts() {
  return [
    { id: 'system-sans', name: '經典黑體', family: 'Arial, "Noto Sans TC", sans-serif', weight: 700, enabled: true },
    { id: 'system-serif', name: '典雅明體', family: '"Times New Roman", "Noto Serif TC", serif', weight: 400, enabled: true },
    {
      id: 'chenyu-luoyan',
      name: '辰宇落雁體',
      family: 'Peyson_Chenyu_Luoyan',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/Chenyu-otf/chenyuluoyan_thin@main/ChenYuluoyan-2.0-Thin.ttf',
      enabled: true
    },
    {
      id: 'iansui',
      name: '芫荽體',
      family: 'Peyson_Iansui',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/ButTaiwan/iansui@main/fonts/ttf/Iansui-Regular.ttf',
      enabled: true
    },
    {
      id: 'jason-handwriting-5',
      name: '清松手寫體 5',
      family: 'Peyson_Jason_Handwriting_5',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/jasonhandwriting/JasonHandwriting@master/JasonHandwriting5.ttf',
      enabled: true
    },
    {
      id: 'font-8f41f93f69b1',
      name: 'Bebas Neue',
      family: 'Peyson_font_8f41f93f69b1',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/bebasneue/BebasNeue-Regular.ttf',
      enabled: true
    },
    {
      id: 'font-a6a19275dc7d',
      name: 'Birthstone',
      family: 'Peyson_font_a6a19275dc7d',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/birthstone/Birthstone-Regular.ttf',
      enabled: true
    },
    {
      id: 'font-c745b650efd9',
      name: 'Caveat',
      family: 'Peyson_font_c745b650efd9',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/caveat/Caveat%5Bwght%5D.ttf',
      enabled: true
    },
    {
      id: 'font-2295ca8f6527',
      name: 'Lugrasimo',
      family: 'Peyson_font_2295ca8f6527',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/lugrasimo/Lugrasimo-Regular.ttf',
      enabled: true
    },
    {
      id: 'font-df8558400f9e',
      name: 'Monsieur La Doulaise',
      family: 'Peyson_font_df8558400f9e',
      weight: 400,
      url: 'https://cdn.jsdelivr.net/gh/google/fonts@main/ofl/monsieurladoulaise/MonsieurLaDoulaise-Regular.ttf',
      enabled: true
    }
  ];
}

// Existing catalogs (including an empty catalog) are authoritative. Never
// re-add or force-enable fonts during a restart or backup restore.
function normalizeFonts(fonts) {
  return fonts.map(({ builtIn, ...font }) => ({ ...font, enabled: font.enabled !== false }));
}

// Seed a new event only. Staff can disable or delete any entry, including these.
function nameplateFonts() {
  return [
    { id: 'plate-jhenghei', name: '微軟正黑體', language: 'zh', localName: 'Microsoft JhengHei' },
    { id: 'plate-peak', name: '隨峰體', language: 'zh', asset: 'peak/ThePeakFontBeta.ttf' },
    { id: 'plate-aguafina', name: 'Aquafina Script', language: 'en', asset: 'aguafinascript/regular.ttf', productionName: 'Aguafina Script' },
    { id: 'plate-alegreya', name: 'Alegreya', language: 'en', asset: 'alegreya/regular.ttf' }
  ].map(font => ({ ...font, enabled: true, family: font.id.replace('-', '_') }));
}

const FONT_SCOPES = ['zh', 'en', 'standard'];

// Derive legacy assignments without mutating existing catalogs or order snapshots.
function fontScopes(font) {
  if (font.enabled === false) return [];
  if (Array.isArray(font.scopes)) return FONT_SCOPES.filter(key => font.scopes.includes(key));
  return [font.language || 'standard'];
}

function availableFonts() {
  const { fonts, nameplateMode, modes } = store.config;
  if (!nameplateMode) return modes.includes('typing')
    ? fonts.filter(font => fontScopes(font).includes('standard')) : [];
  // The picker expects a separate option for each language, sharing the same file/id.
  return fonts.flatMap(font => fontScopes(font)
    .filter(key => key === 'zh' || key === 'en')
    .map(language => ({ ...font, language })));
}

function fontVisibility() {
  const { nameplateMode, modes, fonts } = store.config;
  const active = nameplateMode ? ['zh', 'en'] : modes.includes('typing') ? ['standard'] : [];
  const visible = availableFonts();
  return {
    nameplateMode, active,
    assignments: Object.fromEntries(fonts.map(font => [font.id, fontScopes(font)])),
    groups: Object.fromEntries(active.map(key => [key, visible
      .filter(font => key === 'standard' || font.language === key).map(font => font.id)]))
  };
}

function defaultStore() {
  return {
    config: {
      eventName: '現場雷雕體驗',
      eventSubtitle: '自由打字・手寫簽名・專屬創作',
      nameplateMode: false,
      modes: ['handwriting', 'typing'],
      productColors: [
        { id: 'yellow', name: '黃', en: 'Yellow', swatch: '#d99a00', image: '/assets/passholder-yellow.webp' },
        { id: 'green', name: '綠', en: 'Green', swatch: '#a5cdcf', image: '/assets/passholder-green.webp' },
        { id: 'blue', name: '藍', en: 'Blue', swatch: '#6da2c7', image: '/assets/passholder-blue.webp' },
        { id: 'purple', name: '紫', en: 'Purple', swatch: '#918aba', image: '/assets/passholder-purple.webp' },
        { id: 'brown', name: '褐', en: 'Brown', swatch: '#b95f35', image: '/assets/passholder-brown.webp' }
      ],
      productOrientations: [
        { id: 'vertical', name: '直式', en: 'Vertical', canvasRatio: 1.55 },
        { id: 'horizontal', name: '橫式', en: 'Horizontal', canvasRatio: 2.85 }
      ],
      disabledProductColors: [],
      maxChars: 10,
      canvasRatio: 5,
      outputWidth: 2000,
      handwritingWidths: [6, 10, 14],
      defaultHandwritingWidth: 10,
      ticketPrefix: '',
      selectedPrinter: '01',
      autoPrint: true,
      ticketMessage: '請保留票券，憑號取件',
      fonts: defaultFonts()
    },
    counter: 0,
    jobs: []
  };
}

function ensureStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_FILE)) {
    const fresh = defaultStore();
    fresh.config.nameplateMode = true;
    fresh.config.fonts.unshift(...nameplateFonts());
    fs.writeFileSync(STORE_FILE, JSON.stringify(fresh, null, 2));
  }
}

function loadStore() {
  ensureStore();
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    const defaults = defaultStore();
    const savedConfig = parsed.config || {};
    const fonts = normalizeFonts(Array.isArray(savedConfig.fonts) ? savedConfig.fonts : defaults.config.fonts);
    const savedColors = Array.isArray(savedConfig.productColors) ? savedConfig.productColors : [];
    const productColors = defaults.config.productColors.map((defaultColor) => ({
      ...(savedColors.find((color) => color.id === defaultColor.id) || {}),
      ...defaultColor
    }));
    const savedOrientations = Array.isArray(savedConfig.productOrientations) ? savedConfig.productOrientations : [];
    const productOrientations = defaults.config.productOrientations.map((defaultOrientation) => ({
      ...(savedOrientations.find((item) => item.id === defaultOrientation.id) || {}),
      ...defaultOrientation
    }));
    return {
      config: { ...defaults.config, ...savedConfig, fonts, productColors, productOrientations },
      counter: Number(parsed.counter || 0),
      jobs: Array.isArray(parsed.jobs) ? parsed.jobs : []
    };
  } catch (error) {
    console.error('Store read failed:', error);
    return defaultStore();
  }
}

let store = loadStore();

function saveStore() {
  ensureStore();
  const temp = STORE_FILE + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(store, null, 2));
  fs.renameSync(temp, STORE_FILE);
}

function publicConfig() {
  const fonts = availableFonts();
  return {
    ...store.config,
    ...(store.config.nameplateMode ? { modes: ['typing'], eventSubtitle: '' } : {}),
    // Share the production glyph check with the cards; never send the guest's draft for preview.
    ...(fonts.some(font => font.asset) ? { previewGlyphs: Object.fromEntries(
      fonts.filter(font => font.asset).map(font => [font.id, plateGlyphs[font.asset.split('/')[0]]])
    ) } : {}),
    fonts: fonts.map(({ data, ...font }) => (
      data
        ? { ...font, url: '/api/fonts/' + encodeURIComponent(font.id) }
        : font
    ))
  };
}

function nowIso() {
  return new Date().toISOString();
}

function formatNumber(value) {
  return String(value).padStart(3, '0');
}

function safeText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

function isAdmin(req) {
  if (!ADMIN_PASSWORD) return false;
  const supplied = String(req.get('x-admin-password') || req.body?.password || '');
  const left = Buffer.from(supplied);
  const right = Buffer.from(ADMIN_PASSWORD);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function requireAdmin(req, res, next) {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({ success: false, error: '尚未設定 ADMIN_PASSWORD' });
  }
  if (!isAdmin(req)) return res.status(401).json({ success: false, error: '後台密碼錯誤' });
  next();
}

function validateDataUrl(value) {
  return typeof value === 'string' &&
    /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(value) &&
    value.length < 25 * 1024 * 1024;
}

function findJob(id) {
  return store.jobs.find((job) => job.id === String(id));
}

function ticketContent(job) {
  const config = store.config;
  const number = safeText(config.ticketPrefix, 8) + job.id;
  const modeName = {
    handwriting: '手寫簽名',
    typing: '文字雷雕',
    combined: '文字＋手寫'
  }[job.mode] || '客製雷雕';
  const lines = [
    '<CB>' + safeText(config.eventName, 40) + '</CB><BR>',
    '<CB>------------------------</CB><BR>',
    '<CB><BOLD>' + number + '</BOLD></CB><BR>',
    '<CB>------------------------</CB><BR>',
    '<C>' + safeText(config.ticketMessage, 60) + '</C><BR>'
  ];
  if (job.nameplate) {
    lines.push('<C>' + (job.language === 'zh' ? '中文' : '英文') + '・' +
      safeText(job.fontName, 40).replace(/[<>]/g, '') + '</C><BR>');
  }
  if (job.productColorName || job.productColor) {
    lines.push('<C>商品顏色：' + safeText(job.productColorName || job.productColor, 12) + '</C><BR>');
  }
  if (job.orientationName || job.orientation) {
    lines.push('<C>雷雕方向：' + safeText(job.orientationName || job.orientation, 12) + '</C><BR>');
  }
  lines.push(
    '<C>' + modeName + '</C><BR>',
    '<C>' + new Date(job.createdAt).toLocaleString('zh-TW', { hour12: false }) + '</C><BR><BR>'
  );
  return lines.join('');
}

async function feieRequest(privateParams) {
  if (!FEIE_USER || !FEIE_UKEY || !privateParams?.sn) {
    throw new Error('尚未完成所選出票機設定');
  }
  const stime = Math.floor(Date.now() / 1000).toString();
  const sig = crypto.createHash('sha1').update(FEIE_USER + FEIE_UKEY + stime).digest('hex');
  const params = new URLSearchParams({
    user: FEIE_USER,
    stime,
    sig,
    ...privateParams
  });
  const response = await fetch(FEIE_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: params
  });
  const raw = await response.text();
  let body;
  try { body = JSON.parse(raw); } catch { body = { ret: -1, msg: raw }; }
  if (!response.ok || body.ret !== 0) {
    throw new Error(body.msg || '出票機 API 呼叫失敗');
  }
  return body;
}

async function printJob(job) {
  job.printStatus = 'printing';
  job.printError = '';
  saveStore();
  try {
    const printer = findPrinter(job.printerId || store.config.selectedPrinter);
    if (!isPrinterConfigured(printer)) throw new Error('所選出票機尚未完成設定');
    job.printerId = printer.id;
    job.printerName = printer.name;
    const result = await feieRequest({
      apiname: 'Open_printMsg',
      sn: printer.sn,
      content: ticketContent(job),
      times: '1'
    });
    job.printStatus = 'printed';
    job.printOrderId = result.data || '';
  } catch (error) {
    job.printStatus = 'failed';
    job.printError = error.message || String(error);
  }
  saveStore();
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'peyson-laser-liveprint',
    storage: STORE_FILE,
    printerConfigured: isPrinterConfigured(findPrinter(store.config.selectedPrinter)),
    activePrinter: findPrinter(store.config.selectedPrinter).id,
    time: nowIso()
  });
});

app.get('/api/fonts/:id', (req, res) => {
  const font = store.config.fonts.find((item) => item.id === req.params.id);
  if (!font?.data) return res.status(404).send('Font not found');

  const match = /^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s.exec(font.data);
  if (!match) return res.status(422).send('Invalid font data');

  res.set('Content-Type', font.mime || match[1] || 'application/octet-stream');
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.send(Buffer.from(match[2], 'base64'));
});

app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, config: publicConfig() });
});

function orderReceipt(job) {
  return { success: true, job: {
    id: job.id,
    displayNumber: safeText(store.config.ticketPrefix, 8) + job.id,
    status: job.status,
    printStatus: job.printStatus
  } };
}

app.post('/api/jobs', (req, res) => {
  const nameplate = req.body?.nameplate === true;
  if (nameplate !== store.config.nameplateMode) {
    return res.status(409).json({ success: false, error: '場次已切換，請重新整理頁面' });
  }
  const language = req.body?.language;
  const requestId = req.body?.requestId;
  const text = nameplate ? String(req.body?.text || '').trim().normalize('NFC') : safeText(req.body?.text, store.config.maxChars);
  const hasHandwriting = Boolean(req.body?.hasHandwriting);
  if (nameplate) {
    if ([...text].length > store.config.maxChars) {
      return res.status(400).json({ success: false, error: '最多可輸入 ' + store.config.maxChars + ' 個字元，請縮短內容' });
    }
    if (typeof req.body.text !== 'string' || !text ||
        /[\r\n\t]/.test(text) || hasHandwriting || req.body.productColor || req.body.orientation ||
        !['zh','en'].includes(language) || typeof requestId !== 'string' || !/^[a-f0-9-]{32,36}$/i.test(requestId)) {
      return res.status(400).json({ success: false, error: '請確認姓名或暱稱、字數及語言' });
    }
    const existing = store.jobs.find(job => job.requestId === requestId);
    if (existing) return res.json(orderReceipt(existing));
    if (language === 'en' && /\p{Script=Han}/u.test(text)) {
      return res.status(400).json({ success: false, error: '姓名含有中文字，請選擇中文' });
    }
  }
  const mode = text && hasHandwriting ? 'combined' : (text ? 'typing' : 'handwriting');
  if (!text && !hasHandwriting) {
    return res.status(400).json({ success: false, error: '請輸入文字或寫下簽名' });
  }
  if (!nameplate && text && !store.config.modes.includes('typing')) {
    return res.status(400).json({ success: false, error: '此場次目前未開放打字功能' });
  }
  if (hasHandwriting && !store.config.modes.includes('handwriting')) {
    return res.status(400).json({ success: false, error: '此場次目前未開放手寫功能' });
  }
  const selectedFont = availableFonts().find(font => font.id === req.body?.fontId &&
    (!nameplate || font.language === language));
  if (text && !selectedFont) {
    return res.status(409).json({ success: false, code: 'FONT_UNAVAILABLE', error: '字體已停用或尚未選擇，請重新選擇字體' });
  }
  if (text && selectedFont.asset) {
    const glyphs = plateGlyphs[selectedFont.asset.split('/')[0]];
    const missing = [...text].find(ch => !glyphs?.includes(ch));
    if (missing) return res.status(400).json({ success: false, error: '這款字體沒有「' + missing + '」，請改選其他字體或調整內容' });
  }
  const productColor = safeText(req.body?.productColor, 20);
  const selectedColor = productColor
    ? store.config.productColors.find((color) => color.id === productColor)
    : null;
  if (productColor && !selectedColor) {
    return res.status(400).json({ success: false, error: '商品選項不正確' });
  }
  if (selectedColor && (store.config.disabledProductColors || []).includes(selectedColor.id)) {
    return res.status(409).json({ success: false, error: '此顏色目前已暫停供應，請選擇其他顏色' });
  }
  const orientation = safeText(req.body?.orientation, 20);
  const selectedOrientation = orientation
    ? store.config.productOrientations.find((item) => item.id === orientation)
    : null;
  if (orientation && !selectedOrientation) {
    return res.status(400).json({ success: false, error: '雷雕方向不正確' });
  }
  if (!nameplate && !validateDataUrl(req.body?.png)) {
    return res.status(400).json({ success: false, error: '圖檔格式錯誤或檔案過大' });
  }

  store.counter += 1;
  const id = formatNumber(store.counter);
  const job = {
    id,
    mode,
    productColor: selectedColor?.id || '',
    productColorName: selectedColor?.name || '',
    orientation: selectedOrientation?.id || '',
    orientationName: selectedOrientation?.name || '',
    text,
    fontId: safeText(req.body?.fontId, 60),
    fontName: text ? selectedFont.name : '',
    strokeWidth: Number(req.body?.strokeWidth || 0),
    ...(nameplate ? { nameplate, language, requestId, outputWidth: store.config.outputWidth,
      canvasRatio: store.config.canvasRatio, productionName: selectedFont.productionName || selectedFont.name } : {}),
    png: nameplate ? '' : req.body.png,
    thumbnail: !nameplate && validateDataUrl(req.body?.thumbnail) ? req.body.thumbnail : '',
    status: 'waiting',
    printerId: findPrinter(store.config.selectedPrinter).id,
    printerName: findPrinter(store.config.selectedPrinter).name,
    printStatus: store.config.autoPrint ? 'queued' : 'not_requested',
    printError: '',
    remark: '',
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  store.jobs.unshift(job);
  saveStore();

  res.json(orderReceipt(job));

  if (store.config.autoPrint) setImmediate(() => printJob(job));
});

app.get('/api/jobs/:id', (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ success: false, error: '找不到這個號碼' });
  res.json({
    success: true,
    job: {
      id: job.id,
      displayNumber: safeText(store.config.ticketPrefix, 8) + job.id,
      mode: job.mode,
      status: job.status,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt
    }
  });
});

app.post('/api/admin/login', (req, res) => {
  if (!ADMIN_PASSWORD) {
    return res.status(503).json({ success: false, error: '請先在 Render 設定 ADMIN_PASSWORD' });
  }
  if (!isAdmin(req)) return res.status(401).json({ success: false, error: '密碼錯誤' });
  res.json({ success: true });
});

app.get('/api/admin/jobs', requireAdmin, (req, res) => {
  const jobs = store.jobs.map(({ png, svg, ...job }) => ({
    ...job,
    fontName: job.mode === 'handwriting' ? '' : (
      job.fontName || store.config.fonts.find((font) => font.id === job.fontId)?.name || ''
    ),
    hasPng: Boolean(png),
    hasSvg: Boolean(svg)
  }));
  res.json({ success: true, jobs, counter: store.counter });
});

app.get('/api/admin/backup', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    success: true,
    exportedAt: nowIso(),
    backup: store
  });
});

app.post('/api/admin/restore-backup', requireAdmin, (req, res) => {
  if (req.body?.confirmation !== '還原活動資料') {
    return res.status(400).json({ success: false, error: '確認文字不正確，未執行還原' });
  }
  if (req.body.onlyIfEmpty === true && (store.jobs.length || store.counter !== 0)) {
    return res.status(409).json({ success: false, error: '現場已有訂單或流水號，未執行還原' });
  }

  const incoming = req.body?.backup;
  if (!incoming || typeof incoming !== 'object' || !incoming.config || !Array.isArray(incoming.jobs)) {
    return res.status(400).json({ success: false, error: '備份資料格式不正確' });
  }

  const defaults = defaultStore();
  const savedConfig = incoming.config || {};
  const savedFonts = Array.isArray(savedConfig.fonts) ? savedConfig.fonts : defaults.config.fonts;
  const validFonts = savedFonts.filter((font) => (
    font &&
    typeof font === 'object' &&
    typeof font.id === 'string' &&
    typeof font.name === 'string' &&
    typeof font.family === 'string' &&
    (font.scopes === undefined || (Array.isArray(font.scopes) && font.scopes.every(key => FONT_SCOPES.includes(key)))) &&
    (!font.data || (typeof font.data === 'string' &&
      /^data:(font\/|application\/(font|octet-stream|x-font-|vnd\.ms-fontobject)).*;base64,/i.test(font.data) &&
      font.data.length <= 12 * 1024 * 1024)) &&
    (!font.url || (typeof font.url === 'string' && /^https?:\/\//i.test(font.url)))
  ));
  if (validFonts.length !== savedFonts.length || new Set(validFonts.map((font) => font.id)).size !== validFonts.length) {
    return res.status(400).json({ success: false, error: '備份中有無效或重複字體，已停止還原以保留資料' });
  }
  const fonts = normalizeFonts(validFonts);

  const savedColors = Array.isArray(savedConfig.productColors) ? savedConfig.productColors : [];
  const productColors = defaults.config.productColors.map((defaultColor) => ({
    ...(savedColors.find((color) => color?.id === defaultColor.id) || {}),
    ...defaultColor
  }));
  const validColorIds = new Set(productColors.map((color) => color.id));
  const disabledProductColors = Array.isArray(savedConfig.disabledProductColors)
    ? [...new Set(savedConfig.disabledProductColors.map(String).filter((id) => validColorIds.has(id)))]
    : [];

  const savedOrientations = Array.isArray(savedConfig.productOrientations)
    ? savedConfig.productOrientations
    : [];
  const productOrientations = defaults.config.productOrientations.map((defaultOrientation) => ({
    ...(savedOrientations.find((item) => item?.id === defaultOrientation.id) || {}),
    ...defaultOrientation
  }));

  const jobs = incoming.jobs.map((job) => {
    if (!job || typeof job !== 'object') return null;
    const id = safeText(job.id, 20);
    const textOrder = job.nameplate === true && job.mode === 'typing' && ['zh', 'en'].includes(job.language)
      && typeof job.text === 'string' && job.text.trim() && job.fontName && job.fontId && job.png === '';
    if (!id || (!textOrder && !validateDataUrl(job.png))) return null;
    return {
      ...job,
      id,
      png: job.png,
      thumbnail: validateDataUrl(job.thumbnail) ? job.thumbnail : '',
      updatedAt: safeText(job.updatedAt, 40) || nowIso()
    };
  }).filter(Boolean);

  if (jobs.length !== incoming.jobs.length) {
    return res.status(400).json({
      success: false,
      error: '備份中有訂單缺少有效 PNG 或名牌資料，為避免遺失資料已停止還原'
    });
  }

  const highestJobNumber = jobs.reduce((highest, job) => {
    const value = Number.parseInt(job.id, 10);
    return Number.isFinite(value) ? Math.max(highest, value) : highest;
  }, 0);
  const requestedCounter = Number(incoming.counter || 0);
  const restoredCounter = Math.max(
    highestJobNumber,
    Number.isFinite(requestedCounter) ? Math.max(0, Math.floor(requestedCounter)) : 0
  );

  const selectedPrinter = PRINTERS.some((printer) => printer.id === String(savedConfig.selectedPrinter))
    ? String(savedConfig.selectedPrinter)
    : defaults.config.selectedPrinter;

  store = {
    config: {
      ...defaults.config,
      ...savedConfig,
      fonts,
      productColors,
      productOrientations,
      disabledProductColors,
      selectedPrinter
    },
    counter: restoredCounter,
    jobs
  };
  saveStore();

  res.json({
    success: true,
    restored: {
      counter: store.counter,
      jobCount: store.jobs.length,
      fontCount: store.config.fonts.length,
      latestJobId: store.jobs[0]?.id || ''
    }
  });
});

app.get('/api/admin/jobs/:id/file/:type', requireAdmin, (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ success: false, error: '找不到任務' });
  if (req.params.type === 'svg') {
    if (!job.svg) return res.status(404).json({ success: false, error: '此任務沒有 SVG' });
    res.setHeader('content-type', 'image/svg+xml; charset=utf-8');
    res.setHeader('content-disposition', 'attachment; filename="' + job.id + '.svg"');
    return res.send(job.svg);
  }
  const match = /^data:image\/png;base64,(.+)$/.exec(job.png || '');
  if (!match) return res.status(404).json({ success: false, error: '此任務沒有 PNG' });
  res.setHeader('content-type', 'image/png');
  res.setHeader('content-disposition', 'attachment; filename="' + job.id + '.png"');
  res.send(Buffer.from(match[1], 'base64'));
});

app.patch('/api/admin/jobs/:id', requireAdmin, (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ success: false, error: '找不到任務' });
  const statuses = ['waiting', 'processing', 'completed', 'cancelled'];
  if (statuses.includes(req.body?.status)) job.status = req.body.status;
  if (typeof req.body?.remark === 'string') job.remark = safeText(req.body.remark, 120);
  job.updatedAt = nowIso();
  saveStore();
  res.json({ success: true });
});

app.post('/api/admin/jobs/:id/reprint', requireAdmin, (req, res) => {
  const job = findJob(req.params.id);
  if (!job) return res.status(404).json({ success: false, error: '找不到任務' });
  res.json({ success: true });
  setImmediate(() => printJob(job));
});

app.get('/api/admin/config', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({
    success: true,
    config: store.config,
    fontVisibility: fontVisibility(),
    printers: PRINTERS.map((printer) => ({
      id: printer.id,
      name: printer.name,
      configured: isPrinterConfigured(printer)
    })),
    printerConfigured: isPrinterConfigured(findPrinter(store.config.selectedPrinter))
  });
});

app.put('/api/admin/config', requireAdmin, (req, res) => {
  const input = req.body || {};
  const allowedModes = Array.isArray(input.modes)
    ? input.modes.filter((mode) => ['handwriting', 'typing'].includes(mode))
    : store.config.modes;
  const validColorIds = new Set(store.config.productColors.map((color) => color.id));
  const disabledProductColors = Array.isArray(input.disabledProductColors)
    ? [...new Set(input.disabledProductColors.map(String).filter((id) => validColorIds.has(id)))]
    : (store.config.disabledProductColors || []);

  store.config = {
    ...store.config,
    eventName: safeText(input.eventName ?? store.config.eventName, 50),
    eventSubtitle: safeText(input.eventSubtitle ?? store.config.eventSubtitle, 80),
    nameplateMode: typeof input.nameplateMode === 'boolean' ? input.nameplateMode : store.config.nameplateMode,
    modes: allowedModes.length ? allowedModes : ['handwriting'],
    disabledProductColors,
    maxChars: Math.min(50, Math.max(1, Number(input.maxChars || store.config.maxChars))),
    canvasRatio: Math.min(10, Math.max(1, Number(input.canvasRatio || store.config.canvasRatio))),
    outputWidth: Math.min(4000, Math.max(800, Number(input.outputWidth || store.config.outputWidth))),
    ticketPrefix: safeText(input.ticketPrefix ?? store.config.ticketPrefix, 8),
    selectedPrinter: PRINTERS.some((printer) => printer.id === String(input.selectedPrinter))
      ? String(input.selectedPrinter)
      : findPrinter(store.config.selectedPrinter).id,
    autoPrint: Boolean(input.autoPrint),
    ticketMessage: safeText(input.ticketMessage ?? store.config.ticketMessage, 60)
  };
  saveStore();
  res.json({ success: true, config: store.config, fontVisibility: fontVisibility() });
});

app.post('/api/admin/fonts', requireAdmin, (req, res) => {
  const name = safeText(req.body?.name, 40);
  const data = String(req.body?.data || '');
  const mime = safeText(req.body?.mime, 80);
  if (!name || !/^data:(font\/|application\/(font|octet-stream|x-font-|vnd\.ms-fontobject)).*;base64,/i.test(data)) {
    return res.status(400).json({ success: false, error: '字體名稱或檔案格式不正確' });
  }
  if (data.length > 12 * 1024 * 1024) {
    return res.status(400).json({ success: false, error: '字體檔案不可超過 9MB' });
  }
  const id = 'font-' + crypto.randomBytes(6).toString('hex');
  const language = ['zh', 'en'].includes(req.body?.language) ? req.body.language : '';
  const scopes = req.body?.scopes;
  if (scopes !== undefined && (!Array.isArray(scopes) || !scopes.every(key => FONT_SCOPES.includes(key)))) {
    return res.status(400).json({ success: false, error: '請選擇有效的字體流程' });
  }
  const assignment = scopes === undefined ? { enabled: req.body?.enabled === true }
    : { enabled: scopes.length > 0, scopes: [...new Set(scopes)] };
  store.config.fonts.push({ id, name, family: 'Peyson_' + id.replace(/-/g, '_'), data, mime, language, ...assignment });
  saveStore();
  res.json({ success: true, font: store.config.fonts.at(-1) });
});

app.patch('/api/admin/fonts/:id', requireAdmin, (req, res) => {
  const font = store.config.fonts.find((item) => item.id === req.params.id);
  if (!font) return res.status(404).json({ success: false, error: '找不到字體' });
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ success: false, error: '請指定是否在前台使用' });
  }
  const { scope, enabled } = req.body;
  if (scope !== undefined) {
    if (!FONT_SCOPES.includes(scope)) return res.status(400).json({ success: false, error: '字體流程不正確' });
    const next = new Set(fontScopes(font));
    if (enabled) next.add(scope);
    else next.delete(scope);
    font.scopes = [...next];
    font.enabled = font.scopes.length > 0;
  } else {
    // Older admin clients and imports use a single on/off control.
    font.enabled = enabled;
    if (enabled && font.scopes?.length === 0) font.scopes = [font.language || 'standard'];
  }
  saveStore();
  res.json({ success: true, id: font.id, enabled: font.enabled, fontVisibility: fontVisibility() });
});

app.delete('/api/admin/fonts/:id', requireAdmin, (req, res) => {
  const font = store.config.fonts.find((item) => item.id === req.params.id);
  if (!font) return res.status(404).json({ success: false, error: '找不到字體' });
  // Preserve the label for older orders that predate font-name snapshots.
  for (const job of store.jobs) {
    if (job.fontId === font.id && job.mode !== 'handwriting' && !job.fontName) job.fontName = font.name;
  }
  store.config.fonts = store.config.fonts.filter((item) => item.id !== req.params.id);
  saveStore();
  res.json({ success: true });
});

app.post('/api/admin/reset-counter', requireAdmin, (req, res) => {
  const next = Math.max(0, Math.min(999999, Number(req.body?.value || 0)));
  store.counter = next;
  saveStore();
  res.json({ success: true, counter: store.counter });
});

app.post('/api/admin/reset-event', requireAdmin, (req, res) => {
  if (req.body?.confirmation !== '重製') {
    return res.status(400).json({ success: false, error: '確認文字不正確，未執行重製' });
  }
  const clearedJobs = store.jobs.length;
  store.jobs = [];
  store.counter = 0;
  saveStore();
  res.json({ success: true, clearedJobs, counter: store.counter });
});

app.get('/api/admin/printer-status', requireAdmin, async (req, res) => {
  try {
    const printer = findPrinter(req.query.printerId || store.config.selectedPrinter);
    if (!isPrinterConfigured(printer)) throw new Error('所選出票機尚未完成設定');
    const result = await feieRequest({
      apiname: 'Open_queryPrinterStatus',
      sn: printer.sn
    });
    res.json({
      success: true,
      data: result.data,
      printer: { id: printer.id, name: printer.name }
    });
  } catch (error) {
    res.status(502).json({ success: false, error: error.message || String(error) });
  }
});

app.use((error, req, res, next) => {
  console.error(error);
  res.status(500).json({ success: false, error: '系統發生錯誤，請稍後再試' });
});

ensureStore();
app.listen(PORT, () => {
  console.log('PEYSON Laser Live Print running on port ' + PORT);
});
