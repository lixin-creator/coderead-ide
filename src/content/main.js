/**
 * CodeRead IDE — 内容脚本主控入口
 * 负责：页面识别、Shadow DOM 隔离挂载、CSS 注入、章节提取与编织、
 * 无刷新切章与预加载、标签页 Title/Favicon 伪装、快捷键与老板键、
 * 原网页完整还原、chrome.storage 实时同步与 Popup/Background 消息协议。
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  // 防止重复注入
  if (NS.__MAIN_INITIALIZED__) return;
  NS.__MAIN_INITIALIZED__ = true;

  const HOST_ID = 'coderead-ide-root';
  const DOUBLE_ESC_MS = 350;

  let settings = NS.mergeSettings ? NS.mergeSettings() : Object.assign({}, NS.DEFAULT_SETTINGS);
  let progressMap = {};
  let supported = false;
  let bossMode = false;
  let currentChapter = null;
  let currentWovenDoc = null;
  let currentCatalog = null;
  let navSequence = 0;
  let lastEscTime = 0;
  let progressSaveTimer = null;

  let hostEl = null;
  let shadowRoot = null;
  let renderer = null;

  // 原页面状态备份（用于关闭伪装时彻底还原）
  const originalState = {
    title: document.title,
    htmlOverflow: '',
    bodyOverflow: '',
    overflowLocked: false,
    faviconsCaptured: false,
    originalIcons: [] // { el, rel, href }
  };
  let disguiseIconEl = null;

  /**
   * 仅补充少量占位符辅助样式（位于 ide-styles.css 之前，绝不覆盖主样式表）
   */
  const BASE_HELPER_CSS = `
    .ide-fold-placeholder { visibility: hidden; pointer-events: none; }
    .ide-status-item.is-boss-active { background: rgba(241, 76, 76, 0.25); }
  `;

  function hasChromeStorage() {
    return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  }

  function hasChromeRuntime() {
    return typeof chrome !== 'undefined' && chrome.runtime;
  }

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!hasChromeStorage()) {
        resolve({});
        return;
      }
      try {
        chrome.storage.local.get(keys, (res) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve({});
            return;
          }
          resolve(res || {});
        });
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!hasChromeStorage()) {
        resolve();
        return;
      }
      try {
        chrome.storage.local.set(obj, () => resolve());
      } catch (_) {
        resolve();
      }
    });
  }

  function syncBadgeToBackground() {
    if (!hasChromeRuntime() || typeof chrome.runtime.sendMessage !== 'function') return;
    try {
      chrome.runtime.sendMessage(
        {
          type: 'STATE_SYNC',
          enabled: Boolean(settings.enabled),
          bossMode: Boolean(bossMode),
          active: Boolean(supported)
        },
        () => {
          // 消费可能存在的 lastError，防止控制台噪声
          void (chrome.runtime && chrome.runtime.lastError);
        }
      );
    } catch (_) {
      // ignore
    }
  }

  /**
   * 构造给 Popup / Background 返回的完整状态快照
   */
  function buildStatePayload() {
    if (!supported) {
      return {
        supported: false,
        isChapterPage: false,
        enabled: Boolean(settings.enabled),
        bossMode: false,
        settings
      };
    }
    const activeDoc = (bossMode && renderer && renderer.bossDoc) ? renderer.bossDoc : currentWovenDoc;
    return {
      supported: true,
      isChapterPage: true,
      enabled: Boolean(settings.enabled),
      bossMode: Boolean(bossMode),
      settings,
      bookTitle: (currentChapter && currentChapter.bookTitle) || '',
      chapterTitle: (currentChapter && currentChapter.chapterTitle) || '',
      fakeFileName: (activeDoc && activeDoc.fileName) || '',
      prevUrl: (currentChapter && currentChapter.prevUrl) || '',
      nextUrl: (currentChapter && currentChapter.nextUrl) || '',
      hasPrev: Boolean(currentChapter && currentChapter.prevUrl),
      hasNext: Boolean(currentChapter && currentChapter.nextUrl),
      progressPercent: renderer ? renderer.getProgressPercent() : 0
    };
  }

  /**
   * 捕获原网页 Favicon 备份
   */
  function captureOriginalFavicons() {
    if (originalState.faviconsCaptured) return;
    originalState.faviconsCaptured = true;
    const links = document.querySelectorAll('link[rel*="icon"]');
    originalState.originalIcons = Array.from(links).map((el) => ({
      el,
      rel: el.getAttribute('rel') || 'icon',
      href: el.getAttribute('href') || ''
    }));
  }

  /**
   * 应用或还原标签页 Title 与 Favicon 伪装
   */
  function updateTabDisguise() {
    const shouldDisguise = Boolean(supported && settings.enabled && settings.tabDisguise !== 'off');

    if (!shouldDisguise) {
      restoreTabDisguise();
      return;
    }

    captureOriginalFavicons();

    const activeDoc = (bossMode && renderer && renderer.bossDoc) ? renderer.bossDoc : currentWovenDoc;
    const langMeta = (NS.LANGUAGES_META || []).find((l) => l.id === settings.language) ||
      (NS.LANGUAGES_META && NS.LANGUAGES_META[0]) ||
      { projectName: 'atlas-order-service' };
    const fileName = (activeDoc && activeDoc.fileName) ||
      (NS.getFakeFileName ? NS.getFakeFileName(0, settings.language) : 'index.ts');
    const projectName = (activeDoc && activeDoc.projectName) || langMeta.projectName;

    const custom = (settings.customTabTitle || '').trim();
    if (custom) {
      document.title = custom;
    } else {
      const mode = settings.tabDisguise === 'auto' ? settings.theme : settings.tabDisguise;
      if (mode === 'github' || mode === 'github-dark') {
        document.title = `${fileName} · ${projectName} · GitHub`;
      } else if (mode === 'idea' || mode === 'idea-darcula') {
        document.title = `${projectName} – ${fileName} – IntelliJ IDEA`;
      } else {
        document.title = `${fileName} — ${projectName} — Visual Studio Code`;
      }
    }

    if (NS.Themes && typeof NS.Themes.getFaviconDataUri === 'function') {
      const dataUri = NS.Themes.getFaviconDataUri(settings.tabDisguise, settings.theme);
      if (dataUri) {
        originalState.originalIcons.forEach((item) => {
          if (item.el && item.el.parentNode) {
            item.el.setAttribute('href', dataUri);
          }
        });
        if (!disguiseIconEl) {
          disguiseIconEl = document.createElement('link');
          disguiseIconEl.rel = 'icon';
          disguiseIconEl.type = 'image/svg+xml';
          disguiseIconEl.dataset.codereadIcon = '1';
        }
        disguiseIconEl.href = dataUri;
        if (!disguiseIconEl.parentNode && document.head) {
          document.head.appendChild(disguiseIconEl);
        }
      }
    }
  }

  function restoreTabDisguise() {
    if (originalState.title) {
      document.title = originalState.title;
    }
    if (disguiseIconEl && disguiseIconEl.parentNode) {
      disguiseIconEl.parentNode.removeChild(disguiseIconEl);
    }
    originalState.originalIcons.forEach((item) => {
      if (item.el && item.el.parentNode) {
        item.el.setAttribute('rel', item.rel);
        if (item.href) {
          item.el.setAttribute('href', item.href);
        } else {
          item.el.removeAttribute('href');
        }
      }
    });
  }

  /**
   * 锁定或彻底还原原网页滚动与 Shadow Host 可见性
   */
  function applyEnabledState(enabled) {
    if (!hostEl) return;
    if (enabled) {
      if (!originalState.overflowLocked) {
        originalState.htmlOverflow = document.documentElement.style.overflow;
        originalState.bodyOverflow = document.body ? document.body.style.overflow : '';
        originalState.overflowLocked = true;
      }
      document.documentElement.style.overflow = 'hidden';
      if (document.body) {
        document.body.style.overflow = 'hidden';
      }
      hostEl.style.display = 'block';
      updateTabDisguise();
    } else {
      hostEl.style.display = 'none';
      if (originalState.overflowLocked) {
        document.documentElement.style.overflow = originalState.htmlOverflow;
        if (document.body) {
          document.body.style.overflow = originalState.bodyOverflow;
        }
        originalState.overflowLocked = false;
      }
      restoreTabDisguise();
    }
    syncBadgeToBackground();
  }

  /**
   * 注入隔离样式到 Shadow DOM（fetch 文本注入 + <link> 兜底）
   */
  async function injectStyles(shadow) {
    const helperStyle = document.createElement('style');
    helperStyle.textContent = BASE_HELPER_CSS;
    shadow.appendChild(helperStyle);

    if (!hasChromeRuntime() || typeof chrome.runtime.getURL !== 'function') return;
    const cssUrl = chrome.runtime.getURL('src/ui/ide-styles.css');

    try {
      const resp = await fetch(cssUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const cssText = await resp.text();
      const styleEl = document.createElement('style');
      styleEl.textContent = cssText;
      shadow.appendChild(styleEl);
    } catch (_) {
      const linkEl = document.createElement('link');
      linkEl.rel = 'stylesheet';
      linkEl.href = cssUrl;
      shadow.appendChild(linkEl);
    }
  }

  function enrichChapterIndex(chapter, catalog) {
    if (!chapter) return chapter;
    if (catalog && Array.isArray(catalog.chapters)) {
      const found = catalog.chapters.find(
        (c) =>
          (chapter.url && c.url === chapter.url) ||
          (chapter.chapterId && c.id && String(c.id) === String(chapter.chapterId))
      );
      if (found && found.index !== undefined) {
        return Object.assign({}, chapter, { chapterIndex: found.index });
      }
    }
    return chapter;
  }

  function weaveCurrentChapter(chapter) {
    if (!NS.CodeWeaver || typeof NS.CodeWeaver.weaveChapter !== 'function') {
      return null;
    }
    const enriched = enrichChapterIndex(chapter, currentCatalog);
    return NS.CodeWeaver.weaveChapter(enriched, settings);
  }

  /**
   * 防抖保存阅读进度（按 bookId 保存当前章节 URL 与滚动比例）
   */
  function scheduleSaveProgress(scrollRatio) {
    if (!currentChapter || !currentChapter.bookId || bossMode) return;
    if (progressSaveTimer) clearTimeout(progressSaveTimer);
    progressSaveTimer = setTimeout(() => {
      progressSaveTimer = null;
      progressMap[currentChapter.bookId] = {
        chapterUrl: currentChapter.url,
        chapterId: currentChapter.chapterId,
        scrollRatio: Math.max(0, Math.min(1, Number(scrollRatio) || 0)),
        updatedAt: Date.now()
      };
      storageSet({ [NS.PROGRESS_KEY]: progressMap });
    }, 500);
  }

  /**
   * 无刷新切换章节 + 历史记录同步 + 下一章预加载
   */
  async function navigateToChapter(targetUrl, options) {
    const opts = Object.assign({ pushHistory: true }, options);
    if (!targetUrl || !NS.NunubookAdapter || typeof NS.NunubookAdapter.fetchChapter !== 'function') {
      return false;
    }

    const seq = ++navSequence;
    if (renderer) renderer.setLoading(true);

    try {
      const nextChapter = await NS.NunubookAdapter.fetchChapter(targetUrl);
      if (seq !== navSequence) return false;
      if (!nextChapter || !Array.isArray(nextChapter.paragraphs)) {
        throw new Error('Empty module payload');
      }

      currentChapter = nextChapter;
      if (nextChapter.chapterTitle) {
        originalState.title = `${nextChapter.chapterTitle}${nextChapter.bookTitle ? ' - ' + nextChapter.bookTitle : ''}`;
      }

      if (opts.pushHistory && targetUrl !== location.href) {
        try {
          history.pushState({ codereadUrl: targetUrl }, '', targetUrl);
        } catch (_) {
          // 跨域或特殊路径下静默忽略 pushState 错误
        }
      }

      currentWovenDoc = weaveCurrentChapter(currentChapter);
      if (renderer) {
        renderer.renderChapter(currentChapter, currentWovenDoc, currentCatalog);
        if (!bossMode) {
          renderer.scrollToTop();
        }
      }

      updateTabDisguise();
      scheduleSaveProgress(0);

      if (typeof NS.NunubookAdapter.prefetchChapter === 'function' && currentChapter.nextUrl) {
        NS.NunubookAdapter.prefetchChapter(currentChapter.nextUrl);
      }
      return true;
    } catch (err) {
      if (seq === navSequence && renderer) {
        renderer.showToast(`模块加载失败: ${(err && err.message) || 'network error'}`);
      }
      return false;
    } finally {
      if (seq === navSequence && renderer) {
        renderer.setLoading(false);
      }
    }
  }

  async function navigateDirection(direction) {
    if (!currentChapter) return false;
    const url = direction === 'prev' ? currentChapter.prevUrl : currentChapter.nextUrl;
    if (!url) {
      if (renderer) {
        renderer.showToast(direction === 'prev' ? '已经是第一章' : '已经是最新一章');
      }
      return false;
    }
    return navigateToChapter(url, { pushHistory: true });
  }

  /**
   * 异步拉取或刷新全书目录
   */
  async function loadCatalog(forceFull) {
    if (!currentChapter || !NS.NunubookAdapter) return;
    try {
      let catalog = null;
      if (forceFull && typeof NS.NunubookAdapter.loadAllRemainingCatalog === 'function') {
        catalog = await NS.NunubookAdapter.loadAllRemainingCatalog(currentChapter.bookId);
      } else if (typeof NS.NunubookAdapter.fetchBookCatalog === 'function') {
        catalog = await NS.NunubookAdapter.fetchBookCatalog(currentChapter.bookId, currentChapter.indexUrl);
      }
      if (catalog && Array.isArray(catalog.chapters)) {
        currentCatalog = catalog;
        if (renderer) {
          const prevFileName = currentWovenDoc && currentWovenDoc.fileName;
          const rewoven = weaveCurrentChapter(currentChapter);
          if (rewoven && rewoven.fileName !== prevFileName) {
            const ratio = renderer.getScrollRatio();
            currentWovenDoc = rewoven;
            renderer.renderChapter(currentChapter, currentWovenDoc, currentCatalog);
            if (!bossMode) {
              renderer.setScrollRatio(ratio);
            }
            updateTabDisguise();
          } else {
            renderer.updateCatalog(currentCatalog);
          }
          renderer.appendTerminalLog(`indexed ${catalog.chapters.length} workspace modules`, 'ok');
        }
      }
    } catch (_) {
      if (renderer) {
        renderer.appendTerminalLog('catalog sync skipped (offline or unavailable)', 'warn');
      }
    }
  }

  /**
   * 合并并持久化设置，立即在当前页生效
   */
  async function updateSettingsAndPersist(patch) {
    if (!patch || typeof patch !== 'object') return;
    const prev = settings;
    settings = NS.mergeSettings ? NS.mergeSettings(Object.assign({}, settings, patch)) : Object.assign({}, settings, patch);
    await storageSet({ [NS.STORAGE_KEY]: settings });
    applySettingsDiff(prev, settings);
  }

  /**
   * 应用设置变化（按需重新编织，并保持当前阅读滚动比例不跳动）
   */
  function applySettingsDiff(prev, next) {
    const needReweave = Boolean(
      prev.language !== next.language ||
      prev.weaveMode !== next.weaveMode ||
      prev.codeDensity !== next.codeDensity
    );

    if (renderer) {
      const savedRatio = renderer.getScrollRatio();
      renderer.applySettings(next);

      if (needReweave && currentChapter) {
        currentWovenDoc = weaveCurrentChapter(currentChapter);
        if (bossMode) {
          renderer.bossDoc = renderer._generateSafeBossDoc();
          renderer._renderDocument(renderer.bossDoc, true);
          renderer._renderChrome(renderer.bossDoc, true);
          renderer._renderSidebarTree();
        } else {
          renderer.renderChapter(currentChapter, currentWovenDoc, currentCatalog);
          renderer.setScrollRatio(savedRatio);
        }
      }
    }

    if (prev.enabled !== next.enabled) {
      applyEnabledState(next.enabled);
    } else if (next.enabled) {
      updateTabDisguise();
    }
  }

  function toggleBossMode(force) {
    if (!supported || !renderer || !settings.enabled) return false;
    const next = typeof force === 'boolean' ? force : !bossMode;
    bossMode = next;
    renderer.setBossMode(bossMode);
    updateTabDisguise();
    syncBadgeToBackground();
    return bossMode;
  }

  /**
   * 检测事件目标是否位于输入元素内（穿透 Shadow DOM）
   */
  function isEditableEventTarget(e) {
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
    const target = path[0];
    if (!target || target.nodeType !== 1) return false;
    const tag = (target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (target.isContentEditable) return true;
    return false;
  }

  /**
   * 全局键盘快捷键监听
   */
  function bindGlobalShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (!supported) return;

      const keyLower = (e.key || '').toLowerCase();
      const inInput = isEditableEventTarget(e);

      // 1. Alt + Shift + I -> 开关 IDE 伪装 / 还原原网页
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyI' || keyLower === 'i')) {
        e.preventDefault();
        e.stopPropagation();
        updateSettingsAndPersist({ enabled: !settings.enabled });
        return;
      }

      if (!settings.enabled) return;

      // 2. 老板键：Alt + H 或 350ms 内双击 Esc（输入框内同样放行）
      if (settings.bossKeyEnabled) {
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyH' || keyLower === 'h')) {
          e.preventDefault();
          e.stopPropagation();
          toggleBossMode();
          return;
        }
        if (e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          const now = Date.now();
          if (now - lastEscTime <= DOUBLE_ESC_MS) {
            lastEscTime = 0;
            e.preventDefault();
            e.stopPropagation();
            toggleBossMode();
            return;
          }
          lastEscTime = now;
          if (renderer && renderer.settingsOpen) {
            renderer.toggleSettingsPopover(false);
          }
          return;
        }
      }

      // 输入焦点位于输入框时，放行其他快捷键
      if (inInput) return;

      // 3. Ctrl/Cmd + B -> 折叠/展开左侧文件树
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyB' || keyLower === 'b')) {
        e.preventDefault();
        e.stopPropagation();
        updateSettingsAndPersist({ showSidebar: !settings.showSidebar });
        return;
      }

      // 4. Ctrl + ` -> 折叠/展开底部终端
      if (e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && (e.code === 'Backquote' || e.key === '`')) {
        e.preventDefault();
        e.stopPropagation();
        updateSettingsAndPersist({ showTerminal: !settings.showTerminal });
        return;
      }

      // 5. Alt + ArrowLeft / Alt + [ -> 上一章
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowLeft' || e.code === 'BracketLeft')) {
        if (!bossMode) {
          e.preventDefault();
          e.stopPropagation();
          navigateDirection('prev');
        }
        return;
      }

      // 6. Alt + ArrowRight / Alt + ] -> 下一章
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowRight' || e.code === 'BracketRight')) {
        if (!bossMode) {
          e.preventDefault();
          e.stopPropagation();
          navigateDirection('next');
        }
      }
    }, true);
  }

  /**
   * 监听 chrome.storage.onChanged 与 chrome.runtime.onMessage
   */
  function bindExtensionMessaging() {
    if (hasChromeRuntime() && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
        if (!msg || typeof msg !== 'object') return false;

        if (msg.type === 'GET_STATE') {
          sendResponse(buildStatePayload());
          return false;
        }

        if (!supported) {
          sendResponse({ supported: false, isChapterPage: false, ok: false });
          return false;
        }

        if (msg.type === 'UPDATE_SETTINGS') {
          updateSettingsAndPersist(msg.patch || {}).then(() => {
            sendResponse(buildStatePayload());
          });
          return true;
        }

        if (msg.type === 'TOGGLE_BOSS') {
          toggleBossMode();
          sendResponse(buildStatePayload());
          return false;
        }

        if (msg.type === 'TOGGLE_ENABLED') {
          updateSettingsAndPersist({ enabled: !settings.enabled }).then(() => {
            sendResponse(buildStatePayload());
          });
          return true;
        }

        if (msg.type === 'NAV_CHAPTER' || msg.type === 'NAVIGATE_CHAPTER') {
          const dir = msg.direction === 'prev' ? 'prev' : 'next';
          navigateDirection(dir).then((ok) => {
            sendResponse(Object.assign({ ok }, buildStatePayload()));
          });
          return true;
        }

        return false;
      });
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local' || !changes[NS.STORAGE_KEY]) return;
        const prev = settings;
        const next = NS.mergeSettings
          ? NS.mergeSettings(changes[NS.STORAGE_KEY].newValue)
          : Object.assign({}, NS.DEFAULT_SETTINGS, changes[NS.STORAGE_KEY].newValue || {});
        settings = next;
        if (supported) {
          applySettingsDiff(prev, next);
        }
      });
    }
  }

  /**
   * 挂载 Shadow DOM 并启动完整渲染流水线
   */
  async function bootstrap() {
    bindExtensionMessaging();

    if (!NS.NunubookAdapter || typeof NS.NunubookAdapter.isChapterPage !== 'function') {
      return;
    }

    supported = Boolean(NS.NunubookAdapter.isChapterPage(location.href, document));
    if (!supported) {
      return;
    }

    const stored = await storageGet([NS.STORAGE_KEY, NS.PROGRESS_KEY]);
    settings = NS.mergeSettings ? NS.mergeSettings(stored[NS.STORAGE_KEY]) : Object.assign({}, NS.DEFAULT_SETTINGS, stored[NS.STORAGE_KEY] || {});
    progressMap = stored[NS.PROGRESS_KEY] && typeof stored[NS.PROGRESS_KEY] === 'object' ? stored[NS.PROGRESS_KEY] : {};

    currentChapter = NS.NunubookAdapter.extractCurrentChapter();
    if (!currentChapter || !Array.isArray(currentChapter.paragraphs) || currentChapter.paragraphs.length === 0) {
      supported = false;
      return;
    }

    const existing = document.getElementById(HOST_ID);
    if (existing) existing.remove();

    hostEl = document.createElement('div');
    hostEl.id = HOST_ID;
    hostEl.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;display:none;';
    document.documentElement.appendChild(hostEl);

    shadowRoot = hostEl.attachShadow({ mode: 'open' });
    await injectStyles(shadowRoot);

    if (!NS.IdeRenderer) return;

    renderer = new NS.IdeRenderer(shadowRoot, {
      onNavigateChapter: (url) => navigateToChapter(url, { pushHistory: true }),
      onNavigateDirection: (dir) => navigateDirection(dir),
      onRefreshCatalog: () => loadCatalog(false),
      onLoadMoreCatalog: () => loadCatalog(true),
      onSettingsChange: (patch) => updateSettingsAndPersist(patch),
      onToggleBoss: () => toggleBossMode(),
      onDisableIde: () => updateSettingsAndPersist({ enabled: false }),
      onScrollProgress: (_pct, scrollTop, maxScroll) => {
        const ratio = maxScroll > 0 ? scrollTop / maxScroll : 0;
        scheduleSaveProgress(ratio);
      }
    });

    renderer.applySettings(settings);
    currentWovenDoc = weaveCurrentChapter(currentChapter);
    renderer.renderChapter(currentChapter, currentWovenDoc, null);

    const savedBookProg = currentChapter.bookId ? progressMap[currentChapter.bookId] : null;
    if (
      savedBookProg &&
      (savedBookProg.chapterUrl === currentChapter.url ||
        (savedBookProg.chapterId && String(savedBookProg.chapterId) === String(currentChapter.chapterId))) &&
      savedBookProg.scrollRatio > 0.01
    ) {
      renderer.setScrollRatio(savedBookProg.scrollRatio);
    }

    applyEnabledState(Boolean(settings.enabled));

    bindGlobalShortcuts();
    window.addEventListener('popstate', () => {
      if (!supported) return;
      if (NS.NunubookAdapter.isChapterPage(location.href, document)) {
        navigateToChapter(location.href, { pushHistory: false });
      }
    });

    if (currentChapter.nextUrl && typeof NS.NunubookAdapter.prefetchChapter === 'function') {
      NS.NunubookAdapter.prefetchChapter(currentChapter.nextUrl);
    }
    loadCatalog(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
