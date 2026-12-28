/**
 * CodeRead IDE — Manifest V3 后台服务脚本 (Service Worker)
 * 负责默认配置初始化、全局快捷键转发与低调扩展徽标（Badge）状态管理。
 */
'use strict';

if (typeof importScripts === 'function') {
  try {
    importScripts('../shared/config.js');
  } catch (_) {
    // 兜底：若共享脚本未能加载，下方提供一致的默认配置回退
  }
}

const NS = (typeof globalThis !== 'undefined' && globalThis.__IDE_READER__) || {};
const STORAGE_KEY = NS.STORAGE_KEY || 'coderead_ide_settings_v1';
const FALLBACK_DEFAULT_SETTINGS = {
  enabled: true,
  theme: 'vscode-dark',
  language: 'typescript',
  weaveMode: 'comfort',
  codeDensity: 'medium',
  fontSize: 14,
  lineHeight: 1.7,
  commentOpacity: 0.92,
  codeOpacity: 0.72,
  showSidebar: true,
  showTerminal: false,
  showMinimap: true,
  tabDisguise: 'auto',
  customTabTitle: '',
  bossKeyEnabled: true
};

const DEFAULT_SETTINGS = NS.DEFAULT_SETTINGS || FALLBACK_DEFAULT_SETTINGS;

function mergeSettings(partial) {
  if (typeof NS.mergeSettings === 'function') {
    return NS.mergeSettings(partial);
  }
  return Object.assign({}, DEFAULT_SETTINGS, partial || {});
}

/**
 * 保持低调的 Badge 样式：
 * - 开启时仅显示极低调的淡蓝微弱小点（或清空），避免在工具栏引起注意
 * - 老板键模式或关闭时彻底清除徽标
 */
function updateGlobalBadge(enabled) {
  if (!chrome.action) return;
  try {
    if (enabled) {
      chrome.action.setBadgeText({ text: '•' });
      chrome.action.setBadgeBackgroundColor({ color: '#007acc' });
      if (typeof chrome.action.setBadgeTextColor === 'function') {
        chrome.action.setBadgeTextColor({ color: '#e6f4ff' });
      }
    } else {
      chrome.action.setBadgeText({ text: '' });
    }
  } catch (_) {
    // 忽略低版本 API 差异
  }
}

function updateTabBadge(tabId, { enabled, bossMode, active } = {}) {
  if (!chrome.action || typeof tabId !== 'number') return;
  try {
    if (bossMode || !enabled) {
      chrome.action.setBadgeText({ tabId, text: '' });
      return;
    }
    if (active) {
      chrome.action.setBadgeText({ tabId, text: '•' });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#007acc' });
      if (typeof chrome.action.setBadgeTextColor === 'function') {
        chrome.action.setBadgeTextColor({ tabId, color: '#e6f4ff' });
      }
    } else {
      chrome.action.setBadgeText({ tabId, text: '' });
    }
  } catch (_) {
    // 标签页可能已关闭，静默忽略
  }
}

async function ensureDefaultSettings() {
  try {
    const stored = await chrome.storage.local.get([STORAGE_KEY]);
    const current = stored && stored[STORAGE_KEY];
    if (!current || typeof current !== 'object') {
      await chrome.storage.local.set({ [STORAGE_KEY]: mergeSettings() });
      updateGlobalBadge(DEFAULT_SETTINGS.enabled);
    } else {
      const merged = mergeSettings(current);
      if (Object.keys(merged).length !== Object.keys(current).length) {
        await chrome.storage.local.set({ [STORAGE_KEY]: merged });
      }
      updateGlobalBadge(Boolean(merged.enabled));
    }
  } catch (_) {
    // 忽略初始化异常
  }
}

async function sendToActiveTab(message) {
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const tab = tabs && tabs[0];
    if (!tab || typeof tab.id !== 'number') {
      return null;
    }
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch (_) {
    // 非支持页面或内容脚本未注入时静默吞掉错误，不产生未捕获异常
    return null;
  }
}

chrome.runtime.onInstalled.addListener(() => {
  ensureDefaultSettings();
});

chrome.runtime.onStartup.addListener(() => {
  ensureDefaultSettings();
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-boss') {
    await sendToActiveTab({ type: 'TOGGLE_BOSS' });
    return;
  }

  if (command === 'toggle-ide') {
    const res = await sendToActiveTab({ type: 'TOGGLE_ENABLED' });
    if (res && typeof res.enabled === 'boolean') {
      updateGlobalBadge(res.enabled);
    }
  }
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
  const nextVal = changes[STORAGE_KEY].newValue;
  if (nextVal && typeof nextVal === 'object') {
    updateGlobalBadge(Boolean(nextVal.enabled));
  }
});

