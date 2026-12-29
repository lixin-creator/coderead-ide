/**
 * CodeRead IDE — 全网内容脚本主控入口 (v1.1.0)
 * 负责：全网零干扰启动、域名白名单管理、延迟按需 Shadow DOM 隔离挂载、
 * 多适配器路由（努努书坊 / 全网通用）、章节提取与编织、无刷新切章与优雅降级、
 * 标签页 Title/Favicon 伪装、老板键与快捷键、原网页完整还原及 Popup/Background 双向协议。
 */
(function (root) {
  'use strict';

  // 仅在顶层文档的 http/https/file 页面运行，绝不干扰 iframe 或浏览器内部页
  if (root.top !== root) return;
  if (!/^(https?|file):$/i.test(location.protocol || '')) return;

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  // 防止重复注入
  if (NS.__MAIN_INITIALIZED__) return;
  NS.__MAIN_INITIALIZED__ = true;

  const HOST_ID = 'coderead-ide-root';
  const DOUBLE_ESC_MS = 350;

  let settings = NS.mergeSettings ? NS.mergeSettings() : Object.assign({}, NS.DEFAULT_SETTINGS);
  let progressMap = {};
  let bookshelf = [];
  let domainProfile = null;
  let activeAdapter = null;
  let isMounted = false;
  let ideVisible = false;
  let forceActive = false;
  let bossMode = false;
  let currentChapter = null;
  let currentWovenDoc = null;
  let currentCatalog = null;
  let navSequence = 0;
  let lastEscTime = 0;
  let progressSaveTimer = null;
  let popstateBound = false;
  let mountPromise = null;
  let storageReadyPromise = null;

  let hostEl = null;
  let shadowRoot = null;
  let renderer = null;

  // 原页面状态备份（用于停用或关闭伪装时彻底还原）
  const originalState = {
    titleCaptured: false,
    title: '',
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

  function normalizeDomain(hostname) {
    if (typeof NS.normalizeDomain === 'function') {
      return NS.normalizeDomain(hostname);
    }
    return String(hostname || '').trim().toLowerCase().replace(/^www\./, '');
  }

  function matchesDomainEntry(hostname, entry) {
    const rawHost = String(hostname || '').trim().toLowerCase();
    const e = String(entry || '').trim().toLowerCase().replace(/^www\./, '');
    if (!rawHost || !e) return false;
    return rawHost === e || rawHost === 'www.' + e || rawHost.endsWith('.' + e);
  }

  function isSiteAutoEnabled(targetSettings) {
    const s = targetSettings || settings;
    if (typeof NS.isDomainAutoEnabled === 'function') {
      return Boolean(NS.isDomainAutoEnabled(location.hostname, s));
    }
    return false;
  }

  function isIdeCurrentlyActive() {
    const siteAutoEnabled = isSiteAutoEnabled();
    return Boolean(isMounted && ideVisible && settings.enabled && (siteAutoEnabled || forceActive));
  }

  function resolveAdapter(options) {
    const opts = options || { force: false };
    if (NS.AdapterRegistry && typeof NS.AdapterRegistry.resolve === 'function') {
      return NS.AdapterRegistry.resolve(location.href, document, opts);
    }
    if (NS.NunubookAdapter && typeof NS.NunubookAdapter.isChapterPage === 'function') {
      if (NS.NunubookAdapter.isChapterPage(location.href, document, opts)) {
        return NS.NunubookAdapter;
      }
    }
    return null;
  }

  function syncBadgeToBackground() {
    if (!hasChromeRuntime() || typeof chrome.runtime.sendMessage !== 'function') return;
    const active = isIdeCurrentlyActive();
    try {
      chrome.runtime.sendMessage(
        {
          type: 'STATE_SYNC',
          enabled: Boolean(settings.enabled),
          bossMode: Boolean(active && bossMode),
          active
        },
        () => {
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
  function buildStatePayload(extra) {
    const siteAutoEnabled = isSiteAutoEnabled();
    const active = isIdeCurrentlyActive();
    const activeDoc = (bossMode && renderer && renderer.bossDoc) ? renderer.bossDoc : currentWovenDoc;
    const fileName = (activeDoc && activeDoc.fileName) || '';

    const payload = {
      ok: true,
      supported: Boolean(activeAdapter),
      isChapterPage: Boolean(activeAdapter && currentChapter),
      active,
      siteAutoEnabled,
      hostname: location.hostname || '',
      adapterName: activeAdapter ? activeAdapter.name : null,
      enabled: Boolean(settings.enabled),
      bossMode: Boolean(active && bossMode),
      settings,
      bookTitle: (currentChapter && currentChapter.bookTitle) || '',
      chapterTitle: (currentChapter && currentChapter.chapterTitle) || '',
      fileName,
      fakeFileName: fileName,
      hasPrev: Boolean(currentChapter && currentChapter.prevUrl),
      hasNext: Boolean(currentChapter && currentChapter.nextUrl),
      prevUrl: (currentChapter && currentChapter.prevUrl) || '',
      nextUrl: (currentChapter && currentChapter.nextUrl) || '',
      progressPercent: (renderer && active) ? renderer.getProgressPercent() : 0
    };

    return extra ? Object.assign(payload, extra) : payload;
  }

  /**
   * 捕获原网页 Title 与 Favicon 备份（仅在首次真正启用 IDE 伪装时执行）
   */
  function captureOriginalPageMeta() {
    if (!originalState.titleCaptured) {
      originalState.title = document.title;
      originalState.titleCaptured = true;
    }
    if (!originalState.faviconsCaptured) {
      originalState.faviconsCaptured = true;
      const links = document.querySelectorAll('link[rel*="icon"]');
      originalState.originalIcons = Array.from(links).map((el) => ({
        el,
        rel: el.getAttribute('rel') || 'icon',
        href: el.getAttribute('href') || ''
      }));
    }
  }

  /**
   * 应用或还原标签页 Title 与 Favicon 伪装
   */
  function updateTabDisguise() {
    const shouldDisguise = Boolean(isIdeCurrentlyActive() && settings.tabDisguise !== 'off');

    if (!shouldDisguise) {
      restoreTabDisguise();
      return;
    }

    captureOriginalPageMeta();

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
    if (originalState.titleCaptured && originalState.title) {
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
  function applyVisibility(visible) {
    ideVisible = Boolean(visible && isMounted && hostEl);
    if (!hostEl) {
      if (!visible) restoreTabDisguise();
      syncBadgeToBackground();
      return;
    }

    if (ideVisible) {
      captureOriginalPageMeta();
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
    return NS.CodeWeaver.weaveChapter(enriched, settings, domainProfile);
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

  function canHardNavigate(url) {
    if (!url || typeof url !== 'string') return false;
    return /^(https?:|\/)/i.test(url.trim());
  }

  /**
   * 无刷新切换章节 + 优雅降级（跨域/反爬/解析失败时自动平滑整页跳转，新页继续无缝 IDE 模式）
   */
  async function navigateToChapter(targetUrl, options) {
    const opts = Object.assign({ pushHistory: true }, options);
    if (!targetUrl) return false;

    if (!activeAdapter || typeof activeAdapter.fetchChapter !== 'function') {
      if (canHardNavigate(targetUrl)) {
        window.location.href = targetUrl;
        return true;
      }
      return false;
    }

    const seq = ++navSequence;
    if (renderer) renderer.setLoading(true);

    try {
      const nextChapter = await activeAdapter.fetchChapter(targetUrl);
      if (seq !== navSequence) return false;
      if (!nextChapter || !Array.isArray(nextChapter.paragraphs) || nextChapter.paragraphs.length === 0) {
        throw new Error('Empty chapter payload');
      }

      currentChapter = nextChapter;
      if (nextChapter.chapterTitle) {
        originalState.title = `${nextChapter.chapterTitle}${nextChapter.bookTitle ? ' - ' + nextChapter.bookTitle : ''}`;
        originalState.titleCaptured = true;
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
      recordToBookshelf(currentChapter);

      if (typeof activeAdapter.prefetchChapter === 'function' && currentChapter.nextUrl) {
        activeAdapter.prefetchChapter(currentChapter.nextUrl);
      }
      return true;
    } catch (err) {
      if (seq !== navSequence) return false;
      if (renderer) renderer.setLoading(false);
      // 通用站点或遇 CORS/403/反爬失败时直接正常跳转，已入白名单的新页面会自动无缝进入 IDE 模式
      if (canHardNavigate(targetUrl)) {
        window.location.href = targetUrl;
        return true;
      }
      if (renderer) {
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
    if (!currentChapter || !activeAdapter) return;
    try {
      let catalog = null;
      if (forceFull && typeof activeAdapter.loadAllRemainingCatalog === 'function') {
        catalog = await activeAdapter.loadAllRemainingCatalog(currentChapter.bookId);
      } else if (typeof activeAdapter.fetchBookCatalog === 'function') {
        catalog = await activeAdapter.fetchBookCatalog(currentChapter.bookId, currentChapter.indexUrl);
      }
      if (catalog && Array.isArray(catalog.chapters) && catalog.chapters.length > 0) {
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
   * 按需创建 Shadow DOM 与 IdeRenderer 实例（严格零干扰：未触发绝不创建）
   */
  async function ensureMounted() {
    if (isMounted && hostEl && renderer) return true;
    if (mountPromise) return mountPromise;

    mountPromise = (async () => {
      if (!NS.IdeRenderer) return false;

      const existing = document.getElementById(HOST_ID);
      if (existing) existing.remove();

      hostEl = document.createElement('div');
      hostEl.id = HOST_ID;
      hostEl.style.cssText =
        'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;margin:0;padding:0;border:0;background:transparent;display:none;';
      document.documentElement.appendChild(hostEl);

      shadowRoot = hostEl.attachShadow({ mode: 'open' });
      await injectStyles(shadowRoot);

      renderer = new NS.IdeRenderer(shadowRoot, {
        onNavigateChapter: (url) => navigateToChapter(url, { pushHistory: true }),
        onNavigateDirection: (dir) => navigateDirection(dir),
        onRefreshCatalog: () => loadCatalog(false),
        onLoadMoreCatalog: () => loadCatalog(true),
        onSettingsChange: (patch) => updateSettingsAndPersist(patch),
        onToggleBoss: () => toggleBossMode(),
        onDisableIde: () => updateSettingsAndPersist({ enabled: false }),
        onSearchBooks: (query) => searchBooksViaBackground(query),
        onOpenBook: (item) => openBookFromQuickOpen(item),
        onRemoveShelfItem: (item) => removeBookshelfItem(item),
        onImportDomainRepo: (files, opts) => handleImportDomainRepo(files, opts),
        onClearDomainProfile: () => handleClearDomainProfile(),
        onScrollProgress: (_pct, scrollTop, maxScroll) => {
          const ratio = maxScroll > 0 ? scrollTop / maxScroll : 0;
          scheduleSaveProgress(ratio);
        }
      });
      renderer.setBookshelf(bookshelf);
      renderer.setDomainProfile(domainProfile);

      if (!popstateBound) {
        popstateBound = true;
        window.addEventListener('popstate', () => {
          if (!isIdeCurrentlyActive() || !activeAdapter) return;
          if (typeof activeAdapter.isChapterPage === 'function' && activeAdapter.isChapterPage(location.href, document)) {
            navigateToChapter(location.href, { pushHistory: false });
          }
        });
      }

      isMounted = true;
      return true;
    })();

    try {
      return await mountPromise;
    } finally {
      mountPromise = null;
    }
  }

  /**
   * 将当前站点加入自动生效白名单并移除黑名单
   */
  async function addCurrentDomainToAutoList() {
    await ensureStorageLoaded();
    const rawHost = String(location.hostname || '').trim().toLowerCase();
    const domain = normalizeDomain(rawHost);

    const nextAuto = Array.isArray(settings.autoDomains) ? settings.autoDomains.slice() : [];
    const nextDisabled = (Array.isArray(settings.disabledDomains) ? settings.disabledDomains : [])
      .filter((entry) => !matchesDomainEntry(rawHost, entry));

    if (domain && !nextAuto.some((entry) => matchesDomainEntry(rawHost, entry))) {
      nextAuto.push(domain);
    }

    settings = NS.mergeSettings
      ? NS.mergeSettings(Object.assign({}, settings, {
          enabled: true,
          autoDomains: nextAuto,
          disabledDomains: nextDisabled
        }))
      : Object.assign({}, settings, {
          enabled: true,
          autoDomains: nextAuto,
          disabledDomains: nextDisabled
        });

    await storageSet({ [NS.STORAGE_KEY]: settings });
  }

  /**
   * 动态延迟挂载并激活当前页面的 IDE 伪装模式
   * 重要：必须先确认能提取出有效正文，再将域名写入白名单，防止误把非阅读网站锁定成自动变身！
   */
  async function activateOnCurrentPage(options) {
    const opts = Object.assign({ force: false, addToAutoDomains: false }, options);
    await ensureStorageLoaded();

    const resolved = resolveAdapter({ force: Boolean(opts.force) });
    if (!resolved) {
      syncBadgeToBackground();
      return buildStatePayload({ ok: false, reason: 'no_content' });
    }

    let chapter = null;
    try {
      chapter = resolved.extractCurrentChapter({ force: Boolean(opts.force) });
    } catch (_) {
      chapter = null;
    }

    if (!chapter || !Array.isArray(chapter.paragraphs) || chapter.paragraphs.length === 0) {
      syncBadgeToBackground();
      return buildStatePayload({ ok: false, reason: 'no_content' });
    }

    // 只有在成功提取到正文后，才按需将非日常排除域名加入白名单
    const rawHost = String(location.hostname || '').trim().toLowerCase();
    const isSafeExcluded = Array.isArray(NS.SAFE_EXCLUDED_DOMAINS) &&
      NS.SAFE_EXCLUDED_DOMAINS.some((d) => rawHost === d || rawHost.endsWith('.' + d));

    if (opts.addToAutoDomains && !isSafeExcluded) {
      await addCurrentDomainToAutoList();
    } else if (opts.force && !settings.enabled) {
      settings = NS.mergeSettings
        ? NS.mergeSettings(Object.assign({}, settings, { enabled: true }))
        : Object.assign({}, settings, { enabled: true });
      await storageSet({ [NS.STORAGE_KEY]: settings });
    }

    activeAdapter = resolved;
    currentChapter = chapter;
    if (opts.force) {
      forceActive = true;
    }

    const mounted = await ensureMounted();
    if (!mounted || !renderer) {
      return buildStatePayload({ ok: false, reason: 'mount_failed' });
    }

    renderer.applySettings(settings);
    renderer.setBookshelf(bookshelf);
    renderer.setDomainProfile(domainProfile);
    currentWovenDoc = weaveCurrentChapter(currentChapter);
    renderer.renderChapter(currentChapter, currentWovenDoc, currentCatalog);
    recordToBookshelf(currentChapter);

    const savedBookProg = currentChapter.bookId ? progressMap[currentChapter.bookId] : null;
    if (
      savedBookProg &&
      (savedBookProg.chapterUrl === currentChapter.url ||
        (savedBookProg.chapterId && String(savedBookProg.chapterId) === String(currentChapter.chapterId))) &&
      savedBookProg.scrollRatio > 0.01
    ) {
      renderer.setScrollRatio(savedBookProg.scrollRatio);
    }

    applyVisibility(Boolean(settings.enabled));

    if (currentChapter.nextUrl && typeof activeAdapter.prefetchChapter === 'function') {
      activeAdapter.prefetchChapter(currentChapter.nextUrl);
    }
    loadCatalog(false);

    return buildStatePayload({ ok: true });
  }

  /**
   * 停用当前站点：移出白名单（内置域名记入 disabledDomains），立即隐藏并还原原网页
   */
  async function disableCurrentSite() {
    await ensureStorageLoaded();
    const rawHost = String(location.hostname || '').trim().toLowerCase();
    const domain = normalizeDomain(rawHost);
    const builtinList = Array.isArray(NS.BUILTIN_AUTO_DOMAINS) ? NS.BUILTIN_AUTO_DOMAINS : [];

    const nextAuto = (Array.isArray(settings.autoDomains) ? settings.autoDomains : [])
      .filter((entry) => !matchesDomainEntry(rawHost, entry));
    const nextDisabled = Array.isArray(settings.disabledDomains) ? settings.disabledDomains.slice() : [];

    const isBuiltin = builtinList.some((entry) => matchesDomainEntry(rawHost, entry));
    if (isBuiltin && domain && !nextDisabled.some((entry) => matchesDomainEntry(rawHost, entry))) {
      nextDisabled.push(domain);
    }

    forceActive = false;
    bossMode = false;
    if (renderer && renderer.bossMode) {
      renderer.setBossMode(false);
    }

    settings = NS.mergeSettings
      ? NS.mergeSettings(Object.assign({}, settings, {
          autoDomains: nextAuto,
          disabledDomains: nextDisabled
        }))
      : Object.assign({}, settings, {
          autoDomains: nextAuto,
          disabledDomains: nextDisabled
        });

    applyVisibility(false);
    await storageSet({ [NS.STORAGE_KEY]: settings });
    return buildStatePayload({ ok: true });
  }

  /**
   * 合并并持久化设置，立即在当前页生效
   */
  async function updateSettingsAndPersist(patch) {
    if (!patch || typeof patch !== 'object') return;
    await ensureStorageLoaded();
    const prev = settings;
    settings = NS.mergeSettings
      ? NS.mergeSettings(Object.assign({}, settings, patch))
      : Object.assign({}, settings, patch);
    await storageSet({ [NS.STORAGE_KEY]: settings });
    await applySettingsDiff(prev, settings);
  }

  /**
   * 应用设置变化（按需重新编织，并保持当前阅读滚动比例不跳动）
   */
  async function applySettingsDiff(prev, next) {
    const nextSiteAuto = isSiteAutoEnabled(next);

    // 若站点已被移出白名单且不是临时强制接管，立即隐藏还原
    if (isMounted && !nextSiteAuto && !forceActive) {
      if (ideVisible) {
        bossMode = false;
        if (renderer && renderer.bossMode) renderer.setBossMode(false);
        applyVisibility(false);
      }
      return;
    }

    // 若尚未挂载但总开关刚打开且当前站点已在白名单中，尝试静默自动识别挂载
    if (!isMounted && next.enabled && nextSiteAuto) {
      await activateOnCurrentPage({ force: false, addToAutoDomains: false });
      return;
    }

    if (!isMounted) return;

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

    if (prev.enabled !== next.enabled || ideVisible !== Boolean(next.enabled && (nextSiteAuto || forceActive))) {
      applyVisibility(Boolean(next.enabled && (nextSiteAuto || forceActive)));
    } else if (ideVisible) {
      updateTabDisguise();
    }
  }

  function toggleBossMode(force) {
    if (!isIdeCurrentlyActive() || !renderer) return false;
    const next = typeof force === 'boolean' ? force : !bossMode;
    bossMode = next;
    renderer.setBossMode(bossMode);
    updateTabDisguise();
    syncBadgeToBackground();
    return bossMode;
  }

  /**
   * Alt + Shift + I / 全局切换命令：
   * - 已显示 IDE -> 关闭还原原网页
   * - 未显示 IDE -> 若尚未挂载或未启用则立刻一键激活并记住本站，若仅暂停则恢复显示
   */
  async function handleToggleIdeShortcut() {
    await ensureStorageLoaded();
    if (isIdeCurrentlyActive()) {
      await updateSettingsAndPersist({ enabled: false });
      return buildStatePayload();
    }
    if (isMounted && activeAdapter && currentChapter && (isSiteAutoEnabled() || forceActive)) {
      await updateSettingsAndPersist({ enabled: true });
      return buildStatePayload();
    }
    return activateOnCurrentPage({ force: true, addToAutoDomains: true });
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
   * 全局键盘快捷键监听（在未启用网站上仅响应 Alt+Shift+I，其余按键零干扰直接放行）
   */
  function bindGlobalShortcuts() {
    window.addEventListener('keydown', (e) => {
      const keyLower = (e.key || '').toLowerCase();

      // 1. Alt + Shift + I -> 全网任意页面一键开启/关闭 IDE 伪装
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyI' || keyLower === 'i')) {
        e.preventDefault();
        e.stopPropagation();
        handleToggleIdeShortcut();
        return;
      }

      // 非 IDE 激活态下不拦截任何其他页面快捷键，保持 0 干扰
      if (!isIdeCurrentlyActive()) return;

      const inInput = isEditableEventTarget(e);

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
          if (renderer && renderer.quickOpenOpen) {
            renderer.toggleQuickOpen(false);
            return;
          }
          if (renderer && renderer.settingsOpen) {
            renderer.toggleSettingsPopover(false);
          }
          return;
        }
      }

      // 2.5 Ctrl/Cmd + P -> 打开/关闭 VS Code Quick Open 搜书与最近阅读书架
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyP' || keyLower === 'p')) {
        if (!bossMode && renderer) {
          e.preventDefault();
          e.stopPropagation();
          renderer.toggleQuickOpen();
        }
        return;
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
          ensureStorageLoaded().then(() => {
            sendResponse(buildStatePayload());
          });
          return true;
        }

        if (msg.type === 'ENABLE_SITE') {
          activateOnCurrentPage({ force: true, addToAutoDomains: true }).then((res) => {
            sendResponse(res);
          });
          return true;
        }

        if (msg.type === 'DISABLE_SITE') {
          disableCurrentSite().then((res) => {
            sendResponse(res);
          });
          return true;
        }

        if (msg.type === 'FORCE_CURRENT_PAGE') {
          activateOnCurrentPage({ force: true, addToAutoDomains: false }).then((res) => {
            sendResponse(res);
          });
          return true;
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
          handleToggleIdeShortcut().then((res) => {
            sendResponse(res);
          });
          return true;
        }

        if (msg.type === 'OPEN_SEARCH') {
          if (isIdeCurrentlyActive() && renderer && !bossMode) {
            renderer.toggleQuickOpen(true);
            sendResponse({ ok: true });
          } else {
            sendResponse({ ok: false });
          }
          return false;
        }

        if (msg.type === 'OPEN_DOMAIN_PICKER') {
          if (isIdeCurrentlyActive() && renderer) {
            renderer.openDomainRepoPicker({ fromMessage: true });
            sendResponse({ ok: true });
          } else {
            sendResponse({ ok: false, reason: 'ide_not_active' });
          }
          return false;
        }

        if (msg.type === 'NAV_CHAPTER' || msg.type === 'NAVIGATE_CHAPTER') {
          const dir = msg.direction === 'prev' ? 'prev' : 'next';
          if (!isIdeCurrentlyActive()) {
            sendResponse(buildStatePayload({ ok: false }));
            return false;
          }
          navigateDirection(dir).then((ok) => {
            sendResponse(buildStatePayload({ ok }));
          });
          return true;
        }

        return false;
      });
    }

    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        const domainKey = NS.DOMAIN_PROFILE_KEY || 'coderead_ide_domain_profile_v1';
        if (changes[domainKey]) {
          const val = changes[domainKey].newValue;
          domainProfile = val && Array.isArray(val.fileNames) && val.fileNames.length > 0 ? val : null;
          refreshAfterDomainChange();
        }
        if (changes[NS.STORAGE_KEY]) {
          const prev = settings;
          const next = NS.mergeSettings
            ? NS.mergeSettings(changes[NS.STORAGE_KEY].newValue)
            : Object.assign({}, NS.DEFAULT_SETTINGS, changes[NS.STORAGE_KEY].newValue || {});
          settings = next;
          applySettingsDiff(prev, next);
        }
      });
    }
  }

  function refreshAfterDomainChange() {
    if (!isMounted || !renderer) return;
    renderer.setDomainProfile(domainProfile);
    if (!currentChapter) return;
    const savedRatio = renderer.getScrollRatio();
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
    updateTabDisguise();
  }

  async function handleImportDomainRepo(rawFiles, opts) {
    if (!NS.CodeWeaver || typeof NS.CodeWeaver.extractDomainProfile !== 'function') return;
    const profile = NS.CodeWeaver.extractDomainProfile(rawFiles, opts);
    if (!profile) {
      if (renderer) renderer.showToast('未提取到有效的项目源码文件');
      return;
    }
    const domainKey = NS.DOMAIN_PROFILE_KEY || 'coderead_ide_domain_profile_v1';
    domainProfile = profile;
    await storageSet({ [domainKey]: profile });
    refreshAfterDomainChange();
    if (renderer) {
      let summary = `已提取「${profile.projectName}」风格（${profile.fileNames.length} 模块 · ${profile.extractedSymbolCount} 符号）`;
      let logLine = `workspace: synced domain profile "${profile.projectName}" (${profile.language}, ${profile.fileNames.length} modules)`;
      if (profile.sampledEarlyStop) {
        summary = `已快速抽样「${profile.projectName}」（采样 ${profile.realFileCount} 文件即停，${profile.extractedSymbolCount} 符号）`;
        logLine = `workspace: sampled "${profile.projectName}" (${profile.realFileCount} files, early-stop in ${profile.elapsedMs || 1}ms)`;
      } else if (profile.enriched) {
        summary = `已提取「${profile.projectName}」风格（基于 ${profile.realFileCount} 文件智能补全至 ${profile.fileNames.length} 模块）`;
        logLine = `workspace: enriched "${profile.projectName}" (${profile.realFileCount} -> ${profile.fileNames.length} modules, ${profile.extractedSymbolCount} symbols)`;
      }
      renderer.showToast(summary);
      renderer.appendTerminalLog(logLine, 'ok');
    }
  }

  async function handleClearDomainProfile() {
    const domainKey = NS.DOMAIN_PROFILE_KEY || 'coderead_ide_domain_profile_v1';
    domainProfile = null;
    await storageSet({ [domainKey]: null });
    refreshAfterDomainChange();
    if (renderer) {
      renderer.showToast('已恢复内置默认代码风格');
      renderer.appendTerminalLog('workspace: restored default templates', 'info');
    }
  }

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      if (!hasChromeRuntime() || typeof chrome.runtime.sendMessage !== 'function') {
        resolve({ ok: false, error: 'Runtime unavailable' });
        return;
      }
      try {
        chrome.runtime.sendMessage(payload, (res) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message || '通信失败' });
            return;
          }
          resolve(res || { ok: false });
        });
      } catch (err) {
        resolve({ ok: false, error: (err && err.message) || '通信异常' });
      }
    });
  }

  async function searchBooksViaBackground(query) {
    return sendRuntimeMessage({ type: 'SEARCH_BOOKS', query });
  }

  function recordToBookshelf(chapter) {
    if (!chapter || !chapter.url) return;
    const shelfKey = NS.SHELF_KEY || 'coderead_ide_bookshelf_v1';
    const host = normalizeDomain(location.hostname);
    const idKey = `${host}:${chapter.bookId || chapter.bookTitle || chapter.url}`;
    const entry = {
      idKey,
      bookId: chapter.bookId || '',
      bookTitle: chapter.bookTitle || chapter.chapterTitle || '未命名书籍',
      author: chapter.author || '',
      chapterTitle: chapter.chapterTitle || '',
      chapterUrl: chapter.url,
      hostname: host,
      updatedAt: Date.now()
    };
    bookshelf = [entry].concat(bookshelf.filter((b) => b && b.idKey !== idKey)).slice(0, 20);
    if (renderer) renderer.setBookshelf(bookshelf);
    storageSet({ [shelfKey]: bookshelf });
  }

  function removeBookshelfItem(item) {
    if (!item || !item.idKey) return;
    const shelfKey = NS.SHELF_KEY || 'coderead_ide_bookshelf_v1';
    bookshelf = bookshelf.filter((b) => b && b.idKey !== item.idKey);
    if (renderer) renderer.setBookshelf(bookshelf);
    storageSet({ [shelfKey]: bookshelf });
  }

  async function openBookFromQuickOpen(item) {
    if (!item) return;
    let targetUrl = item.chapterUrl || item.bookUrl || '';
    if (!targetUrl) return;

    if (renderer) renderer.setLoading(true);
    try {
      // 若为搜索到的书籍主页，先通过后台解析第一章阅读链接直达正文
      if (!item.chapterUrl && item.bookUrl && !/\.html(?:[?#].*)?$/i.test(item.bookUrl)) {
        const res = await sendRuntimeMessage({ type: 'RESOLVE_FIRST_CHAPTER', bookUrl: item.bookUrl });
        if (res && res.ok && res.chapterUrl) {
          targetUrl = res.chapterUrl;
        }
      }

      // 如果与当前页同源且同属努努书坊，直接无刷新切书并重载全书目录；否则正常跳转
      let sameOriginNunu = false;
      try {
        const parsedTarget = new URL(targetUrl, location.href);
        sameOriginNunu =
          parsedTarget.origin === location.origin &&
          activeAdapter &&
          activeAdapter.name === 'nunubook' &&
          /\.html$/i.test(parsedTarget.pathname);
      } catch (_) {
        sameOriginNunu = false;
      }

      if (sameOriginNunu) {
        currentCatalog = null;
        const ok = await navigateToChapter(targetUrl, { pushHistory: true });
        if (ok) {
          loadCatalog(false);
          return;
        }
      }

      window.location.href = targetUrl;
    } finally {
      if (renderer) renderer.setLoading(false);
    }
  }

  function ensureStorageLoaded() {
    if (!storageReadyPromise) {
      const shelfKey = NS.SHELF_KEY || 'coderead_ide_bookshelf_v1';
      const domainKey = NS.DOMAIN_PROFILE_KEY || 'coderead_ide_domain_profile_v1';
      storageReadyPromise = storageGet([NS.STORAGE_KEY, NS.PROGRESS_KEY, shelfKey, domainKey]).then((stored) => {
        settings = NS.mergeSettings
          ? NS.mergeSettings(stored[NS.STORAGE_KEY])
          : Object.assign({}, NS.DEFAULT_SETTINGS, stored[NS.STORAGE_KEY] || {});
        progressMap = stored[NS.PROGRESS_KEY] && typeof stored[NS.PROGRESS_KEY] === 'object'
          ? stored[NS.PROGRESS_KEY]
          : {};
        bookshelf = Array.isArray(stored[shelfKey]) ? stored[shelfKey] : [];
        const rawProfile = stored[domainKey];
        domainProfile = rawProfile && Array.isArray(rawProfile.fileNames) && rawProfile.fileNames.length > 0 ? rawProfile : null;
      });
    }
    return storageReadyPromise;
  }

  /**
   * 极轻量启动入口：非白名单网站完全 0 干扰，白名单网站仅在正文章节页自动接管
   */
  async function bootstrap() {
    bindExtensionMessaging();
    bindGlobalShortcuts();

    await ensureStorageLoaded();

    if (isSiteAutoEnabled() && settings.enabled) {
      await activateOnCurrentPage({ force: false, addToAutoDomains: false });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
