(() => {
  const state = {
    config: null,
    strokes: [],
    redo: [],
    drawing: false,
    activeStroke: null,
    strokeWidth: 10,
    fontId: null,
    fontsLoaded: new Map(),
    submitting: false
  };

  const $ = (selector) => document.querySelector(selector);
  const canvas = $('#designCanvas');
  const ctx = canvas.getContext('2d', { alpha: true });
  const stage = $('#canvasStage');

  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = message;
    toast.classList.remove('hidden');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.add('hidden'), 2600);
  }

  async function request(url, options) {
    const response = await fetch(url, options);
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.success === false) {
      const error = new Error(body.error || '連線失敗');
      error.code = body.code;
      throw error;
    }
    return body;
  }

  function currentFont() {
    return state.config.fonts.find((font) => font.id === state.fontId);
  }

  async function ensureFontLoaded(font) {
    const source = font?.data || font?.url || (font?.asset && '/plate-fonts/' + font.asset);
    if (!source && !font?.localName) return;
    if (state.fontsLoaded.has(font.id)) return state.fontsLoaded.get(font.id);
    const loading = (async () => {
      const face = new FontFace(font.family, font.localName
        ? 'local("Microsoft JhengHei"), local("微軟正黑體"), local("MicrosoftJhengHeiRegular")'
        : 'url("' + source + '")');
      await face.load();
      document.fonts.add(face);
      return face;
    })();
    state.fontsLoaded.set(font.id, loading);
    try {
      return await loading;
    } catch (error) {
      state.fontsLoaded.delete(font.id);
      throw error;
    }
  }

  async function loadFonts(fonts) {
    for (const font of fonts) {
      try {
        await ensureFontLoaded(font);
      } catch (error) {
        console.warn('Font load failed:', font.name, error);
      }
    }
  }

  function activeCanvasRatio() {
    return Number(state.config?.canvasRatio || 5);
  }

  function configureCanvas() {
    const ratio = activeCanvasRatio();
    stage.style.setProperty('--canvas-ratio', String(ratio));
    const previewHeight = 300;
    stage.style.setProperty('--canvas-max-width', Math.round(ratio * previewHeight) + 'px');
    const box = stage.getBoundingClientRect();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(box.width * dpr));
    canvas.height = Math.max(1, Math.round(box.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  }

  function clearVisual(context, width, height) {
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    context.restore();
  }

  function strokePath(context, points, width, height, lineWidth) {
    if (!points || points.length === 0) return;
    context.beginPath();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#000';
    context.lineWidth = lineWidth;

    const first = points[0];
    context.moveTo(first.x * width, first.y * height);
    if (points.length === 1) {
      context.lineTo(first.x * width + .01, first.y * height + .01);
    } else if (points.length === 2) {
      context.lineTo(points[1].x * width, points[1].y * height);
    } else {
      for (let i = 1; i < points.length - 1; i++) {
        const point = points[i];
        const next = points[i + 1];
        const midX = (point.x + next.x) * width / 2;
        const midY = (point.y + next.y) * height / 2;
        context.quadraticCurveTo(point.x * width, point.y * height, midX, midY);
      }
      const last = points[points.length - 1];
      context.lineTo(last.x * width, last.y * height);
    }
    context.stroke();
  }

  function drawTyping(context, width, height) {
    const text = $('#textInput').value.trim();
    if (!text) return;
    const font = currentFont();
    if (!font) return;
    const family = font?.family || 'sans-serif';
    let size = height * .62;
    context.save();
    context.fillStyle = '#000';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    let metrics;
    while (size > 10) {
      context.font = String(font?.weight || 700) + ' ' + size + 'px ' + family;
      metrics = context.measureText(text);
      const left = Number(metrics.actualBoundingBoxLeft || metrics.width / 2);
      const right = Number(metrics.actualBoundingBoxRight || metrics.width / 2);
      if (left + right <= width * .82) break;
      size -= Math.max(1, height * .015);
    }
    metrics = context.measureText(text);
    const left = Number(metrics.actualBoundingBoxLeft || metrics.width / 2);
    const right = Number(metrics.actualBoundingBoxRight || metrics.width / 2);
    const centeredX = width / 2 + (left - right) / 2;
    context.fillText(text, centeredX, height / 2 + height * .015);
    context.restore();
  }

  function redraw() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    clearVisual(ctx, canvas.width, canvas.height);

    const typingEnabled = state.config?.modes?.includes('typing');
    const handwritingEnabled = state.config?.modes?.includes('handwriting');
    if (typingEnabled) drawTyping(ctx, width, height);
    if (handwritingEnabled) {
      state.strokes.forEach((stroke) => strokePath(ctx, stroke.points, width, height, stroke.width));
      if (state.activeStroke) strokePath(ctx, state.activeStroke.points, width, height, state.activeStroke.width);
    }
    const hasText = typingEnabled && Boolean($('#textInput').value.trim());
    const hasHandwriting = handwritingEnabled && (state.strokes.length > 0 || Boolean(state.activeStroke));
    $('#emptyHint').classList.toggle('hidden', hasText || hasHandwriting);
    updateButtons();
  }

  function canvasPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
      pressure: Number(event.pressure || .5),
      time: performance.now()
    };
  }

  function addPoint(event) {
    if (!state.activeStroke) return;
    const point = canvasPoint(event);
    const last = state.activeStroke.points.at(-1);
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > .0012) {
      state.activeStroke.points.push(point);
    }
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!state.config?.modes?.includes('handwriting') || state.submitting) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    state.drawing = true;
    state.redo = [];
    state.activeStroke = { width: state.strokeWidth, points: [] };
    addPoint(event);
    redraw();
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!state.drawing || !state.config?.modes?.includes('handwriting')) return;
    event.preventDefault();
    const events = typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [event];
    events.forEach(addPoint);
    redraw();
  });

  function finishStroke(event) {
    if (!state.drawing) return;
    event.preventDefault();
    if (state.activeStroke?.points.length) state.strokes.push(state.activeStroke);
    state.activeStroke = null;
    state.drawing = false;
    redraw();
  }

  canvas.addEventListener('pointerup', finishStroke);
  canvas.addEventListener('pointercancel', finishStroke);
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  function updateButtons() {
    $('#undoButton').disabled = state.strokes.length === 0;
    $('#redoButton').disabled = state.redo.length === 0;
    const hasContent = state.strokes.length > 0 || Boolean($('#textInput').value.trim());
    const missingFont = Boolean($('#textInput').value.trim()) && state.config?.modes?.includes('typing') && !currentFont();
    $('#submitButton').disabled = !hasContent || state.submitting || missingFont;
  }

  function renderWidths() {
    const wrap = $('#widthChoices');
    wrap.innerHTML = '';
    const labels = [
      { zh: '細', en: 'Thin' },
      { zh: '中', en: 'Medium' },
      { zh: '粗', en: 'Thick' },
      { zh: '特粗', en: 'Extra' }
    ];
    state.config.handwritingWidths.forEach((width, index) => {
      const button = document.createElement('button');
      const label = labels[index] || { zh: String(width), en: '' };
      button.type = 'button';
      button.className = 'bilingual-button';
      const main = document.createElement('span');
      main.className = 'button-main';
      main.textContent = label.zh;
      button.appendChild(main);
      if (label.en) {
        const english = document.createElement('small');
        english.className = 'button-en';
        english.textContent = label.en;
        button.appendChild(english);
      }
      button.classList.toggle('active', Number(width) === Number(state.strokeWidth));
      button.addEventListener('click', () => {
        state.strokeWidth = Number(width);
        renderWidths();
      });
      wrap.appendChild(button);
    });
  }

  function renderFontChoices() {
    const wrap = $('#fontChoices');
    wrap.innerHTML = '';
    if (!state.config.fonts.length) {
      const message = document.createElement('p');
      message.className = 'font-library-help';
      message.textContent = '目前沒有開放使用的字體，打字暫停使用。';
      wrap.appendChild(message);
    }
    $('#textInput').disabled = state.config.fonts.length === 0 && !$('#textInput').value;
    state.config.fonts.forEach((font) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'font-choice' + (font.id === state.fontId ? ' active' : '');
      button.style.fontFamily = font.family;
      const preview = document.createElement('b');
      preview.textContent = 'Aa 字體';
      const name = document.createElement('small');
      name.textContent = font.name;
      button.append(preview, name);
      button.addEventListener('click', async () => {
        state.fontId = font.id;
        renderFontChoices();
        try {
          if ((font.data || font.url) && !state.fontsLoaded.has(font.id)) showToast('字體載入中…');
          await ensureFontLoaded(font);
          redraw();
        } catch (error) {
          showToast('字體載入失敗，請檢查網路後重試');
        }
      });
      wrap.appendChild(button);
    });
  }

  function resetEditor() {
    state.strokes = [];
    state.redo = [];
    state.activeStroke = null;
    $('#textInput').value = '';
    $('#charCounter').textContent = '0 / ' + state.config.maxChars;
    $('#successStep').classList.add('hidden');
    $('#editorStep').classList.remove('hidden');
    requestAnimationFrame(configureCanvas);
  }

  function createOutput(width) {
    const ratio = activeCanvasRatio();
    const output = document.createElement('canvas');
    output.width = Math.round(width);
    output.height = Math.max(1, Math.round(width / ratio));
    const out = output.getContext('2d', { alpha: true });
    out.clearRect(0, 0, output.width, output.height);
    if (state.config.modes.includes('typing')) drawTyping(out, output.width, output.height);
    if (state.config.modes.includes('handwriting')) {
      const visualWidth = Math.max(1, canvas.getBoundingClientRect().width);
      state.strokes.forEach((stroke) => {
        const scaledWidth = stroke.width * output.width / visualWidth;
        strokePath(out, stroke.points, output.width, output.height, scaledWidth);
      });
    }
    return output.toDataURL('image/png');
  }

  function svgPath(points, width, height) {
    if (!points.length) return '';
    let value = 'M ' + (points[0].x * width).toFixed(2) + ' ' + (points[0].y * height).toFixed(2);
    if (points.length === 1) {
      return value + ' l .01 .01';
    }
    for (let i = 1; i < points.length - 1; i++) {
      const point = points[i];
      const next = points[i + 1];
      value += ' Q ' + (point.x * width).toFixed(2) + ' ' + (point.y * height).toFixed(2);
      value += ' ' + (((point.x + next.x) / 2) * width).toFixed(2) + ' ' + (((point.y + next.y) / 2) * height).toFixed(2);
    }
    const last = points.at(-1);
    return value + ' L ' + (last.x * width).toFixed(2) + ' ' + (last.y * height).toFixed(2);
  }

  function createSvg() {
    if (!state.strokes.length) return '';
    const width = Number(state.config.outputWidth || 2000);
    const height = Math.round(width / activeCanvasRatio());
    const visualWidth = Math.max(1, canvas.getBoundingClientRect().width);
    const paths = state.strokes.map((stroke) => {
      const lineWidth = (stroke.width * width / visualWidth).toFixed(2);
      return '<path d="' + svgPath(stroke.points, width, height) + '" fill="none" stroke="#000" stroke-width="' + lineWidth + '" stroke-linecap="round" stroke-linejoin="round"/>';
    }).join('');
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '">' + paths + '</svg>';
  }

  async function submit() {
    if (state.submitting) return;
    const text = state.config.modes.includes('typing') ? $('#textInput').value.trim() : '';
    const hasHandwriting = state.config.modes.includes('handwriting') && state.strokes.length > 0;
    if (!text && !hasHandwriting) return showToast('請輸入文字或寫下簽名');
    if (text && !currentFont()) return showToast('請選擇可使用的字體，或清除文字後只送出手寫');
    const mode = text && hasHandwriting ? 'combined' : (text ? 'typing' : 'handwriting');

    state.submitting = true;
    updateButtons();
    $('#loadingOverlay').classList.remove('hidden');

    try {
      if (text) await ensureFontLoaded(currentFont());
      const glyphs = state.config.previewGlyphs?.[state.fontId];
      if (text && glyphs && [...text].some(ch => !glyphs.includes(ch))) {
        return showToast('這款字體不支援部分文字，請改選其他字體');
      }
      const body = {
        mode,
        productColor: '',
        orientation: '',
        text,
        hasHandwriting,
        fontId: state.fontId || '',
        strokeWidth: state.strokeWidth,
        png: createOutput(Number(state.config.outputWidth || 2000)),
        thumbnail: createOutput(600)
      };
      const result = await request('/api/jobs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      $('#editorStep').classList.add('hidden');
      $('#successStep').classList.remove('hidden');
      $('#ticketNumber').textContent = result.job.displayNumber;
      $('#printMessage').textContent = state.config.autoPrint
        ? '票券將由出票機自動印出，請妥善保留。'
        : '請記住此號碼，完成後依號碼取件。';
    } catch (error) {
      if (error.code === 'FONT_UNAVAILABLE') {
        try {
          const result = await request('/api/config');
          state.config.fonts = result.config.fonts;
          state.fontId = null;
          renderFontChoices();
          redraw();
        } catch { /* Preserve the design if the refresh fails. */ }
      }
      showToast(error.message);
    } finally {
      state.submitting = false;
      $('#loadingOverlay').classList.add('hidden');
      updateButtons();
    }
  }

  function initNameplate() {
    const form = $('#plateStep');
    const input = $('#plateName');
    const submit = $('#plateSubmit');
    const languages = [...$('#plateLanguages').children];
    const choices = $('#plateFonts');
    const error = $('#plateError');
    const cards = [];
    let language, fontId, requestId;
    document.body.classList.add('plate-mode');
    $('#plateWait').classList.remove('hidden');

    function drawSample(card, text) {
      const { sample, font, note, button } = card;
      const glyphs = state.config.previewGlyphs?.[font.id];
      const missing = glyphs && [...text].find(ch => !glyphs.includes(ch));
      button.disabled = Boolean(missing);
      if (missing && fontId === font.id) {
        fontId = null;
        button.setAttribute('aria-pressed', 'false');
      }
      note.textContent = missing ? '不支援「' + missing + '」' : card.message;
      sample.hidden = Boolean(missing || !card.family);
      if (sample.hidden || !sample.clientWidth) return;
      const ratio = window.devicePixelRatio || 1;
      sample.width = Math.round(sample.clientWidth * ratio);
      sample.height = Math.round(sample.clientHeight * ratio);
      const ctx = sample.getContext('2d');
      ctx.font = (font.weight || 400) + ' 100px ' + card.family;
      const m = ctx.measureText(text);
      const w = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      const h = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      if (!w || !h) return;
      // Fit actual ink, including calligraphic overhangs, without stretching.
      const scale = Math.min(.92 * sample.width / w, .76 * sample.height / h);
      ctx.translate(sample.width / 2, sample.height / 2);
      ctx.scale(scale, scale);
      ctx.fillStyle = '#201d19';
      ctx.fillText(text, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2,
        (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    }

    function preview() {
      const name = input.value.trim().normalize('NFC');
      const example = language === 'zh' ? '王小明' : 'Isabella';
      $('#platePreviewLabel').textContent = !cards.length ? '' : name ? '姓名預覽' : '範例預覽';
      choices.classList.toggle('long-name', [...name].length > 8);
      for (const card of cards) {
        const glyphs = state.config.previewGlyphs?.[card.font.id];
        const sample = glyphs && !glyphs.includes(example[0]) ? 'Isabella' : example;
        drawSample(card, name || sample);
      }
    }

    async function loadSample(card) {
      try {
        const face = await ensureFontLoaded(card.font);
        card.family = face?.family || card.font.family;
        card.message = '';
      } catch {
        if (card.font.localName) {
          card.family = '"PingFang TC", "Noto Sans TC", "Noto Sans CJK TC", sans-serif';
          card.message = '';
        } else {
          card.message = '預覽載入失敗，點按重試';
        }
      }
      if (choices.contains(card.button)) preview();
    }

    function update() {
      preview();
      const length = [...input.value.trim().normalize('NFC')].length;
      const max = state.config.maxChars;
      $('#plateCount').textContent = length + ' / ' + max;
      error.textContent = length > max ? '最多可輸入 ' + max + ' 個字' :
        language === 'en' && /\p{Script=Han}/u.test(input.value) ? '姓名含有中文字，請選擇中文' : '';
      submit.disabled = state.submitting || !length || !fontId || Boolean(error.textContent);
    }

    function chooseLanguage(value) {
      language = value;
      fontId = null;
      languages.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.language === language)));
      choices.replaceChildren();
      cards.length = 0;
      const fonts = state.config.fonts.filter(font => font.language === language);
      if (!fonts.length) {
        const hint = document.createElement('div');
        hint.className = 'plate-hint';
        hint.textContent = language ? '此語言暫無開放的字體，請洽工作人員' : '請先選擇中文或英文';
        choices.append(hint);
      }
      for (const font of fonts) {
        const button = document.createElement('button');
        button.type = 'button';
        const label = document.createElement('span');
        label.className = 'plate-face-name';
        label.textContent = font.name;
        const sample = document.createElement('canvas');
        sample.setAttribute('aria-hidden', 'true');
        const note = document.createElement('small');
        const card = { font, button, sample, note, message: '預覽載入中…' };
        cards.push(card);
        button.append(sample, note, label);
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
          if (!card.family && !state.fontsLoaded.has(font.id)) {
            card.message = '預覽載入中…';
            loadSample(card);
          }
          fontId = font.id;
          for (const item of choices.children) item.setAttribute('aria-pressed', String(item === button));
          update();
        });
        choices.append(button);
        loadSample(card);
      }
      update();
    }

    function reset() {
      requestId = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      input.value = '';
      chooseLanguage('');
      $('#successStep').classList.add('hidden');
      form.classList.remove('hidden');
      window.scrollTo(0, 0);
    }
    languages.forEach(button => button.addEventListener('click', () => {
      if (language !== button.dataset.language) chooseLanguage(button.dataset.language);
    }));
    // Count Unicode code points like the server, after the IME commits the text.
    function limitEntry(event) {
      if (event.isComposing) return;
      const chars = [...input.value.normalize('NFC')];
      const max = state.config.maxChars;
      if (chars.length > max) {
        input.value = chars.slice(0, max).join('');
        showToast('最多 ' + max + ' 個字元，請確認雕刻內容');
      }
      update();
    }
    input.addEventListener('input', limitEntry);
    input.addEventListener('compositionend', limitEntry);
    window.addEventListener('resize', preview);
    $('#newOrderButton').addEventListener('click', reset);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled || state.submitting) return;
      state.submitting = true;
      submit.disabled = true;
      $('#loadingOverlay').classList.remove('hidden');
      try {
        const result = await request('/api/jobs', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ nameplate: true, text: input.value.trim(), language, fontId, requestId })
        });
        $('#ticketNumber').textContent = result.job.displayNumber;
        $('#printMessage').textContent = state.config.autoPrint ?
          '請保留票券，憑號取件。' : '請記住此號碼，完成後依號碼取件。';
        form.classList.add('hidden');
        input.value = '';
        choices.replaceChildren();
        cards.length = 0;
        $('#successStep').classList.remove('hidden');
        window.scrollTo(0, 0);
      } catch (err) {
        if (err.code === 'FONT_UNAVAILABLE') {
          try {
            const { config } = await request('/api/config');
            if (config.nameplateMode) state.config = config;
          } catch { /* A subsequent retry will recheck availability. */ }
          chooseLanguage(language);
        }
        error.textContent = err.message;
      } finally {
        $('#loadingOverlay').classList.add('hidden');
        state.submitting = false;
        submit.disabled = !fontId || !input.value.trim();
      }
    });
    reset();
  }

  async function init() {
    try {
      const result = await request('/api/config');
      state.config = result.config;
      $('#eventName').textContent = state.config.eventName;
      $('#eventSubtitle').textContent = state.config.eventSubtitle;
      if (state.config.nameplateMode) return initNameplate();
      $('#editorStep').classList.remove('hidden');
      $('#newOrderButton').addEventListener('click', resetEditor);
      state.strokeWidth = Number(state.config.defaultHandwritingWidth || state.config.handwritingWidths[1] || 10);
      state.fontId = state.config.fonts[0]?.id || null;
      $('#textInput').maxLength = Number(state.config.maxChars);
      $('#typingTools').classList.toggle('hidden', !state.config.modes.includes('typing'));
      $('#handwritingTools').classList.toggle('hidden', !state.config.modes.includes('handwriting'));
      loadFonts(state.config.fonts).then(() => {
        renderFontChoices();
        redraw();
      });
      renderWidths();
      renderFontChoices();
      configureCanvas();
    } catch (error) {
      showToast('系統載入失敗：' + error.message);
    }
  }

  $('#undoButton').addEventListener('click', () => {
    const stroke = state.strokes.pop();
    if (stroke) state.redo.push(stroke);
    redraw();
  });
  $('#redoButton').addEventListener('click', () => {
    const stroke = state.redo.pop();
    if (stroke) state.strokes.push(stroke);
    redraw();
  });
  $('#clearButton').addEventListener('click', () => {
    state.strokes = [];
    state.redo = [];
    redraw();
  });
  $('#textInput').addEventListener('input', () => {
    const max = Number(state.config.maxChars);
    if ($('#textInput').value.length > max) $('#textInput').value = $('#textInput').value.slice(0, max);
    $('#charCounter').textContent = $('#textInput').value.length + ' / ' + max;
    redraw();
  });
  $('#submitButton').addEventListener('click', submit);
  window.addEventListener('resize', () => {
    if (!state.config || state.config.nameplateMode) return;
    clearTimeout(configureCanvas.timer);
    configureCanvas.timer = setTimeout(configureCanvas, 120);
  });

  init();
})();
