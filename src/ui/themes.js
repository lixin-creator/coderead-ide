/**
 * CodeRead IDE — 专业 IDE 主题定义、CSS 变量注入与动态伪装 Favicon 生成器
 * 挂载于 window.__IDE_READER__.Themes
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  /**
   * 4 套像素级还原的专业 IDE 主题配置
   */
  const THEMES = [
    {
      id: 'vscode-dark',
      name: 'VS Code Dark+',
      shortName: 'VS Code 暗色',
      ideBrand: 'Visual Studio Code',
      layoutStyle: 'vscode',
      isDark: true,
      swatches: ['#1e1e1e', '#252526', '#007acc', '#6a9955'],
      vars: {
        '--ide-editor-bg': '#1e1e1e',
        '--ide-editor-fg': '#d4d4d4',
        '--ide-sidebar-bg': '#252526',
        '--ide-sidebar-fg': '#cccccc',
        '--ide-sidebar-header-fg': '#bbbbbb',
        '--ide-activitybar-bg': '#333333',
        '--ide-activitybar-fg': '#858585',
        '--ide-activitybar-active-fg': '#ffffff',
        '--ide-activitybar-indicator': '#ffffff',
        '--ide-titlebar-bg': '#3c3c3c',
        '--ide-titlebar-fg': '#cccccc',
        '--ide-titlebar-hover-bg': 'rgba(255, 255, 255, 0.1)',
        '--ide-commandbox-bg': 'rgba(255, 255, 255, 0.08)',
        '--ide-commandbox-border': 'rgba(255, 255, 255, 0.14)',
        '--ide-commandbox-hover-bg': 'rgba(255, 255, 255, 0.13)',
        '--ide-tabs-bg': '#252526',
        '--ide-tab-inactive-bg': '#2d2d2d',
        '--ide-tab-inactive-fg': '#969696',
        '--ide-tab-active-bg': '#1e1e1e',
        '--ide-tab-active-fg': '#ffffff',
        '--ide-tab-active-border': '#007acc',
        '--ide-breadcrumbs-bg': '#1e1e1e',
        '--ide-breadcrumbs-fg': '#a9a9a9',
        '--ide-statusbar-bg': '#007acc',
        '--ide-statusbar-fg': '#ffffff',
        '--ide-statusbar-border': 'transparent',
        '--ide-statusbar-hover-bg': 'rgba(255, 255, 255, 0.14)',
        '--ide-terminal-bg': '#1e1e1e',
        '--ide-terminal-fg': '#cccccc',
        '--ide-border': '#2b2b2b',
        '--ide-border-subtle': '#333333',
        '--ide-accent': '#007acc',
        '--ide-accent-hover': '#1f8ad2',
        '--ide-accent-soft': 'rgba(0, 122, 204, 0.2)',
        '--ide-hover-bg': '#2a2d2e',
        '--ide-active-item-bg': '#04395e',
        '--ide-active-item-fg': '#ffffff',
        '--ide-active-item-border': '#007fd4',
        '--ide-line-hover-bg': 'rgba(255, 255, 255, 0.025)',
        '--ide-line-current-bg': 'rgba(255, 255, 255, 0.04)',
        '--ide-line-current-border': '#282828',
        '--ide-selection-bg': '#264f78',
        '--ide-gutter-fg': '#858585',
        '--ide-gutter-active-fg': '#c6c6c6',
        '--ide-indent-guide': 'rgba(255, 255, 255, 0.07)',
        '--ide-indent-guide-active': 'rgba(255, 255, 255, 0.18)',
        '--ide-scrollbar-thumb': 'rgba(121, 121, 121, 0.38)',
        '--ide-scrollbar-thumb-hover': 'rgba(121, 121, 121, 0.62)',
        '--ide-minimap-bg': '#1e1e1e',
        '--ide-minimap-shadow': 'rgba(0, 0, 0, 0.38)',
        '--ide-minimap-viewport': 'rgba(121, 121, 121, 0.2)',
        '--ide-minimap-viewport-hover': 'rgba(121, 121, 121, 0.35)',
        '--ide-input-bg': '#3c3c3c',
        '--ide-input-fg': '#cccccc',
        '--ide-input-border': '#474747',
        '--ide-input-focus-border': '#007fd4',
        '--ide-popover-bg': '#252526',
        '--ide-popover-fg': '#cccccc',
        '--ide-popover-border': '#454545',
        '--ide-popover-shadow': '0 12px 32px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.32)',
        '--ide-seg-bg': '#1e1e1e',
        '--ide-kbd-bg': '#333333',
        '--ide-kbd-border': '#4e4e4e',
        '--ide-muted-fg': '#858585',
        '--ide-success': '#4ec9b0',
        '--ide-warning': '#cca700',
        '--ide-danger': '#f14c4c',
        '--ide-fold-pill-bg': 'rgba(255, 255, 255, 0.09)',
        '--ide-fold-pill-fg': '#aaaaaa',
        '--tok-kw': '#569cd6',
        '--tok-fn': '#dcdcaa',
        '--tok-type': '#4ec9b0',
        '--tok-str': '#ce9178',
        '--tok-num': '#b5cea8',
        '--tok-op': '#d4d4d4',
        '--tok-prop': '#9cdcfe',
        '--tok-var': '#9cdcfe',
        '--tok-punc': '#808080',
        '--tok-comment': '#6a9955',
        '--tok-novel': '#89b87a',
        '--tok-doc-tag': '#569cd6',
        '--tok-plain': '#d4d4d4'
      }
    },
    {
      id: 'vscode-light',
      name: 'VS Code Light+',
      shortName: 'VS Code 亮色',
      ideBrand: 'Visual Studio Code',
      layoutStyle: 'vscode',
      isDark: false,
      swatches: ['#ffffff', '#f3f3f3', '#007acc', '#008000'],
      vars: {
        '--ide-editor-bg': '#ffffff',
        '--ide-editor-fg': '#1f1f1f',
        '--ide-sidebar-bg': '#f3f3f3',
        '--ide-sidebar-fg': '#3b3b3b',
        '--ide-sidebar-header-fg': '#616161',
        '--ide-activitybar-bg': '#2c2c2c',
        '--ide-activitybar-fg': '#a0a0a0',
        '--ide-activitybar-active-fg': '#ffffff',
        '--ide-activitybar-indicator': '#ffffff',
        '--ide-titlebar-bg': '#dddddd',
        '--ide-titlebar-fg': '#333333',
        '--ide-titlebar-hover-bg': 'rgba(0, 0, 0, 0.08)',
        '--ide-commandbox-bg': 'rgba(255, 255, 255, 0.65)',
        '--ide-commandbox-border': 'rgba(0, 0, 0, 0.14)',
        '--ide-commandbox-hover-bg': 'rgba(255, 255, 255, 0.92)',
        '--ide-tabs-bg': '#f3f3f3',
        '--ide-tab-inactive-bg': '#ececec',
        '--ide-tab-inactive-fg': '#616161',
        '--ide-tab-active-bg': '#ffffff',
        '--ide-tab-active-fg': '#1f1f1f',
        '--ide-tab-active-border': '#007acc',
        '--ide-breadcrumbs-bg': '#ffffff',
        '--ide-breadcrumbs-fg': '#616161',
        '--ide-statusbar-bg': '#007acc',
        '--ide-statusbar-fg': '#ffffff',
        '--ide-statusbar-border': 'transparent',
        '--ide-statusbar-hover-bg': 'rgba(255, 255, 255, 0.16)',
        '--ide-terminal-bg': '#ffffff',
        '--ide-terminal-fg': '#333333',
        '--ide-border': '#e2e2e2',
        '--ide-border-subtle': '#eaeaea',
        '--ide-accent': '#007acc',
        '--ide-accent-hover': '#0062a3',
        '--ide-accent-soft': 'rgba(0, 122, 204, 0.12)',
        '--ide-hover-bg': '#e8e8e8',
        '--ide-active-item-bg': '#0060c0',
        '--ide-active-item-fg': '#ffffff',
        '--ide-active-item-border': '#007acc',
        '--ide-line-hover-bg': 'rgba(0, 0, 0, 0.025)',
        '--ide-line-current-bg': 'rgba(0, 0, 0, 0.035)',
        '--ide-line-current-border': '#eeeeee',
        '--ide-selection-bg': '#add6ff',
        '--ide-gutter-fg': '#8c8c8c',
        '--ide-gutter-active-fg': '#0b216f',
        '--ide-indent-guide': 'rgba(0, 0, 0, 0.08)',
        '--ide-indent-guide-active': 'rgba(0, 0, 0, 0.2)',
        '--ide-scrollbar-thumb': 'rgba(100, 100, 100, 0.3)',
        '--ide-scrollbar-thumb-hover': 'rgba(100, 100, 100, 0.55)',
        '--ide-minimap-bg': '#ffffff',
        '--ide-minimap-shadow': 'rgba(0, 0, 0, 0.08)',
        '--ide-minimap-viewport': 'rgba(100, 100, 100, 0.16)',
        '--ide-minimap-viewport-hover': 'rgba(100, 100, 100, 0.28)',
        '--ide-input-bg': '#ffffff',
        '--ide-input-fg': '#333333',
        '--ide-input-border': '#cecece',
        '--ide-input-focus-border': '#007acc',
        '--ide-popover-bg': '#ffffff',
        '--ide-popover-fg': '#2c2c2c',
        '--ide-popover-border': '#d4d4d4',
        '--ide-popover-shadow': '0 10px 28px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)',
        '--ide-seg-bg': '#efefef',
        '--ide-kbd-bg': '#f3f3f3',
        '--ide-kbd-border': '#d0d0d0',
        '--ide-muted-fg': '#767676',
        '--ide-success': '#16825d',
        '--ide-warning': '#bf8803',
        '--ide-danger': '#d32f2f',
        '--ide-fold-pill-bg': 'rgba(0, 0, 0, 0.07)',
        '--ide-fold-pill-fg': '#555555',
        '--tok-kw': '#0000ff',
        '--tok-fn': '#795e26',
        '--tok-type': '#267f99',
        '--tok-str': '#a31515',
        '--tok-num': '#098658',
        '--tok-op': '#000000',
        '--tok-prop': '#001080',
        '--tok-var': '#001080',
        '--tok-punc': '#3b3b3b',
        '--tok-comment': '#008000',
        '--tok-novel': '#1f6f3d',
        '--tok-doc-tag': '#0000ff',
        '--tok-plain': '#1f1f1f'
      }
    },
    {
      id: 'idea-darcula',
      name: 'JetBrains Darcula',
      shortName: 'IntelliJ IDEA',
      ideBrand: 'IntelliJ IDEA 2025.3',
      layoutStyle: 'jetbrains',
      isDark: true,
      swatches: ['#2b2b2b', '#3c3f41', '#cc7832', '#6a8759'],
      vars: {
        '--ide-editor-bg': '#2b2b2b',
        '--ide-editor-fg': '#a9b7c6',
        '--ide-sidebar-bg': '#3c3f41',
        '--ide-sidebar-fg': '#bbbbbb',
        '--ide-sidebar-header-fg': '#cccccc',
        '--ide-activitybar-bg': '#3c3f41',
        '--ide-activitybar-fg': '#9a9da0',
        '--ide-activitybar-active-fg': '#ffffff',
        '--ide-activitybar-indicator': '#4a88c7',
        '--ide-titlebar-bg': '#3c3f41',
        '--ide-titlebar-fg': '#bbbbbb',
        '--ide-titlebar-hover-bg': 'rgba(255, 255, 255, 0.09)',
        '--ide-commandbox-bg': '#45494a',
        '--ide-commandbox-border': '#55585a',
        '--ide-commandbox-hover-bg': '#4e5254',
        '--ide-tabs-bg': '#3c3f41',
        '--ide-tab-inactive-bg': '#3c3f41',
        '--ide-tab-inactive-fg': '#9da0a3',
        '--ide-tab-active-bg': '#4e5254',
        '--ide-tab-active-fg': '#ffffff',
        '--ide-tab-active-border': '#4a88c7',
        '--ide-breadcrumbs-bg': '#2b2b2b',
        '--ide-breadcrumbs-fg': '#8c8c8c',
        '--ide-statusbar-bg': '#3c3f41',
        '--ide-statusbar-fg': '#bbbbbb',
        '--ide-statusbar-border': '#323232',
        '--ide-statusbar-hover-bg': 'rgba(255, 255, 255, 0.09)',
        '--ide-terminal-bg': '#2b2b2b',
        '--ide-terminal-fg': '#a9b7c6',
        '--ide-border': '#323232',
        '--ide-border-subtle': '#46494b',
        '--ide-accent': '#4a88c7',
        '--ide-accent-hover': '#5a99d8',
        '--ide-accent-soft': 'rgba(33, 66, 131, 0.48)',
        '--ide-hover-bg': '#4b4e50',
        '--ide-active-item-bg': '#214283',
        '--ide-active-item-fg': '#ffffff',
        '--ide-active-item-border': '#4a88c7',
        '--ide-line-hover-bg': 'rgba(255, 255, 255, 0.025)',
        '--ide-line-current-bg': '#323232',
        '--ide-line-current-border': '#383838',
        '--ide-selection-bg': '#214283',
        '--ide-gutter-fg': '#606366',
        '--ide-gutter-active-fg': '#a4a3a3',
        '--ide-indent-guide': 'rgba(255, 255, 255, 0.06)',
        '--ide-indent-guide-active': 'rgba(255, 255, 255, 0.16)',
        '--ide-scrollbar-thumb': 'rgba(130, 133, 136, 0.35)',
        '--ide-scrollbar-thumb-hover': 'rgba(130, 133, 136, 0.6)',
        '--ide-minimap-bg': '#2b2b2b',
        '--ide-minimap-shadow': 'rgba(0, 0, 0, 0.34)',
        '--ide-minimap-viewport': 'rgba(130, 133, 136, 0.22)',
        '--ide-minimap-viewport-hover': 'rgba(130, 133, 136, 0.36)',
        '--ide-input-bg': '#45494a',
        '--ide-input-fg': '#cccccc',
        '--ide-input-border': '#5e6060',
        '--ide-input-focus-border': '#4a88c7',
        '--ide-popover-bg': '#3c3f41',
        '--ide-popover-fg': '#cccccc',
        '--ide-popover-border': '#55585a',
        '--ide-popover-shadow': '0 12px 32px rgba(0, 0, 0, 0.58), 0 2px 8px rgba(0, 0, 0, 0.36)',
        '--ide-seg-bg': '#2b2b2b',
        '--ide-kbd-bg': '#4e5254',
        '--ide-kbd-border': '#636668',
        '--ide-muted-fg': '#808080',
        '--ide-success': '#6a8759',
        '--ide-warning': '#bbb529',
        '--ide-danger': '#ff6b68',
        '--ide-fold-pill-bg': 'rgba(169, 183, 198, 0.12)',
        '--ide-fold-pill-fg': '#a9b7c6',
        '--tok-kw': '#cc7832',
        '--tok-fn': '#ffc66d',
        '--tok-type': '#a9b7c6',
        '--tok-str': '#6a8759',
        '--tok-num': '#6897bb',
        '--tok-op': '#a9b7c6',
        '--tok-prop': '#9876aa',
        '--tok-var': '#a9b7c6',
        '--tok-punc': '#8e97a0',
        '--tok-comment': '#808080',
        '--tok-novel': '#96a892',
        '--tok-doc-tag': '#629755',
        '--tok-plain': '#a9b7c6'
      }
    },
    {
      id: 'github-dark',
      name: 'GitHub Dark Default',
      shortName: 'GitHub 暗色',
      ideBrand: 'GitHub Codespaces',
      layoutStyle: 'vscode',
      isDark: true,
      swatches: ['#0d1117', '#161b22', '#58a6ff', '#8b949e'],
      vars: {
        '--ide-editor-bg': '#0d1117',
        '--ide-editor-fg': '#e6edf3',
        '--ide-sidebar-bg': '#161b22',
        '--ide-sidebar-fg': '#c9d1d9',
        '--ide-sidebar-header-fg': '#8b949e',
        '--ide-activitybar-bg': '#010409',
        '--ide-activitybar-fg': '#8b949e',
        '--ide-activitybar-active-fg': '#f0f6fc',
        '--ide-activitybar-indicator': '#f78166',
        '--ide-titlebar-bg': '#010409',
        '--ide-titlebar-fg': '#c9d1d9',
        '--ide-titlebar-hover-bg': 'rgba(177, 186, 196, 0.12)',
        '--ide-commandbox-bg': '#0d1117',
        '--ide-commandbox-border': '#30363d',
        '--ide-commandbox-hover-bg': '#161b22',
        '--ide-tabs-bg': '#010409',
        '--ide-tab-inactive-bg': '#010409',
        '--ide-tab-inactive-fg': '#8b949e',
        '--ide-tab-active-bg': '#0d1117',
        '--ide-tab-active-fg': '#f0f6fc',
        '--ide-tab-active-border': '#f78166',
        '--ide-breadcrumbs-bg': '#0d1117',
        '--ide-breadcrumbs-fg': '#8b949e',
        '--ide-statusbar-bg': '#161b22',
        '--ide-statusbar-fg': '#8b949e',
        '--ide-statusbar-border': '#30363d',
        '--ide-statusbar-hover-bg': 'rgba(177, 186, 196, 0.12)',
        '--ide-terminal-bg': '#0d1117',
        '--ide-terminal-fg': '#c9d1d9',
        '--ide-border': '#30363d',
        '--ide-border-subtle': '#21262d',
        '--ide-accent': '#58a6ff',
        '--ide-accent-hover': '#79c0ff',
        '--ide-accent-soft': 'rgba(56, 139, 253, 0.18)',
        '--ide-hover-bg': 'rgba(177, 186, 196, 0.1)',
        '--ide-active-item-bg': 'rgba(56, 139, 253, 0.18)',
        '--ide-active-item-fg': '#f0f6fc',
        '--ide-active-item-border': '#58a6ff',
        '--ide-line-hover-bg': 'rgba(177, 186, 196, 0.04)',
        '--ide-line-current-bg': 'rgba(110, 118, 129, 0.1)',
        '--ide-line-current-border': '#21262d',
        '--ide-selection-bg': 'rgba(56, 139, 253, 0.35)',
        '--ide-gutter-fg': '#6e7681',
        '--ide-gutter-active-fg': '#e6edf3',
        '--ide-indent-guide': 'rgba(240, 246, 252, 0.07)',
        '--ide-indent-guide-active': 'rgba(240, 246, 252, 0.18)',
        '--ide-scrollbar-thumb': 'rgba(139, 148, 158, 0.32)',
        '--ide-scrollbar-thumb-hover': 'rgba(139, 148, 158, 0.56)',
        '--ide-minimap-bg': '#0d1117',
        '--ide-minimap-shadow': 'rgba(1, 4, 9, 0.5)',
        '--ide-minimap-viewport': 'rgba(139, 148, 158, 0.2)',
        '--ide-minimap-viewport-hover': 'rgba(139, 148, 158, 0.34)',
        '--ide-input-bg': '#0d1117',
        '--ide-input-fg': '#e6edf3',
        '--ide-input-border': '#30363d',
        '--ide-input-focus-border': '#58a6ff',
        '--ide-popover-bg': '#161b22',
        '--ide-popover-fg': '#e6edf3',
        '--ide-popover-border': '#30363d',
        '--ide-popover-shadow': '0 14px 36px rgba(1, 4, 9, 0.72), 0 2px 8px rgba(1, 4, 9, 0.45)',
        '--ide-seg-bg': '#0d1117',
        '--ide-kbd-bg': '#21262d',
        '--ide-kbd-border': '#30363d',
        '--ide-muted-fg': '#8b949e',
        '--ide-success': '#3fb950',
        '--ide-warning': '#d29922',
        '--ide-danger': '#f85149',
        '--ide-fold-pill-bg': 'rgba(139, 148, 158, 0.18)',
        '--ide-fold-pill-fg': '#c9d1d9',
        '--tok-kw': '#ff7b72',
        '--tok-fn': '#d2a8ff',
        '--tok-type': '#79c0ff',
        '--tok-str': '#a5d6ff',
        '--tok-num': '#79c0ff',
        '--tok-op': '#ff7b72',
        '--tok-prop': '#79c0ff',
        '--tok-var': '#ffa657',
        '--tok-punc': '#8b949e',
        '--tok-comment': '#8b949e',
        '--tok-novel': '#a8b3be',
        '--tok-doc-tag': '#ff7b72',
        '--tok-plain': '#e6edf3'
      }
    }
  ];

  const THEME_MAP = Object.create(null);
  for (let i = 0; i < THEMES.length; i++) {
    THEME_MAP[THEMES[i].id] = THEMES[i];
  }

  /**
   * 内联 SVG Favicon 模板（纯矢量，无外链）
   */
  const FAVICON_SVGS = {
    vscode: [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
      '<path fill="#0065A9" d="M24.2 3.1 11.9 14.5 5.4 9.5 3 10.7v10.6l2.4 1.2 6.5-5 12.3 11.4 4.8-2.3V5.4l-4.8-2.3z"/>',
      '<path fill="#007ACC" d="M24.2 3.1v25.8l4.8-2.3V5.4l-4.8-2.3z"/>',
      '<path fill="#1F9CF0" d="M24.2 3.1 11.9 14.5 5.4 9.5 3 10.7l7.1 5.3L3 21.3l2.4 1.2 6.5-5 12.3 11.4v-5.7L15.1 16l9.1-7.2V3.1z"/>',
      '</svg>'
    ].join(''),

    idea: [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
      '<defs>',
      '<linearGradient id="ijg1" x1="0" y1="0" x2="1" y2="1">',
      '<stop offset="0%" stop-color="#FE315D"/>',
      '<stop offset="50%" stop-color="#CB417E"/>',
      '<stop offset="100%" stop-color="#087CFA"/>',
      '</linearGradient>',
      '</defs>',
      '<rect x="1" y="1" width="30" height="30" rx="5" fill="url(#ijg1)"/>',
      '<rect x="6" y="6" width="20" height="20" rx="2" fill="#000000"/>',
      '<rect x="9" y="21.5" width="7.5" height="1.8" fill="#FFFFFF"/>',
      '<path fill="#FFFFFF" d="M12.6 10.8v-1.6H9.2v1.6h.8v4.8h-.8v1.6h3.4v-1.6h-.8v-4.8h.8zm4.4 6.5c1.7 0 2.7-1 2.7-2.8V9.2h-1.8v5.2c0 .9-.4 1.3-1 1.3-.5 0-.9-.3-1.2-.7l-1.2 1.2c.6.7 1.4 1.1 2.5 1.1z"/>',
      '</svg>'
    ].join(''),

    github: [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">',
      '<circle cx="16" cy="16" r="15" fill="#161B22"/>',
      '<path fill="#F0F6FC" fill-rule="evenodd" clip-rule="evenodd" d="M16 5.5C10.2 5.5 5.5 10.2 5.5 16c0 4.6 3 8.6 7.2 10 .5.1.7-.2.7-.5v-1.8c-2.9.6-3.5-1.2-3.5-1.2-.5-1.2-1.2-1.5-1.2-1.5-1-.7.1-.7.1-.7 1.1.1 1.6 1.1 1.6 1.1 1 1.6 2.5 1.2 3.1.9.1-.7.4-1.2.7-1.4-2.3-.3-4.8-1.2-4.8-5.2 0-1.1.4-2.1 1.1-2.8-.1-.3-.5-1.3.1-2.8 0 0 .9-.3 2.9 1.1a10 10 0 0 1 5.3 0c2-1.4 2.9-1.1 2.9-1.1.6 1.5.2 2.5.1 2.8.7.7 1.1 1.7 1.1 2.8 0 4-2.5 4.9-4.8 5.2.4.3.7 1 .7 1.9v2.9c0 .3.2.6.7.5 4.2-1.4 7.2-5.4 7.2-10C26.5 10.2 21.8 5.5 16 5.5z"/>',
      '</svg>'
    ].join('')
  };

  function toSvgDataUri(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  /**
   * 按 ID 获取主题对象（找不到时安全回退至 vscode-dark）
   */
  function getTheme(themeId) {
    return THEME_MAP[themeId] || THEME_MAP['vscode-dark'];
  }

  /**
   * 获取全部 4 套主题数组
   */
  function getAllThemes() {
    return THEMES.slice();
  }

  /**
   * 将主题变量与阅读动态变量写入 IDE 根容器元素
   */
  function applyThemeToHost(shellEl, themeId, settings) {
    const theme = getTheme(themeId);
    if (!shellEl || !shellEl.style) {
      return theme;
    }

    const merged = typeof NS.mergeSettings === 'function'
      ? NS.mergeSettings(settings)
      : Object.assign({
        fontSize: 14,
        lineHeight: 1.7,
        commentOpacity: 0.92,
        codeOpacity: 0.72
      }, settings || {});

    shellEl.setAttribute('data-theme', theme.id);
    shellEl.setAttribute('data-layout', theme.layoutStyle);
    shellEl.setAttribute('data-color-scheme', theme.isDark ? 'dark' : 'light');

    const vars = theme.vars;
    const keys = Object.keys(vars);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      shellEl.style.setProperty(key, vars[key]);
    }

    const fontSize = Number(merged.fontSize) || 14;
    const lineHeight = Number(merged.lineHeight) || 1.7;
    const commentOpacity = merged.commentOpacity !== undefined ? Number(merged.commentOpacity) : 0.92;
    const codeOpacity = merged.codeOpacity !== undefined ? Number(merged.codeOpacity) : 0.72;

    shellEl.style.setProperty('--cr-font-size', fontSize + 'px');
    shellEl.style.setProperty('--cr-line-height', String(lineHeight));
    shellEl.style.setProperty('--cr-comment-opacity', String(commentOpacity));
    shellEl.style.setProperty('--cr-code-opacity', String(codeOpacity));

    return theme;
  }

  /**
   * 返回纯内联 SVG Data URI 伪装图标（无外部网络依赖）
   * @param {'auto'|'vscode'|'github'|'idea'|'off'} disguiseMode
   * @param {string} themeId
   */
  function getFaviconDataUri(disguiseMode, themeId) {
    if (disguiseMode === 'off') {
      return '';
    }
    let key = disguiseMode;
    if (!key || key === 'auto') {
      if (themeId === 'idea-darcula') {
        key = 'idea';
      } else if (themeId === 'github-dark') {
        key = 'github';
      } else {
        key = 'vscode';
      }
    }
    const svg = FAVICON_SVGS[key] || FAVICON_SVGS.vscode;
    return toSvgDataUri(svg);
  }

  NS.Themes = {
    getTheme: getTheme,
    getAllThemes: getAllThemes,
    applyThemeToHost: applyThemeToHost,
    getFaviconDataUri: getFaviconDataUri
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