function decodeHtmlText(str) {
  if (!str) return '';
  return String(str)
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => {
      try { return String.fromCodePoint(parseInt(h, 16)); } catch (_) { return _; }
    })
    .replace(/&#(\d+);/g, (_, d) => {
      try { return String.fromCodePoint(parseInt(d, 10)); } catch (_) { return _; }
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 后台跨域调用努努书坊站内搜索，返回结构化书籍列表
 */
async function searchNunubook(rawQuery) {
  const query = String(rawQuery || '').trim();
  if (!query) {
    return { ok: true, results: [], searchUrl: 'https://www.nunubook.com/' };
  }

  const body = new URLSearchParams({
    tbname: 'bookname',
    show: 'title,writer',
    tempid: '1',
    keyboard: query
  }).toString();

  const res = await fetch('https://www.nunubook.com/e/search/index.php', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    },
    body,
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const html = await res.text();
  const searchUrl = res.url || 'https://www.nunubook.com/';

  if (/系统限制|搜索间隔|秒后再|没有搜索到相关的内容/.test(html)) {
    const isRate = /系统限制|搜索间隔|秒后再/.test(html);
    if (isRate) {
      return { ok: false, error: '搜索过快，请等待 2 秒后重试', results: [], searchUrl };
    }
    return { ok: true, results: [], searchUrl };
  }

  const results = [];
  const seen = new Set();
  const itemRe = /<li[^>]*class=["'][^"']*search-wrap-first[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;
  let m;
  while ((m = itemRe.exec(html)) !== null) {
    const block = m[1];
    const hrefMatch = block.match(/<a[^>]*href=["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    let bookUrl = '';
    try {
      bookUrl = new URL(hrefMatch[1].trim(), 'https://www.nunubook.com/').href;
    } catch (_) {
      continue;
    }
    if (seen.has(bookUrl)) continue;
    seen.add(bookUrl);

    const titleMatch =
      block.match(/<span[^>]*class=["']title["'][^>]*>([\s\S]*?)<\/span>/i) ||
      block.match(/<h3[^>]*class=["']book-title["'][^>]*>([\s\S]*?)<\/h3>/i);
    const authorMatch = block.match(/<h5[^>]*class=["']book-author["'][^>]*>([\s\S]*?)<\/h5>/i);
    const tagMatch = block.match(/<em[^>]*>([\s\S]*?)<\/em>/i);
    const descMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);

    const title = decodeHtmlText(titleMatch ? titleMatch[1] : '');
    if (!title) continue;
    const author = decodeHtmlText(authorMatch ? authorMatch[1] : '').replace(/^作者\s*[:：]?\s*/, '');
    const tag = decodeHtmlText(tagMatch ? tagMatch[1] : '') || '小说';
    const desc = decodeHtmlText(descMatch ? descMatch[1] : '').slice(0, 90);

    results.push({ title, author, tag, desc, bookUrl, source: 'nunubook.com' });
    if (results.length >= 30) break;
  }

  // 优先展示「小说」条目
  results.sort((a, b) => {
    const aNovel = a.tag === '小说' ? 0 : 1;
    const bNovel = b.tag === '小说' ? 0 : 1;
    return aNovel - bNovel;
  });

  return { ok: true, results, searchUrl };
}

/**
 * 解析书籍详情页，直接定位第一章正文 URL（免去用户再点一次「开始阅读」）
 */
async function resolveFirstChapterUrl(bookUrl) {
  const normalized = String(bookUrl || '').trim();
  if (!normalized) return { ok: false, chapterUrl: '' };
  if (/\.html(?:[?#].*)?$/i.test(normalized)) {
    return { ok: true, chapterUrl: normalized };
  }

  try {
    const res = await fetch(normalized, { redirect: 'follow' });
    if (!res.ok) {
      return { ok: true, chapterUrl: normalized };
    }
    const html = await res.text();
    const baseUrl = res.url || normalized;

    const startMatch =
      html.match(/<a[^>]*href=["']([^"']+\.html)["'][^>]*>\s*开始阅读\s*<\/a>/i) ||
      html.match(/<a[^>]*class=["'][^"']*button-fill[^"']*["'][^>]*href=["']([^"']+\.html)["']/i);
    if (startMatch && startMatch[1]) {
      return { ok: true, chapterUrl: new URL(startMatch[1].trim(), baseUrl).href };
    }

    const listMatch = html.match(/<ul[^>]*class=["']list["'][^>]*>([\s\S]*?)<\/ul>/i);
    if (listMatch) {
      const firstLink = listMatch[1].match(/<a[^>]*href=["']([^"']+\.html)["']/i);
      if (firstLink && firstLink[1]) {
        return { ok: true, chapterUrl: new URL(firstLink[1].trim(), baseUrl).href };
      }
    }
  } catch (_) {
    // 网络异常直接回退到书籍目录页
  }

  return { ok: true, chapterUrl: normalized };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'UPDATE_BADGE' || message.type === 'STATE_SYNC') {
    const tabId = sender && sender.tab ? sender.tab.id : undefined;
    if (typeof tabId === 'number') {
      updateTabBadge(tabId, {
        enabled: message.enabled !== false,
        bossMode: Boolean(message.bossMode),
        active: Boolean(message.active ?? message.isChapterPage ?? true)
      });
    }
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'SEARCH_BOOKS') {
    searchNunubook(message.query)
      .then((res) => sendResponse(res))
      .catch((err) => sendResponse({ ok: false, error: (err && err.message) || '搜索请求失败', results: [] }));
    return true;
  }

  if (message.type === 'RESOLVE_FIRST_CHAPTER') {
    resolveFirstChapterUrl(message.bookUrl)
      .then((res) => sendResponse(res))
      .catch(() => sendResponse({ ok: true, chapterUrl: message.bookUrl || '' }));
    return true;
  }

  return false;
});
