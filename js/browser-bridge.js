(async () => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const resultEl = $('#result');
  const expressionEl = $('#expression');
  const historyList = $('#history-list');
  const KEY_HISTORY = 'orbit-history-v1';
  const KEY_THEME = 'js-calc-theme-v2';
  const KEY_MEMORY = 'orbit-memory-v1';
  let expression = '';
  let lastAnswer = 0;
  let degreeMode = true;
  let justEvaluated = false;
  let history = readStorage(KEY_HISTORY, []);
  let memory = Number(readStorage(KEY_MEMORY, 0)) || 0;
  let toastTimer;
  let aiMessages = [];
  let aiBusy = false;
  const AI_SETTINGS_KEY = 'orbit-ai-settings-v1';
  const AI_KEY_KEY = 'orbit-ai-key-v1';

  function readStorage(key, fallback) {
    try { const value = localStorage.getItem(key); return value === null ? fallback : JSON.parse(value); } catch { return fallback; }
  }
  function writeStorage(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private browsing may disable storage. */ }
  }
  function format(value) {
    if (!Number.isFinite(value)) throw new Error(value === Infinity || value === -Infinity ? 'Result is too large.' : 'That operation is not defined.');
    if (Object.is(value, -0)) value = 0;
    const rounded = Number.parseFloat(value.toPrecision(12));
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 10, useGrouping: true }).format(rounded);
  }

  let mathEngine = null;
  async function loadMathEngine() {
    const response = await fetch('./wasm/math_engine.wasm', { cache: 'no-cache' });
    if (!response.ok) throw new Error('Could not load the Rust math engine. Serve this folder over localhost or HTTPS.');
    const bytes = await response.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return instance.exports;
  }

  // The Rust/WASM engine handles math; this adapter only normalizes browser input.
  function evaluate(source, xValue) {
    if (!mathEngine) throw new Error('Rust math engine is still loading.');
    const input = source.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/π/g, 'pi').replace(/\s+/g, '');
    const bytes = new TextEncoder().encode(input);
    if (!bytes.length || bytes.length > 4096) throw new Error('Enter an expression shorter than 4096 characters.');
    const pointer = mathEngine.input_ptr();
    new Uint8Array(mathEngine.memory.buffer, pointer, bytes.length).set(bytes);
    const value = mathEngine.evaluate_input(bytes.length, xValue === undefined ? 0 : xValue, degreeMode ? 1 : 0, xValue === undefined ? 0 : 1);
    if (Number.isNaN(value)) {
      const messages = {
        1: 'Check the expression and parentheses.', 2: 'The variable x is available in graph mode.',
        3: 'You can’t divide by zero.', 4: 'That function is outside its domain.',
        5: 'Factorial needs a whole number from 0 to 170.', 6: 'Result is too large.',
      };
      throw new Error(messages[mathEngine.last_error()] || 'Check the expression and try again.');
    }
    if (!Number.isFinite(value)) throw new Error('Result is too large.');
    return value;
  }

  function readable(text) { return text.replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−'); }
  function renderDisplay() {
    expressionEl.textContent = expression ? readable(expression) : '\u00a0';
    expressionEl.classList.toggle('has-expression', Boolean(expression));
  }
  function showToast(message) {
    const toast = $('#toast'); toast.textContent = message; toast.classList.add('visible');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('visible'), 1900);
  }
  function showError(message) {
    resultEl.textContent = message; resultEl.classList.add('error');
    window.setTimeout(() => resultEl.classList.remove('error'), 2100);
  }
  function updateMemory() {
    $('#memory-indicator').hidden = memory === 0;
    $('#memory-value').textContent = format(memory);
    writeStorage(KEY_MEMORY, memory);
  }
  function calculate() {
    if (!expression.trim()) { showError('Enter an expression'); return; }
    try {
      const value = evaluate(expression);
      const entry = { expression: readable(expression), value, result: format(value), id: Date.now() + Math.random() };
      lastAnswer = value; resultEl.textContent = entry.result; resultEl.classList.remove('error');
      history.unshift(entry); history = history.slice(0, 40); writeStorage(KEY_HISTORY, history); renderHistory();
      expressionEl.textContent = `${entry.expression} =`; expressionEl.classList.add('has-expression');
      expression = String(value); justEvaluated = true;
    } catch (error) { showError(error.message || 'Check the expression and try again.'); }
  }
  function renderHistory() {
    if (!history.length) {
      historyList.innerHTML = '<div class="empty-history"><p>No calculations yet.</p></div>'; return;
    }
    historyList.innerHTML = history.map((item) => `<button class="history-entry" data-history-id="${item.id}"><span>${escapeHtml(item.expression)}</span><strong>${escapeHtml(item.result)}</strong></button>`).join('');
  }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function insert(value) {
    if (justEvaluated && /[0-9.(a-zπ]/i.test(value)) { expression = ''; resultEl.textContent = '0'; }
    justEvaluated = false; resultEl.classList.remove('error'); expression += value; renderDisplay();
  }
  function clear() { expression = ''; justEvaluated = false; resultEl.textContent = '0'; resultEl.classList.remove('error'); renderDisplay(); }
  function backspace() { if (justEvaluated) { clear(); return; } expression = expression.slice(0, -1); renderDisplay(); }
  function toggleSign() {
    if (!expression) { expression = '-'; }
    else if (justEvaluated) { expression = `-(${expression})`; justEvaluated = false; }
    else { const match = expression.match(/(\d*\.?\d+(?:e[+-]?\d+)?)$/i); if (match) { const start = match.index; const preceding = expression.slice(0, start); expression = preceding.endsWith('-') && !preceding.endsWith('(-') ? `${preceding.slice(0, -1)}+${match[0]}` : `${preceding}-${match[0]}`; } else expression = `-(${expression})`; }
    renderDisplay();
  }
  function percent() {
    if (!expression) return;
    const match = expression.match(/(\d*\.?\d+(?:e[+-]?\d+)?)$/i);
    if (match) expression = expression.slice(0, match.index) + `${match[0]}%`;
    renderDisplay();
  }
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme; writeStorage(KEY_THEME, theme);
    document.querySelector('meta[name="theme-color"]').content = theme === 'light' ? '#f5f5f2' : '#101113';
  }
  $('#keypad').addEventListener('click', (event) => {
    const key = event.target.closest('button'); if (!key) return;
    if (key.dataset.insert !== undefined) { insert(key.dataset.insert); return; }
    switch (key.dataset.action) {
      case 'equals': calculate(); break;
      case 'clear': clear(); break;
      case 'backspace': backspace(); break;
      case 'sign': toggleSign(); break;
      case 'percent': percent(); break;
      case 'ans': insert(String(lastAnswer)); break;
      case 'history-toggle': $('.history-panel').classList.toggle('history-hidden'); break;
      case 'memory-clear': memory = 0; updateMemory(); showToast('Memory cleared'); break;
      case 'memory-recall': insert(String(memory)); break;
      case 'memory-add': case 'memory-subtract':
        try { memory += (key.dataset.action === 'memory-add' ? 1 : -1) * (expression ? evaluate(expression) : Number(resultEl.textContent.replace(/,/g, '')) || 0); updateMemory(); showToast(key.dataset.action === 'memory-add' ? 'Added to memory' : 'Subtracted from memory'); } catch (error) { showError(error.message); } break;
      default: break;
    }
  });
  $('#history-list').addEventListener('click', (event) => {
    const entry = event.target.closest('[data-history-id]'); if (!entry) return;
    const item = history.find((row) => String(row.id) === entry.dataset.historyId); if (!item) return;
    expression = String(item.value); resultEl.textContent = item.result; justEvaluated = true; expressionEl.textContent = `${item.expression} =`; expressionEl.classList.add('has-expression');
  });
  function clearHistory() { history = []; writeStorage(KEY_HISTORY, history); renderHistory(); showToast('History cleared'); }
  $('#clear-history').addEventListener('click', clearHistory);
  $('#history-clear-icon').addEventListener('click', clearHistory);
  $('#theme-toggle').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
  $('#deg-toggle').addEventListener('click', () => { degreeMode = true; $('#deg-toggle').classList.add('selected'); $('#rad-toggle').classList.remove('selected'); $('#deg-toggle').setAttribute('aria-pressed', 'true'); $('#rad-toggle').setAttribute('aria-pressed', 'false'); if ($('#graph-dialog').open) { $('#graph-angle-note').textContent = 'Trig uses DEG'; redrawGraph(); } });
  $('#rad-toggle').addEventListener('click', () => { degreeMode = false; $('#rad-toggle').classList.add('selected'); $('#deg-toggle').classList.remove('selected'); $('#rad-toggle').setAttribute('aria-pressed', 'true'); $('#deg-toggle').setAttribute('aria-pressed', 'false'); if ($('#graph-dialog').open) { $('#graph-angle-note').textContent = 'Trig uses RAD'; redrawGraph(); } });
  $('#copy-result').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(String(lastAnswer)); showToast('Result copied'); } catch { showToast('Clipboard isn’t available here'); }
  });
  const shortcutsDialog = $('#shortcuts-dialog');
  $('#theme-toggle').addEventListener('contextmenu', (event) => { event.preventDefault(); shortcutsDialog.showModal(); });
  $('.keyboard-hint').addEventListener('click', () => shortcutsDialog.showModal());
  document.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey) { if (event.key.toLowerCase() === 'k') { event.preventDefault(); shortcutsDialog.showModal(); } return; }
    if (shortcutsDialog.open || $('#ai-dialog').open || $('#graph-dialog').open || event.target.matches('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'Enter' || event.key === '=') { event.preventDefault(); calculate(); }
    else if (event.key === 'Escape') clear();
    else if (event.key === 'Backspace') { event.preventDefault(); backspace(); }
    else if (/^[0-9.+*/^!()%()-]$/.test(event.key)) insert(event.key);
    else if (event.key.toLowerCase() === 'p') insert('π');
    else if (event.key.toLowerCase() === 'e') insert('e');
  });

  const aiDialog = $('#ai-dialog');
  const aiPrompt = $('#ai-prompt');
  const aiConversation = $('#ai-conversation');
  const aiSettings = $('#ai-settings');
  const aiConfig = readStorage(AI_SETTINGS_KEY, { endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' });
  $('#ai-endpoint').value = aiConfig.endpoint || 'https://api.openai.com/v1/chat/completions';
  $('#ai-model').value = aiConfig.model || 'gpt-4o-mini';
  function updateAIKeyState() {
    $('#ai-key-state').textContent = sessionStorage.getItem(AI_KEY_KEY) ? 'Key ready for this session' : 'Not set';
  }
  function openAI() { aiDialog.showModal(); window.setTimeout(() => aiPrompt.focus(), 50); }
  function renderAIMessages() {
    if (!aiMessages.length) {
      aiConversation.innerHTML = '<div class="ai-empty"><span>✳</span><p>Your AI conversation will appear here.</p></div>'; return;
    }
    aiConversation.innerHTML = aiMessages.map((message) => `<div class="ai-message ${message.role}${message.pending ? ' pending' : ''}">${escapeHtml(message.content)}</div>`).join('');
    aiConversation.scrollTop = aiConversation.scrollHeight;
  }
  function resolveAIEndpoint(rawEndpoint) {
    const endpoint = new URL(rawEndpoint);
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname))) {
      throw new Error('Use an HTTPS endpoint (HTTP is allowed for localhost).');
    }
    if (!/\/chat\/completions\/?$/.test(endpoint.pathname)) endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}/chat/completions`;
    return endpoint.toString();
  }
  async function askAI(prompt) {
    const question = prompt.trim();
    if (!question || aiBusy) return;
    const apiKey = sessionStorage.getItem(AI_KEY_KEY);
    if (!apiKey) {
      aiSettings.hidden = false; $('#ai-settings-toggle').setAttribute('aria-expanded', 'true');
      $('#ai-key').focus();
      aiMessages.push({ role: 'assistant', content: 'Add your API key in API settings to start a conversation. Your key is kept in this browser session.' });
      renderAIMessages(); return;
    }
    const currentExpression = expressionEl.textContent.trim();
    const currentResult = resultEl.textContent.trim();
    const contextualQuestion = currentExpression && currentExpression !== ' ' && currentExpression !== '\u00a0'
      ? `Calculator currently shows expression “${currentExpression}” and result “${currentResult}”.\n\nUser question: ${question}`
      : question;
    aiMessages.push({ role: 'user', content: question });
    const pendingMessage = { role: 'assistant', content: 'Thinking…', pending: true };
    aiMessages.push(pendingMessage); renderAIMessages(); aiPrompt.value = '';
    aiBusy = true; $('#ai-send').disabled = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 45000);
    try {
      const endpoint = resolveAIEndpoint($('#ai-endpoint').value.trim());
      const model = $('#ai-model').value.trim();
      if (!model) throw new Error('Enter a model name in API settings.');
      const recentMessages = aiMessages.filter((message) => !message.pending).slice(-9, -1).map(({ role, content }) => ({ role, content }));
      const response = await fetch(endpoint, {
        method: 'POST', signal: controller.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: 'You are the JS-Calc math tutor, a patient and precise math tutor. Explain mathematical ideas in clear, concise steps, format equations as plain text, and state assumptions. Never claim to have calculated a value unless you have derived it. If asked for a calculation, show a short derivation and the result.' },
            ...recentMessages,
            { role: 'user', content: contextualQuestion },
          ],
          temperature: 0.3,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message || `The AI service returned HTTP ${response.status}. Check your key, model, and endpoint.`);
      const answer = data.choices?.[0]?.message?.content;
      if (typeof answer !== 'string' || !answer.trim()) throw new Error('The AI service returned no text. Check that the selected model supports chat completions.');
      pendingMessage.content = answer.trim(); delete pendingMessage.pending;
    } catch (error) {
      pendingMessage.content = error.name === 'AbortError'
        ? 'The request took too long. Please try again.'
        : error instanceof TypeError
          ? 'Could not reach this API. Check the endpoint and whether it allows browser requests (CORS).'
          : error.message || 'The request failed. Check your API settings and try again.';
      delete pendingMessage.pending;
    } finally {
      window.clearTimeout(timeout); aiBusy = false; $('#ai-send').disabled = false; renderAIMessages(); aiPrompt.focus();
    }
  }
  $('#ai-open').addEventListener('click', openAI);
  $('#ai-close').addEventListener('click', () => aiDialog.close());
  aiDialog.addEventListener('click', (event) => { if (event.target === aiDialog) aiDialog.close(); });
  $('#ai-form').addEventListener('submit', (event) => { event.preventDefault(); askAI(aiPrompt.value); });
  $('#ai-prompt').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); $('#ai-form').requestSubmit(); }
  });
  $('#ai-suggestions').addEventListener('click', (event) => {
    const suggestion = event.target.closest('[data-prompt]'); if (!suggestion) return;
    aiPrompt.value = suggestion.dataset.prompt; $('#ai-form').requestSubmit();
  });
  $('#ai-settings-toggle').addEventListener('click', (event) => {
    aiSettings.hidden = !aiSettings.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!aiSettings.hidden));
  });
  $('#ai-settings').addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      const endpoint = resolveAIEndpoint($('#ai-endpoint').value.trim());
      const model = $('#ai-model').value.trim();
      if (!model) throw new Error('Enter a model name.');
      const key = $('#ai-key').value.trim();
      if (key) sessionStorage.setItem(AI_KEY_KEY, key);
      writeStorage(AI_SETTINGS_KEY, { endpoint, model });
      $('#ai-endpoint').value = endpoint;
      $('#ai-key').value = '';
      updateAIKeyState(); showToast('AI settings saved for this session');
    } catch (error) { showToast(error.message); }
  });
  updateAIKeyState();

  const graphDialog = $('#graph-dialog');
  const graphCanvas = $('#graph-canvas');
  const graphContext = graphCanvas.getContext('2d');
  const graphFormulas = $('#graph-expressions');
  const graphRange = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };
  const graphColors = ['#b7a1ff', '#76ddbd', '#ffbf69', '#ff8397', '#74c8ff'];
  let graphFunctions = [];
  let graphHover = null;
  let graphDrag = null;
  let graphHasPlot = false;

  function graphSize() {
    const bounds = graphCanvas.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(bounds.width * ratio));
    const height = Math.max(1, Math.round(bounds.height * ratio));
    if (graphCanvas.width !== width || graphCanvas.height !== height) { graphCanvas.width = width; graphCanvas.height = height; }
    return { width, height };
  }
  function graphColorsFromTheme() {
    const style = getComputedStyle(document.documentElement);
    return { grid: style.getPropertyValue('--line').trim(), text: style.getPropertyValue('--muted').trim(), axis: style.getPropertyValue('--subtle').trim(), background: style.getPropertyValue('--bg').trim() };
  }
  function graphTickStep(span) {
    const rough = span / 8;
    const power = 10 ** Math.floor(Math.log10(rough || 1));
    const fraction = rough / power;
    return (fraction < 1.5 ? 1 : fraction < 3.5 ? 2 : fraction < 7.5 ? 5 : 10) * power;
  }
  function graphNumber(value) { return Number(value.toPrecision(5)).toString(); }
  function graphPoint(x, y, width, height) {
    return { x: (x - graphRange.xMin) / (graphRange.xMax - graphRange.xMin) * width,
      y: height - (y - graphRange.yMin) / (graphRange.yMax - graphRange.yMin) * height };
  }
  function redrawGraph() {
    if (!graphContext || !graphDialog.open) return;
    const { width, height } = graphSize();
    const theme = graphColorsFromTheme();
    graphContext.clearRect(0, 0, width, height);
    graphContext.fillStyle = theme.background; graphContext.fillRect(0, 0, width, height);
    if (!graphHasPlot || !graphFunctions.length) return;
    graphContext.save(); graphContext.scale(width / (graphCanvas.clientWidth || width), height / (graphCanvas.clientHeight || height));
    const w = graphCanvas.clientWidth || width; const h = graphCanvas.clientHeight || height;
    graphContext.lineWidth = 1; graphContext.strokeStyle = theme.grid; graphContext.fillStyle = theme.text;
    graphContext.font = '10px "DM Mono", monospace';
    const xStep = graphTickStep(graphRange.xMax - graphRange.xMin);
    const yStep = graphTickStep(graphRange.yMax - graphRange.yMin);
    const xStart = Math.ceil(graphRange.xMin / xStep) * xStep;
    const yStart = Math.ceil(graphRange.yMin / yStep) * yStep;
    for (let x = xStart; x <= graphRange.xMax; x += xStep) {
      const px = graphPoint(x, 0, w, h).x;
      graphContext.beginPath(); graphContext.moveTo(px, 0); graphContext.lineTo(px, h); graphContext.stroke();
      if (Math.abs(px) > 30 && Math.abs(px - w) > 30) graphContext.fillText(graphNumber(x), px + 4, Math.max(12, Math.min(h - 5, graphRange.yMin <= 0 && graphRange.yMax >= 0 ? graphPoint(0, 0, w, h).y + 14 : h - 5)));
    }
    for (let y = yStart; y <= graphRange.yMax; y += yStep) {
      const py = graphPoint(0, y, w, h).y;
      graphContext.beginPath(); graphContext.moveTo(0, py); graphContext.lineTo(w, py); graphContext.stroke();
      if (Math.abs(py) > 12 && Math.abs(py - h) > 12) graphContext.fillText(graphNumber(y), 5, py - 4);
    }
    graphContext.strokeStyle = theme.axis; graphContext.lineWidth = 1.2;
    if (graphRange.xMin <= 0 && graphRange.xMax >= 0) { const axis = graphPoint(0, 0, w, h).x; graphContext.beginPath(); graphContext.moveTo(axis, 0); graphContext.lineTo(axis, h); graphContext.stroke(); }
    if (graphRange.yMin <= 0 && graphRange.yMax >= 0) { const axis = graphPoint(0, 0, w, h).y; graphContext.beginPath(); graphContext.moveTo(0, axis); graphContext.lineTo(w, axis); graphContext.stroke(); }

    const samples = Math.max(300, Math.min(1800, Math.round(w * 1.5)));
    const plotted = graphFunctions.map((fn) => {
      const points = [];
      for (let i = 0; i <= samples; i += 1) {
        const x = graphRange.xMin + (graphRange.xMax - graphRange.xMin) * i / samples;
        let y = null;
        try { const value = evaluate(fn.expression, x); if (Number.isFinite(value) && Math.abs(value) < 1e10) y = value; } catch { /* Gaps in a function (for example, log(x) at x <= 0) break the curve. */ }
        points.push({ x, y });
      }
      return { ...fn, points };
    });
    graphContext.save(); graphContext.beginPath(); graphContext.rect(0, 0, w, h); graphContext.clip();
    plotted.forEach((fn) => {
      graphContext.beginPath(); graphContext.strokeStyle = fn.color; graphContext.lineWidth = 2;
      let drawing = false; let previousY = null;
      fn.points.forEach((point) => {
        if (point.y === null || point.y < graphRange.yMin - (graphRange.yMax - graphRange.yMin) * 2 || point.y > graphRange.yMax + (graphRange.yMax - graphRange.yMin) * 2) { drawing = false; previousY = null; return; }
        const pixel = graphPoint(point.x, point.y, w, h);
        if (!drawing || (previousY !== null && Math.abs(pixel.y - previousY) > h * .75)) graphContext.moveTo(pixel.x, pixel.y);
        else graphContext.lineTo(pixel.x, pixel.y);
        drawing = true; previousY = pixel.y;
      });
      graphContext.stroke();
    });
    graphContext.restore();
    if (graphHover) {
      const x = Math.max(0, Math.min(w, graphHover.x));
      graphContext.setLineDash([3, 4]); graphContext.strokeStyle = theme.text; graphContext.lineWidth = 1;
      graphContext.beginPath(); graphContext.moveTo(x, 0); graphContext.lineTo(x, h); graphContext.stroke(); graphContext.setLineDash([]);
      plotted.forEach((fn) => {
        try {
          const value = evaluate(fn.expression, graphRange.xMin + x / w * (graphRange.xMax - graphRange.xMin));
          if (!Number.isFinite(value) || value < graphRange.yMin || value > graphRange.yMax) return;
          const point = graphPoint(graphRange.xMin + x / w * (graphRange.xMax - graphRange.xMin), value, w, h);
          graphContext.beginPath(); graphContext.fillStyle = fn.color; graphContext.arc(point.x, point.y, 4, 0, Math.PI * 2); graphContext.fill();
        } catch { /* No trace point where a function is undefined. */ }
      });
    }
    graphContext.restore();
  }
  function plotGraphs() {
    const expressions = graphFormulas.value.split(/[\n;]/).map((line) => line.trim().replace(/^y\s*=\s*/i, '')).filter(Boolean);
    const min = Number($('#graph-x-min').value); const max = Number($('#graph-x-max').value);
    if (!expressions.length) { showToast('Enter at least one function of x.'); return; }
    if (expressions.length > graphColors.length) { showToast('Plot up to five functions at a time.'); return; }
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(max - min) || min >= max || max - min < 1e-9) { showToast('Enter a valid x range with minimum below maximum.'); return; }
    try {
      const functions = expressions.map((expression, index) => {
        let validAtSomePoint = false;
        let lastError;
        for (let sample = 0; sample <= 20; sample += 1) {
          try { evaluate(expression, min + (max - min) * sample / 20); validAtSomePoint = true; break; }
          catch (error) { lastError = error; }
        }
        if (!validAtSomePoint) throw lastError || new Error('Could not evaluate that function in the selected range.');
        return { expression, color: graphColors[index] };
      });
      graphFunctions = functions; graphRange.xMin = min; graphRange.xMax = max; graphRange.yMin = -5; graphRange.yMax = 5; graphHover = null; graphHasPlot = true;
      const sampleValues = [];
      const count = 500;
      functions.forEach((fn) => {
        for (let i = 0; i <= count; i += 1) {
          try { const value = evaluate(fn.expression, min + (max - min) * i / count); if (Number.isFinite(value) && Math.abs(value) < 1e7) sampleValues.push(value); } catch { /* Ignore undefined points while fitting the view. */ }
        }
      });
      if (sampleValues.length) {
        sampleValues.sort((a, b) => a - b);
        const low = sampleValues[Math.floor(sampleValues.length * .02)];
        const high = sampleValues[Math.min(sampleValues.length - 1, Math.floor(sampleValues.length * .98))];
        const span = Math.max(high - low, Math.abs(high || low) * .1, 1);
        graphRange.yMin = low - span * .08; graphRange.yMax = high + span * .08;
      }
      $('#graph-empty').hidden = true;
      $('#graph-angle-note').textContent = `Trig uses ${degreeMode ? 'DEG' : 'RAD'}`;
      $('#graph-legend').innerHTML = functions.map((fn) => `<span class="graph-legend-item"><i class="graph-legend-swatch" style="background:${fn.color}"></i>${escapeHtml(fn.expression)}</span>`).join('');
      redrawGraph();
    } catch (error) { showToast(error.message || 'Could not parse one of those functions.'); }
  }
  function zoomGraph(factor, centerX = (graphRange.xMin + graphRange.xMax) / 2, centerY = (graphRange.yMin + graphRange.yMax) / 2) {
    const xScale = (graphRange.xMax - graphRange.xMin) * factor;
    const yScale = (graphRange.yMax - graphRange.yMin) * factor;
    const xRatio = (centerX - graphRange.xMin) / (graphRange.xMax - graphRange.xMin);
    const yRatio = (centerY - graphRange.yMin) / (graphRange.yMax - graphRange.yMin);
    graphRange.xMin = centerX - xScale * xRatio; graphRange.xMax = graphRange.xMin + xScale;
    graphRange.yMin = centerY - yScale * yRatio; graphRange.yMax = graphRange.yMin + yScale;
    $('#graph-x-min').value = graphNumber(graphRange.xMin); $('#graph-x-max').value = graphNumber(graphRange.xMax);
    redrawGraph();
  }
  $('#graph-open').addEventListener('click', () => {
    graphDialog.showModal(); $('#graph-angle-note').textContent = `Trig uses ${degreeMode ? 'DEG' : 'RAD'}`;
    window.requestAnimationFrame(() => { if (graphHasPlot) redrawGraph(); });
  });
  $('#graph-close').addEventListener('click', () => graphDialog.close());
  graphDialog.addEventListener('click', (event) => { if (event.target === graphDialog) graphDialog.close(); });
  $('#graph-form').addEventListener('submit', (event) => { event.preventDefault(); plotGraphs(); });
  $('#graph-zoom-in').addEventListener('click', () => zoomGraph(.8));
  $('#graph-zoom-out').addEventListener('click', () => zoomGraph(1.25));
  $('#graph-reset').addEventListener('click', () => { $('#graph-x-min').value = '-10'; $('#graph-x-max').value = '10'; plotGraphs(); });
  graphCanvas.addEventListener('pointerdown', (event) => {
    if (!graphHasPlot) return;
    graphCanvas.setPointerCapture(event.pointerId);
    graphDrag = { x: event.offsetX, y: event.offsetY, xMin: graphRange.xMin, xMax: graphRange.xMax, yMin: graphRange.yMin, yMax: graphRange.yMax };
  });
  graphCanvas.addEventListener('pointermove', (event) => {
    const bounds = graphCanvas.getBoundingClientRect();
    if (graphDrag) {
      const dx = (event.clientX - bounds.left - graphDrag.x) / bounds.width * (graphDrag.xMax - graphDrag.xMin);
      const dy = (event.clientY - bounds.top - graphDrag.y) / bounds.height * (graphDrag.yMax - graphDrag.yMin);
      graphRange.xMin = graphDrag.xMin - dx; graphRange.xMax = graphDrag.xMax - dx;
      graphRange.yMin = graphDrag.yMin + dy; graphRange.yMax = graphDrag.yMax + dy;
      $('#graph-x-min').value = graphNumber(graphRange.xMin); $('#graph-x-max').value = graphNumber(graphRange.xMax);
    }
    graphHover = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
    if (graphHasPlot) {
      const x = graphRange.xMin + graphHover.x / bounds.width * (graphRange.xMax - graphRange.xMin);
      const traces = graphFunctions.map((fn) => { try { return `${fn.expression}: ${graphNumber(evaluate(fn.expression, x))}`; } catch { return `${fn.expression}: undefined`; } });
      $('#graph-coordinates').textContent = `x ${graphNumber(x)} · ${traces.join(' · ')}`;
      redrawGraph();
    }
  });
  graphCanvas.addEventListener('pointerup', () => { graphDrag = null; });
  graphCanvas.addEventListener('pointercancel', () => { graphDrag = null; });
  graphCanvas.addEventListener('pointerleave', () => { graphDrag = null; graphHover = null; $('#graph-coordinates').textContent = 'Move over the graph to inspect a point'; redrawGraph(); });
  graphCanvas.addEventListener('wheel', (event) => {
    if (!graphHasPlot) return;
    event.preventDefault();
    const bounds = graphCanvas.getBoundingClientRect();
    const centerX = graphRange.xMin + (event.clientX - bounds.left) / bounds.width * (graphRange.xMax - graphRange.xMin);
    const centerY = graphRange.yMax - (event.clientY - bounds.top) / bounds.height * (graphRange.yMax - graphRange.yMin);
    zoomGraph(event.deltaY < 0 ? .88 : 1.14, centerX, centerY);
  }, { passive: false });
  if ('ResizeObserver' in window) new ResizeObserver(() => redrawGraph()).observe(graphCanvas);
  else window.addEventListener('resize', redrawGraph);

  document.body.classList.add('wasm-loading');
  try {
    mathEngine = await loadMathEngine();
    document.body.classList.remove('wasm-loading');
  } catch (error) {
    document.body.classList.remove('wasm-loading');
    document.body.classList.add('wasm-error');
    showError(error.message || 'Could not start the Rust math engine.');
  }

  setTheme(readStorage(KEY_THEME, 'light'));
  renderDisplay(); renderHistory(); updateMemory();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();
