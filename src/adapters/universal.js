/**
 * CodeRead IDE — 全网通用网页正文适配器 (UniversalAdapter)
 * 挂载到 window.__IDE_READER__.UniversalAdapter
 *
 * 职责：
 * 1. 智能识别任意小说站、文章页、博客、论坛及老式 table/GBK 站点的正文容器与元信息
 * 2. 提取标准化章节对象（与 NunubookAdapter 接口 100% 兼容）
 * 3. 提供带字符集自动探测（UTF-8 / GBK / GB2312 / GB18030）与 LRU 缓存的章节拉取、预加载与通用目录解析
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  const CHAPTER_CACHE_MAX = 25;
  const MAX_CATALOG_CHAPTERS = 2000;
  const AUTO_MIN_TEXT_LEN = 260;
  const AUTO_MAX_LINK_DENSITY = 0.35;
  const FORCE_MIN_TEXT_LEN = 40;

  // 章节 LRU 缓存与并发去重
  const chapterCache = new Map();
  const inflightChapters = new Map();
  // 目录缓存与并发去重
  const catalogCache = new Map();
  const inflightCatalogs = new Map();

  // 高置信优先正文选择器池（越靠前优先级越高）
  const HIGH_CONFIDENCE_SELECTORS = [
    '#chaptercontent',
    '#content',
    '#BookText',
    '#booktext',
    '#nr1',
    '#nr_content',
    '#txt',
    '#text',
    '#article',
    '#articlecontent',
    '.read-content',
    '.chapter-content',
    '.chapter_content',
    '.content_read',
    '.novel-content',
    '.rich_media_content',
    '.article-content',
    '.post-content',
    '.entry-content',
    '.yd_text2',
    '.txtnav',
    'article',
    'main'
  ];

  // 弱容器选择器（容易包裹整个页面侧栏/导航，仅给轻微加权）
  const WEAK_HIGH_CONFIDENCE_SET = new Set(['article', 'main', '#content']);

  // 排除的容器 id/class 关键词
  const EXCLUDE_ATTR_RE = /(?:comment|sidebar|menu|nav|footer|header|advert|recommend|related|popup|modal|toolbar)/i;
  // 排除的祖先标签
  const EXCLUDE_ANCESTOR_TAGS = new Set(['HEADER', 'FOOTER', 'NAV', 'ASIDE', 'FORM', 'SCRIPT', 'STYLE', 'NOSCRIPT']);
  // 需要从正文克隆体中移除的干扰节点
  const JUNK_INNER_SELECTOR =
    'script, style, noscript, iframe, form, button, input, select, nav, ' +
    '.ad, .ads, .advert, [class*="ad-"], [id*="ad-"], .recommend, ' +
    '.chapter-nav, .bottem, .bottem1, .bottem2, .page_chapter, [hidden]';

  // 块级标签集合（用于保留真实段落边界）
  const BLOCK_TAGS = new Set([
    'P', 'DIV', 'LI', 'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'MAIN',
    'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'TD', 'TH', 'DT', 'DD', 'UL', 'OL', 'DL', 'HR'
  ]);

  // 噪音文案与常见小说站广告残片
  const NOISE_EXACT_RE = /^(?:上一章|下一章|上一节|下一节|上一回|下一回|上一页|下一页|上页|下页|前一篇|下一篇|返回目录|目录|回目录|章节目录|章节列表|书页|书目|返回书页|返回书目|书签|加入书签|加入书架|投推荐票|推荐票|求推荐|求月票|月票|打赏|章节报错|报错|举报|收藏本站|正文|全集|首页|返回首页|上一章←章节目录→下一章|prev|previous|next|toc|index)$/i;
  const NOISE_LINE_RE = /(?:请记住本站域名|本站最新域名|天才一秒记住|一秒记住.*为您提供|最新章节请访问|手机版访问|手机阅读请访问|无弹窗阅读|本章未完.*(?:下一页|点击继续)|请点击下一页继续阅读|请收藏本站|记住网址|快捷键|按键盘.*翻页|方向键.*翻页|提示：.*方向键|本书由.*整理|版权归原作者所有|投推荐票|加入书签.*方便阅读|求收藏.*求推荐|新笔趣阁|笔趣阁手机版|www\.[a-z0-9-]+\.(?:com|net|org|cc|la|me|xyz|top|info|cn)\s*$)/i;
  const NOISE_LINK_TEXT_RE = /^(?:上一章|下一章|上一节|下一节|上一回|下一回|上一页|下一页|上页|下页|返回目录|目录|回目录|章节目录|加入书签|投推荐票|推荐票|报错|章节报错|书签|书架|加入书架|返回书页)$/i;

  // 标点统计正则
  const CN_PUNC_RE = /[，。！？、“”]/g;
  const SENTENCE_PUNC_RE = /[，。、“”‘’「」『』,.!?"]/g;

  // 导航链接识别正则
  const PREV_TEXT_RE = /(?:上一章|上一节|上一回|上一页|上页|前一篇|上一篇|^\s*prev(?:ious)?\s*$|^\s*[«<←]\s*(?:prev|previous|上一|上页))/i;
  const PREV_STRONG_TEXT_RE = /(?:上一章|上一节|上一回)/;
  const PREV_ATTR_RE = /(?:^|[\s_-])(?:prev|pre_page|pb_prev|pre2|bookspre|chapter_prev|prev_chapter|page_prev)(?:$|[\s_-])/i;

  const NEXT_TEXT_RE = /(?:下一章|下一节|下一回|下一页|下页|下一篇|后一篇|^\s*next\s*$|^(?:next|下一|下页)\s*[»>→]\s*$)/i;
  const NEXT_STRONG_TEXT_RE = /(?:下一章|下一节|下一回)/;
  const NEXT_ATTR_RE = /(?:^|[\s_-])(?:next|next_page|pb_next|next2|booksnext|chapter_next|next_chapter|page_next)(?:$|[\s_-])/i;

  const INDEX_TEXT_RE = /(?:章节目录|章节列表|返回目录|回目录|返回书页|返回书目|目录|书目|全集|^\s*toc\s*$|^\s*index\s*$)/i;
  const INDEX_STRONG_TEXT_RE = /(?:章节目录|章节列表|返回目录|回目录|返回书页|返回书目|目录|书目)/;
  const INDEX_ATTR_RE = /(?:^|[\s_-])(?:menu|catalog|toc|index|mulu|chapter_list|dir)(?:$|[\s_-])/i;

  // 目录链接排除词（导航、登录、翻页等非章节项）
  const CATALOG_SKIP_TEXT_RE = /^(?:首页|网站首页|返回首页|登录|注册|我的书架|书架|排行榜|排行|分类|完本|全本|搜索|上一页|下一页|尾页|末页|最新更新|加入书签|投推荐票|直达底部|返回顶部|关于我们|联系我们|免责声明|手机版|电脑版|客户端|APP下载|更多|展开|收起|全部章节|正序|倒序|切换|目录)$/i;

  // 常见网站名后缀
  const SITE_NAME_HINT_RE = /(?:小说|书屋|书坊|笔趣阁|文学|阅读|在线|免费|中文网|小说网|书库|起点|番茄|晋江|纵横|知乎|微信公众|博客|CSDN|掘金|简书|豆瓣|贴吧|论坛|网站|官网|\.(?:com|net|org|cn|cc|la|me|xyz|top))/i;
  const CHAPTER_TITLE_HINT_RE = /(?:第\s*[0-9零一二三四五六七八九十百千万两]+\s*[章节回卷集部篇节]|^\s*\d+[\.\s、\-]|序章|序言|楔子|引子|尾声|番外|后记|终章)/;

  // ==================== 基础工具函数 ====================

  function hashString36(str) {
    let h = 2166136261 >>> 0;
    const input = String(str || '');
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return (h >>> 0).toString(36);
  }

  function isAllowedProtocol(url) {
    if (!url || typeof url !== 'string') return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'file:';
    } catch (_) {
      return false;
    }
  }

  function normalizeUrl(rawUrl, baseUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    try {
      const fallbackBase =
        baseUrl ||
        (typeof location !== 'undefined' && location.href) ||
        'https://example.com/';
      const parsed = new URL(trimmed, fallbackBase);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'file:') {
        return '';
      }
      parsed.hash = '';
      return parsed.href;
    } catch (_) {
      return '';
    }
  }

  function isInvalidHref(href) {
    if (!href || typeof href !== 'string') return true;
    const t = href.trim().toLowerCase();
    return (
      !t ||
      t === '#' ||
      t.startsWith('#') ||
      t.startsWith('javascript:') ||
      t.startsWith('mailto:') ||
      t.startsWith('tel:') ||
      t.startsWith('about:') ||
      t.startsWith('data:')
    );
  }

  function isSameOriginUrl(urlA, urlB) {
    if (!urlA || !urlB) return false;
    try {
      const a = new URL(urlA);
      const b = new URL(urlB);
      if (a.protocol !== b.protocol) return false;
      if (a.protocol === 'file:') return true;
      return a.origin === b.origin;
    } catch (_) {
      return false;
    }
  }

  function isSamePageUrl(urlA, urlB) {
    if (!urlA || !urlB) return false;
    try {
      const a = new URL(urlA);
      const b = new URL(urlB);
      const pa = a.pathname.replace(/\/+$/, '') || '/';
      const pb = b.pathname.replace(/\/+$/, '') || '/';
      return isSameOriginUrl(urlA, urlB) && pa === pb && a.search === b.search;
    } catch (_) {
      return urlA.replace(/\/+$/, '') === urlB.replace(/\/+$/, '');
    }
  }

  function cleanText(text) {
    if (!text || typeof text !== 'string') return '';
    return text
      .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/^[\s\u3000\u00A0]+|[\s\u3000\u00A0]+$/g, '')
      .replace(/\s{2,}/g, ' ');
  }

  function nonWhitespaceLen(text) {
    if (!text) return 0;
    return String(text).replace(/[\s\u3000\u00A0]+/g, '').length;
  }

  function countMatches(text, regex) {
    if (!text) return 0;
    const m = text.match(regex);
    return m ? m.length : 0;
  }

  function countWords(paragraphs) {
    let total = 0;
    for (let i = 0; i < paragraphs.length; i += 1) {
      total += nonWhitespaceLen(paragraphs[i]);
    }
    return total;
  }

  function getAttrString(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    const id = el.getAttribute('id') || '';
    const cls = el.getAttribute('class') || '';
    return `${id} ${cls}`.trim();
  }

  function isHiddenElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute('hidden')) return true;
    const style = (el.getAttribute && el.getAttribute('style')) || '';
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(style)) return true;
    const ariaHidden = el.getAttribute && el.getAttribute('aria-hidden');
    if (ariaHidden === 'true' && !el.querySelector('p')) return true;
    return false;
  }

  function isInExcludedAncestor(el) {
    let curr = el ? el.parentNode : null;
    while (curr && curr.nodeType === 1) {
      const tag = (curr.tagName || '').toUpperCase();
      if (tag === 'BODY' || tag === 'HTML') break;
      if (EXCLUDE_ANCESTOR_TAGS.has(tag)) return true;
      if (isHiddenElement(curr)) return true;
      curr = curr.parentNode;
    }
    return false;
  }

  function isExcludedCandidate(el, isHighConf) {
    if (!el || el.nodeType !== 1) return true;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'BODY' || tag === 'HTML' || EXCLUDE_ANCESTOR_TAGS.has(tag)) return true;
    if (isHiddenElement(el) || isInExcludedAncestor(el)) return true;

    // 高置信池明确指定的选择器（如 .txtnav）豁免属性关键字拦截
    if (!isHighConf) {
      const attrs = getAttrString(el);
      if (attrs && EXCLUDE_ATTR_RE.test(attrs)) {
        return true;
      }
    }
    return false;
  }

  function isNoiseParagraph(text) {
    if (!text) return true;
    if (NOISE_EXACT_RE.test(text)) return true;
    if (text.length <= 90 && NOISE_LINE_RE.test(text)) return true;
    if (/^[\s\-_=*~·•●◆■□▲△★☆—─━]+$/.test(text) && text.length < 48) return true;
    return false;
  }

  /**
   * 清理单行正文内部尾部残留的轻量广告水印（保守清理，避免误伤小说内容）
   */
  function stripInlineNoise(text) {
    if (!text) return '';
    return cleanText(
      text
        .replace(/\(本章完\)|（本章完）|【本章完】/g, '')
        .replace(/（未完待续.*?）|\(未完待续.*?\)/g, '')
    );
  }

  // ==================== 正文容器打分与段落提取 ====================

  /**
   * 从克隆并去噪后的容器节点中切分出干净的段落数组
   */
  function extractParagraphsFromCleanNode(container) {
    if (!container) return [];
    const rawBlocks = [];
    let inlineBuf = '';

    function flushInline() {
      if (!inlineBuf) return;
      const lines = inlineBuf.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const cleaned = stripInlineNoise(cleanText(lines[i]));
        if (cleaned && !isNoiseParagraph(cleaned)) {
          rawBlocks.push(cleaned);
        }
      }
      inlineBuf = '';
    }

    function walk(node) {
      if (!node) return;
      const nt = node.nodeType;
      if (nt === 3) {
        const val = node.nodeValue || '';
        if (val) inlineBuf += val;
        return;
      }
      if (nt !== 1) return;

      const tag = (node.tagName || '').toUpperCase();
      if (
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        tag === 'NOSCRIPT' ||
        tag === 'IFRAME' ||
        tag === 'BUTTON' ||
        tag === 'INPUT' ||
        tag === 'SELECT' ||
        tag === 'TEXTAREA' ||
        tag === 'SVG' ||
        tag === 'NAV'
      ) {
        return;
      }
      if (isHiddenElement(node)) return;

      if (tag === 'BR' || tag === 'HR') {
        flushInline();
        return;
      }

      if (tag === 'A') {
        const linkText = cleanText(node.textContent || '');
        if (!linkText || NOISE_LINK_TEXT_RE.test(linkText)) {
          return;
        }
      }

      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock) {
        flushInline();
      }

      const children = node.childNodes;
      if (children && children.length > 0) {
        for (let i = 0; i < children.length; i += 1) {
          walk(children[i]);
        }
      }

      if (isBlock) {
        flushInline();
      }
    }

    const topChildren = container.childNodes;
    if (topChildren && topChildren.length > 0) {
      for (let i = 0; i < topChildren.length; i += 1) {
        walk(topChildren[i]);
      }
    }
    flushInline();

    return rawBlocks;
  }

  /**
   * 克隆候选节点并移除常见干扰节点
   */
  function cloneAndStripContainer(el) {
    const clone = el.cloneNode(true);
    if (typeof clone.querySelectorAll === 'function') {
      const junk = clone.querySelectorAll(JUNK_INNER_SELECTOR);
      for (let i = 0; i < junk.length; i += 1) {
        if (junk[i].parentNode) {
          junk[i].parentNode.removeChild(junk[i]);
        }
      }
    }
    return clone;
  }

  /**
   * 对单个候选容器进行全面评估打分
   */
  function evaluateCandidate(el, highConfWeight) {
    const rawLen = nonWhitespaceLen(el.textContent || '');
    if (rawLen < FORCE_MIN_TEXT_LEN) return null;

    const clone = cloneAndStripContainer(el);
    const fullText = cleanText(clone.textContent || '');
    const textLen = nonWhitespaceLen(fullText);
    if (textLen < FORCE_MIN_TEXT_LEN) return null;

    // 计算链接文本密度
    let linkTextLen = 0;
    let linkCount = 0;
    if (typeof clone.querySelectorAll === 'function') {
      const anchors = clone.querySelectorAll('a');
      linkCount = anchors.length;
      for (let i = 0; i < anchors.length; i += 1) {
        linkTextLen += nonWhitespaceLen(anchors[i].textContent || '');
      }
    }
    const linkDensity = Math.min(1, linkTextLen / Math.max(1, textLen));

    // 计算段落数与标点数
    const paragraphs = extractParagraphsFromCleanNode(clone);
    const paragraphCount = paragraphs.length;
    const cnPuncCount = countMatches(fullText, CN_PUNC_RE);
    const sentencePuncCount = countMatches(fullText, SENTENCE_PUNC_RE);

    // 综合分：textLen * (1 - linkDensity * 1.4) + punctuationBonus + paragraphBonus
    const punctuationBonus = cnPuncCount * 8 + Math.max(0, sentencePuncCount - cnPuncCount) * 3;
    const paragraphBonus = Math.min(paragraphCount, 60) * 18;
    let score = textLen * (1 - linkDensity * 1.4) + punctuationBonus + paragraphBonus;

    // 高置信选择器池加成（仅当链接密度合理时生效）
    if (highConfWeight > 0 && linkDensity < 0.45) {
      score = score * (1 + highConfWeight * 0.25) + highConfWeight * 120;
    }

    // 惩罚包含大量嵌套表格/巨量链接的外层布局容器
    if (linkCount > 25 && linkDensity > 0.22) {
      score *= 0.6;
    }

    return {
      el,
      score,
      textLen,
      linkDensity,
      paragraphCount,
      sentencePuncCount,
      cnPuncCount,
      paragraphs,
      highConfWeight
    };
  }

  /**
   * 扫描文档找出最佳正文容器
   */
  function findBestContentCandidate(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;

    const candidateMap = new Map(); // el -> highConfWeight

    // 1. 高置信优先选择器池
    for (let i = 0; i < HIGH_CONFIDENCE_SELECTORS.length; i += 1) {
      const sel = HIGH_CONFIDENCE_SELECTORS[i];
      let nodes;
      try {
        nodes = doc.querySelectorAll(sel);
      } catch (_) {
        continue;
      }
      const weight = WEAK_HIGH_CONFIDENCE_SET.has(sel) ? 0.5 : 1.0;
      for (let j = 0; j < nodes.length; j += 1) {
        const el = nodes[j];
        if (isExcludedCandidate(el, true)) continue;
        const prev = candidateMap.get(el) || 0;
        if (weight > prev) candidateMap.set(el, weight);
      }
    }

    // 2. 通用候选扫描：div, article, section, main, td（特别兼容 table 布局老站）
    const genericNodes = doc.querySelectorAll('div, article, section, main, td');
    for (let i = 0; i < genericNodes.length; i += 1) {
      const el = genericNodes[i];
      if (candidateMap.has(el)) continue;
      if (isExcludedCandidate(el, false)) continue;
      // 快速预过滤：减少无谓克隆
      const quickLen = (el.textContent || '').length;
      if (quickLen < FORCE_MIN_TEXT_LEN) continue;
      candidateMap.set(el, 0);
    }

    const evaluated = [];
    candidateMap.forEach((weight, el) => {
      const result = evaluateCandidate(el, weight);
      if (result) {
        evaluated.push(result);
      }
    });

    if (evaluated.length === 0) return null;

    // 排序：分数高者在前
    evaluated.sort((a, b) => b.score - a.score);

    // 紧致度优化：如果最高分节点是外层包装节点，而其内部存在几乎包含全部正文的更紧致子节点，优先更紧致的子节点
    let best = evaluated[0];
    for (let i = 1; i < Math.min(evaluated.length, 15); i += 1) {
      const cand = evaluated[i];
      if (!best.el || typeof best.el.contains !== 'function') break;
      if (
        best.el !== cand.el &&
        best.el.contains(cand.el) &&
        cand.textLen >= best.textLen * 0.78 &&
        cand.linkDensity <= best.linkDensity + 0.03 &&
        cand.score >= best.score * 0.72
      ) {
        best = cand;
      }
    }

    return best;
  }

  /**
   * 降级提取：扫描全页有实质内容的 <p>，仍为空则兜底 body 文本
   */
  function extractFallbackParagraphs(doc) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const results = [];
    const pNodes = doc.querySelectorAll('p');
    for (let i = 0; i < pNodes.length; i += 1) {
      const p = pNodes[i];
      if (isHiddenElement(p) || isInExcludedAncestor(p)) continue;
      const attrs = getAttrString(p);
      if (attrs && EXCLUDE_ATTR_RE.test(attrs)) continue;
      const text = stripInlineNoise(cleanText(p.textContent || ''));
      if (text.length >= 6 && !isNoiseParagraph(text)) {
        results.push(text);
      }
    }
    if (results.length > 0) return results;

    // 最终兜底：从 body 克隆并移除页眉页脚脚本后按块提取
    if (doc.body) {
      const bodyClone = cloneAndStripContainer(doc.body);
      if (typeof bodyClone.querySelectorAll === 'function') {
        const chrome = bodyClone.querySelectorAll('header, footer, nav, aside');
        for (let i = 0; i < chrome.length; i += 1) {
          if (chrome[i].parentNode) chrome[i].parentNode.removeChild(chrome[i]);
        }
      }
      const blocks = extractParagraphsFromCleanNode(bodyClone);
      if (blocks.length > 0) return blocks;
      const raw = stripInlineNoise(cleanText(bodyClone.textContent || ''));
      if (raw) return [raw];
    }
    return [];
  }

  // ==================== 标题 / 书名 / 作者 / 导航提取 ====================

  function getMetaContent(doc, selectors) {
    if (!doc || typeof doc.querySelector !== 'function') return '';
    for (let i = 0; i < selectors.length; i += 1) {
      try {
        const el = doc.querySelector(selectors[i]);
        if (el) {
          const val = cleanText(el.getAttribute('content') || '');
          if (val) return val;
        }
      } catch (_) {}
    }
    return '';
  }

  function isLogoOrNavHeading(el) {
    if (!el || el.nodeType !== 1) return true;
    if (isInExcludedAncestor(el)) return true;
    const attrs = getAttrString(el);
    if (/(?:logo|brand|site[-_]?name|site[-_]?title|navbar|header[-_]?title)/i.test(attrs)) {
      return true;
    }
    // 只有链接且链接指向首页根路径的通常是网站 Logo
    const a = typeof el.querySelector === 'function' ? el.querySelector('a[href]') : null;
    if (a && cleanText(a.textContent || '') === cleanText(el.textContent || '')) {
      const href = (a.getAttribute('href') || '').trim();
      if (href === '/' || href === './' || /^https?:\/\/[^/]+\/?$/i.test(href)) {
        return true;
      }
    }
    return false;
  }

  function extractTitlesAndAuthor(doc, url, indexUrl) {
    let chapterTitle = '';
    let bookTitle = '';
    let author = '';

    // 1. Meta 元数据（OpenGraph 小说协议 + 常规 author）
    bookTitle = getMetaContent(doc, [
      'meta[property="og:novel:book_name"]',
      'meta[name="og:novel:book_name"]',
      'meta[name="book_name"]'
    ]);

    author = getMetaContent(doc, [
      'meta[property="og:novel:author"]',
      'meta[name="og:novel:author"]',
      'meta[name="author"]'
    ]);

    const metaChapter = getMetaContent(doc, [
      'meta[property="og:novel:chapter_name"]',
      'meta[name="og:novel:chapter_name"]'
    ]);
    if (metaChapter) {
      chapterTitle = metaChapter;
    }

    // 2. 页面内高置信标题元素
    if (!chapterTitle && doc && typeof doc.querySelectorAll === 'function') {
      const prioritySelectors = [
        '.bookname h1',
        '.chapter-title',
        '.chapter_title',
        '#title',
        'h1.title',
        '.read_page_title h2',
        '.read_page_title h1',
        'article h1',
        'main h1',
        'h1',
        'h2'
      ];
      for (let i = 0; i < prioritySelectors.length; i += 1) {
        let els;
        try {
          els = doc.querySelectorAll(prioritySelectors[i]);
        } catch (_) {
          continue;
        }
        for (let j = 0; j < els.length; j += 1) {
          const el = els[j];
          if (isHiddenElement(el) || isLogoOrNavHeading(el)) continue;
          const text = cleanText(el.textContent || '');
          if (text.length >= 2 && text.length <= 120 && !NOISE_EXACT_RE.test(text)) {
            chapterTitle = text;
            break;
          }
        }
        if (chapterTitle) break;
      }
    }

    // 3. 从 document.title 按 _ / - / | / / 拆分辅助提取 bookTitle 和 chapterTitle
    const rawDocTitle = doc && typeof doc.title === 'string' ? cleanText(doc.title) : '';
    if (rawDocTitle) {
      const parts = rawDocTitle
        .split(/\s*[_\-|｜—/]+\s*/)
        .map((s) => cleanText(s))
        .filter((s) => s && !NOISE_EXACT_RE.test(s));

      if (parts.length > 0) {
        // 去掉末尾明显像站点名的片段（保留至少 1 段）
        const filtered = parts.slice();
        while (filtered.length > 1 && SITE_NAME_HINT_RE.test(filtered[filtered.length - 1])) {
          filtered.pop();
        }

        if (filtered.length >= 2) {
          // 找出最像章节名的片段
          let chapIdx = -1;
          if (chapterTitle) {
            chapIdx = filtered.findIndex(
              (p) => p === chapterTitle || p.includes(chapterTitle) || chapterTitle.includes(p)
            );
          }
          if (chapIdx === -1) {
            chapIdx = filtered.findIndex((p) => CHAPTER_TITLE_HINT_RE.test(p));
          }

          if (chapIdx !== -1) {
            if (!chapterTitle) chapterTitle = filtered[chapIdx];
            if (!bookTitle) {
              const other = filtered.find((_, idx) => idx !== chapIdx);
              if (other) bookTitle = other;
            }
          } else {
            if (!chapterTitle) chapterTitle = filtered[0];
            if (!bookTitle) bookTitle = filtered[1];
          }
        } else if (filtered.length === 1) {
          if (!chapterTitle) chapterTitle = filtered[0];
          if (!bookTitle && filtered[0] !== chapterTitle) {
            bookTitle = filtered[0];
          }
        }
      }
    }

    // 4. 指向 indexUrl 的链接文本兜底 bookTitle
    if (!bookTitle && indexUrl && doc && typeof doc.querySelectorAll === 'function') {
      const links = doc.querySelectorAll('a[href]');
      for (let i = 0; i < links.length; i += 1) {
        const href = normalizeUrl(links[i].getAttribute('href'), url);
        if (!href || !isSamePageUrl(href, indexUrl)) continue;
        const label = cleanText(links[i].textContent || '');
        if (label && label.length >= 2 && label.length <= 50 && !NOISE_EXACT_RE.test(label) && !INDEX_TEXT_RE.test(label)) {
          bookTitle = label;
          break;
        }
      }
    }

    // 5. 最终兜底
    if (!bookTitle) {
      try {
        const parsed = new URL(url);
        bookTitle = parsed.hostname ? parsed.hostname.replace(/^www\./i, '') : '当前文档';
      } catch (_) {
        bookTitle = '当前文档';
      }
    }
    if (!chapterTitle) {
      chapterTitle = rawDocTitle || '当前章节';
    }

    return { bookTitle, chapterTitle, author };
  }

  /**
   * 识别上一章 / 下一章 / 目录链接
   */
  function extractNavigationLinks(doc, currentUrl) {
    if (!doc || typeof doc.querySelectorAll !== 'function') {
      return { prevUrl: null, nextUrl: null, indexUrl: null };
    }

    let prevBest = { url: null, score: -1 };
    let nextBest = { url: null, score: -1 };
    let indexBest = { url: null, score: -1 };

    function consider(bucket, rawHref, score) {
      if (isInvalidHref(rawHref)) return;
      const resolved = normalizeUrl(rawHref, currentUrl);
      if (!resolved) return;
      if (!isSameOriginUrl(resolved, currentUrl)) return;
      if (isSamePageUrl(resolved, currentUrl)) return;
      if (score > bucket.score) {
        bucket.url = resolved;
        bucket.score = score;
      }
    }

    // 1. 语义 <link rel="prev|next">
    const relPrev = doc.querySelector('link[rel="prev" i], a[rel="prev" i]');
    if (relPrev) {
      consider(prevBest, relPrev.getAttribute('href'), 95);
    }
    const relNext = doc.querySelector('link[rel="next" i], a[rel="next" i]');
    if (relNext) {
      consider(nextBest, relNext.getAttribute('href'), 95);
    }

    // 2. 扫描全页 <a> 标签
    const anchors = doc.querySelectorAll('a[href]');
    for (let i = 0; i < anchors.length; i += 1) {
      const a = anchors[i];
      const hrefAttr = a.getAttribute('href');
      if (isInvalidHref(hrefAttr)) continue;

      const text = cleanText(a.textContent || '');
      const titleAttr = cleanText(a.getAttribute('title') || '');
      const attrs = getAttrString(a);
      const label = text || titleAttr;
      const labelLen = label.length;

      // 忽略超长文本链接（通常是推荐文章标题或评论链接）
      const shortEnough = labelLen > 0 && labelLen <= 16;

      // 上一章判定
      if (shortEnough && PREV_TEXT_RE.test(label)) {
        const score = PREV_STRONG_TEXT_RE.test(label) ? 100 : 75;
        consider(prevBest, hrefAttr, score);
      } else if (attrs && PREV_ATTR_RE.test(attrs) && labelLen <= 20) {
        consider(prevBest, hrefAttr, 65);
      }

      // 下一章判定
      if (shortEnough && NEXT_TEXT_RE.test(label)) {
        const score = NEXT_STRONG_TEXT_RE.test(label) ? 100 : 75;
        consider(nextBest, hrefAttr, score);
      } else if (attrs && NEXT_ATTR_RE.test(attrs) && labelLen <= 20) {
        consider(nextBest, hrefAttr, 65);
      }

      // 目录页判定
      if (shortEnough && INDEX_TEXT_RE.test(label)) {
        const score = INDEX_STRONG_TEXT_RE.test(label) ? 95 : 70;
        consider(indexBest, hrefAttr, score);
      } else if (attrs && INDEX_ATTR_RE.test(attrs) && labelLen <= 20 && !isInExcludedAncestor(a)) {
        // 避免全站顶部菜单的首页 "/" 误判为书籍目录
        const resolved = normalizeUrl(hrefAttr, currentUrl);
        if (resolved) {
          try {
            const p = new URL(resolved).pathname;
            if (p !== '/' && p !== '/index.html' && p !== '/index.php') {
              consider(indexBest, hrefAttr, 55);
            }
          } catch (_) {}
        }
      }
    }

    const indexUrl = indexBest.url || null;
    let prevUrl = prevBest.url || null;
    let nextUrl = nextBest.url || null;

    // 确保 prevUrl / nextUrl 不等于 indexUrl，且彼此不重复
    if (prevUrl && indexUrl && isSamePageUrl(prevUrl, indexUrl)) {
      prevUrl = null;
    }
    if (nextUrl && indexUrl && isSamePageUrl(nextUrl, indexUrl)) {
      nextUrl = null;
    }
    if (prevUrl && nextUrl && isSamePageUrl(prevUrl, nextUrl)) {
      nextUrl = null;
    }

    return { prevUrl, nextUrl, indexUrl };
  }

  /**
   * 计算确定性 bookId 与 chapterId：
   * 按 hostname + (indexUrl 路径或当前路径去掉最后一段) 哈希生成 bookId，
   * 确保同一本书不同章节共享同一进度与目录缓存。
   */
  function computeBookAndChapterIds(currentUrl, indexUrl) {
    let hostname = 'local';
    let bookPathKey = '/';
    let chapterPathKey = currentUrl || 'chapter';

    try {
      const cur = new URL(currentUrl);
      hostname = (cur.hostname || 'local').toLowerCase().replace(/^www\./, '');
      chapterPathKey = `${cur.pathname}${cur.search}`;

      if (indexUrl) {
        const idx = new URL(indexUrl);
        bookPathKey = idx.pathname.replace(/\/(?:index\.(?:html?|php|asp|jsp))?$/i, '/') || '/';
      } else {
        const stripped = cur.pathname.replace(/\/+$/, '');
        const lastSlash = stripped.lastIndexOf('/');
        bookPathKey = lastSlash > 0 ? stripped.slice(0, lastSlash + 1) : '/';
      }
    } catch (_) {
      // keep fallbacks
    }

    const bookId = `u_${hashString36(`${hostname}|${bookPathKey}`)}`;

    // 尝试从路径末段提取稳定可读的 chapterId，否则用短哈希
    let chapterId = '';
    try {
      const cur = new URL(currentUrl);
      const segs = cur.pathname.split('/').filter(Boolean);
      const lastSeg = segs.length > 0 ? segs[segs.length - 1] : '';
      const cleanSeg = lastSeg.replace(/\.(?:html?|php|aspx?|jsp)$/i, '');
      if (/^[a-zA-Z0-9_-]{1,32}$/.test(cleanSeg) && !cur.search) {
        chapterId = cleanSeg;
      }
    } catch (_) {}

    if (!chapterId) {
      chapterId = `c_${hashString36(chapterPathKey)}`;
    }

    return { bookId, chapterId };
  }

  // ==================== 缓存与编码解码 ====================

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

  function getCachedChapter(url) {
    if (!url || !chapterCache.has(url)) return null;
    const hit = chapterCache.get(url);
    chapterCache.delete(url);
    chapterCache.set(url, hit);
    return hit;
  }

  /**
   * 自动检测 Content-Type 与 HTML <meta charset>，兼容 UTF-8 与 GBK/GB2312/GB18030 老站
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
      const probeLen = Math.min(buffer.byteLength, 4096);
      const probeBytes = new Uint8Array(buffer, 0, probeLen);
      let headAscii = '';
      for (let i = 0; i < probeBytes.length; i += 1) {
        headAscii += String.fromCharCode(probeBytes[i]);
      }
      const metaMatch =
        headAscii.match(/<meta[^>]+charset\s*=\s*['"]?\s*([a-zA-Z0-9_\-]+)/i) ||
        headAscii.match(/<meta[^>]+content\s*=\s*['"][^'"]*charset\s*=\s*([a-zA-Z0-9_\-]+)/i);
      if (metaMatch) {
        charset = metaMatch[1].toLowerCase();
      }
    }

    let decoderLabel = 'utf-8';
    if (/^(?:gbk|gb2312|gb18030|x-gbk|gb_2312)$/i.test(charset)) {
      decoderLabel = 'gb18030';
    } else if (/^big5/i.test(charset)) {
      decoderLabel = 'big5';
    } else if (charset) {
      decoderLabel = charset;
    }

    try {
      return new TextDecoder(decoderLabel).decode(buffer);
    } catch (_) {
      return new TextDecoder('utf-8').decode(buffer);
    }
  }

  // ==================== 通用目录容器解析 ====================

  function extractChaptersFromCatalogDoc(doc, indexUrl) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];

    const CATALOG_EXCLUDE_ATTR_RE = /(?:comment|sidebar|footer|header|advert|recommend|related|popup|modal|toolbar)/i;
    const containers = doc.querySelectorAll('ul, ol, dl, div, table');
    let bestContainer = null;
    let bestUniqueCount = 0;
    let bestItems = [];

    for (let i = 0; i < containers.length; i += 1) {
      const container = containers[i];
      if (isHiddenElement(container) || isInExcludedAncestor(container)) continue;
      const attrs = getAttrString(container);
      if (attrs && CATALOG_EXCLUDE_ATTR_RE.test(attrs)) continue;

      const anchors = container.querySelectorAll('a[href]');
      if (anchors.length < 6) continue;

      const uniqueUrls = new Set();
      const items = [];

      for (let j = 0; j < anchors.length; j += 1) {
        const a = anchors[j];
        if (isHiddenElement(a)) continue;
        const hrefAttr = a.getAttribute('href');
        if (isInvalidHref(hrefAttr)) continue;

        const fullUrl = normalizeUrl(hrefAttr, indexUrl);
        if (!fullUrl) continue;
        if (!isSameOriginUrl(fullUrl, indexUrl)) continue;
        if (isSamePageUrl(fullUrl, indexUrl)) continue;

        const title = cleanText(a.textContent || '');
        if (!title || title.length < 1 || title.length > 100) continue;
        if (CATALOG_SKIP_TEXT_RE.test(title) || NOISE_EXACT_RE.test(title)) continue;

        // 排除全站首页链接
        try {
          const p = new URL(fullUrl).pathname;
          if (p === '/' || p === '/index.html' || p === '/index.php') continue;
        } catch (_) {
          continue;
        }

        uniqueUrls.add(fullUrl);
        items.push({ title, url: fullUrl });
      }

      const uniqueCount = uniqueUrls.size;
      if (uniqueCount < 6) continue;

      // 优先唯一链接最多的容器；如果与当前最佳容器数量接近且为其更紧致子容器，优先内层容器
      const isBetter =
        uniqueCount > bestUniqueCount ||
        (bestContainer &&
          typeof bestContainer.contains === 'function' &&
          bestContainer.contains(container) &&
          uniqueCount >= bestUniqueCount * 0.92);

      if (isBetter) {
        bestContainer = container;
        bestUniqueCount = uniqueCount;
        bestItems = items;
      }
    }

    if (bestItems.length === 0) return [];

    // 去除顶部“最新章节”重复区：
    // 统计每个 URL 最后一次出现的下标，若前 30 条内的某条在后方正文列表中重复出现，跳过顶部重复项
    const lastIndexByUrl = new Map();
    for (let i = 0; i < bestItems.length; i += 1) {
      lastIndexByUrl.set(bestItems[i].url, i);
    }

    const seen = new Set();
    const chapters = [];
    for (let i = 0; i < bestItems.length; i += 1) {
      const item = bestItems[i];
      const lastPos = lastIndexByUrl.get(item.url);
      if (i < 30 && lastPos !== i) {
        continue;
      }
      if (seen.has(item.url)) continue;
      seen.add(item.url);

      const ids = computeBookAndChapterIds(item.url, indexUrl);
      chapters.push({
        id: ids.chapterId,
        title: item.title,
        url: item.url,
        index: chapters.length
      });

      if (chapters.length >= MAX_CATALOG_CHAPTERS) break;
    }

    return chapters;
  }

  function makeEmptyCatalog(bookId) {
    return {
      bookId: String(bookId || ''),
      total: 0,
      totalPages: 1,
      loadedPages: 1,
      chapters: []
    };
  }

  // ==================== 对外公开 API ====================

  const UniversalAdapter = {
    name: 'universal',

    /**
     * 判断给定页面是否为可阅读正文页（支持自动模式与强制模式）
     */
    isChapterPage(url, doc, options) {
      const opts = options || {};
      const targetUrl = url || (typeof location !== 'undefined' ? location.href : '');
      const targetDoc = doc || (typeof document !== 'undefined' ? document : null);

      if (!isAllowedProtocol(targetUrl)) return false;
      if (!targetDoc || typeof targetDoc.querySelectorAll !== 'function') return false;

      const best = findBestContentCandidate(targetDoc);

      if (opts.force === true) {
        if (best && best.textLen >= FORCE_MIN_TEXT_LEN) return true;
        const fallback = extractFallbackParagraphs(targetDoc);
        return countWords(fallback) >= FORCE_MIN_TEXT_LEN;
      }

      if (!best) return false;

      const meetsLength = best.textLen >= AUTO_MIN_TEXT_LEN;
      const meetsDensity = best.linkDensity < AUTO_MAX_LINK_DENSITY;
      const meetsStructure = best.paragraphCount >= 3 || best.sentencePuncCount >= 5;

      return meetsLength && meetsDensity && meetsStructure;
    },

    /**
     * 解析任意 HTML 文档为标准化章节对象
     */
    parseChapterDocument(doc, url) {
      const normalizedUrl = normalizeUrl(url) || String(url || '');
      const nav = extractNavigationLinks(doc, normalizedUrl);
      const titles = extractTitlesAndAuthor(doc, normalizedUrl, nav.indexUrl);
      const ids = computeBookAndChapterIds(normalizedUrl, nav.indexUrl);

      const best = findBestContentCandidate(doc);
      let paragraphs = best && Array.isArray(best.paragraphs) ? best.paragraphs.slice() : [];
      let wordCount = countWords(paragraphs);

      // 若最佳容器提取字数很少，降级扫描全页有实质内容的 <p> 标签，绝不空屏
      if (wordCount < FORCE_MIN_TEXT_LEN) {
        const fallback = extractFallbackParagraphs(doc);
        const fallbackWords = countWords(fallback);
        if (fallbackWords > wordCount) {
          paragraphs = fallback;
          wordCount = fallbackWords;
        }
      }

      return {
        bookId: ids.bookId,
        chapterId: ids.chapterId,
        bookTitle: titles.bookTitle,
        author: titles.author,
        chapterTitle: titles.chapterTitle,
        url: normalizedUrl,
        indexUrl: nav.indexUrl,
        prevUrl: nav.prevUrl,
        nextUrl: nav.nextUrl,
        paragraphs,
        wordCount
      };
    },

    /**
     * 提取当前页面章节并写入缓存
     */
    extractCurrentChapter(options) {
      void options;
      const currentUrl = typeof location !== 'undefined' ? location.href : '';
      const data = this.parseChapterDocument(document, currentUrl);
      if (data.url && data.paragraphs.length > 0) {
        cacheChapter(data.url, data);
      }
      return data;
    },

    /**
     * 带 LRU 缓存（容量 25）与自动字符集识别的同源章节拉取
     */
    async fetchChapter(url) {
      const normalizedUrl = normalizeUrl(url);
      if (!normalizedUrl) {
        throw new Error('Invalid chapter URL');
      }

      const currentHref = typeof location !== 'undefined' ? location.href : '';
      if (currentHref && isAllowedProtocol(currentHref) && !isSameOriginUrl(normalizedUrl, currentHref)) {
        throw new Error(`Cross-origin chapter fetch blocked: ${normalizedUrl}`);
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
        const parsed = UniversalAdapter.parseChapterDocument(doc, normalizedUrl);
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
     * 静默预加载指定章节到缓存，失败不抛错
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
     * 通用目录拉取与解析（按 bookId 缓存，失败优雅降级为空目录）
     */
    async fetchBookCatalog(bookId, indexUrl) {
      const key = String(bookId || '');
      if (key && catalogCache.has(key)) {
        const cached = catalogCache.get(key);
        return Object.assign({}, cached, { chapters: cached.chapters.slice() });
      }
      if (key && inflightCatalogs.has(key)) {
        return inflightCatalogs.get(key);
      }

      const normalizedIndex = normalizeUrl(indexUrl);
      const currentHref = typeof location !== 'undefined' ? location.href : '';
      if (!normalizedIndex || (currentHref && isAllowedProtocol(currentHref) && !isSameOriginUrl(normalizedIndex, currentHref))) {
        return makeEmptyCatalog(key);
      }

      const loadPromise = (async () => {
        try {
          const res = await fetch(normalizedIndex, { credentials: 'same-origin' });
          if (!res.ok) {
            return makeEmptyCatalog(key);
          }
          const html = await decodeHtmlResponse(res);
          const parser = new DOMParser();
          const doc = parser.parseFromString(html, 'text/html');
          const chapters = extractChaptersFromCatalogDoc(doc, normalizedIndex);
          const snapshot = {
            bookId: key,
            total: chapters.length,
            totalPages: 1,
            loadedPages: 1,
            chapters
          };
          if (key) {
            catalogCache.set(key, snapshot);
          }
          return Object.assign({}, snapshot, { chapters: chapters.slice() });
        } catch (_) {
          return makeEmptyCatalog(key);
        }
      })();

      if (key) {
        inflightCatalogs.set(key, loadPromise);
      }
      try {
        return await loadPromise;
      } finally {
        if (key) {
          inflightCatalogs.delete(key);
        }
      }
    },

    /**
     * 兼容 NunubookAdapter 的目录辅助接口
     */
    async loadAllRemainingCatalog(bookId) {
      const key = String(bookId || '');
      const cached = catalogCache.get(key);
      if (cached) {
        return Object.assign({}, cached, { chapters: cached.chapters.slice() });
      }
      return makeEmptyCatalog(key);
    },

    getCachedCatalog(bookId) {
      const cached = catalogCache.get(String(bookId || ''));
      return cached ? Object.assign({}, cached, { chapters: cached.chapters.slice() }) : null;
    }
  };

  NS.UniversalAdapter = UniversalAdapter;
})(typeof globalThis !== 'undefined' ? globalThis : window);
