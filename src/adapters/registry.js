/**
 * CodeRead IDE — 站点适配器路由注册表 (AdapterRegistry)
 * 挂载到 window.__IDE_READER__.AdapterRegistry
 *
 * 职责：
 * 按优先级路由站点适配器（先专属适配器 NunubookAdapter，再全网通用适配器 UniversalAdapter）。
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  function ensureAdapterName(adapter, fallbackName) {
    if (adapter && !adapter.name) {
      adapter.name = fallbackName;
    }
    return adapter || null;
  }

  const AdapterRegistry = {
    /**
     * 根据当前页面 URL 与 DOM 自动解析最合适的站点适配器
     */
    resolve(url, doc, options) {
      const targetUrl =
        typeof url === 'string' && url
          ? url
          : typeof location !== 'undefined'
            ? location.href
            : '';
      const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      const opts = options || {};

      // 判断是否属于努努书坊专属域名（避免在首页/目录页/搜索页错误降级到 UniversalAdapter 导致误变身）
      let isNunubookHost = false;
      try {
        const parsed = new URL(targetUrl);
        isNunubookHost = /(^|\.)nunubook\.com$/i.test(parsed.hostname);
      } catch (_) {
        isNunubookHost = false;
      }

      // 1. 优先尝试努努书坊专属适配器
      const nunubook = ensureAdapterName(NS.NunubookAdapter, 'nunubook');
      if (nunubook && typeof nunubook.isChapterPage === 'function') {
        try {
          if (nunubook.isChapterPage(targetUrl, targetDoc)) {
            return nunubook;
          }
        } catch (_) {
          // 专属适配器异常时继续
        }
      }

      // 努努书坊非章节页（首页、分类页、书籍简介目录页、搜索页）在自动模式下绝不误变身
      if (isNunubookHost && !opts.force) {
        return null;
      }

      // 2. 再尝试全网通用适配器
      const universal = ensureAdapterName(NS.UniversalAdapter, 'universal');
      if (universal && typeof universal.isChapterPage === 'function') {
        try {
          if (universal.isChapterPage(targetUrl, targetDoc, opts)) {
            return universal;
          }
        } catch (_) {
          return null;
        }
      }

      return null;
    },

    /**
     * 按适配器名称直接获取实例
     */
    getByName(name) {
      if (name === 'nunubook') {
        return ensureAdapterName(NS.NunubookAdapter, 'nunubook');
      }
      if (name === 'universal') {
        return ensureAdapterName(NS.UniversalAdapter, 'universal');
      }
      return null;
    }
  };

  NS.AdapterRegistry = AdapterRegistry;
})(typeof globalThis !== 'undefined' ? globalThis : window);
