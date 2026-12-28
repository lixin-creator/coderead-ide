/**
 * CodeRead IDE — 努努书坊 (nunubook.com) 站点适配器
 * 挂载到 window.__IDE_READER__.NunubookAdapter
 *
 * 职责：
 * 1. 识别努努书坊章节页并提取标准化章节数据（标题、作者、正文段落、上下章与目录链接）
 * 2. 同源带字符集自动识别与 LRU 缓存的章节拉取与静默预加载
 * 3. 对接同源分页目录 JSON API（含分批并发、按需增量翻页与 HTML 目录页降级）
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  // 兼容纯数字 bookId（/zhentantuili/4553/205700.html）与拼音/字母 slug（/lishi/datangmingyue/587513.html）
  const CHAPTER_PATH_RE = /^\/(?:[^/]+\/)*([^/]+)\/(\d+)\.html$/i;
  const INDEX_PATH_RE = /^\/(?:[^/]+\/)+([^/]+)\/?(?:index\.html)?$/i;
  const NUMERIC_ID_RE = /^\d+$/;
  const DOMAIN_RE = /(^|\.)nunubook\.com$/i;

  const CHAPTER_CACHE_MAX = 30;
  const CATALOG_CONCURRENCY = 4;
  const CATALOG_AUTO_FULL_MAX_PAGES = 20;
  const CATALOG_INITIAL_PAGES_WHEN_LARGE = 10;

  // 章节 LRU 缓存：normalizedUrl -> chapterData
  const chapterCache = new Map();
  // 进行中的章节请求去重：normalizedUrl -> Promise<chapterData>
  const inflightChapters = new Map();
  // 目录缓存：bookId -> internalCatalogState
  const catalogCache = new Map();
  // 进行中的目录初始化请求去重：bookId -> Promise<catalogSnapshot>
  const inflightCatalogs = new Map();

  // 常见站点后缀与噪音模式（精准匹配，避免误伤小说正文）
  const SITE_SUFFIX_RE = /(?:[_\-\s|]+)(?:努努书坊|努努书屋|nunubook(?:\.com)?).*$/i;
  const NOISE_EXACT_RE = /^(?:上一章|下一章|上一节|下一节|上一页|下一页|返回目录|目录|回目录|书页|书签|加入书签|推荐票|投推荐票|章节目录|正文|返回书页|努努书坊|www\.nunubook\.com)$/i;
  const NOISE_LINE_RE = /^(?:(?:请记住本站域名|本站最新域名|努努书坊提供|最新章节请访问|手机版访问|快捷键|按键盘|提示：方向键|本书由.*整理|本章未完.*下一页|wap\.nunubook\.com|www\.nunubook\.com).{0,60})$/i;

  /**
   * 规范化 URL（去掉 hash，统一绝对地址）
   */
  function normalizeUrl(rawUrl, baseUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    try {
      const fallbackBase =
        baseUrl ||
        (typeof location !== 'undefined' && location.href) ||
        'https://www.nunubook.com/';
      const parsed = new URL(trimmed, fallbackBase);
      parsed.hash = '';
      return parsed.href;
    } catch (_) {
      return '';
    }
  }

  /**
   * 判断字符串是否为无效的导航 href
   */
  function isInvalidHref(href) {
    if (!href || typeof href !== 'string') return true;
    const t = href.trim().toLowerCase();
    return (
      !t ||
      t === '#' ||
      t.startsWith('javascript:') ||
      t.startsWith('mailto:') ||
      t.startsWith('tel:') ||
      t.startsWith('about:')
    );
  }

  /**
   * 解码可能包含 HTML 实体的纯文本（如 JSON 接口返回的 title）
   */
  function decodeHtmlEntities(str) {
    if (!str || typeof str !== 'string') return '';
    if (!str.includes('&')) return str;
    if (typeof document !== 'undefined' && document.createElement) {
      const el = document.createElement('textarea');
      el.innerHTML = str;
      return el.value;
    }
    return str
      .replace(/&#(\d+);/g, (_, code) => {
        const num = parseInt(code, 10);
        return Number.isFinite(num) ? String.fromCodePoint(num) : _;
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const num = parseInt(hex, 16);
        return Number.isFinite(num) ? String.fromCodePoint(num) : _;
      })
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'");
  }

  /**
   * 清理单段文本的首尾空白与零宽字符
   */
  function cleanText(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/^[\s\u3000\u00A0]+|[\s\u3000\u00A0]+$/g, '')
      .replace(/\s{2,}/g, ' ');
  }

  /**
   * 比较两个 URL 是否实质指向同一路径（忽略末尾斜杠与 hash）
   */
  function isSamePageUrl(urlA, urlB) {
    if (!urlA || !urlB) return false;
    try {
      const a = new URL(urlA);
      const b = new URL(urlB);
      const pa = a.pathname.replace(/\/+$/, '') || '/';
      const pb = b.pathname.replace(/\/+$/, '') || '/';
      return a.origin === b.origin && pa === pb && a.search === b.search;
    } catch (_) {
      return urlA.replace(/\/+$/, '') === urlB.replace(/\/+$/, '');
    }
  }

  /**
   * 从 URL 中解析 category / bookId / chapterId
   */
  function parseIdsFromUrl(url) {
    try {
      const parsed = new URL(url);
      const chapMatch = parsed.pathname.match(CHAPTER_PATH_RE);
      if (chapMatch) {
        return {
          bookId: chapMatch[1],
          chapterId: chapMatch[2],
          origin: parsed.origin,
          derivedIndexUrl: `${parsed.origin}${parsed.pathname.replace(/\/\d+\.html$/i, '/')}`
        };
      }
      const idxMatch = parsed.pathname.match(INDEX_PATH_RE);
      if (idxMatch) {
        return {
          bookId: idxMatch[1],
          chapterId: '',
          origin: parsed.origin,
          derivedIndexUrl: `${parsed.origin}${parsed.pathname.replace(/index\.html$/i, '')}`.replace(/([^/])$/, '$1/')
        };
      }
      return { bookId: '', chapterId: '', origin: parsed.origin, derivedIndexUrl: '' };
    } catch (_) {
      return { bookId: '', chapterId: '', origin: 'https://www.nunubook.com', derivedIndexUrl: '' };
    }
  }

  /**
   * 从页面内联 <script> 中尝试提取元数据（articlename / article_id / author / chapterid）
   */
  function extractInlineScriptMeta(doc) {
    const meta = {
      bookId: '',
      chapterId: '',
      bookTitle: '',
      author: ''
    };
    if (!doc || !doc.querySelectorAll) return meta;
    const scripts = doc.querySelectorAll('script');
    for (let i = 0; i < scripts.length; i += 1) {
      const scriptEl = scripts[i];
      const src = scriptEl.getAttribute ? scriptEl.getAttribute('src') || '' : '';
      if (src && !meta.bookId) {
        const srcId = src.match(/[?&](?:id|article_?id|book_?id)=(\d+)/i);
        if (srcId) meta.bookId = srcId[1];
      }
      if (src && !meta.chapterId) {
        const srcZid = src.match(/[?&](?:zid|chapter_?id)=(\d+)/i);
        if (srcZid) meta.chapterId = srcZid[1];
      }
      const code = scriptEl.textContent || '';
      if (!code || code.length > 50000) continue;

      if (!meta.bookId) {
        const m = code.match(/\b(?:article_?id|book_?id)\s*[:=]\s*['"]?(\d+)['"]?/i);
        if (m) meta.bookId = m[1];
      }
      if (!meta.chapterId) {
        const m = code.match(/\b(?:chapter_?id|page_?id)\s*[:=]\s*['"]?(\d+)['"]?/i);
        if (m) meta.chapterId = m[1];
      }
      if (!meta.bookTitle) {
        const m = code.match(/\b(?:article_?name|book_?name)\s*[:=]\s*['"]([^'"\r\n]{1,80})['"]/i);
        if (m) meta.bookTitle = cleanText(decodeHtmlEntities(m[1]));
      }
      if (!meta.author) {
        const m = code.match(/\b(?:author|writer)\s*[:=]\s*['"]([^'"\r\n]{1,60})['"]/i);
        if (m) meta.author = cleanText(decodeHtmlEntities(m[1]));
      }
    }
    return meta;
  }

  /**
   * 解析导航链接（上一章 / 下一章），确保它指向有效的章节页而非目录页或当前页
   */
  function resolveChapterNavUrl(doc, selectors, currentUrl, indexUrl) {
    if (!doc || !doc.querySelector) return null;

    let rawHref = '';
    for (let i = 0; i < selectors.length; i += 1) {
      const el = doc.querySelector(selectors[i]);
      if (!el) continue;
      const hrefAttr = el.getAttribute ? el.getAttribute('href') : el.href;
      if (!isInvalidHref(hrefAttr)) {
        rawHref = hrefAttr;
        break;
      }
    }

    if (!rawHref) return null;
    const resolved = normalizeUrl(rawHref, currentUrl);
    if (!resolved) return null;

    // 排除当前页与目录页
    if (isSamePageUrl(resolved, currentUrl)) return null;
    if (indexUrl && isSamePageUrl(resolved, indexUrl)) return null;

    try {
      const parsed = new URL(resolved);
      if (!DOMAIN_RE.test(parsed.hostname)) return null;
      // 必须指向具体章节 .html，防止首末章指回目录页
      if (!CHAPTER_PATH_RE.test(parsed.pathname)) return null;
      return resolved;
    } catch (_) {
      return null;
    }
  }

  /**
   * 解析目录页链接
   */
  function resolveIndexUrl(doc, currentUrl, derivedIndexUrl) {
    const selectors = ['#menu_btn2 a', '#menu_btn', '#menu_btn a', '.read_page_nav a[href$="/"]'];
    if (doc && doc.querySelector) {
      for (let i = 0; i < selectors.length; i += 1) {
        const el = doc.querySelector(selectors[i]);
        if (!el) continue;
        const hrefAttr = el.getAttribute ? el.getAttribute('href') : el.href;
        if (isInvalidHref(hrefAttr)) continue;
        const resolved = normalizeUrl(hrefAttr, currentUrl);
        if (resolved && !isSamePageUrl(resolved, currentUrl)) {
          return resolved;
        }
      }
    }
    return derivedIndexUrl || null;
  }

  /**
   * 判断一段文本是否为无意义的广告/导航残片
   */
  function isNoiseParagraph(text) {
    if (!text) return true;
    if (NOISE_EXACT_RE.test(text)) return true;
    if (NOISE_LINE_RE.test(text)) return true;
    // 纯装饰分隔符（如 "------" / "******" / "====="）
    if (/^[\s\-_=*~·•●◆■□▲△★☆]+$/.test(text) && text.length < 40) return true;
    return false;
  }

  /**
   * 从正文容器提取清洗后的段落数组
   */
  function extractParagraphs(doc) {
    if (!doc || !doc.querySelector) return [];
    const container = doc.querySelector('#text') || doc.querySelector('.read_page_con');
    if (!container) return [];

    // 克隆容器再剔除脚本与广告，绝不破坏宿主页面原始 DOM
    const clone = container.cloneNode(true);
    const junkNodes = clone.querySelectorAll(
      'script, style, noscript, iframe, ins, button, input, .ad, .ads, [id*="ad_"], [class*="advert"]'
    );
    for (let i = 0; i < junkNodes.length; i += 1) {
      if (junkNodes[i].parentNode) {
        junkNodes[i].parentNode.removeChild(junkNodes[i]);
      }
    }

    const paragraphs = [];
    const pNodes = clone.querySelectorAll('p');

    if (pNodes.length > 0) {
      for (let i = 0; i < pNodes.length; i += 1) {
        // 处理 <p> 内部含 <br> 的情况
        const pClone = pNodes[i];
        const brs = pClone.querySelectorAll('br');
        if (brs.length > 0) {
          for (let j = 0; j < brs.length; j += 1) {
            brs[j].replaceWith(doc.createTextNode('\n'));
          }
          const parts = (pClone.textContent || '').split(/\r?\n/);
          for (let k = 0; k < parts.length; k += 1) {
            const line = cleanText(parts[k]);
            if (line && !isNoiseParagraph(line)) {
              paragraphs.push(line);
            }
          }
        } else {
          const text = cleanText(pClone.textContent || '');
          if (text && !isNoiseParagraph(text)) {
            paragraphs.push(text);
          }
        }
      }
    }

    // 兜底：若没有 <p> 或 <p> 全部为空，则按 <br> 与换行拆分正文容器文本
    if (paragraphs.length === 0) {
      const brs = clone.querySelectorAll('br');
      for (let i = 0; i < brs.length; i += 1) {
        brs[i].replaceWith(doc.createTextNode('\n'));
      }
      const rawText = clone.textContent || '';
      const rawLines = rawText.split(/\r?\n/);
      for (let i = 0; i < rawLines.length; i += 1) {
        const line = cleanText(rawLines[i]);
        if (line && !isNoiseParagraph(line)) {
          paragraphs.push(line);
        }
      }
    }

    return paragraphs;
  }

  /**
   * 计算章节总字数（排除空白字符）
   */
  function countWords(paragraphs) {
    let total = 0;
    for (let i = 0; i < paragraphs.length; i += 1) {
      total += paragraphs[i].replace(/\s+/g, '').length;
    }
    return total;
  }

  /**
   * 写入章节 LRU 缓存
   */
  function cacheChapter(url, data) {
    if (!url || !data) return;
    if (chapterCache.has(url)) {
      chapterCache.delete(url);
    }
    chapterCache.set(url, data);
    while (chapterCache.size > CHAPTER_CACHE_MAX) {
      const oldestKey = chapterCache.keys().next().value;
      chapterCache.delete(oldestKey);
    }
  }

  /**
   * 读取章节 LRU 缓存并刷新热度
   */
  function getCachedChapter(url) {
    if (!url || !chapterCache.has(url)) return null;
    const hit = chapterCache.get(url);
    chapterCache.delete(url);
    chapterCache.set(url, hit);
    return hit;
  }

  /**
   * 自动探测响应字符集并解码 HTML 文本（默认 utf-8，若 meta 或 header 声明 gbk/gb2312 则用 gb18030）
   */
  async function decodeHtmlResponse(response) {
    const buffer = await response.arrayBuffer();
    const contentType = (response.headers && response.headers.get('content-type')) || '';
    let charset = '';

    const headerMatch = contentType.match(/charset\s*=\s*['"]?([a-zA-Z0-9_\-]+)['"]?/i);
    if (headerMatch) {
      charset = headerMatch[1].toLowerCase();
    }

    if (!charset) {
      // 仅检查前 2048 字节的 ASCII meta 声明
      const probeLen = Math.min(buffer.byteLength, 2048);
      const probeBytes = new Uint8Array(buffer, 0, probeLen);
      let headAscii = '';
      for (let i = 0; i < probeBytes.length; i += 1) {
        headAscii += String.fromCharCode(probeBytes[i]);
      }
      const metaCharsetMatch =
        headAscii.match(/<meta[^>]+charset\s*=\s*['"]?\s*([a-zA-Z0-9_\-]+)/i) ||
        headAscii.match(/<meta[^>]+content\s*=\s*['"][^'"]*charset\s*=\s*([a-zA-Z0-9_\-]+)/i);
      if (metaCharsetMatch) {
        charset = metaCharsetMatch[1].toLowerCase();
      }
    }

    const decoderLabel = /^(?:gbk|gb2312|gb18030|x-gbk)$/i.test(charset) ? 'gb18030' : 'utf-8';
    try {
      return new TextDecoder(decoderLabel).decode(buffer);
    } catch (_) {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }

  /**
   * 将目录内部状态整理为对外稳定快照（按页序拼接、去重、重新编排 0-based index）
   */
  function buildCatalogSnapshot(state) {
    const seen = new Set();
    const chapters = [];
    const sortedPageNums = Array.from(state.chaptersByPage.keys()).sort((a, b) => a - b);

    for (let i = 0; i < sortedPageNums.length; i += 1) {
      const pageItems = state.chaptersByPage.get(sortedPageNums[i]) || [];
      for (let j = 0; j < pageItems.length; j += 1) {
        const item = pageItems[j];
        const dedupeKey = item.id ? `id:${item.id}` : `url:${item.url}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        chapters.push({
          id: item.id,
          title: item.title,
          url: item.url,
          index: chapters.length
        });
      }
    }

    state.chapters = chapters;
    return {
      bookId: state.bookId,
      total: Math.max(state.total || 0, chapters.length),
      totalPages: Math.max(state.totalPages || 1, 1),
      loadedPages: state.loadedPageSet.size,
      chapters: chapters.slice()
    };
  }

  /**
   * 规范化 JSON API 单页返回的 list 数据
   */
  function normalizeApiPageList(list, origin) {
    if (!Array.isArray(list)) return [];
    const result = [];
    for (let i = 0; i < list.length; i += 1) {
      const raw = list[i];
      if (!raw || typeof raw !== 'object') continue;
      // 努努书坊接口中章节链接字段名为 pic
      const rawLink = raw.pic || raw.url || raw.href || '';
      let fullUrl = normalizeUrl(rawLink, origin);
      if (!fullUrl) continue;
      try {
        const parsedFull = new URL(fullUrl);
        const parsedBase = new URL(origin);
        if (DOMAIN_RE.test(parsedFull.hostname) && parsedFull.origin !== parsedBase.origin) {
          fullUrl = parsedBase.origin + parsedFull.pathname + parsedFull.search + parsedFull.hash;
        }
      } catch (_) {}

      const parsedIds = parseIdsFromUrl(fullUrl);
      const id = String(raw.id || parsedIds.chapterId || '');
      const title = cleanText(decodeHtmlEntities(String(raw.title || raw.name || ''))) || `第${i + 1}章`;
      result.push({ id, title, url: fullUrl });
    }
    return result;
  }

  /**
   * 请求单个分页目录 JSON 接口
   */
  async function requestCatalogApiPage(bookId, pageNum, origin) {
    const apiUrl = `${origin}/e/extend/bookpage/pages.php?id=${encodeURIComponent(bookId)}&pageNum=${encodeURIComponent(
      pageNum
    )}&dz=asc`;
    const res = await fetch(apiUrl, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json, text/plain, */*' }
    });
    if (!res.ok) {
      throw new Error(`Catalog API HTTP ${res.status}`);
    }
    const rawText = await res.text();
    const cleaned = rawText.replace(/^\uFEFF/, '').trim();
    const json = JSON.parse(cleaned);
    if (!json || typeof json !== 'object' || !Array.isArray(json.list)) {
      throw new Error('Catalog API returned unexpected payload');
    }
    return {
      total: Math.max(0, parseInt(json.total, 10) || 0),
      pageSize: Math.max(1, parseInt(json.pageSize, 10) || json.list.length || 10),
      totalPages: Math.max(1, parseInt(json.totalPage, 10) || 1),
      items: normalizeApiPageList(json.list, origin)
    };
  }

  /**
   * 分批并发执行分页拉取（每批最多 CATALOG_CONCURRENCY 个并发）
   */
  async function loadPagesInBatches(state, pageNumbers) {
    const pending = pageNumbers.filter(
      (p) => p >= 0 && p < state.totalPages && !state.loadedPageSet.has(p)
    );
    for (let i = 0; i < pending.length; i += CATALOG_CONCURRENCY) {
      const batch = pending.slice(i, i + CATALOG_CONCURRENCY);
      await Promise.all(
        batch.map(async (pageNum) => {
          try {
            const pageData = await requestCatalogApiPage(state.bookId, pageNum, state.origin);
            state.chaptersByPage.set(pageNum, pageData.items);
            state.loadedPageSet.add(pageNum);
            if (pageData.total > state.total) state.total = pageData.total;
            if (pageData.totalPages > state.totalPages) state.totalPages = pageData.totalPages;
          } catch (_) {
            // 单页失败不阻断其余页加载，允许后续重试
          }
        })
      );
    }
  }

  /**
   * 降级方案：抓取目录页 HTML 并解析 .conList ul.list li a
   */
  async function fetchCatalogFallbackHtml(bookId, indexUrl) {
    const normalizedIndex = normalizeUrl(indexUrl);
    if (!normalizedIndex) {
      throw new Error('Missing indexUrl for catalog HTML fallback');
    }
    const res = await fetch(normalizedIndex, { credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`Catalog HTML HTTP ${res.status}`);
    }
    const html = await decodeHtmlResponse(res);
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    let anchors = Array.from(doc.querySelectorAll('.conList ul.list li a'));
    if (anchors.length === 0) {
      anchors = Array.from(doc.querySelectorAll('ul.list li a, .list li a'));
    }
    if (anchors.length === 0) {
      anchors = Array.from(doc.querySelectorAll('a[href]')).filter((a) => {
        const href = normalizeUrl(a.getAttribute('href'), normalizedIndex);
        if (!href) return false;
        const ids = parseIdsFromUrl(href);
        return ids.chapterId && (!bookId || ids.bookId === String(bookId));
      });
    }

    const items = [];
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      const hrefAttr = a.getAttribute('href');
      if (isInvalidHref(hrefAttr)) continue;
      const fullUrl = normalizeUrl(hrefAttr, normalizedIndex);
      if (!fullUrl) continue;
      const ids = parseIdsFromUrl(fullUrl);
      if (!ids.chapterId) continue;
      const title = cleanText(a.textContent || '') || `第${items.length + 1}章`;
      items.push({ id: ids.chapterId, title, url: fullUrl });
    }

    const origin = parseIdsFromUrl(normalizedIndex).origin;
    const state = {
      bookId: String(bookId || ''),
      indexUrl: normalizedIndex,
      origin,
      total: items.length,
      pageSize: items.length || 10,
      totalPages: 1,
      loadedPageSet: new Set([0]),
      chaptersByPage: new Map([[0, items]]),
      chapters: [],
      source: 'html'
    };
    catalogCache.set(state.bookId, state);
    return buildCatalogSnapshot(state);
  }

  // ==================== 对外公开 API ====================

  const NunubookAdapter = {
    /**
     * 判断给定 URL 与文档是否为努努书坊有效章节页
     */
    isChapterPage(url, doc) {
      const targetUrl = url || (typeof location !== 'undefined' ? location.href : '');
      const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
      if (!targetUrl) return false;

      try {
        const parsed = new URL(targetUrl);
        if (!DOMAIN_RE.test(parsed.hostname)) return false;
        if (!CHAPTER_PATH_RE.test(parsed.pathname)) return false;
      } catch (_) {
        return false;
      }

      if (!targetDoc || !targetDoc.querySelector) return false;
      const textContainer = targetDoc.querySelector('#text') || targetDoc.querySelector('.read_page_con');
      if (!textContainer) return false;
      return Boolean(
        textContainer.querySelector('p') || cleanText(textContainer.textContent || '').length > 0
      );
    },

    /**
     * 解析章节 DOM 文档为标准化结构
     */
    parseChapterDocument(doc, url) {
      const normalizedUrl = normalizeUrl(url);
      const urlIds = parseIdsFromUrl(normalizedUrl);
      const scriptMeta = extractInlineScriptMeta(doc);

      const indexUrl = resolveIndexUrl(doc, normalizedUrl, urlIds.derivedIndexUrl);
      const indexIds = indexUrl ? parseIdsFromUrl(indexUrl) : { bookId: '' };

      // 目录分页 API (pages.php?id=...) 强依赖纯数字 article_id，因此当 URL 为拼音 slug 时必须优先取内联脚本的数字 ID
      const numericBookId =
        (NUMERIC_ID_RE.test(scriptMeta.bookId) && scriptMeta.bookId) ||
        (NUMERIC_ID_RE.test(urlIds.bookId) && urlIds.bookId) ||
        (NUMERIC_ID_RE.test(indexIds.bookId) && indexIds.bookId) ||
        '';
      const bookId = numericBookId || urlIds.bookId || scriptMeta.bookId || indexIds.bookId || '';
      const chapterId = urlIds.chapterId || scriptMeta.chapterId || '';

      // 1. 章节标题
      let chapterTitle = '';
      if (doc && doc.querySelector) {
        const titleEl =
          doc.querySelector('h2#title') ||
          doc.querySelector('#title') ||
          doc.querySelector('.read_page_title h2') ||
          doc.querySelector('h1');
        if (titleEl) {
          chapterTitle = cleanText(titleEl.textContent || '');
        }
      }

      // 2. 从 meta keywords 与 <title> 多重兜底提取书名、作者、章节名
      let bookTitle = '';
      let author = '';

      if (doc && doc.querySelector) {
        const kwEl = doc.querySelector('meta[name="keywords" i]');
        const kwContent = kwEl ? kwEl.getAttribute('content') || '' : '';
        if (kwContent) {
          const parts = kwContent
            .split(/[,，]/)
            .map((s) => cleanText(decodeHtmlEntities(s)))
            .filter(Boolean);
          // 典型格式：第7节,占星术杀人魔法,岛田庄司
          if (parts.length >= 3) {
            if (!chapterTitle) chapterTitle = parts[0];
            bookTitle = parts[1];
            author = parts[2];
          } else if (parts.length === 2) {
            if (chapterTitle && parts[0] === chapterTitle) {
              bookTitle = parts[1];
            } else if (chapterTitle && parts[1] === chapterTitle) {
              bookTitle = parts[0];
            } else {
              if (!chapterTitle) chapterTitle = parts[0];
              bookTitle = parts[1];
            }
          } else if (parts.length === 1 && !bookTitle && parts[0] !== chapterTitle) {
            bookTitle = parts[0];
          }
        }
      }

      // 3. <title> 兜底：形如 "占星术杀人魔法_第7节_努努书坊"
      const rawDocTitle = doc && typeof doc.title === 'string' ? cleanText(doc.title) : '';
      if (rawDocTitle) {
        const strippedTitle = cleanText(rawDocTitle.replace(SITE_SUFFIX_RE, ''));
        const titleParts = strippedTitle
          .split(/[_\-|]+/)
          .map((s) => cleanText(s))
          .filter(Boolean);
        if (titleParts.length >= 2) {
          if (!bookTitle) bookTitle = titleParts[0];
          if (!chapterTitle) chapterTitle = titleParts[1];
        } else if (titleParts.length === 1) {
          if (!bookTitle && titleParts[0] !== chapterTitle) {
            bookTitle = titleParts[0];
          }
          if (!chapterTitle) {
            chapterTitle = titleParts[0];
          }
        }
      }

      // 4. 内联脚本字段兜底
      if (!bookTitle && scriptMeta.bookTitle) bookTitle = scriptMeta.bookTitle;
      if (!author && scriptMeta.author) author = scriptMeta.author;

      // 5. 面包屑或指向目录页的链接文字兜底书名
      if (!bookTitle && doc && doc.querySelectorAll && indexUrl) {
        const links = doc.querySelectorAll('a[href]');
        for (let i = 0; i < links.length; i += 1) {
          const href = normalizeUrl(links[i].getAttribute('href'), normalizedUrl);
          if (href && isSamePageUrl(href, indexUrl)) {
            const label = cleanText(links[i].textContent || '');
            if (label && !NOISE_EXACT_RE.test(label) && label.length <= 60) {
              bookTitle = label;
              break;
            }
          }
        }
      }

      // 清理书名中可能残留的站点名
      bookTitle = cleanText(bookTitle.replace(SITE_SUFFIX_RE, '')) || '未命名作品';
      chapterTitle = chapterTitle || (chapterId ? `章节 ${chapterId}` : '未命名章节');

      // 上一章 / 下一章链接
      const prevUrl = resolveChapterNavUrl(
        doc,
        ['#pre2', '#bookspre_btn', 'a#pre2', 'a#bookspre_btn'],
        normalizedUrl,
        indexUrl
      );
      const nextUrl = resolveChapterNavUrl(
        doc,
        ['#next2', '#booksnext_btn', 'a#next2', 'a#booksnext_btn'],
        normalizedUrl,
        indexUrl
      );

      const paragraphs = extractParagraphs(doc);
      const wordCount = countWords(paragraphs);

      return {
        bookId,
        chapterId,
        bookTitle,
        author,
        chapterTitle,
        url: normalizedUrl,
        indexUrl,
        prevUrl,
        nextUrl,
        paragraphs,
        wordCount
      };
    },

    /**
     * 提取当前浏览器页面章节并写入缓存
     */
    extractCurrentChapter() {
      const currentUrl = typeof location !== 'undefined' ? location.href : '';
      const data = this.parseChapterDocument(document, currentUrl);
      if (data.url && data.paragraphs.length > 0) {
        cacheChapter(data.url, data);
      }
      return data;
    },

    /**
     * 带 LRU 缓存与编码自动识别的同源章节拉取
     */
    async fetchChapter(url) {
      const normalizedUrl = normalizeUrl(url);
      if (!normalizedUrl) {
        throw new Error('Invalid chapter URL');
      }

      const cached = getCachedChapter(normalizedUrl);
      if (cached) return cached;

      if (inflightChapters.has(normalizedUrl)) {
        return inflightChapters.get(normalizedUrl);
      }

      const reqPromise = (async () => {
        const res = await fetch(normalizedUrl, { credentials: 'same-origin' });
        if (!res.ok) {
          throw new Error(`Failed to fetch chapter (${res.status}): ${normalizedUrl}`);
        }
        const html = await decodeHtmlResponse(res);
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');
        const parsed = NunubookAdapter.parseChapterDocument(doc, normalizedUrl);
        cacheChapter(normalizedUrl, parsed);
        return parsed;
      })();

      inflightChapters.set(normalizedUrl, reqPromise);
      try {
        return await reqPromise;
      } finally {
        inflightChapters.delete(normalizedUrl);
      }
    },

    /**
     * 静默预加载指定章节（通常是下一章）到缓存，失败不抛错
     */
    prefetchChapter(url) {
      const normalizedUrl = normalizeUrl(url);
      if (!normalizedUrl) return Promise.resolve(null);
      if (chapterCache.has(normalizedUrl) || inflightChapters.has(normalizedUrl)) {
        return Promise.resolve(chapterCache.get(normalizedUrl) || null);
      }
      return this.fetchChapter(normalizedUrl).catch(() => null);
    },

    /**
     * 拉取书籍目录（按 bookId 缓存，优先分页 JSON API，失败降级 HTML 目录页）
     */
    async fetchBookCatalog(bookId, indexUrl, options) {
      const opts = options || {};
      const resolvedBookId = String(bookId || parseIdsFromUrl(indexUrl || '').bookId || '');
      if (!resolvedBookId) {
        throw new Error('Cannot fetch catalog without bookId');
      }

      if (!opts.forceRefresh && catalogCache.has(resolvedBookId)) {
        return buildCatalogSnapshot(catalogCache.get(resolvedBookId));
      }

      if (!opts.forceRefresh && inflightCatalogs.has(resolvedBookId)) {
        return inflightCatalogs.get(resolvedBookId);
      }

      const currentOrigin =
        typeof location !== 'undefined' && location.origin && location.origin !== 'null'
          ? location.origin
          : '';
      const origin =
        currentOrigin ||
        parseIdsFromUrl(indexUrl || (typeof location !== 'undefined' ? location.href : '')).origin ||
        'https://www.nunubook.com';

      const loadPromise = (async () => {
        try {
          const firstPage = await requestCatalogApiPage(resolvedBookId, 0, origin);
          if (firstPage.items.length === 0 && indexUrl) {
            return await fetchCatalogFallbackHtml(resolvedBookId, indexUrl);
          }

          const state = {
            bookId: resolvedBookId,
            indexUrl: normalizeUrl(indexUrl),
            origin,
            total: firstPage.total,
            pageSize: firstPage.pageSize,
            totalPages: firstPage.totalPages,
            loadedPageSet: new Set([0]),
            chaptersByPage: new Map([[0, firstPage.items]]),
            chapters: [],
            source: 'api'
          };
          catalogCache.set(resolvedBookId, state);

          if (state.totalPages > 1) {
            const targetEndPage =
              opts.loadAll || state.totalPages <= CATALOG_AUTO_FULL_MAX_PAGES
                ? state.totalPages
                : Math.min(state.totalPages, CATALOG_INITIAL_PAGES_WHEN_LARGE);
            const pagesToFetch = [];
            for (let p = 1; p < targetEndPage; p += 1) {
              pagesToFetch.push(p);
            }
            if (pagesToFetch.length > 0) {
              await loadPagesInBatches(state, pagesToFetch);
            }
          }

          return buildCatalogSnapshot(state);
        } catch (apiErr) {
          if (indexUrl) {
            return await fetchCatalogFallbackHtml(resolvedBookId, indexUrl);
          }
          throw apiErr;
        }
      })();

      inflightCatalogs.set(resolvedBookId, loadPromise);
      try {
        return await loadPromise;
      } finally {
        inflightCatalogs.delete(resolvedBookId);
      }
    },

    /**
     * 按需加载目录的指定页（用于超过 20 页的超长书籍增量翻页）
     */
    async loadCatalogPage(bookId, pageNum) {
      const key = String(bookId || '');
      const state = catalogCache.get(key);
      if (!state) {
        throw new Error(`Catalog not initialized for bookId=${key}`);
      }
      if (state.source !== 'api') {
        return buildCatalogSnapshot(state);
      }

      const targetPage = Math.max(0, parseInt(pageNum, 10) || 0);
      if (targetPage < state.totalPages && !state.loadedPageSet.has(targetPage)) {
        const pageData = await requestCatalogApiPage(state.bookId, targetPage, state.origin);
        state.chaptersByPage.set(targetPage, pageData.items);
        state.loadedPageSet.add(targetPage);
        if (pageData.total > state.total) state.total = pageData.total;
        if (pageData.totalPages > state.totalPages) state.totalPages = pageData.totalPages;
      }
      return buildCatalogSnapshot(state);
    },

    /**
     * 加载目录中尚未拉取的全部剩余分页
     */
    async loadAllRemainingCatalog(bookId) {
      const key = String(bookId || '');
      const state = catalogCache.get(key);
      if (!state) {
        throw new Error(`Catalog not initialized for bookId=${key}`);
      }
      if (state.source !== 'api') {
        return buildCatalogSnapshot(state);
      }

      const missingPages = [];
      for (let p = 0; p < state.totalPages; p += 1) {
        if (!state.loadedPageSet.has(p)) {
          missingPages.push(p);
        }
      }
      if (missingPages.length > 0) {
        await loadPagesInBatches(state, missingPages);
      }
      return buildCatalogSnapshot(state);
    },

    /**
     * 获取已缓存的目录快照（同步，无命中返回 null）
     */
    getCachedCatalog(bookId) {
      const state = catalogCache.get(String(bookId || ''));
      return state ? buildCatalogSnapshot(state) : null;
    }
  };

  NS.NunubookAdapter = NunubookAdapter;
})(typeof globalThis !== 'undefined' ? globalThis : window);
