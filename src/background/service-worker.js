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

  return false;
});
