(() => {
  const state = {
    password: sessionStorage.getItem('peysonLaserAdmin') || '',
    jobs: [],
    config: null,
    counter: 0,
    filter: 'all',
    tab: 'jobs',
    poller: null,
    fontFaces: new Map(),
    savingFonts: new Set()
  };
  const $ = (selector) => document.querySelector(selector);

  function toast(message) {
    const el = $('#adminToast');
    el.textContent = message;
    el.classList.remove('hidden');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  async function api(url, options = {}) {
    const headers = Object.assign({}, options.headers || {}, { 'x-admin-password': state.password });
    const response = await fetch(url, Object.assign({}, options, { headers }));
    const type = response.headers.get('content-type') || '';
    const body = type.includes('application/json') ? await response.json() : await response.blob();
    if (!response.ok || body.success === false) throw new Error(body.error || '連線失敗');
    return body;
  }

  async function login(password) {
    state.password = password;
    await api('/api/admin/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password })
    });
    sessionStorage.setItem('peysonLaserAdmin', password);
    $('#loginOverlay').classList.add('hidden');
    await Promise.all([loadJobs(), loadConfig()]);
    startPolling();
  }

  function statusName(status) {
    return { waiting: '等待製作', processing: '製作中', completed: '已完成', cancelled: '已取消' }[status] || status;
  }

  function printName(job) {
    if (job.printStatus === 'printed') return '票券已印';
    if (job.printStatus === 'failed') return '出票失敗：' + (job.printError || '');
    if (job.printStatus === 'printing' || job.printStatus === 'queued') return '出票中';
    return '未自動出票';
  }

  function formatTime(iso) {
    return new Date(iso).toLocaleString('zh-TW', { hour12: false });
  }

  function filteredJobs() {
    const keyword = $('#jobSearch').value.trim().toLowerCase();
    return state.jobs.filter((job) => {
      const passFilter = state.filter === 'all' || job.status === state.filter;
      const passSearch = !keyword ||
        job.id.toLowerCase().includes(keyword) ||
        String(job.text || '').toLowerCase().includes(keyword) ||
        String(job.productColorName || '').toLowerCase().includes(keyword) ||
        String(job.orientationName || '').toLowerCase().includes(keyword);
      return passFilter && passSearch;
    });
  }

  function renderSummary() {
    $('#totalCount').textContent = state.jobs.filter((job) => job.status !== 'cancelled').length;
    $('#waitingCount').textContent = state.jobs.filter((job) => job.status === 'waiting').length;
    $('#processingCount').textContent = state.jobs.filter((job) => job.status === 'processing').length;
    $('#completedCount').textContent = state.jobs.filter((job) => job.status === 'completed').length;
  }

  function button(label, className, handler) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className || 'mini-button';
    el.textContent = label;
    el.addEventListener('click', handler);
    return el;
  }

  function renderJobs() {
    renderSummary();
    const list = $('#jobList');
    const jobs = filteredJobs();
    list.innerHTML = '';
    $('#emptyJobs').classList.toggle('hidden', jobs.length > 0);

    jobs.forEach((job) => {
      const card = document.createElement('article');
      card.className = 'job-card';

      const number = document.createElement('div');
      number.className = 'job-number';
      number.textContent = '#' + job.id;

      const meta = document.createElement('div');
      meta.className = 'job-meta';
      const title = document.createElement('strong');
      title.textContent = job.mode === 'handwriting'
        ? '手寫簽名'
        : (job.mode === 'combined' ? ((job.text || '文字') + '＋手寫') : (job.text || '文字雷雕'));
      const line1 = document.createElement('small');
      const details = [];
      if (job.nameplate) details.push('名牌', job.language === 'zh' ? '中文' : '英文');
      if (job.productColorName) details.push(job.productColorName + '色商品');
      if (job.orientationName) details.push(job.orientationName + '雷雕');
      details.push(statusName(job.status), formatTime(job.createdAt));
      line1.textContent = details.join('・');
      const line2 = document.createElement('small');
      line2.textContent = printName(job);
      if (job.printStatus === 'failed') line2.className = 'print-failed';
      meta.append(title, line1, line2);

      const fontLine = document.createElement('small');
      fontLine.className = 'job-font';
      fontLine.textContent = job.mode === 'handwriting'
        ? '字體：手寫（不使用字體）'
        : '字體：' + (job.fontName || (job.fontId ? '無法辨識（' + job.fontId + '）' : '未記錄'));
      if (job.productionName && job.productionName !== job.fontName) {
        fontLine.textContent += '（製作：' + job.productionName + '）';
      }
      meta.appendChild(fontLine);

      if (job.thumbnail) {
        const image = document.createElement('img');
        image.src = job.thumbnail;
        image.alt = job.id + ' 預覽';
        image.style.cssText = 'width:100%;max-width:300px;height:58px;object-fit:contain;object-position:left center;margin-top:8px;border:1px solid #eee;border-radius:7px;background:#fafafa';
        meta.appendChild(image);
      }

      const actions = document.createElement('div');
      actions.className = 'job-actions';
      if (job.nameplate) {
        actions.appendChild(button('複製姓名', 'mini-button', async () => {
          try { await navigator.clipboard.writeText(job.text); toast('姓名已複製'); }
          catch { toast('無法使用剪貼簿，請選取姓名複製'); }
        }));
      }
      if (job.status === 'waiting' || job.status === 'processing') {
        actions.appendChild(button('完成', 'mini-button dark', () => updateJob(job.id, 'completed')));
      }
      if (job.status !== 'cancelled') {
        actions.appendChild(button('取消訂單', 'mini-button danger-text', () => cancelJob(job.id)));
      }
      actions.appendChild(button('下載 PNG', 'mini-button dark', () => downloadPng(job)));
      if (job.status === 'completed') {
        actions.appendChild(button('改回製作中', 'mini-button', () => updateJob(job.id, 'processing')));
      } else if (job.status === 'cancelled') {
        actions.appendChild(button('恢復等待', 'mini-button', () => updateJob(job.id, 'waiting')));
      }
      if (job.status !== 'cancelled') {
        actions.appendChild(button('補印票券', 'mini-button', () => reprint(job.id)));
      }

      card.append(number, meta, actions);
      list.appendChild(card);
    });
  }

  async function loadJobs(silent = false) {
    try {
      const result = await api('/api/admin/jobs');
      state.jobs = result.jobs;
      state.counter = result.counter;
      $('#counterInput').value = state.counter;
      renderJobs();
    } catch (error) {
      if (!silent) toast(error.message);
      if (/密碼|401/.test(error.message)) logout();
    }
  }

  async function updateJob(id, status) {
    try {
      await api('/api/admin/jobs/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status })
      });
      await loadJobs(true);
    } catch (error) { toast(error.message); }
  }

  async function reprint(id) {
    try {
      await api('/api/admin/jobs/' + id + '/reprint', { method: 'POST' });
      toast('已送出補印指令');
      setTimeout(() => loadJobs(true), 1200);
    } catch (error) { toast(error.message); }
  }

  async function cancelJob(id) {
    if (!window.confirm('確定要取消訂單 #' + id + '？取消後資料仍會保留於後台。')) return;
    try {
      await api('/api/admin/jobs/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'cancelled' })
      });
      toast('訂單 #' + id + ' 已取消');
      await loadJobs(true);
    } catch (error) { toast(error.message); }
  }

  // Render on the production device only, keeping the ordering tablet independent
  // of font availability. Never export a silent substitute for a missing typeface.
  async function platePng(job) {
    const font = state.config?.fonts.find(f => f.id === job.fontId);
    if (!font) throw new Error('找不到訂單字體，請複製姓名並依訂單指定字體製作');
    const family = 'plate_' + font.id.replace(/[^a-zA-Z0-9]/g, '_');
    if (!state.fontFaces.has(family)) {
      const source = font.localName
        ? 'local("Microsoft JhengHei"), local("微軟正黑體"), local("MicrosoftJhengHeiRegular")'
        : 'url("' + (font.data || '/plate-fonts/' + font.asset) + '")';
      const face = new FontFace(family, source);
      state.fontFaces.set(family, face.load().then(loaded => document.fonts.add(loaded)));
    }
    try { await state.fontFaces.get(family); }
    catch {
      state.fontFaces.delete(family);
      throw new Error(font.localName ? '請在已安裝微軟正黑體的電腦下載，或複製姓名製作' : '字體讀取失敗，請重新下載');
    }
    const canvas = document.createElement('canvas');
    canvas.width = job.outputWidth;
    canvas.height = Math.round(job.outputWidth / job.canvasRatio);
    const ctx = canvas.getContext('2d');
    ctx.font = '100px ' + family;
    const bounds = ctx.measureText(job.text);
    const width = bounds.actualBoundingBoxLeft + bounds.actualBoundingBoxRight;
    const height = bounds.actualBoundingBoxAscent + bounds.actualBoundingBoxDescent;
    if (!width || !height) throw new Error('無法產生圖檔，請核對文字與字體');
    const scale = Math.min(canvas.width * .82 / width, canvas.height * .72 / height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale, scale);
    ctx.fillText(job.text, (bounds.actualBoundingBoxLeft - bounds.actualBoundingBoxRight) / 2,
      (bounds.actualBoundingBoxAscent - bounds.actualBoundingBoxDescent) / 2);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('無法產生 PNG，請再試一次');
    return blob;
  }

  async function downloadPng(job) {
    try {
      const blob = job.nameplate && !job.hasPng ? await platePng(job) :
        await api('/api/admin/jobs/' + job.id + '/file/png');
      if (job.status === 'waiting') {
        await api('/api/admin/jobs/' + job.id, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'processing' })
        });
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = job.id + '.png';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      if (job.status === 'waiting') toast('PNG 已下載，狀態已改為製作中');
      await loadJobs(true);
    } catch (error) { toast(error.message); }
  }

  async function registerFonts(fonts) {
    for (const font of fonts) {
      const source = font.data || font.url;
      if (!source || state.fontFaces.has(font.id)) continue;
      try {
        const face = new FontFace(font.family, 'url("' + source + '")');
        const loading = face.load();
        state.fontFaces.set(font.id, loading);
        await loading;
        document.fonts.add(face);
      } catch (error) {
        state.fontFaces.delete(font.id);
        console.warn(error);
      }
    }
  }

  function showEditorSettings() {
    const plate = $('#settingsForm').editor.value === 'plate';
    $('#standardSettings').classList.toggle('hidden', plate);
    $('#plateSettings').classList.toggle('hidden', !plate);
  }

  function fillSettings() {
    const form = $('#settingsForm');
    const c = state.config;
    form.eventName.value = c.eventName;
    form.editor.value = c.nameplateMode ? 'plate' : 'standard';
    showEditorSettings();
    form.eventSubtitle.value = c.eventSubtitle;
    form.modeHandwriting.checked = c.modes.includes('handwriting');
    form.modeTyping.checked = c.modes.includes('typing');
    form.maxChars.value = c.maxChars;
    form.canvasRatio.value = c.canvasRatio;
    form.outputWidth.value = c.outputWidth;
    form.ticketPrefix.value = c.ticketPrefix || '';
    form.ticketMessage.value = c.ticketMessage || '';
    form.selectedPrinter.value = c.selectedPrinter || '01';
    form.autoPrint.checked = Boolean(c.autoPrint);
    $('#counterInput').value = state.counter;
  }

  function renderAdminFonts() {
    const wrap = $('#adminFontList');
    wrap.innerHTML = '';
    state.config.fonts.forEach((font) => {
      const row = document.createElement('div');
      row.className = 'admin-font-item';
      const preview = document.createElement('div');
      preview.className = 'admin-font-preview';
      if (font.language) {
        preview.textContent = (font.language === 'zh' ? '名牌・中文｜' : '名牌・英文｜') + font.name;
        if (font.productionName) preview.textContent += '（製作：' + font.productionName + '）';
        if (font.localName) preview.textContent += '（製作電腦需安裝）';
      } else {
        preview.style.fontFamily = font.family;
        preview.textContent = '一般｜' + font.name + ' Aa';
      }
      row.appendChild(preview);
      const actions = document.createElement('div');
      actions.className = 'font-admin-actions';
      const label = document.createElement('label');
      label.className = 'font-enabled-toggle';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = font.enabled !== false;
      checkbox.disabled = state.savingFonts.has(font.id);
      checkbox.setAttribute('aria-label', font.name + '：前台使用');
      checkbox.addEventListener('change', () => toggleFont(font, checkbox.checked));
      label.append(checkbox, document.createTextNode('前台使用'));
      const remove = button('刪除', 'mini-button danger-text', () => deleteFont(font.id));
      remove.disabled = state.savingFonts.has(font.id);
      actions.append(label, remove);
      row.appendChild(actions);
      wrap.appendChild(row);
    });
  }

  async function toggleFont(font, enabled) {
    if (state.savingFonts.has(font.id)) return;
    state.savingFonts.add(font.id);
    renderAdminFonts();
    try {
      const result = await api('/api/admin/fonts/' + encodeURIComponent(font.id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const current = state.config.fonts.find((item) => item.id === font.id);
      if (current) current.enabled = result.enabled;
      toast(result.enabled ? '已開放前台使用' : '已從前台隱藏，字體仍保留在後台');
    } catch (error) { toast(error.message); }
    finally {
      state.savingFonts.delete(font.id);
      renderAdminFonts();
    }
  }

  async function loadConfig() {
    try {
      const result = await api('/api/admin/config');
      state.config = result.config;
      const activePrinter = state.config.selectedPrinter || '01';
      $('#printerStatusText').textContent = result.printerConfigured
        ? '出票機 ' + activePrinter + ' 已完成設定'
        : '出票機 ' + activePrinter + ' 尚未設定';
      fillSettings();
      renderAdminFonts();
      if (!state.config.nameplateMode) registerFonts(state.config.fonts.filter(f => !f.language)).then(renderAdminFonts);
    } catch (error) { toast(error.message); }
  }

  async function saveSettings(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const modes = [];
    if (form.modeHandwriting.checked) modes.push('handwriting');
    if (form.modeTyping.checked) modes.push('typing');
    const nameplateMode = form.editor.value === 'plate';
    if (!nameplateMode && !modes.length) return toast('至少需要開啟一種功能');

    try {
      const result = await api('/api/admin/config', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          eventName: form.eventName.value,
          eventSubtitle: form.eventSubtitle.value,
          nameplateMode,
          modes: nameplateMode ? state.config.modes : modes,
          maxChars: Number(form.maxChars.value),
          canvasRatio: Number(form.canvasRatio.value),
          outputWidth: Number(form.outputWidth.value),
          ticketPrefix: form.ticketPrefix.value,
          ticketMessage: form.ticketMessage.value,
          selectedPrinter: form.selectedPrinter.value,
          autoPrint: form.autoPrint.checked
        })
      });
      state.config = result.config;
      fillSettings();
      toast('場次設定已儲存');
    } catch (error) { toast(error.message); }
  }

  async function resetCounter() {
    const value = Number($('#counterInput').value || 0);
    if (!confirm('確定將目前流水號改為 ' + value + '？下一筆會從 ' + String(value + 1).padStart(3, '0') + ' 開始。')) return;
    try {
      const result = await api('/api/admin/reset-counter', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ value })
      });
      state.counter = result.counter;
      toast('流水號已更新');
    } catch (error) { toast(error.message); }
  }

  async function resetEvent() {
    const count = state.jobs.length;
    if (!confirm('確定重製活動？目前 ' + count + ' 筆訂單將全部刪除，流水號歸零。字體與其他設定會保留。')) return;
    const confirmation = prompt('此操作無法復原。請輸入「重製」確認：');
    if (confirmation !== '重製') return toast('確認文字不正確，未執行重製');
    try {
      const result = await api('/api/admin/reset-event', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirmation })
      });
      state.filter = 'all';
      $('#jobSearch').value = '';
      document.querySelectorAll('.filter-button').forEach((button) => {
        button.classList.toggle('active', button.dataset.filter === 'all');
      });
      await loadJobs(true);
      toast('活動已重製：刪除 ' + result.clearedJobs + ' 筆訂單，流水號已歸零');
    } catch (error) { toast(error.message); }
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('檔案讀取失敗'));
      reader.readAsDataURL(file);
    });
  }

  async function uploadFont(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = $('#fontFileInput').files[0];
    const name = $('#fontNameInput').value.trim();
    if (!file || !name) return;
    try {
      const data = await fileToDataUrl(file);
      await api('/api/admin/fonts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, data, mime: file.type, language: $('#fontLanguage').value, enabled: $('#fontEnabledInput').checked })
      });
      form.reset();
      await loadConfig();
      toast('字體已上傳');
    } catch (error) { toast(error.message); }
  }

  async function deleteFont(id) {
    if (!confirm('確定永久刪除這個字體？若只想從前台隱藏，請取消勾選「前台使用」。')) return;
    try {
      await api('/api/admin/fonts/' + id, { method: 'DELETE' });
      await loadConfig();
      toast('字體已刪除');
    } catch (error) { toast(error.message); }
  }

  async function printerStatus() {
    $('#printerStatusText').textContent = '檢查中…';
    try {
      const printerId = $('#settingsForm').selectedPrinter.value;
      const result = await api('/api/admin/printer-status?printerId=' + encodeURIComponent(printerId));
      $('#printerStatusText').textContent = (result.printer?.name || '出票機 ' + printerId) + ' 狀態：' + String(result.data);
    } catch (error) {
      $('#printerStatusText').textContent = error.message;
    }
  }

  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.tab === tab));
    document.querySelectorAll('.admin-tab').forEach((section) => section.classList.add('hidden'));
    $('#' + tab + 'Tab').classList.remove('hidden');
  }

  function startPolling() {
    clearInterval(state.poller);
    state.poller = setInterval(() => {
      if (state.tab === 'jobs' && !document.hidden) loadJobs(true);
    }, 3000);
  }

  function logout() {
    clearInterval(state.poller);
    sessionStorage.removeItem('peysonLaserAdmin');
    state.password = '';
    $('#passwordInput').value = '';
    $('#loginOverlay').classList.remove('hidden');
  }

  $('#loginForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('#loginError').textContent = '';
    try { await login($('#passwordInput').value); }
    catch (error) { $('#loginError').textContent = error.message; }
  });
  $('#logoutButton').addEventListener('click', logout);
  $('#refreshButton').addEventListener('click', () => Promise.all([loadJobs(), loadConfig()]));
  document.querySelectorAll('.nav-button').forEach((button) => button.addEventListener('click', () => switchTab(button.dataset.tab)));
  document.querySelectorAll('.filter-button').forEach((button) => button.addEventListener('click', () => {
    state.filter = button.dataset.filter;
    document.querySelectorAll('.filter-button').forEach((item) => item.classList.toggle('active', item === button));
    renderJobs();
  }));
  $('#jobSearch').addEventListener('input', renderJobs);
  $('#settingsForm').addEventListener('submit', saveSettings);
  $('#settingsForm').editor.addEventListener('change', showEditorSettings);
  $('#resetCounterButton').addEventListener('click', resetCounter);
  $('#resetEventButton').addEventListener('click', resetEvent);
  $('#fontUploadForm').addEventListener('submit', uploadFont);
  $('#printerStatusButton').addEventListener('click', printerStatus);

  if (state.password) {
    login(state.password).catch(() => logout());
  }
})();
