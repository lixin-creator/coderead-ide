/**
 * CodeRead IDE — Popup 控制面板逻辑
 * 负责读取与写入 chrome.storage.local，并与当前激活标签页内容脚本进行毫秒级双向通信。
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
    demoLink: document.getElementById('demoLink'),
    fakeFilePill: document.getElementById('fakeFilePill'),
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
    tabDisguiseSelect: document.getElementById('tabDisguiseSelect')
  };

  let currentSettings = NS.mergeSettings();
  let activeTabId = null;
  let activeTabUrl = '';
  let pageState = {
    supported: false,
    isChapterPage: false,
    bossMode: false,
    bookTitle: '',
    chapterTitle: '',
    fakeFileName: '',
    hasPrev: false,
    hasNext: false,
    prevUrl: '',
    nextUrl: ''
  };

  function isNunubookUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return /^https?:\/\/(www\.|m\.)?nunubook\.com\//i.test(url);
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
      renderPageStatus();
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

    // 更新状态栏的暂停/激活显示
    renderPageStatus();
  }

  function absorbPageState(data) {
    if (!data || typeof data !== 'object') return;
    const ch = data.chapter && typeof data.chapter === 'object' ? data.chapter : {};

    if (typeof data.supported === 'boolean') pageState.supported = data.supported;
    if (typeof data.isChapterPage === 'boolean') {
      pageState.isChapterPage = data.isChapterPage;
      if (data.isChapterPage) pageState.supported = true;
    } else if (typeof data.active === 'boolean' && data.active) {
      pageState.isChapterPage = true;
      pageState.supported = true;
    }

    if (typeof data.bossMode === 'boolean') pageState.bossMode = data.bossMode;
    if (typeof data.isBossMode === 'boolean') pageState.bossMode = data.isBossMode;

    pageState.bookTitle = data.bookTitle || ch.bookTitle || pageState.bookTitle || '';
    pageState.chapterTitle = data.chapterTitle || ch.chapterTitle || ch.title || pageState.chapterTitle || '';
    pageState.fakeFileName = data.fakeFileName || ch.fakeFileName || pageState.fakeFileName || '';

    const prevUrl = data.prevUrl || ch.prevUrl || '';
    const nextUrl = data.nextUrl || ch.nextUrl || '';
    if (prevUrl) pageState.prevUrl = prevUrl;
    if (nextUrl) pageState.nextUrl = nextUrl;

    if (typeof data.hasPrev === 'boolean') {
      pageState.hasPrev = data.hasPrev;
    } else if (prevUrl) {
      pageState.hasPrev = true;
    }

    if (typeof data.hasNext === 'boolean') {
      pageState.hasNext = data.hasNext;
    } else if (nextUrl) {
      pageState.hasNext = true;
    }

    if (data.settings && typeof data.settings === 'object') {
      currentSettings = NS.mergeSettings(data.settings);
    }
  }

  function renderPageStatus() {
    const canOperate = pageState.isChapterPage && currentSettings.enabled;

    els.demoLink.classList.add('hidden');
    els.fakeFilePill.classList.add('hidden');

    if (pageState.isChapterPage) {
      const labelParts = [pageState.bookTitle, pageState.chapterTitle].filter(Boolean);
      const displayText = labelParts.length > 0 ? labelParts.join(' · ') : '已连接努努书坊小说章节页';

      if (!currentSettings.enabled) {
        els.statusBanner.dataset.status = 'paused';
        els.statusMain.textContent = `已暂停伪装 · ${displayText}`;
      } else if (pageState.bossMode) {
        els.statusBanner.dataset.status = 'boss';
        els.statusMain.textContent = `老板键隐身中（纯业务代码）`;
      } else {
        els.statusBanner.dataset.status = 'active';
        els.statusMain.textContent = displayText;
      }
      els.statusMain.title = displayText;

      if (pageState.fakeFileName) {
        els.fakeFilePill.textContent = pageState.fakeFileName;
        els.fakeFilePill.title = `当前伪装文件：${pageState.fakeFileName}`;
        els.fakeFilePill.classList.remove('hidden');
      }
    } else if (isNunubookUrl(activeTabUrl)) {
      els.statusBanner.dataset.status = 'paused';
      els.statusMain.textContent = '请进入任意小说章节正文页启用伪装';
      els.statusMain.title = '当前处于努努书坊目录或首页，请打开任意小说章节正文页';
      els.demoLink.classList.remove('hidden');
    } else {
      els.statusBanner.dataset.status = 'idle';
      els.statusMain.textContent = '请打开努努书坊小说章节页，或点击体验';
      els.statusMain.title = '支持 nunubook.com 桌面与移动版小说章节页';
      els.demoLink.classList.remove('hidden');
    }

    // 快捷动作按钮状态
    els.btnBoss.disabled = !canOperate;
    els.btnBoss.classList.toggle('is-boss', canOperate && pageState.bossMode);
    els.bossBtnText.textContent = pageState.bossMode ? '退出纯代码视图' : '老板键 · 切纯代码';

    const allowChapterAction = pageState.isChapterPage;
    els.btnPrevChapter.disabled = !(allowChapterAction && (pageState.hasPrev || Boolean(pageState.prevUrl)));
    els.btnNextChapter.disabled = !(allowChapterAction && (pageState.hasNext || Boolean(pageState.nextUrl)));
  }

  function bindEvents() {
    els.toggleEnabled.addEventListener('change', () => {
      applyPatch({ enabled: els.toggleEnabled.checked });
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
  }

  async function init() {
    renderThemeCards();
    renderLanguagePills();
    bindEvents();

    // 1. 先读取本地保存的设置并渲染 UI
    try {
      const stored = await chrome.storage.local.get([NS.STORAGE_KEY]);
      currentSettings = NS.mergeSettings(stored && stored[NS.STORAGE_KEY]);
    } catch (_) {
      currentSettings = NS.mergeSettings();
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

    if (typeof activeTabId === 'number') {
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
