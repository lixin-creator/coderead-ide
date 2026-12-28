/**
 * CodeRead IDE — Popup 全网控制面板逻辑 (v1.1.0)
 * 负责读取与写入 chrome.storage.local、管理站点白名单（一键启用/强制接管/停用本站），
 * 并与当前激活标签页内容脚本进行毫秒级双向通信。
 */
(function () {
  'use strict';

  const NS = window.__IDE_READER__;
  if (!NS) return;

  const LANG_COLORS = {
    typescript: '#3178c6',
    python: '#f7ca3e',
    java: '#f07138',
    go: '#00add8'
  };

  const els = {
    root: document.getElementById('popupRoot'),
    toggleEnabled: document.getElementById('toggleEnabled'),
    enabledLabel: document.getElementById('enabledLabel'),
    statusBanner: document.getElementById('statusBanner'),
    statusMain: document.getElementById('statusMain'),
    statusSub: document.getElementById('statusSub'),
    fakeFilePill: document.getElementById('fakeFilePill'),
    btnEnableSite: document.getElementById('btnEnableSite'),
    btnForcePage: document.getElementById('btnForcePage'),
    btnDisableSite: document.getElementById('btnDisableSite'),
    btnReloadTab: document.getElementById('btnReloadTab'),
    demoLink: document.getElementById('demoLink'),
    btnBoss: document.getElementById('btnBoss'),
    bossBtnText: document.getElementById('bossBtnText'),
    btnPrevChapter: document.getElementById('btnPrevChapter'),
    btnNextChapter: document.getElementById('btnNextChapter'),
    themeGrid: document.getElementById('themeGrid'),
    activeThemeLabel: document.getElementById('activeThemeLabel'),
    langPills: document.getElementById('langPills'),
    activeLangLabel: document.getElementById('activeLangLabel'),
    weaveModeGroup: document.getElementById('weaveModeGroup'),
    codeDensityGroup: document.getElementById('codeDensityGroup'),
    fontSizeRange: document.getElementById('fontSizeRange'),
    fontSizeVal: document.getElementById('fontSizeVal'),
    commentOpacityRange: document.getElementById('commentOpacityRange'),
    commentOpacityVal: document.getElementById('commentOpacityVal'),
    codeOpacityRange: document.getElementById('codeOpacityRange'),
    codeOpacityVal: document.getElementById('codeOpacityVal'),
    chipSidebar: document.getElementById('chipSidebar'),
    chipMinimap: document.getElementById('chipMinimap'),
    chipTerminal: document.getElementById('chipTerminal'),
    tabDisguiseSelect: document.getElementById('tabDisguiseSelect'),
    customCodeStatus: document.getElementById('customCodeStatus'),
    btnImportCustomCode: document.getElementById('btnImportCustomCode'),
    btnClearCustomCode: document.getElementById('btnClearCustomCode'),
    customSitesRow: document.getElementById('customSitesRow'),
    customSitesStatus: document.getElementById('customSitesStatus'),
    btnClearCustomSites: document.getElementById('btnClearCustomSites')
  };

  let currentSettings = NS.mergeSettings();
  let activeTabId = null;
  let activeTabUrl = '';
  let noticeMessage = '';
  let actionBusy = false;

  let pageState = {
    connected: false,
    supported: false,
    active: false,
    siteAutoEnabled: false,
    hostname: '',
    adapterName: null,
    bossMode: false,
    bookTitle: '',
    chapterTitle: '',
    fileName: '',
    hasPrev: false,
    hasNext: false,
    prevUrl: '',
    nextUrl: ''
  };

  function isRestrictedBrowserUrl(url) {
    if (!url || typeof url !== 'string') return true;
    const lower = url.trim().toLowerCase();
    if (
      lower.startsWith('chrome://') ||
      lower.startsWith('edge://') ||
      lower.startsWith('chrome-extension://') ||
      lower.startsWith('extension://') ||
      lower.startsWith('about:') ||
      lower.startsWith('devtools://') ||
      lower.startsWith('view-source:')
    ) {
      return true;
    }
    if (
      /^https?:\/\/chrome\.google\.com\/webstore\b/i.test(lower) ||
      /^https?:\/\/chromewebstore\.google\.com\b/i.test(lower) ||
      /^https?:\/\/microsoftedge\.microsoft\.com\/addons\b/i.test(lower)
    ) {
      return true;
    }
    return !/^(https?|file):\/\//i.test(lower);
  }

  function extractDisplayHost(url, fallbackHost) {
    const host = fallbackHost || (() => {
      if (!url) return '';
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'file:') return '本地文件';
        return parsed.hostname || '';
      } catch (_) {
        return '';
      }
    })();
    if (!host) return '当前网页';
    return host.replace(/^www\./i, '');
  }

  function formatReadingLabel(bookTitle, chapterTitle, hostLabel) {
    const book = (bookTitle || '').trim();
    const chapter = (chapterTitle || '').trim();
    if (book && chapter) {
      const cleanBook = book.replace(/^《|》$/g, '');
      return `《${cleanBook}》· ${chapter}`;
    }
    if (chapter) return chapter;
    if (book) return `《${book.replace(/^《|》$/g, '')}》`;
    return `${hostLabel} · IDE 阅读中`;
  }

  function updateRangeProgress(inputEl) {
    const min = Number(inputEl.min) || 0;
    const max = Number(inputEl.max) || 100;
    const val = Number(inputEl.value);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inputEl.style.setProperty('--pct', `${pct}%`);
  }

  async function sendToCurrentTab(message) {
    if (typeof activeTabId !== 'number') return null;
    try {
      return await chrome.tabs.sendMessage(activeTabId, message);
    } catch (_) {
      return null;
    }
  }

  /**
   * 立即保存配置并推送给当前页面，实现毫秒级实时预览
   */
  async function applyPatch(patch) {
    currentSettings = NS.mergeSettings(Object.assign({}, currentSettings, patch));
    renderSettingsUI();

    try {
      await chrome.storage.local.set({ [NS.STORAGE_KEY]: currentSettings });
    } catch (_) {
      // 忽略存储写入异常
    }

    const res = await sendToCurrentTab({ type: 'UPDATE_SETTINGS', patch });
    if (res && typeof res === 'object') {
      absorbPageState(res);
      renderSettingsUI();
    }
  }

  function renderThemeCards() {
    els.themeGrid.innerHTML = '';

    NS.THEMES_META.forEach((theme) => {
      const [editorBg, sideBg, accentColor, commentColor] = theme.swatches;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-card';
      btn.dataset.themeId = theme.id;
      btn.setAttribute('role', 'radio');

      const previewClass = theme.isDark ? 'theme-preview' : 'theme-preview is-light';
      const lineMuted = theme.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.18)';
      const lineStrong = theme.isDark ? 'rgba(255,255,255,0.42)' : 'rgba(15,23,42,0.34)';

      btn.innerHTML = `
        <div class="${previewClass}" style="background:${editorBg}">
          <div class="preview-top" style="background:${sideBg}">
            <span class="preview-dot" style="background:#ff5f56"></span>
            <span class="preview-dot" style="background:#ffbd2e"></span>
            <span class="preview-dot" style="background:#27c93f"></span>
          </div>
          <div class="preview-body">
            <div class="preview-sidebar" style="background:${sideBg}">
              <span class="preview-tree-line" style="width:76%;background:${lineStrong}"></span>
              <span class="preview-tree-line" style="width:58%;background:${accentColor};opacity:0.8"></span>
              <span class="preview-tree-line" style="width:68%;background:${lineMuted}"></span>
            </div>
            <div class="preview-editor">
              <span class="preview-code-line" style="width:72%;background:${accentColor};opacity:0.88"></span>
              <span class="preview-code-line" style="width:90%;background:${commentColor}"></span>
              <span class="preview-code-line" style="width:60%;background:${lineMuted}"></span>
            </div>
          </div>
          <div class="preview-status" style="background:${theme.layoutStyle === 'jetbrains' ? sideBg : accentColor}"></div>
        </div>
        <div class="theme-meta">
          <span class="theme-name">${theme.shortName}</span>
          <span class="theme-check" aria-hidden="true">
            <svg width="8" height="8" viewBox="0 0 12 12" fill="none">
              <path d="M2.2 6.3L4.8 8.9L9.8 3.4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </span>
        </div>
      `;

      btn.addEventListener('click', () => {
        if (currentSettings.theme !== theme.id) {
          applyPatch({ theme: theme.id });
        }
      });

      els.themeGrid.appendChild(btn);
    });
  }

  function renderLanguagePills() {
    els.langPills.innerHTML = '';

    NS.LANGUAGES_META.forEach((lang) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lang-pill';
      btn.dataset.langId = lang.id;
      btn.setAttribute('role', 'radio');

      const dotColor = LANG_COLORS[lang.id] || '#3898ff';
      btn.innerHTML = `
        <span class="lang-dot" style="background:${dotColor}"></span>
        <span>${lang.name}</span>
      `;

      btn.addEventListener('click', () => {
        if (currentSettings.language !== lang.id) {
          applyPatch({ language: lang.id });
        }
      });

      els.langPills.appendChild(btn);
    });
  }

  function renderSettingsUI() {
    const s = currentSettings;

    // 总开关
    els.toggleEnabled.checked = Boolean(s.enabled);
    els.enabledLabel.textContent = s.enabled ? '已启用' : '已暂停';
    els.root.classList.toggle('is-disabled', !s.enabled);

    // 主题选中态
    const activeTheme = NS.THEMES_META.find((t) => t.id === s.theme) || NS.THEMES_META[0];
    els.activeThemeLabel.textContent = activeTheme.name;
    els.themeGrid.querySelectorAll('.theme-card').forEach((card) => {
      const selected = card.dataset.themeId === activeTheme.id;
      card.classList.toggle('is-selected', selected);
      card.setAttribute('aria-checked', String(selected));
    });

    // 语言选中态
    const activeLang = NS.LANGUAGES_META.find((l) => l.id === s.language) || NS.LANGUAGES_META[0];
    els.activeLangLabel.textContent = `${activeLang.ext} · ${activeLang.projectName}`;
    els.langPills.querySelectorAll('.lang-pill').forEach((pill) => {
      const selected = pill.dataset.langId === activeLang.id;
      pill.classList.toggle('is-selected', selected);
      pill.setAttribute('aria-checked', String(selected));
    });

    // 混排模式
    els.weaveModeGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.value === s.weaveMode);
    });

    // 代码密度
    els.codeDensityGroup.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.value === s.codeDensity);
    });

    // 滑块
    const fontSize = Math.min(20, Math.max(12, Math.round(Number(s.fontSize) || 14)));
    els.fontSizeRange.value = String(fontSize);
    els.fontSizeVal.textContent = `${fontSize}px`;
    updateRangeProgress(els.fontSizeRange);

    const commentPct = Math.min(100, Math.max(55, Math.round((Number(s.commentOpacity) || 0.92) * 100)));
    els.commentOpacityRange.value = String(commentPct);
    els.commentOpacityVal.textContent = `${commentPct}%`;
    updateRangeProgress(els.commentOpacityRange);

    const codePct = Math.min(100, Math.max(35, Math.round((Number(s.codeOpacity) || 0.72) * 100)));
    els.codeOpacityRange.value = String(codePct);
    els.codeOpacityVal.textContent = `${codePct}%`;
    updateRangeProgress(els.codeOpacityRange);

    // 工作区开关芯片
    [els.chipSidebar, els.chipMinimap, els.chipTerminal].forEach((chip) => {
      const key = chip.dataset.key;
      const active = Boolean(s[key]);
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', String(active));
    });

    // 标签页伪装下拉
    els.tabDisguiseSelect.value = s.tabDisguise || 'auto';

    // 更新状态横幅与快捷动作
    renderPageStatus();
    renderCustomSitesRow();
  }

  function renderCustomSitesRow() {
    if (!els.customSitesRow || !els.customSitesStatus) return;
    const builtins = new Set((NS.BUILTIN_AUTO_DOMAINS || ['nunubook.com', 'kanunu8.com', 'kanunu.org']).map((d) => d.toLowerCase()));
    const extras = (Array.isArray(currentSettings.autoDomains) ? currentSettings.autoDomains : [])
      .filter((d) => !builtins.has(String(d || '').toLowerCase().replace(/^www\./, '')));
    if (extras.length > 0) {
      els.customSitesRow.classList.remove('hidden');
      els.customSitesStatus.textContent = `${extras.length} 个站点 (${extras.slice(0, 2).join(', ')})`;
    } else {
      els.customSitesRow.classList.add('hidden');
    }
  }

  function absorbPageState(data) {
    if (!data || typeof data !== 'object') return;
    pageState.connected = true;

    if (typeof data.supported === 'boolean') pageState.supported = data.supported;
    if (typeof data.active === 'boolean') pageState.active = data.active;
    if (typeof data.siteAutoEnabled === 'boolean') pageState.siteAutoEnabled = data.siteAutoEnabled;
    if (typeof data.hostname === 'string') pageState.hostname = data.hostname;
    if ('adapterName' in data) pageState.adapterName = data.adapterName;
    if (typeof data.bossMode === 'boolean') pageState.bossMode = data.bossMode;

    if ('bookTitle' in data) pageState.bookTitle = data.bookTitle || '';
    if ('chapterTitle' in data) pageState.chapterTitle = data.chapterTitle || '';
    if ('fileName' in data || 'fakeFileName' in data) {
      pageState.fileName = data.fileName || data.fakeFileName || '';
    }
    if ('prevUrl' in data) pageState.prevUrl = data.prevUrl || '';
    if ('nextUrl' in data) pageState.nextUrl = data.nextUrl || '';
    if (typeof data.hasPrev === 'boolean') pageState.hasPrev = data.hasPrev;
    if (typeof data.hasNext === 'boolean') pageState.hasNext = data.hasNext;

    if (data.settings && typeof data.settings === 'object') {
      currentSettings = NS.mergeSettings(data.settings);
    }
  }

  function hideAllStatusActions() {
    els.fakeFilePill.classList.add('hidden');
    els.btnEnableSite.classList.add('hidden');
    els.btnForcePage.classList.add('hidden');
    els.btnDisableSite.classList.add('hidden');
    els.btnReloadTab.classList.add('hidden');
    els.demoLink.classList.add('hidden');
  }

  function setStatusActionBusy(busy) {
    actionBusy = busy;
    els.btnEnableSite.disabled = busy;
    els.btnForcePage.disabled = busy;
    els.btnDisableSite.disabled = busy;
  }

  function renderPageStatus() {
    hideAllStatusActions();

    const hostLabel = extractDisplayHost(activeTabUrl, pageState.hostname);

    if (noticeMessage) {
      els.statusSub.textContent = noticeMessage;
      els.statusSub.classList.remove('hidden');
    } else {
      els.statusSub.textContent = '';
      els.statusSub.classList.add('hidden');
    }

    if (!pageState.connected) {
      if (isRestrictedBrowserUrl(activeTabUrl)) {
        // 状态 4：浏览器内部页（不可注入）
        els.statusBanner.dataset.status = 'unsupported';
        els.statusMain.textContent = '当前系统页面不支持注入';
        els.statusMain.title = '浏览器内部设置页或应用商店不允许扩展脚本注入';
        els.demoLink.classList.remove('hidden');
      } else {
        // 普通网页但在扩展刚加载后尚未刷新
        els.statusBanner.dataset.status = 'idle';
        els.statusMain.textContent = `${hostLabel} · 刷新页面后可启用`;
        els.statusMain.title = '此页面在扩展加载前已打开，刷新后即可一键启用 IDE 伪装';
        els.btnReloadTab.classList.remove('hidden');
      }
    } else if (pageState.active) {
      // 状态 1：当前页正在 IDE 阅读中
      const readingText = formatReadingLabel(pageState.bookTitle, pageState.chapterTitle, hostLabel);

      if (pageState.bossMode) {
        els.statusBanner.dataset.status = 'boss';
        els.statusMain.textContent = '老板键隐身中（纯业务代码）';
      } else {
        els.statusBanner.dataset.status = 'active';
        els.statusMain.textContent = readingText;
      }
      els.statusMain.title = readingText;

      if (pageState.fileName) {
        els.fakeFilePill.textContent = pageState.fileName;
        els.fakeFilePill.title = `当前伪装文件：${pageState.fileName}`;
        els.fakeFilePill.classList.remove('hidden');
      }
      els.btnDisableSite.classList.remove('hidden');
    } else if (pageState.siteAutoEnabled) {
      // 状态 3：当前网站已开启自动识别，但当前处于首页/目录页或总开关暂停
      if (!currentSettings.enabled) {
        els.statusBanner.dataset.status = 'paused';
        els.statusMain.textContent = `${hostLabel} · 全局已暂停`;
        els.statusMain.title = '打开右上角总开关即可恢复当前网站的 IDE 伪装';
      } else {
        els.statusBanner.dataset.status = 'standby';
        els.statusMain.textContent = `${hostLabel} · 进入章节自动变身`;
        els.statusMain.title = '当前为首页或目录页，点开任意正文/章节会自动切换为 IDE 界面';
      }
      els.btnForcePage.classList.remove('hidden');
      els.btnDisableSite.classList.remove('hidden');
    } else {
      // 状态 2：当前网站尚未启用伪装
      els.statusBanner.dataset.status = 'idle';
      els.statusMain.textContent = `${hostLabel} · 未启用`;
      els.statusMain.title = `点击右侧按钮即可在 ${hostLabel} 启用 IDE 伪装并自动记住本站`;
      els.btnEnableSite.classList.remove('hidden');
    }

    // 快捷动作按钮状态
    const canOperate = Boolean(pageState.connected && pageState.active && currentSettings.enabled);
    els.btnBoss.disabled = !canOperate;
    els.btnBoss.classList.toggle('is-boss', canOperate && pageState.bossMode);
    els.bossBtnText.textContent = pageState.bossMode ? '退出纯代码视图' : '老板键 · 切纯代码';

    els.btnPrevChapter.disabled = !(canOperate && (pageState.hasPrev || Boolean(pageState.prevUrl)));
    els.btnNextChapter.disabled = !(canOperate && (pageState.hasNext || Boolean(pageState.nextUrl)));
  }

  function bindEvents() {
    els.toggleEnabled.addEventListener('change', () => {
      noticeMessage = '';
      applyPatch({ enabled: els.toggleEnabled.checked });
    });

    els.btnEnableSite.addEventListener('click', async () => {
      if (actionBusy) return;
      noticeMessage = '';
      setStatusActionBusy(true);
      try {
        const res = await sendToCurrentTab({ type: 'ENABLE_SITE' });
        if (res && typeof res === 'object') {
          absorbPageState(res);
          if (!res.ok && res.reason === 'no_content') {
            noticeMessage = '当前页面未检测到可读正文';
          }
          renderSettingsUI();
        }
      } finally {
        setStatusActionBusy(false);
      }
    });

    els.btnForcePage.addEventListener('click', async () => {
      if (actionBusy) return;
      noticeMessage = '';
      setStatusActionBusy(true);
      try {
        const res = await sendToCurrentTab({ type: 'FORCE_CURRENT_PAGE' });
        if (res && typeof res === 'object') {
          absorbPageState(res);
          if (!res.ok && res.reason === 'no_content') {
            noticeMessage = '当前页面未检测到可读正文';
          }
          renderSettingsUI();
        }
      } finally {
        setStatusActionBusy(false);
      }
    });

    els.btnDisableSite.addEventListener('click', async () => {
      if (actionBusy) return;
      noticeMessage = '';
      setStatusActionBusy(true);
      try {
        const res = await sendToCurrentTab({ type: 'DISABLE_SITE' });
        if (res && typeof res === 'object') {
          absorbPageState(res);
          renderSettingsUI();
        }
      } finally {
        setStatusActionBusy(false);
      }
    });

    els.btnReloadTab.addEventListener('click', async () => {
      if (typeof activeTabId !== 'number') return;
      try {
        await chrome.tabs.reload(activeTabId);
        window.close();
      } catch (_) {
        // 忽略刷新异常
      }
    });

    els.btnBoss.addEventListener('click', async () => {
      if (els.btnBoss.disabled) return;
      const res = await sendToCurrentTab({ type: 'TOGGLE_BOSS' });
      if (res && typeof res === 'object') {
        absorbPageState(res);
      } else {
        pageState.bossMode = !pageState.bossMode;
      }
      renderPageStatus();
    });

    async function handleNavigate(direction) {
      const res = await sendToCurrentTab({ type: 'NAVIGATE_CHAPTER', direction });
      if (res && res.ok) {
        window.close();
        return;
      }
      const fallbackUrl = direction === 'prev' ? pageState.prevUrl : pageState.nextUrl;
      if (fallbackUrl && typeof activeTabId === 'number') {
        try {
          await chrome.tabs.update(activeTabId, { url: fallbackUrl });
          window.close();
        } catch (_) {
          // 忽略跳转异常
        }
      }
    }

    els.btnPrevChapter.addEventListener('click', () => handleNavigate('prev'));
    els.btnNextChapter.addEventListener('click', () => handleNavigate('next'));

    els.weaveModeGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || !btn.dataset.value) return;
      if (currentSettings.weaveMode !== btn.dataset.value) {
        applyPatch({ weaveMode: btn.dataset.value });
      }
    });

    els.codeDensityGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn || !btn.dataset.value) return;
      if (currentSettings.codeDensity !== btn.dataset.value) {
        applyPatch({ codeDensity: btn.dataset.value });
      }
    });

    els.fontSizeRange.addEventListener('input', () => {
      const size = Number(els.fontSizeRange.value);
      els.fontSizeVal.textContent = `${size}px`;
      updateRangeProgress(els.fontSizeRange);
      applyPatch({ fontSize: size });
    });

    els.commentOpacityRange.addEventListener('input', () => {
      const pct = Number(els.commentOpacityRange.value);
      els.commentOpacityVal.textContent = `${pct}%`;
      updateRangeProgress(els.commentOpacityRange);
      applyPatch({ commentOpacity: Number((pct / 100).toFixed(2)) });
    });

    els.codeOpacityRange.addEventListener('input', () => {
      const pct = Number(els.codeOpacityRange.value);
      els.codeOpacityVal.textContent = `${pct}%`;
      updateRangeProgress(els.codeOpacityRange);
      applyPatch({ codeOpacity: Number((pct / 100).toFixed(2)) });
    });

    [els.chipSidebar, els.chipMinimap, els.chipTerminal].forEach((chip) => {
      chip.addEventListener('click', () => {
        const key = chip.dataset.key;
        applyPatch({ [key]: !currentSettings[key] });
      });
    });

    els.tabDisguiseSelect.addEventListener('change', () => {
      applyPatch({ tabDisguise: els.tabDisguiseSelect.value });
    });

    if (els.btnImportCustomCode) {
      els.btnImportCustomCode.addEventListener('click', async () => {
        const res = await sendToCurrentTab({ type: 'OPEN_CUSTOM_FOLDER_PICKER' });
        if (res && res.ok) {
          window.close();
        } else {
          noticeMessage = '请先在小说阅读页启用 IDE，或直接点阅读页右上角文件夹图标选择代码文件夹';
          renderPageStatus();
        }
      });
    }

    if (els.btnClearCustomSites) {
      els.btnClearCustomSites.addEventListener('click', async () => {
        const builtins = (NS.BUILTIN_AUTO_DOMAINS || ['nunubook.com', 'kanunu8.com', 'kanunu.org']).slice();
        await applyPatch({ autoDomains: builtins });
        noticeMessage = '已清空其他自定义网站，仅保留默认小说站';
        renderPageStatus();
      });
    }

    if (els.btnClearCustomCode) {
      els.btnClearCustomCode.addEventListener('click', async () => {
        const customKey = NS.CUSTOM_CODE_KEY || 'coderead_ide_custom_code_v1';
        try {
          await chrome.storage.local.set({ [customKey]: null });
        } catch (_) {
          // ignore
        }
        renderCustomCodeStatus(null);
      });
    }
  }

  function renderCustomCodeStatus(bank) {
    if (!els.customCodeStatus || !els.btnClearCustomCode) return;
    const hasCustom = Boolean(bank && Array.isArray(bank.files) && bank.files.length > 0);
    if (hasCustom) {
      const pname = bank.projectName ? `${bank.projectName} · ` : '';
      els.customCodeStatus.textContent = `${pname}${bank.files.length} 文件`;
      els.customCodeStatus.classList.add('is-custom');
      els.btnClearCustomCode.classList.remove('hidden');
    } else {
      els.customCodeStatus.textContent = '内置代码库';
      els.customCodeStatus.classList.remove('is-custom');
      els.btnClearCustomCode.classList.add('hidden');
    }
  }

  async function init() {
    renderThemeCards();
    renderLanguagePills();
    bindEvents();

    // 1. 先读取本地保存的设置与自定义代码库状态并渲染 UI
    const customKey = NS.CUSTOM_CODE_KEY || 'coderead_ide_custom_code_v1';
    try {
      const stored = await chrome.storage.local.get([NS.STORAGE_KEY, customKey]);
      currentSettings = NS.mergeSettings(stored && stored[NS.STORAGE_KEY]);
      renderCustomCodeStatus(stored && stored[customKey]);
    } catch (_) {
      currentSettings = NS.mergeSettings();
      renderCustomCodeStatus(null);
    }
    renderSettingsUI();

    // 2. 查询当前激活标签页并向内容脚本请求实时状态
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const tab = tabs && tabs[0];
      if (tab) {
        activeTabId = tab.id;
        activeTabUrl = tab.url || '';
      }
    } catch (_) {
      // 忽略查询异常
    }

    if (typeof activeTabId === 'number' && !isRestrictedBrowserUrl(activeTabUrl)) {
      const stateRes = await sendToCurrentTab({ type: 'GET_STATE' });
      if (stateRes && typeof stateRes === 'object') {
        absorbPageState(stateRes);
        renderSettingsUI();
        return;
      }
    }

    renderPageStatus();
  }

  init();
})();
