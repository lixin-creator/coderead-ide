/**
 * CodeRead IDE — IDE 视图渲染器
 * 严格对齐 ide-styles.css 与 themes.js 契约，在 Shadow DOM 内构建与更新桌面级 IDE 工作台：
 * 标题栏、活动栏、可拖拽侧栏目录树、多标签栏、面包屑、安全高亮代码编辑区、
 * Canvas 2D Minimap、模拟终端、状态栏、快速设置浮层、Toast 通知与老板键瞬间切换。
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  const SIDEBAR_MIN_WIDTH = 180;
  const SIDEBAR_MAX_WIDTH = 420;
  const MAX_INDENT_LEVEL = 12;

  const LANG_BADGE_MAP = {
    typescript: { label: 'TS', cls: 'is-ts' },
    python: { label: 'PY', cls: 'is-py' },
    java: { label: 'JV', cls: 'is-java' },
    go: { label: 'GO', cls: 'is-go' }
  };

  const TOKEN_TYPE_ALIAS = {
    keyword: 'kw',
    function: 'fn',
    string: 'str',
    number: 'num',
    operator: 'op',
    property: 'prop',
    variable: 'var',
    punctuation: 'punc',
    boolean: 'kw',
    tag: 'doc-tag'
  };

  const BOSS_FILE_HINTS = [
    '2.4 KB', '3.1 KB', 'M', '1.8 KB', '4.7 KB', '2.9 KB',
    '5.2 KB', 'U', '1.5 KB', '3.6 KB', '2.1 KB', '6.0 KB'
  ];

  const FAKE_TERMINAL_TEMPLATES = {
    typescript: [
      { text: 'tsc --noEmit --incremental', level: 'info' },
      { text: '✓ Compiled 18 modules in 142ms (0 errors, 0 warnings)', level: 'ok' },
      { text: 'vitest run --silent  ✓ 34 passed (34) | 218ms', level: 'ok' },
      { text: 'eslint src/services/pipeline --quiet  ✓ clean', level: 'ok' }
    ],
    python: [
      { text: 'pytest tests/unit/ -q --no-header', level: 'info' },
      { text: '38 passed in 0.41s — coverage 94.2%', level: 'ok' },
      { text: 'mypy app/core/workers --ignore-missing-imports  Success: no issues found', level: 'ok' },
      { text: 'ruff check app/core/workers  All checks passed!', level: 'ok' }
    ],
    java: [
      { text: './mvnw test-compile -q', level: 'info' },
      { text: '[INFO] BUILD SUCCESS — Total time: 1.284 s', level: 'ok' },
      { text: '[INFO] Tests run: 29, Failures: 0, Errors: 0, Skipped: 0', level: 'ok' },
      { text: '[INFO] Checkstyle audit finished with 0 violations.', level: 'ok' }
    ],
    go: [
      { text: 'go test ./internal/proxy/... -count=1', level: 'info' },
      { text: 'ok  \tkestrel-mesh-proxy/internal/proxy/handler\t0.184s', level: 'ok' },
      { text: 'golangci-lint run ./internal/proxy/handler  ✓ 0 issues.', level: 'ok' },
      { text: 'go vet ./...  ✓ passed', level: 'ok' }
    ]
  };

  /**
   * 极简内联 SVG 图标集（Codicons / JetBrains 风格线条图标）
   */
  const ICONS = {
    app: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 2.2L4.2 8l7.3 5.8 2.3-1.1V3.3l-2.3-1.1z"/><path d="M2.2 5.2L5.6 8l-3.4 2.8"/></svg>',
    search: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14" stroke-linecap="round"/></svg>',
    explorer: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h7l2 2h7v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4z"/><path d="M9 12h6M9 15h4"/></svg>',
    activitySearch: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6"/><path d="M15.2 15.2L20 20"/></svg>',
    git: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="8" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M6 8.2v7.6M18 10.2c0 4-3 5.8-12 5.8"/></svg>',
    run: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><polygon points="6,4 19,12 6,20"/></svg>',
    settings: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    sidebar: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="1.8" y="2.2" width="12.4" height="11.6" rx="1.4"/><line x1="6" y1="2.2" x2="6" y2="13.8"/></svg>',
    terminal: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="2.2" width="12.4" height="11.6" rx="1.4"/><polyline points="4.5,6.2 6.8,8.1 4.5,10"/><line x1="8.2" y1="10" x2="11.5" y2="10"/></svg>',
    sliders: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><line x1="2.5" y1="4.5" x2="13.5" y2="4.5"/><circle cx="6" cy="4.5" r="1.4" fill="currentColor"/><line x1="2.5" y1="8.2" x2="13.5" y2="8.2"/><circle cx="10.5" cy="8.2" r="1.4" fill="currentColor"/><line x1="2.5" y1="11.9" x2="13.5" y2="11.9"/><circle cx="7.5" cy="11.9" r="1.4" fill="currentColor"/></svg>',
    shield: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"><path d="M8 1.8l5 2v4.1c0 3.2-2.2 5.4-5 6.3-2.8-.9-5-3.1-5-6.3V3.8l5-2z"/><path d="M5.8 8.2l1.5 1.5 3-3.1" stroke-linecap="round"/></svg>',
    importRepo: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 4.2A1.2 1.2 0 0 1 3.4 3h3l1.3 1.4h4.9a1.2 1.2 0 0 1 1.2 1.2v6.2a1.2 1.2 0 0 1-1.2 1.2H3.4a1.2 1.2 0 0 1-1.2-1.2V4.2z"/><path d="M8 10.6V6.8"/><polyline points="6.2,8.4 8,6.6 9.8,8.4"/></svg>',
    exit: '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h2.7"/><polyline points="10.2,5 13.5,8 10.2,11"/><line x1="6.5" y1="8" x2="13.2" y2="8"/></svg>',
    prev: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="10,3.5 5.5,8 10,12.5"/></svg>',
    next: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6,3.5 10.5,8 6,12.5"/></svg>',
    palette: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M8 2a6 6 0 1 0 0 12h1.2a1.4 1.4 0 0 0 1-2.4 1.3 1.3 0 0 1 .9-2.2H12A2 2 0 0 0 14 7.4C14 4.3 11.3 2 8 2z"/><circle cx="5.2" cy="7.2" r="0.8" fill="currentColor"/><circle cx="7.4" cy="4.9" r="0.8" fill="currentColor"/><circle cx="10.2" cy="5.6" r="0.8" fill="currentColor"/></svg>',
    branch: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3"><circle cx="4.5" cy="3.8" r="1.4"/><circle cx="11.5" cy="5.2" r="1.4"/><circle cx="4.5" cy="12.2" r="1.4"/><path d="M4.5 5.2v5.6M11.5 6.6c0 2.7-2 3.8-7 3.8"/></svg>',
    sync: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M12.8 6.5A5 5 0 0 0 3.7 5.1"/><polyline points="3.5,2.6 3.5,5.3 6.2,5.3"/><path d="M3.2 9.5a5 5 0 0 0 9.1 1.4"/><polyline points="12.5,13.4 12.5,10.7 9.8,10.7"/></svg>',
    chevronDown: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><polyline points="4,6 8,10 12,6"/></svg>',
    chevronRight: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><polyline points="6,4 10,8 6,12"/></svg>',
    folder: '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"><path d="M1.8 3.6h4.2l1.3 1.4h6.9v7.4a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V3.6z"/></svg>',
    close: '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>'
  };

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function nowTimeStr() {
    const d = new Date();
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function normalizeTokenType(type) {
    if (!type) return 'plain';
    const clean = String(type).replace(/[^a-zA-Z0-9_-]/g, '');
    return TOKEN_TYPE_ALIAS[clean] || clean || 'plain';
  }

  function getLangMeta(languageId) {
    const list = NS.LANGUAGES_META || [];
    return list.find((l) => l.id === languageId) || list[0] || {
      id: 'typescript',
      name: 'TypeScript',
      ext: '.ts',
      statusLabel: 'TypeScript JSX',
      projectName: 'atlas-order-service',
      folderPrefix: 'src/services/pipeline'
    };
  }

  function getThemeMeta(themeId) {
    if (NS.Themes && typeof NS.Themes.getTheme === 'function') {
      const t = NS.Themes.getTheme(themeId);
      if (t) return t;
    }
    const list = NS.THEMES_META || [];
    return list.find((t) => t.id === themeId) || list[0] || {
      id: 'vscode-dark',
      name: 'VS Code Dark+',
      shortName: 'VS Code 暗色',
      ideBrand: 'Visual Studio Code',
      layoutStyle: 'vscode',
      isDark: true
    };
  }

  function getBadgeInfo(languageId) {
    return LANG_BADGE_MAP[languageId] || LANG_BADGE_MAP.typescript;
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function createSvgButton(className, svgMarkup, title, ariaLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    if (title) btn.title = title;
    if (ariaLabel || title) btn.setAttribute('aria-label', ariaLabel || title);
    btn.innerHTML = svgMarkup;
    return btn;
  }

  class IdeRenderer {
    constructor(shadowRoot, callbacks) {
      this.shadowRoot = shadowRoot;
      this.callbacks = callbacks || {};
      this.settings = NS.mergeSettings ? NS.mergeSettings() : Object.assign({}, NS.DEFAULT_SETTINGS);

      this.chapterData = null;
      this.wovenDoc = null;
      this.bossDoc = null;
      this.catalog = null;

      this.bossMode = false;
      this.settingsOpen = false;
      this.quickOpenOpen = false;
      this.bookshelf = [];
      this.domainProfile = null;
      this._qoItems = [];
      this._qoSelectedIndex = 0;
      this._qoSearching = false;
      this._qoMode = 'recent'; // 'recent' | 'search'
      this.filterText = '';
      this.foldedGroups = new Set();
      this.currentLineNum = 1;
      this.currentColNum = 1;
      this.progressPercent = 0;

      this._savedScrollTop = 0;
      this._toastTimer = null;
      this._minimapDragging = false;
      this._minimapScrollRaf = 0;
      this._resizingSidebar = false;
      this._sidebarWidth = 260;
      this._terminalLogs = [];
      this._folderCollapsed = false;

      this.els = {};
      this._boundHandlers = [];

      this._buildShell();
      this._bindEvents();
      this._terminalInitialized = false;
    }

    /**
     * 挂载完整 IDE 工作台 DOM 结构（所有外部内容仅通过 textContent 写入）
     */
    _buildShell() {
      const shell = createEl('div', 'ide-shell');
      this.shellEl = shell;
      this.els.shell = shell;

      // 1. 顶部极细加载条
      const loadingBar = createEl('div', 'ide-loading-bar');
      this.els.loadingBar = loadingBar;
      shell.appendChild(loadingBar);

      // 2. 顶部标题栏
      const titlebar = createEl('header', 'ide-titlebar');
      const tbLeft = createEl('div', 'ide-titlebar-left');
      const appIcon = createEl('span', 'ide-app-icon');
      appIcon.innerHTML = ICONS.app;
      tbLeft.appendChild(appIcon);

      const menuNames = ['File', 'Edit', 'Selection', 'View', 'Go', 'Run', 'Terminal', 'Help'];
      menuNames.forEach((name) => {
        const item = createEl('button', 'ide-menu-item', name);
        item.type = 'button';
        item.dataset.menu = name.toLowerCase();
        tbLeft.appendChild(item);
      });

      const tbCenter = createEl('div', 'ide-titlebar-center');
      const cmdBox = createEl('button', 'ide-command-box');
      cmdBox.type = 'button';
      cmdBox.title = '搜书 / 切换最近阅读书籍 (Ctrl+P)';
      const cmdIcon = createEl('span', 'ide-command-icon');
      cmdIcon.innerHTML = ICONS.search;
      const cmdText = createEl('span', 'ide-command-text', 'atlas-order-service');
      const cmdKbd = createEl('span', 'ide-command-kbd', 'Ctrl+P');
      cmdBox.appendChild(cmdIcon);
      cmdBox.appendChild(cmdText);
      cmdBox.appendChild(cmdKbd);
      tbCenter.appendChild(cmdBox);
      this.els.commandBox = cmdBox;
      this.els.commandText = cmdText;

      const tbRight = createEl('div', 'ide-titlebar-right');
      this.els.btnImportRepo = createSvgButton('ide-icon-btn', ICONS.importRepo, '导入本地项目风格（提取真实文件名/类名/方法名，保持工整代码结构）');
      this.els.btnToggleSidebar = createSvgButton('ide-icon-btn', ICONS.sidebar, '切换左侧文件树 (Ctrl+B)');
      this.els.btnToggleTerminal = createSvgButton('ide-icon-btn', ICONS.terminal, '切换底部终端 (Ctrl+`)');
      this.els.btnToggleSettings = createSvgButton('ide-icon-btn', ICONS.sliders, '快速外观与阅读设置');
      this.els.btnBoss = createSvgButton('ide-icon-btn', ICONS.shield, '老板键：一键切换纯业务代码 (Alt+H 或双击 Esc)');
      this.els.btnRestore = createSvgButton('ide-icon-btn', ICONS.exit, '关闭伪装，恢复原网页 (Alt+Shift+I)');

      // 统一样本目录选择器（单按钮）
      const repoFolderInput = createEl('input');
      repoFolderInput.type = 'file';
      repoFolderInput.multiple = true;
      repoFolderInput.setAttribute('webkitdirectory', '');
      repoFolderInput.setAttribute('directory', '');
      repoFolderInput.style.display = 'none';
      this.els.repoFolderInput = repoFolderInput;

      tbRight.appendChild(this.els.btnImportRepo);
      tbRight.appendChild(this.els.btnToggleSidebar);
      tbRight.appendChild(this.els.btnToggleTerminal);
      tbRight.appendChild(this.els.btnToggleSettings);
      tbRight.appendChild(this.els.btnBoss);
      tbRight.appendChild(this.els.btnRestore);
      tbRight.appendChild(repoFolderInput);

      titlebar.appendChild(tbLeft);
      titlebar.appendChild(tbCenter);
      titlebar.appendChild(tbRight);
      shell.appendChild(titlebar);
      this.els.titlebar = titlebar;

      // 3. 工作区
      const workbench = createEl('div', 'ide-workbench');
      this.els.workbench = workbench;

      // 3.1 活动栏
      const activitybar = createEl('aside', 'ide-activitybar');
      const actTop = createEl('div', 'ide-activity-top');
      this.els.actExplorer = createSvgButton('ide-activity-btn is-active', ICONS.explorer, 'Explorer (Ctrl+B)');
      this.els.actSearch = createSvgButton('ide-activity-btn', ICONS.activitySearch, '搜书 / 最近书架 (Ctrl+P)');
      this.els.actGit = createSvgButton('ide-activity-btn', ICONS.git, 'Source Control (main)');
      this.els.actRun = createSvgButton('ide-activity-btn', ICONS.run, 'Run and Debug');
      actTop.appendChild(this.els.actExplorer);
      actTop.appendChild(this.els.actSearch);
      actTop.appendChild(this.els.actGit);
      actTop.appendChild(this.els.actRun);

      const actBottom = createEl('div', 'ide-activity-bottom');
      this.els.actSettings = createSvgButton('ide-activity-btn', ICONS.settings, 'Manage / 快速设置');
      actBottom.appendChild(this.els.actSettings);

      activitybar.appendChild(actTop);
      activitybar.appendChild(actBottom);
      workbench.appendChild(activitybar);

      // 3.2 侧边栏资源管理器
      const sidebar = createEl('aside', 'ide-sidebar');
      this.els.sidebar = sidebar;

      const sbHeader = createEl('div', 'ide-sidebar-header');
      const sbTitle = createEl('span', 'ide-sidebar-title', 'EXPLORER');
      const sbActions = createEl('div', 'ide-sidebar-actions');
      this.els.btnSyncCatalog = createSvgButton('ide-icon-btn', ICONS.sync, '刷新模块列表');
      sbActions.appendChild(this.els.btnSyncCatalog);
      sbHeader.appendChild(sbTitle);
      sbHeader.appendChild(sbActions);
      sidebar.appendChild(sbHeader);

      const treeSearch = createEl('div', 'ide-tree-search');
      const filterInput = document.createElement('input');
      filterInput.type = 'text';
      filterInput.className = 'ide-tree-filter';
      filterInput.placeholder = 'Filter modules...';
      filterInput.setAttribute('autocomplete', 'off');
      filterInput.setAttribute('spellcheck', 'false');
      treeSearch.appendChild(filterInput);
      sidebar.appendChild(treeSearch);
      this.els.treeFilter = filterInput;

      const treeSection = createEl('div', 'ide-tree-section');
      const treeRoot = createEl('div', 'ide-tree-root');
      const treeRootIcon = createEl('span', 'ide-tree-chevron');
      treeRootIcon.innerHTML = ICONS.chevronDown;
      const treeRootName = createEl('span', 'ide-tree-root-name', 'ATLAS-ORDER-SERVICE');
      treeRoot.appendChild(treeRootIcon);
      treeRoot.appendChild(treeRootName);
      this.els.treeRoot = treeRoot;
      this.els.treeRootIcon = treeRootIcon;
      this.els.treeRootName = treeRootName;

      const treeFolder = createEl('div', 'ide-tree-folder');
      const folderChevron = createEl('span', 'ide-tree-chevron');
      folderChevron.innerHTML = ICONS.chevronDown;
      const folderIcon = createEl('span', 'ide-tree-folder-icon');
      folderIcon.innerHTML = ICONS.folder;
      const folderLabel = createEl('span', 'ide-tree-folder-name', 'src/services/pipeline');
      treeFolder.appendChild(folderChevron);
      treeFolder.appendChild(folderIcon);
      treeFolder.appendChild(folderLabel);
      this.els.treeFolder = treeFolder;
      this.els.folderChevron = folderChevron;
      this.els.folderLabel = folderLabel;

      const treeList = createEl('div', 'ide-tree-list');
      this.els.treeList = treeList;

      const loadMoreBtn = createEl('button', 'ide-tree-load-more', 'Load more modules...');
      loadMoreBtn.type = 'button';
      loadMoreBtn.style.display = 'none';
      this.els.treeLoadMore = loadMoreBtn;

      treeSection.appendChild(treeRoot);
      treeSection.appendChild(treeFolder);
      treeSection.appendChild(treeList);
      treeSection.appendChild(loadMoreBtn);
      sidebar.appendChild(treeSection);

      const sbFooter = createEl('div', 'ide-sidebar-footer');
      const outlineRow = createEl('div', 'ide-sidebar-footer-item');
      outlineRow.innerHTML = `${ICONS.chevronRight}<span>OUTLINE</span>`;
      const timelineRow = createEl('div', 'ide-sidebar-footer-item');
      timelineRow.innerHTML = `${ICONS.chevronRight}<span>TIMELINE</span>`;
      sbFooter.appendChild(outlineRow);
      sbFooter.appendChild(timelineRow);
      sidebar.appendChild(sbFooter);

      workbench.appendChild(sidebar);

      // 3.3 侧栏拖拽分割线
      const resizer = createEl('div', 'ide-sidebar-resizer');
      resizer.title = 'Drag to resize sidebar';
      this.els.resizer = resizer;
      workbench.appendChild(resizer);

      // 3.4 主编辑工作区
      const main = createEl('main', 'ide-main');
      this.els.main = main;

      // 标签栏
      const tabsBar = createEl('div', 'ide-tabs');
      const tabsList = createEl('div', 'ide-tabs-list');
      const tabsActions = createEl('div', 'ide-tabs-actions');
      this.els.btnTabPrev = createSvgButton('ide-icon-btn', ICONS.prev, '上一章 (Alt+←)');
      this.els.btnTabNext = createSvgButton('ide-icon-btn', ICONS.next, '下一章 (Alt+→)');
      this.els.btnTabTheme = createSvgButton('ide-icon-btn', ICONS.palette, '快速切换 IDE 皮肤');
      this.els.btnTabSettings = createSvgButton('ide-icon-btn', ICONS.sliders, '阅读与外观设置');
      tabsActions.appendChild(this.els.btnTabPrev);
      tabsActions.appendChild(this.els.btnTabNext);
      tabsActions.appendChild(this.els.btnTabTheme);
      tabsActions.appendChild(this.els.btnTabSettings);
      tabsBar.appendChild(tabsList);
      tabsBar.appendChild(tabsActions);
      main.appendChild(tabsBar);
      this.els.tabsList = tabsList;

      // 面包屑
      const breadcrumbs = createEl('div', 'ide-breadcrumbs');
      main.appendChild(breadcrumbs);
      this.els.breadcrumbs = breadcrumbs;

      // 编辑器滚动区 + 缩略图
      const editorWrap = createEl('div', 'ide-editor-wrap');
      const editorScroll = createEl('div', 'ide-editor-scroll');
      const codeLines = createEl('div', 'ide-code-lines');
      const chapterFooter = createEl('div', 'ide-chapter-footer');

      this.els.btnFooterPrev = createEl('button', '', '// ← prev module');
      this.els.btnFooterPrev.type = 'button';
      this.els.btnFooterSync = createEl('button', '', '// ↻ sync workspace');
      this.els.btnFooterSync.type = 'button';
      this.els.btnFooterNext = createEl('button', '', '// next module →');
      this.els.btnFooterNext.type = 'button';

      chapterFooter.appendChild(this.els.btnFooterPrev);
      chapterFooter.appendChild(this.els.btnFooterSync);
      chapterFooter.appendChild(this.els.btnFooterNext);

      editorScroll.appendChild(codeLines);
      editorScroll.appendChild(chapterFooter);

      const minimap = createEl('div', 'ide-minimap');
      const minimapCanvas = document.createElement('canvas');
      minimapCanvas.className = 'ide-minimap-canvas';
      const minimapViewport = createEl('div', 'ide-minimap-viewport');
      minimap.appendChild(minimapCanvas);
      minimap.appendChild(minimapViewport);

      editorWrap.appendChild(editorScroll);
      editorWrap.appendChild(minimap);
      main.appendChild(editorWrap);

      this.els.editorWrap = editorWrap;
      this.els.editorScroll = editorScroll;
      this.els.codeLines = codeLines;
      this.els.chapterFooter = chapterFooter;
      this.els.minimap = minimap;
      this.els.minimapCanvas = minimapCanvas;
      this.els.minimapViewport = minimapViewport;

      // 底部模拟终端
      const terminal = createEl('section', 'ide-terminal is-collapsed');
      const termTabs = createEl('div', 'ide-terminal-tabs');
      const termTabList = createEl('div', 'ide-terminal-tab-list');
      ['PROBLEMS', 'OUTPUT', 'DEBUG CONSOLE', 'TERMINAL'].forEach((label) => {
        const t = createEl('span', 'ide-terminal-tab' + (label === 'TERMINAL' ? ' is-active' : ''), label);
        termTabList.appendChild(t);
      });
      const termActions = createEl('div', 'ide-terminal-actions');
      const btnTermClose = createSvgButton('ide-icon-btn', ICONS.close, '关闭终端 (Ctrl+`)');
      termActions.appendChild(btnTermClose);
      termTabs.appendChild(termTabList);
      termTabs.appendChild(termActions);

      const termBody = createEl('div', 'ide-terminal-body');
      terminal.appendChild(termTabs);
      terminal.appendChild(termBody);
      main.appendChild(terminal);

      this.els.terminal = terminal;
      this.els.terminalBody = termBody;
      this.els.btnTermClose = btnTermClose;

      workbench.appendChild(main);
      shell.appendChild(workbench);

      // 4. 底部状态栏（严格匹配 .ide-status-left / .ide-status-right）
      const statusbar = createEl('footer', 'ide-statusbar');
      const stLeft = createEl('div', 'ide-status-left');
      const stBranch = createEl('span', 'ide-status-item');
      stBranch.innerHTML = `${ICONS.branch}<span>main*</span>`;
      const stSync = createEl('span', 'ide-status-item');
      stSync.innerHTML = ICONS.sync;
      stSync.title = 'Synchronize Changes';
      const stDiag = createEl('span', 'ide-status-item', '0 ⚠ 0 ✕');
      const stProgress = createEl('span', 'ide-status-item', '0%');
      stProgress.title = 'Buffer Scroll Position';
      stLeft.appendChild(stBranch);
      stLeft.appendChild(stSync);
      stLeft.appendChild(stDiag);
      stLeft.appendChild(stProgress);

      const stRight = createEl('div', 'ide-status-right');
      const stCursor = createEl('span', 'ide-status-item', 'Ln 1, Col 1');
      const stSpaces = createEl('span', 'ide-status-item', 'Spaces: 2');
      const stEncoding = createEl('span', 'ide-status-item', 'UTF-8');
      const stEol = createEl('span', 'ide-status-item', 'LF');

      const stLang = createEl('button', 'ide-status-item is-clickable', 'TypeScript JSX');
      stLang.type = 'button';
      stLang.title = '点击切换伪装编程语言';

      const stTheme = createEl('button', 'ide-status-item is-clickable', 'VS Code 暗色');
      stTheme.type = 'button';
      stTheme.title = '点击切换 IDE 皮肤';

      const stBoss = createEl('button', 'ide-status-item is-clickable', 'Alt+H');
      stBoss.type = 'button';
      stBoss.title = '老板键：一键切纯代码 (Alt+H / 双击 Esc)';

      stRight.appendChild(stCursor);
      stRight.appendChild(stSpaces);
      stRight.appendChild(stEncoding);
      stRight.appendChild(stEol);
      stRight.appendChild(stLang);
      stRight.appendChild(stTheme);
      stRight.appendChild(stBoss);

      statusbar.appendChild(stLeft);
      statusbar.appendChild(stRight);
      shell.appendChild(statusbar);

      this.els.statusProgress = stProgress;
      this.els.statusCursor = stCursor;
      this.els.statusLang = stLang;
      this.els.statusTheme = stTheme;
      this.els.statusBoss = stBoss;

      // 5. 浮动快速设置面板（完全匹配 ide-styles.css 第 13 节类名）
      const popover = this._buildSettingsPopover();
      this.els.settingsPopover = popover;
      shell.appendChild(popover);

      // 5.5 VS Code Quick Open 搜书与最近阅读书架面板
      const qoBackdrop = createEl('div', 'ide-qo-backdrop');
      const quickOpen = this._buildQuickOpenPanel();
      this.els.qoBackdrop = qoBackdrop;
      this.els.quickOpen = quickOpen;
      shell.appendChild(qoBackdrop);
      shell.appendChild(quickOpen);

      // 6. 右下角通知 Toast
      const toast = createEl('div', 'ide-toast');
      this.els.toast = toast;
      shell.appendChild(toast);

      this.shadowRoot.appendChild(shell);
    }

    /**
     * 构建 VS Code Quick Open 风格搜书与最近书架面板
     */
    _buildQuickOpenPanel() {
      const panel = createEl('div', 'ide-quick-open');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-label', 'Quick Open — 搜书与书架');

      const header = createEl('div', 'ide-qo-header');
      const inputWrap = createEl('div', 'ide-qo-input-wrap');
      const icon = createEl('span', 'ide-qo-input-icon');
      icon.innerHTML = ICONS.search;
      const input = createEl('input', 'ide-qo-input');
      input.type = 'text';
      input.placeholder = '输入书名或作者按回车搜索（留空显示最近阅读书架）...';
      input.setAttribute('autocomplete', 'off');
      inputWrap.appendChild(icon);
      inputWrap.appendChild(input);

      const submitBtn = createEl('button', 'ide-qo-submit', '搜索');
      submitBtn.type = 'button';

      header.appendChild(inputWrap);
      header.appendChild(submitBtn);
      panel.appendChild(header);

      const secBar = createEl('div', 'ide-qo-section-bar');
      const secTitle = createEl('span', 'ide-qo-section-title', 'RECENT WORKSPACES · 最近阅读');
      const secHint = createEl('span', 'ide-qo-section-hint', '↑↓ 选择 · Enter 打开 · Esc 关闭');
      secBar.appendChild(secTitle);
      secBar.appendChild(secHint);
      panel.appendChild(secBar);

      const list = createEl('div', 'ide-qo-list');
      panel.appendChild(list);

      const footer = createEl('div', 'ide-qo-footer');
      const footerLeft = createEl('span', '', '支持搜索努努书坊全站书籍，点击自动直达第一章');
      const footerRight = createEl('span', '', 'Ctrl+P 随时唤起');
      footer.appendChild(footerLeft);
      footer.appendChild(footerRight);
      panel.appendChild(footer);

      this.els.qoInput = input;
      this.els.qoSubmit = submitBtn;
      this.els.qoSectionTitle = secTitle;
      this.els.qoSectionHint = secHint;
      this.els.qoList = list;

      return panel;
    }

    /**
     * 构建与 ide-styles.css 像素级对齐的浮动快速配置面板
     */
    _buildSettingsPopover() {
      const pop = createEl('div', 'ide-settings-popover');
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Workspace Preferences');

      // 头部
      const header = createEl('div', 'ide-popover-header');
      const title = createEl('div', 'ide-popover-title', 'Workspace Preferences');
      const closeBtn = createSvgButton('ide-popover-close', ICONS.close, '关闭设置');
      closeBtn.addEventListener('click', () => this.toggleSettingsPopover(false));
      header.appendChild(title);
      header.appendChild(closeBtn);
      pop.appendChild(header);

      // 1. IDE 皮肤（4 套带色板卡片）
      const themeGroup = createEl('div', 'ide-setting-group');
      const themeLabel = createEl('div', 'ide-setting-label');
      themeLabel.appendChild(createEl('span', '', 'IDE 皮肤风格'));
      this.els.popThemeVal = createEl('span', 'ide-setting-val', '');
      themeLabel.appendChild(this.els.popThemeVal);
      themeGroup.appendChild(themeLabel);

      const themeGrid = createEl('div', 'ide-theme-grid');
      this.els.popThemeBtns = {};
      (NS.THEMES_META || []).forEach((t) => {
        const card = createEl('button', 'ide-theme-card');
        card.type = 'button';
        card.dataset.themeId = t.id;

        const nameEl = createEl('div', 'ide-theme-card-name', t.shortName || t.name);
        const swatches = createEl('div', 'ide-theme-swatches');
        (t.swatches || []).forEach((hex) => {
          const sw = createEl('span', 'ide-swatch');
          sw.style.backgroundColor = hex;
          swatches.appendChild(sw);
        });
        card.appendChild(nameEl);
        card.appendChild(swatches);
        card.addEventListener('click', () => this._emitSetting({ theme: t.id }));
        themeGrid.appendChild(card);
        this.els.popThemeBtns[t.id] = card;
      });
      themeGroup.appendChild(themeGrid);
      pop.appendChild(themeGroup);

      // 2. 编程语言（4 种）
      const langGroup = createEl('div', 'ide-setting-group');
      langGroup.appendChild(createEl('div', 'ide-setting-label', '伪装编程语言'));
      const langSeg = createEl('div', 'ide-seg-group');
      this.els.popLangBtns = {};
      (NS.LANGUAGES_META || []).forEach((l) => {
        const btn = createEl('button', 'ide-seg-btn', l.name);
        btn.type = 'button';
        btn.addEventListener('click', () => this._emitSetting({ language: l.id }));
        langSeg.appendChild(btn);
        this.els.popLangBtns[l.id] = btn;
      });
      langGroup.appendChild(langSeg);
      pop.appendChild(langGroup);

      // 3. 混排模式
      const modeGroup = createEl('div', 'ide-setting-group');
      modeGroup.appendChild(createEl('div', 'ide-setting-label', '正文编织模式'));
      const modeSeg = createEl('div', 'ide-seg-group');
      this.els.popModeBtns = {};
      [
        { id: 'comfort', label: '舒适阅读（低噪）' },
        { id: 'stealth', label: '深度混排（拟真）' }
      ].forEach((m) => {
        const btn = createEl('button', 'ide-seg-btn', m.label);
        btn.type = 'button';
        btn.addEventListener('click', () => this._emitSetting({ weaveMode: m.id }));
        modeSeg.appendChild(btn);
        this.els.popModeBtns[m.id] = btn;
      });
      modeGroup.appendChild(modeSeg);
      pop.appendChild(modeGroup);

      // 4. 代码密度
      const densityGroup = createEl('div', 'ide-setting-group');
      densityGroup.appendChild(createEl('div', 'ide-setting-label', '假代码穿插密度'));
      const densitySeg = createEl('div', 'ide-seg-group');
      this.els.popDensityBtns = {};
      [
        { id: 'low', label: '低' },
        { id: 'medium', label: '中' },
        { id: 'high', label: '高' }
      ].forEach((d) => {
        const btn = createEl('button', 'ide-seg-btn', d.label);
        btn.type = 'button';
        btn.addEventListener('click', () => this._emitSetting({ codeDensity: d.id }));
        densitySeg.appendChild(btn);
        this.els.popDensityBtns[d.id] = btn;
      });
      densityGroup.appendChild(densitySeg);
      pop.appendChild(densityGroup);

      // 5. 滑块：字号 / 正文亮度 / 假代码柔和度
      const slidersGroup = createEl('div', 'ide-setting-group');
      this.els.popSliders = {};
      const sliderSpecs = [
        { key: 'fontSize', label: '字体大小', min: 12, max: 20, step: 1, fmt: (v) => `${v}px` },
        { key: 'commentOpacity', label: '正文清晰度', min: 0.55, max: 1.0, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` },
        { key: 'codeOpacity', label: '假代码柔和度', min: 0.35, max: 1.0, step: 0.05, fmt: (v) => `${Math.round(v * 100)}%` }
      ];
      sliderSpecs.forEach((spec) => {
        const row = createEl('div', 'ide-range-row');
        const head = createEl('div', 'ide-setting-label');
        head.appendChild(createEl('span', '', spec.label));
        const valEl = createEl('span', 'ide-setting-val', '');
        head.appendChild(valEl);

        const input = document.createElement('input');
        input.type = 'range';
        input.min = String(spec.min);
        input.max = String(spec.max);
        input.step = String(spec.step);
        input.addEventListener('input', () => {
          const num = Number(input.value);
          valEl.textContent = spec.fmt(num);
          this._emitSetting({ [spec.key]: num });
        });

        row.appendChild(head);
        row.appendChild(input);
        slidersGroup.appendChild(row);
        this.els.popSliders[spec.key] = { input, val: valEl, fmt: spec.fmt };
      });
      pop.appendChild(slidersGroup);

      // 6. 面板开关（侧栏 / 缩略图 / 终端）
      const togglesGroup = createEl('div', 'ide-setting-group');
      this.els.popToggles = {};
      [
        { key: 'showSidebar', label: '显示左侧文件树（目录）' },
        { key: 'showMinimap', label: '显示右侧代码缩略图' },
        { key: 'showTerminal', label: '展开底部模拟终端' }
      ].forEach((t) => {
        const row = createEl('div', 'ide-toggle-row');
        row.appendChild(createEl('span', '', t.label));
        const sw = createEl('label', 'ide-switch');
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.addEventListener('change', () => {
          this._emitSetting({ [t.key]: chk.checked });
        });
        const slider = createEl('span', 'ide-switch-slider');
        sw.appendChild(chk);
        sw.appendChild(slider);
        row.appendChild(sw);
        togglesGroup.appendChild(row);
        this.els.popToggles[t.key] = chk;
      });
      pop.appendChild(togglesGroup);

      // 6.5 项目语义风格（统一单按钮）
      const domainGroup = createEl('div', 'ide-setting-group');
      const domainLbl = createEl('div', 'ide-setting-label');
      domainLbl.appendChild(createEl('span', '', '项目代码风格（语义提取）'));
      const domainVal = createEl('span', 'ide-setting-val', '内置默认');
      domainLbl.appendChild(domainVal);
      domainGroup.appendChild(domainLbl);

      const domainSeg = createEl('div', 'ide-seg-group');
      const btnPopDomain = createEl('button', 'ide-seg-btn is-active', '导入本地项目…');
      btnPopDomain.type = 'button';
      btnPopDomain.addEventListener('click', () => this.openDomainRepoPicker());
      const btnPopDomainClear = createEl('button', 'ide-seg-btn', '恢复内置');
      btnPopDomainClear.type = 'button';
      btnPopDomainClear.style.display = 'none';
      btnPopDomainClear.addEventListener('click', () => {
        if (this.callbacks.onClearDomainProfile) this.callbacks.onClearDomainProfile();
      });
      domainSeg.appendChild(btnPopDomain);
      domainSeg.appendChild(btnPopDomainClear);
      domainGroup.appendChild(domainSeg);
      pop.appendChild(domainGroup);

      this.els.popDomainVal = domainVal;
      this.els.btnPopDomainClear = btnPopDomainClear;

      // 7. 一键还原原网页
      const restoreGroup = createEl('div', 'ide-setting-group');
      const restoreSeg = createEl('div', 'ide-seg-group');
      const restoreBtn = createEl('button', 'ide-seg-btn', '关闭伪装 · 一键还原原网页');
      restoreBtn.type = 'button';
      restoreBtn.addEventListener('click', () => {
        this.toggleSettingsPopover(false);
        if (this.callbacks.onDisableIde) this.callbacks.onDisableIde();
      });
      restoreSeg.appendChild(restoreBtn);
      restoreGroup.appendChild(restoreSeg);
      pop.appendChild(restoreGroup);

      // 8. 快捷键速查
      const shortcuts = createEl('div', 'ide-shortcuts');
      [
        ['老板键', 'Alt+H / Esc×2'],
        ['还原网页', 'Alt+Shift+I'],
        ['切章节', 'Alt+← / →'],
        ['侧栏/终端', 'Ctrl+B / `']
      ].forEach(([name, kbd]) => {
        const row = createEl('div', 'ide-shortcut-row');
        row.appendChild(createEl('span', '', name));
        row.appendChild(createEl('kbd', '', kbd));
        shortcuts.appendChild(row);
      });
      pop.appendChild(shortcuts);

      return pop;
    }

    /**
     * 绑定交互事件
     */
    _bindEvents() {
      const on = (el, evt, fn, opts) => {
        if (!el) return;
        el.addEventListener(evt, fn, opts);
        this._boundHandlers.push({ el, evt, fn, opts });
      };

      // 标题栏菜单
      on(this.els.titlebar, 'click', (e) => {
        const menuBtn = e.target.closest('.ide-menu-item');
        if (!menuBtn) return;
        const m = menuBtn.dataset.menu;
        if (m === 'view') {
          this._emitSetting({ showSidebar: !this.settings.showSidebar });
        } else if (m === 'terminal') {
          this._emitSetting({ showTerminal: !this.settings.showTerminal });
        } else if (m === 'run') {
          this._emitSetting({ showTerminal: true });
          this._appendLanguageBatchLog();
        } else if (m === 'go') {
          this._focusTreeSearch();
        } else if (m === 'help') {
          this.showToast('Alt+H / 双击Esc 老板键 · Alt+←/→ 切章 · Ctrl+B 侧栏 · Alt+Shift+I 还原');
        } else {
          this.appendTerminalLog(`workspace.${m}: ready`);
        }
      });

      on(this.els.commandBox, 'click', () => this.toggleQuickOpen(true));

      // Quick Open 面板交互事件
      on(this.els.qoBackdrop, 'click', () => this.toggleQuickOpen(false));
      on(this.els.qoSubmit, 'click', () => this._triggerBookSearch());
      on(this.els.qoInput, 'input', () => {
        const val = (this.els.qoInput.value || '').trim();
        if (!val) {
          this._qoMode = 'recent';
          this._renderQuickOpenList();
        }
      });
      on(this.els.qoInput, 'keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.toggleQuickOpen(false);
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (this._qoItems.length > 0) {
            this._qoSelectedIndex = (this._qoSelectedIndex + 1) % this._qoItems.length;
            this._updateQuickOpenSelection();
          }
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (this._qoItems.length > 0) {
            this._qoSelectedIndex = (this._qoSelectedIndex - 1 + this._qoItems.length) % this._qoItems.length;
            this._updateQuickOpenSelection();
          }
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          const val = (this.els.qoInput.value || '').trim();
          if (val && (this._qoMode !== 'search' || val !== this._qoLastQuery)) {
            this._triggerBookSearch();
          } else if (this._qoItems[this._qoSelectedIndex]) {
            this._selectQuickOpenItem(this._qoItems[this._qoSelectedIndex]);
          } else if (val) {
            this._triggerBookSearch();
          }
        }
      });

      // 标题栏右侧按钮
      on(this.els.btnImportRepo, 'click', () => this.openDomainRepoPicker());
      on(this.els.repoFolderInput, 'change', () => this._handleRepoFolderSelected());
      on(this.els.btnToggleSidebar, 'click', () => {
        this._emitSetting({ showSidebar: !this.settings.showSidebar });
      });
      on(this.els.btnToggleTerminal, 'click', () => {
        this._emitSetting({ showTerminal: !this.settings.showTerminal });
      });
      on(this.els.btnToggleSettings, 'click', (e) => {
        e.stopPropagation();
        this.toggleSettingsPopover();
      });
      on(this.els.btnBoss, 'click', () => {
        if (this.callbacks.onToggleBoss) this.callbacks.onToggleBoss();
      });
      on(this.els.btnRestore, 'click', () => {
        if (this.callbacks.onDisableIde) this.callbacks.onDisableIde();
      });

      // 活动栏按钮
      on(this.els.actExplorer, 'click', () => {
        this._setActiveActivity(this.els.actExplorer);
        this._emitSetting({ showSidebar: !this.settings.showSidebar });
      });
      on(this.els.actSearch, 'click', () => {
        this._setActiveActivity(this.els.actSearch);
        this.toggleQuickOpen(true);
      });
      on(this.els.actGit, 'click', () => {
        this._setActiveActivity(this.els.actGit);
        this.appendTerminalLog('git status -sb -> ## main...origin/main (clean working tree)', 'ok');
        this.showToast('Git: main branch up to date');
      });
      on(this.els.actRun, 'click', () => {
        this._setActiveActivity(this.els.actRun);
        if (!this.settings.showTerminal) {
          this._emitSetting({ showTerminal: true });
        }
        this._appendLanguageBatchLog();
      });
      on(this.els.actSettings, 'click', (e) => {
        e.stopPropagation();
        this.toggleSettingsPopover();
      });

      // 侧栏搜索/折叠/刷新/加载更多
      on(this.els.treeFilter, 'input', () => {
        this.filterText = (this.els.treeFilter.value || '').trim().toLowerCase();
        this._renderSidebarTree();
      });
      on(this.els.treeFolder, 'click', () => {
        this._folderCollapsed = !this._folderCollapsed;
        this.els.folderChevron.innerHTML = this._folderCollapsed ? ICONS.chevronRight : ICONS.chevronDown;
        this.els.treeList.style.display = this._folderCollapsed ? 'none' : '';
      });
      on(this.els.btnSyncCatalog, 'click', () => {
        this.appendTerminalLog('Syncing workspace module tree...');
        if (this.callbacks.onRefreshCatalog) this.callbacks.onRefreshCatalog();
      });
      on(this.els.treeLoadMore, 'click', () => {
        if (this.callbacks.onLoadMoreCatalog) {
          this.els.treeLoadMore.disabled = true;
          this.els.treeLoadMore.textContent = 'Indexing modules...';
          this.callbacks.onLoadMoreCatalog();
        }
      });

      // 侧栏点击文件项
      on(this.els.treeList, 'click', (e) => {
        const item = e.target.closest('.ide-tree-item');
        if (!item) return;
        const url = item.dataset.url;
        if (!url) return;
        if (this.bossMode) {
          this.appendTerminalLog(`inspect ${item.dataset.fname || 'module'} — ok`, 'ok');
          return;
        }
        if (this.callbacks.onNavigateChapter) {
          this.callbacks.onNavigateChapter(url);
        }
      });

      // 侧栏拖拽调宽 (180px ~ 420px)
      on(this.els.resizer, 'mousedown', (e) => {
        e.preventDefault();
        this._resizingSidebar = true;
        this.els.resizer.classList.add('is-dragging');
        this.shellEl.style.userSelect = 'none';
      });
      on(window, 'mousemove', (e) => {
        if (this._resizingSidebar) {
          const wbRect = this.els.workbench.getBoundingClientRect();
          const actRect = this.els.workbench.firstElementChild.getBoundingClientRect();
          const actWidth = actRect.width || 46;
          const nextW = Math.max(
            SIDEBAR_MIN_WIDTH,
            Math.min(SIDEBAR_MAX_WIDTH, Math.round(e.clientX - wbRect.left - actWidth))
          );
          this._sidebarWidth = nextW;
          this.shellEl.style.setProperty('--ide-sidebar-width', `${nextW}px`);
        }
        if (this._minimapDragging) {
          this._scrollFromMinimapEvent(e);
        }
      });
      on(window, 'mouseup', () => {
        if (this._resizingSidebar) {
          this._resizingSidebar = false;
          this.els.resizer.classList.remove('is-dragging');
          this.shellEl.style.userSelect = '';
        }
        if (this._minimapDragging) {
          this._minimapDragging = false;
          this.els.minimapViewport.classList.remove('is-dragging');
        }
      });

      // 标签栏事件
      on(this.els.tabsList, 'click', (e) => {
        const tab = e.target.closest('.ide-tab');
        if (!tab || tab.classList.contains('is-active')) return;
        const url = tab.dataset.url;
        if (url && !this.bossMode && this.callbacks.onNavigateChapter) {
          this.callbacks.onNavigateChapter(url);
        }
      });
      on(this.els.btnTabPrev, 'click', () => {
        if (!this.bossMode && this.callbacks.onNavigateDirection) {
          this.callbacks.onNavigateDirection('prev');
        }
      });
      on(this.els.btnTabNext, 'click', () => {
        if (!this.bossMode && this.callbacks.onNavigateDirection) {
          this.callbacks.onNavigateDirection('next');
        }
      });
      on(this.els.btnTabTheme, 'click', () => this._cycleTheme());
      on(this.els.btnTabSettings, 'click', (e) => {
        e.stopPropagation();
        this.toggleSettingsPopover();
      });

      // 章节底部导航
      on(this.els.btnFooterPrev, 'click', () => {
        if (!this.bossMode && this.callbacks.onNavigateDirection) {
          this.callbacks.onNavigateDirection('prev');
        }
      });
      on(this.els.btnFooterSync, 'click', () => {
        if (this.callbacks.onRefreshCatalog) this.callbacks.onRefreshCatalog();
      });
      on(this.els.btnFooterNext, 'click', () => {
        if (!this.bossMode && this.callbacks.onNavigateDirection) {
          this.callbacks.onNavigateDirection('next');
        }
      });

      // 代码行折叠与当前行选中
      on(this.els.codeLines, 'click', (e) => {
        const foldBtn = e.target.closest('.ide-fold-btn');
        if (foldBtn && foldBtn.dataset.foldGroup) {
          e.stopPropagation();
          this._toggleFoldGroup(foldBtn.dataset.foldGroup, foldBtn);
          return;
        }
        const lineEl = e.target.closest('.ide-line');
        if (lineEl) {
          this._setCurrentLine(lineEl);
        }
      });

      // 编辑区滚动同步 Minimap 与进度
      on(this.els.editorScroll, 'scroll', () => {
        if (this._minimapScrollRaf) return;
        this._minimapScrollRaf = requestAnimationFrame(() => {
          this._minimapScrollRaf = 0;
          this._updateScrollMetrics();
          this._updateMinimapViewport();
        });
      }, { passive: true });

      // Minimap 点击与拖拽
      on(this.els.minimap, 'mousedown', (e) => {
        e.preventDefault();
        this._minimapDragging = true;
        this.els.minimapViewport.classList.add('is-dragging');
        this._scrollFromMinimapEvent(e);
      });

      // 终端关闭
      on(this.els.btnTermClose, 'click', () => {
        this._emitSetting({ showTerminal: false });
      });

      // 状态栏点击交互
      on(this.els.statusLang, 'click', () => this._cycleLanguage());
      on(this.els.statusTheme, 'click', () => this._cycleTheme());
      on(this.els.statusBoss, 'click', () => {
        if (this.callbacks.onToggleBoss) this.callbacks.onToggleBoss();
      });

      // 点击工作台空白处关闭设置浮层
      on(this.shellEl, 'click', (e) => {
        if (!this.settingsOpen) return;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
        if (
          path.includes(this.els.settingsPopover) ||
          path.includes(this.els.btnToggleSettings) ||
          path.includes(this.els.btnTabSettings) ||
          path.includes(this.els.actSettings)
        ) {
          return;
        }
        this.toggleSettingsPopover(false);
      });

      on(window, 'resize', () => {
        this._drawMinimap();
        this._updateMinimapViewport();
      });
    }

    _emitSetting(patch) {
      if (this.callbacks.onSettingsChange) {
        this.callbacks.onSettingsChange(patch);
      }
    }

    _setActiveActivity(activeBtn) {
      [this.els.actExplorer, this.els.actSearch, this.els.actGit, this.els.actRun].forEach((b) => {
        if (b) b.classList.toggle('is-active', b === activeBtn);
      });
    }

    _focusTreeSearch() {
      if (!this.settings.showSidebar) {
        this._emitSetting({ showSidebar: true });
      }
      requestAnimationFrame(() => {
        if (this.els.treeFilter) {
          this.els.treeFilter.focus();
          this.els.treeFilter.select();
        }
      });
    }

    _cycleTheme() {
      const themes = NS.THEMES_META || [];
      if (!themes.length) return;
      const idx = themes.findIndex((t) => t.id === this.settings.theme);
      const next = themes[(idx + 1) % themes.length];
      this._emitSetting({ theme: next.id });
      this.showToast(`Theme: ${next.name}`);
    }

    _cycleLanguage() {
      const langs = NS.LANGUAGES_META || [];
      if (!langs.length) return;
      const idx = langs.findIndex((l) => l.id === this.settings.language);
      const next = langs[(idx + 1) % langs.length];
      this._emitSetting({ language: next.id });
      this.showToast(`Language: ${next.name}`);
    }

    /**
     * 应用用户设置（皮肤变量、面板显隐、状态栏、设置浮层）
     */
    applySettings(nextSettings) {
      const prevLang = this.settings.language;
      this.settings = NS.mergeSettings ? NS.mergeSettings(nextSettings) : Object.assign({}, this.settings, nextSettings);

      if (NS.Themes && typeof NS.Themes.applyThemeToHost === 'function') {
        NS.Themes.applyThemeToHost(this.shellEl, this.settings.theme, this.settings);
      } else {
        this.shellEl.style.setProperty('--cr-font-size', `${this.settings.fontSize}px`);
        this.shellEl.style.setProperty('--cr-line-height', String(this.settings.lineHeight));
        this.shellEl.style.setProperty('--cr-comment-opacity', String(this.settings.commentOpacity));
        this.shellEl.style.setProperty('--cr-code-opacity', String(this.settings.codeOpacity));
      }

      const themeMeta = getThemeMeta(this.settings.theme);
      this.shellEl.setAttribute('data-theme', themeMeta.id);
      this.shellEl.setAttribute('data-layout', themeMeta.layoutStyle || 'vscode');
      this.shellEl.setAttribute('data-color-scheme', themeMeta.isDark === false ? 'light' : 'dark');
      this.shellEl.style.setProperty('--ide-sidebar-width', `${this._sidebarWidth}px`);

      this.els.sidebar.classList.toggle('is-collapsed', !this.settings.showSidebar);
      this.els.terminal.classList.toggle('is-collapsed', !this.settings.showTerminal);
      this.els.minimap.classList.toggle('is-hidden', !this.settings.showMinimap);

      this.els.btnToggleSidebar.classList.toggle('is-active', Boolean(this.settings.showSidebar));
      this.els.btnToggleTerminal.classList.toggle('is-active', Boolean(this.settings.showTerminal));

      const langMeta = getLangMeta(this.settings.language);
      this.els.statusLang.textContent = langMeta.statusLabel || langMeta.name;
      this.els.statusTheme.textContent = themeMeta.shortName || themeMeta.name;

      if (!this._terminalInitialized) {
        this._terminalInitialized = true;
        this._appendInitialTerminalLogs();
      } else if (prevLang !== this.settings.language) {
        this._appendLanguageBatchLog();
      }

      this._syncPopoverControls();

      if (this.settings.showMinimap) {
        requestAnimationFrame(() => {
          this._drawMinimap();
          this._updateMinimapViewport();
        });
      }
    }

    _syncPopoverControls() {
      const s = this.settings;
      const themeMeta = getThemeMeta(s.theme);
      if (this.els.popThemeVal) {
        this.els.popThemeVal.textContent = themeMeta.name;
      }
      Object.entries(this.els.popThemeBtns || {}).forEach(([id, btn]) => {
        btn.classList.toggle('is-active', id === s.theme);
      });
      Object.entries(this.els.popLangBtns || {}).forEach(([id, btn]) => {
        btn.classList.toggle('is-active', id === s.language);
      });
      Object.entries(this.els.popModeBtns || {}).forEach(([id, btn]) => {
        btn.classList.toggle('is-active', id === s.weaveMode);
      });
      Object.entries(this.els.popDensityBtns || {}).forEach(([id, btn]) => {
        btn.classList.toggle('is-active', id === s.codeDensity);
      });
      Object.entries(this.els.popSliders || {}).forEach(([key, obj]) => {
        const val = s[key];
        if (val !== undefined) {
          obj.input.value = String(val);
          obj.val.textContent = obj.fmt(Number(val));
        }
      });
      Object.entries(this.els.popToggles || {}).forEach(([key, chk]) => {
        chk.checked = Boolean(s[key]);
      });
    }

    /**
     * 渲染章节与编织后的代码行
     */
    renderChapter(chapterData, wovenDoc, catalog) {
      this.chapterData = chapterData || this.chapterData;
      this.wovenDoc = wovenDoc || this.wovenDoc;
      if (catalog !== undefined) {
        this.catalog = catalog;
      }

      if (this.bossMode) {
        return;
      }

      this.foldedGroups.clear();
      this._renderDocument(this.wovenDoc, false);
      this._renderChrome(this.wovenDoc, false);
      this._renderSidebarTree();
      this._updateChapterButtons();
      this._updateScrollMetrics();
    }

    updateCatalog(catalog) {
      this.catalog = catalog;
      this._renderSidebarTree();
      if (!this.bossMode && this.wovenDoc) {
        this._renderTabs(this.wovenDoc, false);
      }
    }

    /**
     * 老板键瞬间切换纯业务代码 / 恢复小说并精准还原滚动位置
     */
    setBossMode(active) {
      const next = Boolean(active);
      if (next === this.bossMode) return;

      if (next) {
        this._savedScrollTop = this.els.editorScroll ? this.els.editorScroll.scrollTop : 0;
        this.bossMode = true;
        this.els.btnBoss.classList.add('is-boss-active');
        this.els.statusBoss.classList.add('is-boss-active');
        this.toggleSettingsPopover(false);
        this.toggleQuickOpen(false);

        if (this.els.treeFilter && this.els.treeFilter.value) {
          this.els.treeFilter.value = '';
          this.filterText = '';
        }

        this.bossDoc = this._generateSafeBossDoc();
        this.foldedGroups.clear();
        this._renderDocument(this.bossDoc, true);
        this._renderChrome(this.bossDoc, true);
        this._renderSidebarTree();
        this.els.chapterFooter.style.display = 'none';
        this.els.editorScroll.scrollTop = 0;
        this.els.statusProgress.textContent = 'COV 98%';
        this.appendTerminalLog(`build: ${this.bossDoc.fileName} compiled cleanly (0 errors)`, 'ok');
      } else {
        this.bossMode = false;
        this.els.btnBoss.classList.remove('is-boss-active');
        this.els.statusBoss.classList.remove('is-boss-active');
        this.els.chapterFooter.style.display = '';

        if (this.wovenDoc) {
          this.foldedGroups.clear();
          this._renderDocument(this.wovenDoc, false);
          this._renderChrome(this.wovenDoc, false);
          this._renderSidebarTree();
          this._updateChapterButtons();
        }

        const restoreTop = this._savedScrollTop || 0;
        requestAnimationFrame(() => {
          this.els.editorScroll.scrollTop = restoreTop;
          this._updateScrollMetrics();
          this._updateMinimapViewport();
        });
      }
    }

    _generateSafeBossDoc() {
      if (NS.CodeWeaver && typeof NS.CodeWeaver.generateBossCode === 'function') {
        return NS.CodeWeaver.generateBossCode(this.settings.language, this.domainProfile);
      }
      const langMeta = getLangMeta(this.settings.language);
      return {
        fileName: NS.getFakeFileName ? NS.getFakeFileName(0, this.settings.language) : 'orderDispatcher.ts',
        folderPath: langMeta.folderPrefix,
        projectName: langMeta.projectName,
        language: langMeta.id,
        lines: [
          { lineNumber: 1, kind: 'code', indent: 0, tokens: [{ type: 'kw', text: 'export' }, { type: 'plain', text: ' ' }, { type: 'kw', text: 'function' }, { type: 'plain', text: ' ' }, { type: 'fn', text: 'reconcileBatch' }, { type: 'punc', text: '(): ' }, { type: 'type', text: 'boolean' }, { type: 'punc', text: ' {' }] },
          { lineNumber: 2, kind: 'code', indent: 1, tokens: [{ type: 'kw', text: 'return' }, { type: 'plain', text: ' ' }, { type: 'kw', text: 'true' }, { type: 'punc', text: ';' }] },
          { lineNumber: 3, kind: 'code', indent: 0, tokens: [{ type: 'punc', text: '}' }] }
        ],
        stats: { totalLines: 3, novelLines: 0, wordCount: 0 }
      };
    }

    /**
     * 高性能一次性渲染代码行（DocumentFragment + textContent 杜绝 XSS）
     */
    _renderDocument(doc, isBoss) {
      const container = this.els.codeLines;
      container.textContent = '';

      if (!doc || !Array.isArray(doc.lines)) return;

      const frag = document.createDocumentFragment();
      const lines = doc.lines;

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const lineNum = line.lineNumber != null ? line.lineNumber : i + 1;
        const kind = line.kind || 'code';

        const row = document.createElement('div');
        let cls = 'ide-line';
        if (kind === 'dialogue') {
          cls += ' is-novel is-dialogue';
        } else if (kind === 'novel' || kind === 'comment' || kind === 'heading') {
          cls += ' is-novel';
        } else {
          cls += ' is-code';
        }
        if (lineNum === 1) {
          cls += ' is-current';
        }
        row.className = cls;
        row.dataset.line = String(lineNum);
        if (line.foldGroupId !== undefined && line.foldGroupId !== null) {
          row.dataset.foldGroup = String(line.foldGroupId);
        }
        if (line.foldStart) {
          row.dataset.foldStart = '1';
        }

        // Gutter
        const gutter = document.createElement('div');
        gutter.className = 'ide-gutter';

        const ln = document.createElement('span');
        ln.className = 'ide-ln';
        ln.textContent = String(lineNum);
        gutter.appendChild(ln);

        if (line.foldStart && line.foldGroupId !== undefined && line.foldGroupId !== null) {
          const foldBtn = document.createElement('button');
          foldBtn.type = 'button';
          foldBtn.className = 'ide-fold-btn';
          foldBtn.dataset.foldGroup = String(line.foldGroupId);
          foldBtn.title = 'Fold / Unfold block';
          foldBtn.textContent = '▾';
          gutter.appendChild(foldBtn);
        } else {
          const foldPlaceholder = document.createElement('span');
          foldPlaceholder.className = 'ide-fold-btn ide-fold-placeholder';
          foldPlaceholder.setAttribute('aria-hidden', 'true');
          gutter.appendChild(foldPlaceholder);
        }

        // 代码行内容：缩进参考线 + 安全转义 Token
        const content = document.createElement('div');
        content.className = 'ide-line-content';

        const indentLevel = Math.max(0, Math.min(MAX_INDENT_LEVEL, Math.floor(Number(line.indent) || 0)));
        if (indentLevel > 0) {
          const indentWrap = document.createElement('span');
          indentWrap.className = 'ide-indent-wrap';
          for (let ind = 0; ind < indentLevel; ind++) {
            const guide = document.createElement('span');
            guide.className = 'ide-indent-guide';
            guide.textContent = '  ';
            indentWrap.appendChild(guide);
          }
          content.appendChild(indentWrap);
        }

        const tokens = Array.isArray(line.tokens) ? line.tokens : [];
        if (tokens.length > 0) {
          for (let t = 0; t < tokens.length; t++) {
            const tok = tokens[t];
            if (!tok || tok.text === undefined || tok.text === null) continue;
            const span = document.createElement('span');
            span.className = 'tok-' + normalizeTokenType(tok.type);
            span.textContent = String(tok.text);
            content.appendChild(span);
          }
        } else if (typeof line.text === 'string' && line.text.length > 0) {
          const span = document.createElement('span');
          span.className = kind === 'code' ? 'tok-plain' : 'tok-novel';
          span.textContent = line.text;
          content.appendChild(span);
        } else {
          const blank = document.createElement('span');
          blank.className = 'tok-plain';
          blank.textContent = '\u200B';
          content.appendChild(blank);
        }

        row.appendChild(gutter);
        row.appendChild(content);
        frag.appendChild(row);
      }

      container.appendChild(frag);
      this.currentLineNum = 1;
      this.currentColNum = 1;
      this.els.statusCursor.textContent = 'Ln 1, Col 1';

      requestAnimationFrame(() => {
        this._drawMinimap(doc);
        this._updateMinimapViewport();
      });

      if (!isBoss && doc.fileName) {
        this.appendTerminalLog(`opened ${doc.folderPath || 'src'}/${doc.fileName} (${lines.length} lines)`);
      }
    }

    _renderChrome(doc, isBoss) {
      const langMeta = getLangMeta(this.settings.language);
      const projectName = (doc && doc.projectName) || langMeta.projectName;
      const folderPath = (doc && doc.folderPath) || langMeta.folderPrefix;
      const fileName = (doc && doc.fileName) || (NS.getFakeFileName ? NS.getFakeFileName(0, this.settings.language) : 'index.ts');

      this.els.commandText.textContent = `${fileName} — ${projectName}`;
      this.els.treeRootName.textContent = projectName.toUpperCase();
      this.els.folderLabel.textContent = folderPath;

      this._renderTabs(doc, isBoss);
      this._renderBreadcrumbs(projectName, folderPath, fileName, isBoss, doc);
    }

    _renderTabs(doc, isBoss) {
      const list = this.els.tabsList;
      list.textContent = '';

      const langId = (doc && doc.language) || this.settings.language;
      const badge = getBadgeInfo(langId);
      const currentFileName = (doc && doc.fileName) || (NS.getFakeFileName ? NS.getFakeFileName(0, langId) : 'module.ts');
      if (this.els.statusLang) {
        const lm = getLangMeta(langId);
        this.els.statusLang.textContent = lm.statusLabel || lm.name;
      }

      const tabs = [];
      if (isBoss) {
        const f0 = this._getFileNameForIndex(2, langId);
        const f2 = this._getFileNameForIndex(5, langId);
        tabs.push({ name: f0, url: '', active: false });
        tabs.push({ name: currentFileName, url: '', active: true });
        tabs.push({ name: f2, url: '', active: false });
      } else {
        const curIdx = this._findCurrentCatalogIndex();
        const chapters = (this.catalog && Array.isArray(this.catalog.chapters)) ? this.catalog.chapters : [];

        const prevUrl = this.chapterData && this.chapterData.prevUrl;
        if (prevUrl) {
          const prevIdx = curIdx > 0 ? curIdx - 1 : Math.max(0, curIdx);
          const prevName = this._getFileNameForIndex(prevIdx, langId);
          const prevTitle = curIdx > 0 && chapters[curIdx - 1] ? chapters[curIdx - 1].title : '上一章';
          tabs.push({ name: prevName, url: prevUrl, active: false, tooltip: prevTitle });
        }

        tabs.push({
          name: currentFileName,
          url: (this.chapterData && this.chapterData.url) || '',
          active: true,
          tooltip: (this.chapterData && this.chapterData.chapterTitle) || currentFileName
        });

        const nextUrl = this.chapterData && this.chapterData.nextUrl;
        if (nextUrl) {
          const nextIdx = curIdx >= 0 ? curIdx + 1 : 1;
          const nextName = this._getFileNameForIndex(nextIdx, langId);
          const nextTitle = curIdx >= 0 && chapters[curIdx + 1] ? chapters[curIdx + 1].title : '下一章';
          tabs.push({ name: nextName, url: nextUrl, active: false, tooltip: nextTitle });
        }

        if (tabs.length < 3) {
          const extraIdx = (curIdx >= 0 ? curIdx : 0) + 2;
          const extraName = this._getFileNameForIndex(extraIdx, langId);
          tabs.push({ name: extraName, url: '', active: false, tooltip: extraName });
        }
      }

      const frag = document.createDocumentFragment();
      tabs.forEach((t) => {
        const tabEl = createEl('div', 'ide-tab' + (t.active ? ' is-active' : ''));
        if (t.url) tabEl.dataset.url = t.url;
        if (t.tooltip) tabEl.title = isBoss ? t.name : t.tooltip;

        const badgeEl = createEl('span', `ide-file-badge ${badge.cls}`, badge.label);
        badgeEl.dataset.lang = langId;
        const nameEl = createEl('span', 'ide-tab-name', t.name);
        const closeEl = createEl('span', 'ide-tab-close');
        closeEl.innerHTML = ICONS.close;

        tabEl.appendChild(badgeEl);
        tabEl.appendChild(nameEl);
        tabEl.appendChild(closeEl);
        frag.appendChild(tabEl);
      });
      list.appendChild(frag);
    }

    _renderBreadcrumbs(projectName, folderPath, fileName, isBoss, doc) {
      const bc = this.els.breadcrumbs;
      bc.textContent = '';

      let symbolName = isBoss ? 'executePipeline' : 'processSegment';
      if (doc && Array.isArray(doc.lines)) {
        for (let i = 0; i < doc.lines.length; i += 1) {
          const line = doc.lines[i];
          if (line.kind !== 'code' || !Array.isArray(line.tokens)) continue;
          const fnTok = line.tokens.find((t) => t.type === 'fn' && /^[A-Za-z_][A-Za-z0-9_]{3,}$/.test(t.text));
          if (fnTok) {
            symbolName = fnTok.text;
            break;
          }
        }
      }

      const parts = [projectName]
        .concat(String(folderPath || '').split('/').filter(Boolean))
        .concat([fileName, symbolName]);

      const frag = document.createDocumentFragment();
      parts.forEach((seg, idx) => {
        if (idx > 0) {
          frag.appendChild(createEl('span', 'ide-crumb-sep', '›'));
        }
        const item = createEl(
          'span',
          'ide-crumb' + (idx === parts.length - 1 ? ' is-current' : ''),
          seg
        );
        frag.appendChild(item);
      });
      bc.appendChild(frag);
    }

    _getFileNameForIndex(fileIdx, langId) {
      if (this.domainProfile && Array.isArray(this.domainProfile.fileNames) && this.domainProfile.fileNames.length > 0) {
        const list = this.domainProfile.fileNames;
        const idx = Math.max(0, Number(fileIdx) || 0);
        const orig = list[idx % list.length];
        const cycle = Math.floor(idx / list.length);
        if (cycle === 0) return orig;
        const dot = orig.lastIndexOf('.');
        return dot > 0 ? `${orig.slice(0, dot)}_v${cycle + 1}${orig.slice(dot)}` : `${orig}_v${cycle + 1}`;
      }
      return NS.getFakeFileName ? NS.getFakeFileName(fileIdx, langId) : `module_${fileIdx}.ts`;
    }

    _renderSidebarTree() {
      const listEl = this.els.treeList;
      listEl.textContent = '';

      const activeDoc = this.bossMode ? this.bossDoc : this.wovenDoc;
      const langId = (activeDoc && activeDoc.language) || this.settings.language;
      const badge = getBadgeInfo(langId);
      const chapters = (this.catalog && Array.isArray(this.catalog.chapters)) ? this.catalog.chapters : [];
      const curUrl = this.chapterData ? this.chapterData.url : '';
      const curId = this.chapterData ? String(this.chapterData.chapterId || '') : '';

      let items = [];
      if (chapters.length > 0) {
        items = chapters.map((ch, idx) => {
          const fileIdx = ch.index !== undefined ? ch.index : idx;
          const fname = this._getFileNameForIndex(fileIdx, langId);
          const isActive = Boolean(
            (curUrl && ch.url === curUrl) ||
            (curId && ch.id && String(ch.id) === curId)
          );
          return {
            fname,
            hint: ch.title || `ch_${fileIdx + 1}`,
            url: ch.url || '',
            active: isActive,
            bossHint: BOSS_FILE_HINTS[fileIdx % BOSS_FILE_HINTS.length]
          };
        });
      } else if (this.chapterData) {
        const fname = (this.wovenDoc && this.wovenDoc.fileName) ||
          (NS.getFakeFileName ? NS.getFakeFileName(0, langId) : 'module.ts');
        items = [{
          fname,
          hint: this.chapterData.chapterTitle || 'current',
          url: this.chapterData.url || '',
          active: true,
          bossHint: BOSS_FILE_HINTS[0]
        }];
      } else {
        for (let i = 0; i < 6; i++) {
          items.push({
            fname: NS.getFakeFileName ? NS.getFakeFileName(i, langId) : `module_${i}.ts`,
            hint: BOSS_FILE_HINTS[i % BOSS_FILE_HINTS.length],
            url: '',
            active: i === 0,
            bossHint: BOSS_FILE_HINTS[i % BOSS_FILE_HINTS.length]
          });
        }
      }

      const q = this.bossMode ? '' : this.filterText;
      const filtered = q
        ? items.filter((it) => it.fname.toLowerCase().includes(q) || it.hint.toLowerCase().includes(q))
        : items;

      const frag = document.createDocumentFragment();
      let activeNode = null;

      filtered.forEach((it) => {
        const row = createEl('div', 'ide-tree-item' + (it.active ? ' is-active' : ''));
        row.dataset.url = it.url;
        row.dataset.fname = it.fname;
        row.title = this.bossMode ? it.fname : `${it.fname} — ${it.hint}`;

        const badgeEl = createEl('span', `ide-file-badge ${badge.cls}`, badge.label);
        badgeEl.dataset.lang = langId;
        const fnameEl = createEl('span', 'ide-tree-fname', it.fname);
        const hintEl = createEl('span', 'ide-tree-hint', this.bossMode ? it.bossHint : it.hint);

        row.appendChild(badgeEl);
        row.appendChild(fnameEl);
        row.appendChild(hintEl);
        frag.appendChild(row);
        if (it.active) activeNode = row;
      });

      listEl.appendChild(frag);

      if (activeNode && !q) {
        requestAnimationFrame(() => {
          try {
            activeNode.scrollIntoView({ block: 'nearest' });
          } catch (_) {
            // ignore
          }
        });
      }

      const hasMore = Boolean(
        !this.bossMode &&
        this.catalog &&
        this.catalog.totalPages > 1 &&
        this.catalog.loadedPages < this.catalog.totalPages
      );
      if (hasMore) {
        this.els.treeLoadMore.style.display = '';
        this.els.treeLoadMore.disabled = false;
        this.els.treeLoadMore.textContent =
          `Load more modules (${this.catalog.loadedPages}/${this.catalog.totalPages} pages)`;
      } else {
        this.els.treeLoadMore.style.display = 'none';
      }
    }

    _findCurrentCatalogIndex() {
      if (!this.catalog || !Array.isArray(this.catalog.chapters) || !this.chapterData) return -1;
      const curUrl = this.chapterData.url;
      const curId = String(this.chapterData.chapterId || '');
      return this.catalog.chapters.findIndex(
        (ch) => (curUrl && ch.url === curUrl) || (curId && ch.id && String(ch.id) === curId)
      );
    }

    _updateChapterButtons() {
      const hasPrev = Boolean(this.chapterData && this.chapterData.prevUrl);
      const hasNext = Boolean(this.chapterData && this.chapterData.nextUrl);

      this.els.btnTabPrev.disabled = !hasPrev;
      this.els.btnTabNext.disabled = !hasNext;
      this.els.btnFooterPrev.disabled = !hasPrev;
      this.els.btnFooterNext.disabled = !hasNext;
    }

    _toggleFoldGroup(groupId, btnEl) {
      const collapsed = !this.foldedGroups.has(groupId);
      if (collapsed) {
        this.foldedGroups.add(groupId);
        btnEl.classList.add('is-folded');
      } else {
        this.foldedGroups.delete(groupId);
        btnEl.classList.remove('is-folded');
      }

      const selector = `.ide-line[data-fold-group="${CSS.escape(groupId)}"]`;
      const lines = this.els.codeLines.querySelectorAll(selector);
      lines.forEach((el) => {
        if (el.dataset.foldStart === '1') return;
        el.classList.toggle('is-folded-hidden', collapsed);
      });

      this._updateScrollMetrics();
      this._updateMinimapViewport();
    }

    _setCurrentLine(lineEl) {
      const prev = this.els.codeLines.querySelector('.ide-line.is-current');
      if (prev && prev !== lineEl) prev.classList.remove('is-current');
      lineEl.classList.add('is-current');
      this.currentLineNum = Number(lineEl.dataset.line) || 1;
      this.currentColNum = 1;
      this.els.statusCursor.textContent = `Ln ${this.currentLineNum}, Col ${this.currentColNum}`;
    }

    /**
     * 高性能 Canvas 2D Minimap 绘制
     */
    _drawMinimap(docOverride) {
      if (!this.settings.showMinimap) return;
      const canvas = this.els.minimapCanvas;
      const container = this.els.minimap;
      if (!canvas || !container) return;

      const doc = docOverride || (this.bossMode ? this.bossDoc : this.wovenDoc);
      const lines = (doc && Array.isArray(doc.lines)) ? doc.lines : [];

      const rect = container.getBoundingClientRect();
      const width = Math.max(48, Math.floor(rect.width || 76));
      const height = Math.max(120, Math.floor(rect.height || 480));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (!lines.length) return;

      const themeMeta = getThemeMeta(this.settings.theme);
      const isDark = themeMeta.isDark !== false;
      const codeColor = isDark ? 'rgba(130, 175, 235, 0.32)' : 'rgba(40, 95, 170, 0.28)';
      const commentColor = isDark ? 'rgba(120, 185, 115, 0.44)' : 'rgba(35, 130, 65, 0.34)';
      const dialogueColor = isDark ? 'rgba(215, 165, 110, 0.42)' : 'rgba(165, 95, 35, 0.34)';

      const padX = 6;
      const usableW = Math.max(16, width - padX * 2);
      const stepY = Math.min(3, Math.max(1.2, (height - 8) / Math.max(1, lines.length)));
      const barH = Math.max(1, stepY * 0.65);

      for (let i = 0; i < lines.length; i++) {
        const y = 4 + i * stepY;
        if (y > height - 2) break;

        const line = lines[i];
        const indentPx = Math.min(usableW * 0.4, (Number(line.indent) || 0) * 3.5);
        let textLen = 0;
        if (Array.isArray(line.tokens)) {
          for (let t = 0; t < line.tokens.length; t++) {
            textLen += (line.tokens[t].text || '').length;
          }
        }
        if (textLen === 0) continue;

        const barW = Math.max(4, Math.min(usableW - indentPx, textLen * 0.72));
        if (line.kind === 'dialogue') {
          ctx.fillStyle = dialogueColor;
        } else if (line.kind === 'novel' || line.kind === 'comment' || line.kind === 'heading') {
          ctx.fillStyle = commentColor;
        } else {
          ctx.fillStyle = codeColor;
        }
        ctx.fillRect(padX + indentPx, y, barW, barH);
      }
    }

    _updateMinimapViewport() {
      if (!this.settings.showMinimap) return;
      const scroller = this.els.editorScroll;
      const minimap = this.els.minimap;
      const vp = this.els.minimapViewport;
      if (!scroller || !minimap || !vp) return;

      const mapH = minimap.clientHeight || 0;
      const scrollH = scroller.scrollHeight || 1;
      const clientH = scroller.clientHeight || 1;
      if (mapH <= 0) return;

      const ratio = Math.min(1, clientH / scrollH);
      const vpH = Math.max(24, Math.round(mapH * ratio));
      const maxScroll = Math.max(1, scrollH - clientH);
      const scrollRatio = Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
      const vpTop = Math.round(scrollRatio * Math.max(0, mapH - vpH));

      vp.style.height = `${vpH}px`;
      vp.style.top = `${vpTop}px`;
    }

    _scrollFromMinimapEvent(e) {
      const minimap = this.els.minimap;
      const scroller = this.els.editorScroll;
      if (!minimap || !scroller) return;

      const rect = minimap.getBoundingClientRect();
      if (rect.height <= 0) return;
      const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = relY * maxScroll;
      this._updateScrollMetrics();
      this._updateMinimapViewport();
    }

    _updateScrollMetrics() {
      const scroller = this.els.editorScroll;
      if (!scroller) return;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const ratio = maxScroll > 0 ? Math.max(0, Math.min(1, scroller.scrollTop / maxScroll)) : 0;
      const pct = Math.round(ratio * 100);
      this.progressPercent = pct;

      if (!this.bossMode) {
        this.els.statusProgress.textContent = `${pct}%`;
        if (this.callbacks.onScrollProgress) {
          this.callbacks.onScrollProgress(pct, scroller.scrollTop, maxScroll);
        }
      }
    }

    getScrollRatio() {
      const scroller = this.els.editorScroll;
      if (!scroller) return 0;
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 0) return 0;
      return Math.max(0, Math.min(1, scroller.scrollTop / maxScroll));
    }

    setScrollRatio(ratio) {
      const scroller = this.els.editorScroll;
      if (!scroller) return;
      const clamped = Math.max(0, Math.min(1, Number(ratio) || 0));
      requestAnimationFrame(() => {
        const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        scroller.scrollTop = Math.round(maxScroll * clamped);
        this._updateScrollMetrics();
        this._updateMinimapViewport();
      });
    }

    scrollToTop() {
      if (this.els.editorScroll) {
        this.els.editorScroll.scrollTop = 0;
      }
      this._updateScrollMetrics();
      this._updateMinimapViewport();
    }

    setLoading(loading) {
      if (!this.els.loadingBar) return;
      this.els.loadingBar.classList.toggle('is-loading', Boolean(loading));
    }

    toggleSettingsPopover(force) {
      const next = typeof force === 'boolean' ? force : !this.settingsOpen;
      this.settingsOpen = next;
      if (this.els.settingsPopover) {
        this.els.settingsPopover.classList.toggle('is-open', next);
      }
      if (next) this._syncPopoverControls();
    }

    /**
     * 底部终端追加纯英文工程日志（不暴露任何小说内容）
     */
    appendTerminalLog(message, level) {
      const body = this.els.terminalBody;
      if (!body) return;

      const line = createEl('div', 'ide-term-line');
      const timeSpan = createEl('span', 'ide-term-time', `[${nowTimeStr()}] `);
      const msgClass = level === 'ok' ? 'ide-term-ok' : level === 'warn' ? 'ide-term-warn' : level === 'err' ? 'ide-term-err' : '';
      const msgSpan = createEl('span', msgClass, String(message || ''));
      line.appendChild(timeSpan);
      line.appendChild(msgSpan);

      this._terminalLogs.push(line);
      if (this._terminalLogs.length > 60) {
        const oldest = this._terminalLogs.shift();
        if (oldest && oldest.parentNode === body) body.removeChild(oldest);
      }
      body.appendChild(line);
      body.scrollTop = body.scrollHeight;
    }

    _appendInitialTerminalLogs() {
      const lang = this.settings.language || 'typescript';
      const list = FAKE_TERMINAL_TEMPLATES[lang] || FAKE_TERMINAL_TEMPLATES.typescript;
      const lspBanner = {
        typescript: 'tsserver v5.7.2 language service ready (pid 4821)',
        python: 'pylance-lsp v2025.3 analyzer attached (pid 4821)',
        java: 'jdtls workspace language server ready (pid 4821)',
        go: 'gopls v0.17.1 daemon attached (pid 4821)'
      };
      this.appendTerminalLog(lspBanner[lang] || lspBanner.typescript);
      list.slice(0, 2).forEach((item) => this.appendTerminalLog(item.text, item.level));
    }

    _appendLanguageBatchLog() {
      const lang = this.settings.language || 'typescript';
      const list = FAKE_TERMINAL_TEMPLATES[lang] || FAKE_TERMINAL_TEMPLATES.typescript;
      list.forEach((item) => this.appendTerminalLog(item.text, item.level));
    }

    setDomainProfile(profile) {
      this.domainProfile = profile && Array.isArray(profile.fileNames) && profile.fileNames.length > 0 ? profile : null;
      const hasProfile = Boolean(this.domainProfile);
      if (this.els.btnImportRepo) {
        this.els.btnImportRepo.classList.toggle('is-domain-active', hasProfile);
        if (hasProfile) {
          const tag = this.domainProfile.sampledEarlyStop
            ? '大仓快速抽样'
            : this.domainProfile.enriched
              ? '小仓智能补全'
              : '真实项目风格';
          this.els.btnImportRepo.title = `当前风格：${this.domainProfile.projectName}（${tag} · ${this.domainProfile.fileNames.length} 模块 / ${this.domainProfile.extractedSymbolCount || 0} 符号，点击切换项目）`;
        } else {
          this.els.btnImportRepo.title = '导入本地项目风格（支持大仓秒级抽样早停与小仓智能补全）';
        }
      }
      if (this.els.popDomainVal) {
        this.els.popDomainVal.textContent = hasProfile
          ? `${this.domainProfile.projectName} (${this.domainProfile.fileNames.length} 模块)`
          : '内置默认';
      }
      if (this.els.btnPopDomainClear) {
        this.els.btnPopDomainClear.style.display = hasProfile ? '' : 'none';
      }
    }

    async openDomainRepoPicker(opts) {
      if (this._repoPicking) return;
      const fromMessage = Boolean(opts && opts.fromMessage);

      // 优先使用 File System Access API (showDirectoryPicker)：逐层剪枝跳过 node_modules/.git，采满即停，大仓 0 卡死
      if (typeof window.showDirectoryPicker === 'function') {
        this._repoPicking = true;
        try {
          const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
          await this._importFromDirectoryHandle(dirHandle);
          return;
        } catch (err) {
          const errName = err && err.name ? String(err.name) : '';
          if (errName === 'AbortError') {
            return;
          }
          // 从 Popup 异步消息触发时浏览器可能要求页面内用户手势；引导在页面内点一次按钮，绝不降级到会卡死大仓的 webkitdirectory
          if (errName === 'SecurityError' || errName === 'NotAllowedError') {
            this.toggleSettingsPopover(true);
            this.showToast('请直接点击页内「导入项目」或右上角文件夹图标（支持大仓库秒级抽样）');
            return;
          }
          // 其余环境异常（如受限沙盒）再回退到受限早停的 input 降级方案
        } finally {
          this._repoPicking = false;
        }
      }

      if (this.els.repoFolderInput) {
        if (fromMessage) {
          this.toggleSettingsPopover(true);
        }
        this.els.repoFolderInput.value = '';
        this.els.repoFolderInput.click();
      }
    }

    async _importFromDirectoryHandle(dirHandle) {
      if (!dirHandle) return;
      this.setLoading(true);
      this.showToast(`正在抽样分析「${dirHandle.name || '本地项目'}」…`);
      try {
        const result = await this._sampleFromDirectoryHandle(dirHandle);
        if (!result || result.loaded.length === 0) {
          this.showToast('未找到常见源码文件（已自动跳过 node_modules / .git / 构建目录）');
          return;
        }
        if (this.callbacks.onImportDomainRepo) {
          this.callbacks.onImportDomainRepo(result.loaded, {
            projectName: result.projectName,
            extraFileNames: result.extraFileNames,
            extraFolderPaths: result.extraFolderPaths,
            earlyStopped: result.earlyStopped,
            scannedEntries: result.scannedEntries,
            visitedDirs: result.visitedDirs,
            elapsedMs: result.elapsedMs
          });
        }
      } catch (_) {
        this.showToast('读取项目目录失败，请重试或换一个源码目录');
      } finally {
        this.setLoading(false);
      }
    }

    /**
     * BFS 分层目录剪枝 + 硬预算早停抽样器：
     * - 遇到 node_modules / .git / dist / target 等重目录直接剪枝跳过，绝不进入
     * - 优先钻入 src / app / lib / internal / pkg / core 等源码目录
     * - 采满 16 个源码文件（仅读前 16KB）或触达条目/目录/时间上限立刻停止，大仓库毫秒级完成绝不卡死
     */
    async _sampleFromDirectoryHandle(dirHandle, customLimits) {
      const limits = Object.assign(
        {
          maxReadFiles: 16,
          maxTotalNames: 24,
          maxScannedEntries: 160,
          maxVisitedDirs: 40,
          maxDepth: 5,
          timeBudgetMs: 800,
          maxFileBytesToRead: 16384,
          minFileBytes: 8,
          maxFileBytes: 2 * 1024 * 1024
        },
        customLimits || {}
      );

      const SKIP_DIRS = new Set([
        'node_modules', '.git', '.svn', '.hg', 'dist', 'build', 'out', 'target',
        '__pycache__', '.venv', 'venv', 'env', '.next', '.nuxt', '.output',
        'vendor', '.idea', '.vscode', 'coverage', 'bin', 'obj', 'pods',
        'gradle', '.gradle', 'release', 'debug', 'third_party', 'thirdparty',
        'bower_components', 'jspm_packages', 'tmp', 'temp', 'logs', 'log',
        'assets', 'static', 'public', 'images', 'img', 'fonts', 'media',
        'docs', 'doc', 'examples', 'example', 'fixtures', 'testdata',
        '__tests__', '__mocks__', 'test', 'tests', 'spec', 'specs', 'e2e',
        '.cache', '.parcel-cache', '.turbo', '.pytest_cache', '.mypy_cache',
        'site-packages', 'cmake-build-debug', 'cmake-build-release'
      ]);
      const PRIORITY_DIRS = new Set([
        'src', 'app', 'lib', 'core', 'internal', 'pkg', 'server', 'client',
        'services', 'service', 'api', 'cmd', 'modules', 'domain', 'engine',
        'components', 'handlers', 'controllers', 'packages', 'main', 'java'
      ]);
      const CODE_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs|py|pyw|java|kt|kts|go|rs|c|cpp|cc|cxx|h|hpp|cs|php|rb|swift|scala)$/i;
      const IGNORE_FILE_RE = /(?:\.min\.js|\.bundle\.js|\.d\.ts|(?:\.|_)test\.|(?:\.|_)spec\.|\.generated\.)/i;

      const rootName = String((dirHandle && dirHandle.name) || '').trim();
      const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

      const loaded = [];
      const extraFileNames = [];
      const extraFolderPaths = [];
      const seenNames = new Set();
      const seenFolders = new Set();

      let scannedEntries = 0;
      let visitedDirs = 0;
      let earlyStopped = false;
      let yieldCounter = 0;

      const budgetExceeded = () => {
        if (scannedEntries >= limits.maxScannedEntries) return true;
        if (visitedDirs >= limits.maxVisitedDirs) return true;
        if (nowMs() - startedAt >= limits.timeBudgetMs) return true;
        if (loaded.length >= limits.maxReadFiles && seenNames.size >= limits.maxTotalNames) return true;
        return false;
      };

      // BFS 队列项：{ handle, relPrefix, depth }
      const queue = [{ handle: dirHandle, relPrefix: rootName, depth: 0 }];

      while (queue.length > 0) {
        if (budgetExceeded()) {
          earlyStopped = true;
          break;
        }

        const current = queue.shift();
        visitedDirs += 1;

        const prioritySubs = [];
        const normalSubs = [];

        let iterator;
        try {
          iterator = current.handle.entries ? current.handle.entries() : current.handle.values();
        } catch (_) {
          continue;
        }

        try {
          for await (const rawEntry of iterator) {
            scannedEntries += 1;
            yieldCounter += 1;

            const entry = Array.isArray(rawEntry) ? rawEntry[1] : rawEntry;
            if (!entry || !entry.name) continue;
            const name = String(entry.name);
            const lower = name.toLowerCase();

            if (entry.kind === 'directory') {
              if (current.depth < limits.maxDepth && !name.startsWith('.') && !SKIP_DIRS.has(lower)) {
                const subRel = current.relPrefix ? `${current.relPrefix}/${name}` : name;
                const item = { handle: entry, relPrefix: subRel, depth: current.depth + 1 };
                if (PRIORITY_DIRS.has(lower)) {
                  prioritySubs.push(item);
                } else {
                  normalSubs.push(item);
                }
              }
            } else if (entry.kind === 'file') {
              if (CODE_EXT_RE.test(name) && !IGNORE_FILE_RE.test(name)) {
                const relPath = current.relPrefix ? `${current.relPrefix}/${name}` : name;
                const folderPart = current.relPrefix && rootName && current.relPrefix.startsWith(`${rootName}/`)
                  ? current.relPrefix.slice(rootName.length + 1)
                  : '';
                if (folderPart && !seenFolders.has(folderPart) && extraFolderPaths.length < 16) {
                  seenFolders.add(folderPart);
                  extraFolderPaths.push(folderPart);
                }

                if (loaded.length < limits.maxReadFiles) {
                  try {
                    const file = await entry.getFile();
                    if (file && file.size >= limits.minFileBytes && file.size <= limits.maxFileBytes) {
                      const slice = typeof file.slice === 'function' ? file.slice(0, limits.maxFileBytesToRead) : file;
                      const content = await slice.text();
                      if (content && !content.includes('\u0000')) {
                        loaded.push({ name, relPath, content });
                        seenNames.add(name);
                      }
                    }
                  } catch (_) {
                    // ignore unreadable file
                  }
                } else if (!seenNames.has(name) && seenNames.size < limits.maxTotalNames) {
                  seenNames.add(name);
                  extraFileNames.push(name);
                }
              }
            }

            if (budgetExceeded()) {
              earlyStopped = true;
              break;
            }

            if (yieldCounter >= 24) {
              yieldCounter = 0;
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
          }
        } catch (_) {
          // 忽略单个目录读取权限异常，继续处理队列中其他目录
        }

        if (earlyStopped) break;

        // 优先源码目录插入队首，普通目录追加队尾，确保大仓第一时间直达 src/app/internal 等核心源码
        for (let i = prioritySubs.length - 1; i >= 0; i -= 1) {
          queue.unshift(prioritySubs[i]);
        }
        for (let i = 0; i < normalSubs.length; i += 1) {
          queue.push(normalSubs[i]);
        }
      }

      if (queue.length > 0) {
        earlyStopped = true;
      }

      return {
        projectName: rootName,
        loaded,
        extraFileNames,
        extraFolderPaths,
        scannedEntries,
        visitedDirs,
        earlyStopped,
        elapsedMs: Math.max(1, Math.round(nowMs() - startedAt))
      };
    }

    /**
     * 降级目录选择处理（仅在不支持 showDirectoryPicker 的非安全上下文/旧浏览器生效）：
     * 严格限制扫描条目数、读取文件数与单文件 16KB 分片读取，并定期让出主线程，杜绝卡死。
     */
    async _handleRepoFolderSelected() {
      const files = this.els.repoFolderInput && this.els.repoFolderInput.files;
      if (!files || files.length === 0) return;

      const IGNORE_DIRS_RE = /(?:^|\/)(?:node_modules|\.git|\.svn|\.hg|dist|build|out|target|__pycache__|\.venv|venv|env|\.next|\.nuxt|\.output|vendor|\.idea|\.vscode|coverage|bin|obj|pods|gradle|\.gradle|release|debug|third_party|__tests__|tests?)(?:\/|$)/i;
      const CODE_EXT_RE = /\.(?:ts|tsx|js|jsx|mjs|cjs|py|pyw|java|kt|kts|go|rs|c|cpp|cc|cxx|h|hpp|cs|php|rb|swift|scala)$/i;
      const IGNORE_FILE_RE = /(?:\.min\.js|\.bundle\.js|\.d\.ts|(?:\.|_)test\.|(?:\.|_)spec\.)/i;

      const MAX_VALID_SCANNED = 600;
      const MAX_RAW_LOOP = 12000;
      const MAX_READ_FILES = 16;
      const MAX_EXTRA_NAMES = 24;
      const MAX_FILE_BYTES_TO_READ = 16384;
      const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();

      this.setLoading(true);
      const candidates = [];
      const extraFileNames = [];
      const seenNames = new Set();
      let rootFolderName = '';
      let scannedEntries = 0;
      let validScanned = 0;
      let earlyStopped = false;

      try {
        for (let i = 0; i < files.length; i += 1) {
          if (i >= MAX_RAW_LOOP || validScanned >= MAX_VALID_SCANNED) {
            earlyStopped = true;
            break;
          }
          scannedEntries += 1;

          const f = files[i];
          const rel = String(f.webkitRelativePath || f.name || '').replace(/\\/g, '/');
          if (!rootFolderName && rel.includes('/')) {
            rootFolderName = rel.split('/')[0];
          }
          if (IGNORE_DIRS_RE.test(rel)) {
            if (scannedEntries % 500 === 0) {
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
            continue;
          }
          validScanned += 1;
          if (f.size < 8 || f.size > 2 * 1024 * 1024) continue;
          if (!CODE_EXT_RE.test(f.name) || IGNORE_FILE_RE.test(f.name)) continue;

          if (candidates.length < MAX_READ_FILES) {
            candidates.push({ file: f, relPath: rel });
            seenNames.add(f.name);
          } else if (!seenNames.has(f.name) && seenNames.size < MAX_EXTRA_NAMES) {
            seenNames.add(f.name);
            extraFileNames.push(f.name);
          }

          if (candidates.length >= MAX_READ_FILES && seenNames.size >= MAX_EXTRA_NAMES) {
            earlyStopped = i + 1 < files.length;
            break;
          }

          if (scannedEntries % 200 === 0) {
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }

        const loaded = [];
        for (let i = 0; i < candidates.length; i += 1) {
          try {
            const rawFile = candidates[i].file;
            const slice = typeof rawFile.slice === 'function' ? rawFile.slice(0, MAX_FILE_BYTES_TO_READ) : rawFile;
            const content = await slice.text();
            if (!content || content.includes('\u0000')) continue;
            loaded.push({ name: rawFile.name, relPath: candidates[i].relPath, content });
          } catch (_) {
            // ignore
          }
        }

        this.els.repoFolderInput.value = '';
        if (loaded.length === 0) {
          this.showToast('未找到常见源码文件（已自动忽略 node_modules / .git / 构建目录）');
          return;
        }
        const elapsedMs = Math.max(
          1,
          Math.round((typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) - startedAt)
        );
        if (this.callbacks.onImportDomainRepo) {
          this.callbacks.onImportDomainRepo(loaded, {
            projectName: rootFolderName,
            extraFileNames,
            earlyStopped,
            scannedEntries,
            elapsedMs
          });
        }
      } finally {
        this.setLoading(false);
      }
    }

    setBookshelf(list) {
      this.bookshelf = Array.isArray(list) ? list : [];
      if (this.quickOpenOpen && this._qoMode === 'recent') {
        this._renderQuickOpenList();
      }
    }

    toggleQuickOpen(force) {
      if (this.bossMode) return;
      const next = typeof force === 'boolean' ? force : !this.quickOpenOpen;
      this.quickOpenOpen = next;
      if (next) {
        this.toggleSettingsPopover(false);
        this._qoMode = (this.els.qoInput.value || '').trim() && this._qoLastQuery ? 'search' : 'recent';
        this._renderQuickOpenList();
      }
      if (this.els.quickOpen) this.els.quickOpen.classList.toggle('is-open', next);
      if (this.els.qoBackdrop) this.els.qoBackdrop.classList.toggle('is-open', next);
      if (next && this.els.qoInput) {
        setTimeout(() => {
          this.els.qoInput.focus();
          this.els.qoInput.select();
        }, 20);
      }
    }

    async _triggerBookSearch() {
      const query = (this.els.qoInput ? this.els.qoInput.value : '').trim();
      if (!query) {
        this._qoMode = 'recent';
        this._renderQuickOpenList();
        return;
      }
      if (!this.callbacks.onSearchBooks || this._qoSearching) return;

      this._qoSearching = true;
      this._qoMode = 'search';
      this._qoLastQuery = query;
      if (this.els.qoSubmit) {
        this.els.qoSubmit.disabled = true;
        this.els.qoSubmit.textContent = '搜索中…';
      }
      if (this.els.qoSectionTitle) {
        this.els.qoSectionTitle.textContent = `SEARCHING · "${query}"`;
      }
      if (this.els.qoList) {
        this.els.qoList.textContent = '';
        this.els.qoList.appendChild(createEl('div', 'ide-qo-empty', '正在检索书籍列表…'));
      }

      try {
        const res = await this.callbacks.onSearchBooks(query);
        if (!res || res.ok === false) {
          this._qoItems = [];
          this._renderQuickOpenError((res && res.error) || '搜索暂时不可用，请稍后重试');
        } else {
          this._qoItems = Array.isArray(res.results) ? res.results : [];
          this._qoSelectedIndex = 0;
          this._renderQuickOpenList(query);
        }
      } catch (err) {
        this._qoItems = [];
        this._renderQuickOpenError((err && err.message) || '网络异常，请稍后重试');
      } finally {
        this._qoSearching = false;
        if (this.els.qoSubmit) {
          this.els.qoSubmit.disabled = false;
          this.els.qoSubmit.textContent = '搜索';
        }
      }
    }

    _renderQuickOpenError(msg) {
      if (!this.els.qoList) return;
      this.els.qoList.textContent = '';
      this.els.qoList.appendChild(createEl('div', 'ide-qo-empty', String(msg || '搜索失败')));
    }

    _renderQuickOpenList(queryLabel) {
      const listEl = this.els.qoList;
      if (!listEl) return;
      listEl.textContent = '';

      if (this._qoMode === 'recent') {
        this._qoItems = this.bookshelf.map((b) => Object.assign({ _kind: 'recent' }, b));
        this._qoSelectedIndex = 0;
        if (this.els.qoSectionTitle) {
          this.els.qoSectionTitle.textContent = `RECENT WORKSPACES · 最近阅读 (${this._qoItems.length})`;
        }
        if (this._qoItems.length === 0) {
          listEl.appendChild(
            createEl('div', 'ide-qo-empty', '暂无最近阅读记录。在上方输入书名或作者（如「三体」「大唐明月」「东野圭吾」）按回车即可直接搜书！')
          );
          return;
        }
      } else {
        if (this.els.qoSectionTitle) {
          this.els.qoSectionTitle.textContent = `SEARCH RESULTS · "${queryLabel || this._qoLastQuery || ''}" (${this._qoItems.length})`;
        }
        if (this._qoItems.length === 0) {
          listEl.appendChild(
            createEl('div', 'ide-qo-empty', '未找到相关书籍，试试换个更简短的书名或作者关键词。')
          );
          return;
        }
      }

      const frag = document.createDocumentFragment();
      this._qoItems.forEach((item, idx) => {
        const row = createEl('div', 'ide-qo-item' + (idx === this._qoSelectedIndex ? ' is-selected' : ''));
        row.dataset.qoIndex = String(idx);

        const icon = createEl('span', 'ide-qo-item-icon', item._kind === 'recent' ? 'RE' : 'BK');
        const body = createEl('div', 'ide-qo-item-body');

        const titleRow = createEl('div', 'ide-qo-title-row');
        const title = createEl('span', 'ide-qo-title', item.title || item.bookTitle || '未命名书籍');
        titleRow.appendChild(title);

        if (item.author) {
          titleRow.appendChild(createEl('span', 'ide-qo-author', item.author));
        }
        if (item.tag) {
          titleRow.appendChild(createEl('span', 'ide-qo-tag', item.tag));
        }
        body.appendChild(titleRow);

        const subText =
          item._kind === 'recent'
            ? `上次读到：${item.chapterTitle || '当前章节'}`
            : item.desc || item.bookUrl || '';
        if (subText) {
          body.appendChild(createEl('div', 'ide-qo-desc', subText));
        }

        const right = createEl('div', 'ide-qo-right');
        const src = item.source || item.hostname || '';
        if (src) {
          right.appendChild(createEl('span', 'ide-qo-source', src));
        }
        if (item._kind === 'recent') {
          const delBtn = createEl('button', 'ide-qo-del', '×');
          delBtn.type = 'button';
          delBtn.title = '从最近阅读移除';
          delBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (this.callbacks.onRemoveShelfItem) {
              this.callbacks.onRemoveShelfItem(item);
            }
          });
          right.appendChild(delBtn);
        }

        row.appendChild(icon);
        row.appendChild(body);
        row.appendChild(right);

        row.addEventListener('mouseenter', () => {
          this._qoSelectedIndex = idx;
          this._updateQuickOpenSelection();
        });
        row.addEventListener('click', () => this._selectQuickOpenItem(item));

        frag.appendChild(row);
      });

      listEl.appendChild(frag);
    }

    _updateQuickOpenSelection() {
      if (!this.els.qoList) return;
      const rows = this.els.qoList.querySelectorAll('.ide-qo-item');
      rows.forEach((r, idx) => {
        const sel = idx === this._qoSelectedIndex;
        r.classList.toggle('is-selected', sel);
        if (sel) {
          r.scrollIntoView({ block: 'nearest' });
        }
      });
    }

    async _selectQuickOpenItem(item) {
      if (!item || !this.callbacks.onOpenBook) return;
      this.showToast(`正在打开《${item.title || item.bookTitle || '新书'}》…`);
      this.toggleQuickOpen(false);
      await this.callbacks.onOpenBook(item);
    }

    showToast(message) {
      const toast = this.els.toast;
      if (!toast) return;
      toast.textContent = String(message || '');
      toast.classList.add('is-visible');
      if (this._toastTimer) {
        clearTimeout(this._toastTimer);
      }
      this._toastTimer = setTimeout(() => {
        toast.classList.remove('is-visible');
        this._toastTimer = null;
      }, 2200);
    }

    getProgressPercent() {
      return this.progressPercent;
    }

    destroy() {
      if (this._toastTimer) clearTimeout(this._toastTimer);
      if (this._minimapScrollRaf) cancelAnimationFrame(this._minimapScrollRaf);
      this._boundHandlers.forEach(({ el, evt, fn, opts }) => {
        try {
          el.removeEventListener(evt, fn, opts);
        } catch (_) {
          // ignore
        }
      });
      this._boundHandlers = [];
      if (this.shellEl && this.shellEl.parentNode) {
        this.shellEl.parentNode.removeChild(this.shellEl);
      }
    }
  }

  NS.IdeRenderer = IdeRenderer;
})(typeof globalThis !== 'undefined' ? globalThis : window);
