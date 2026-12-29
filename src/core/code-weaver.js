/**
 * CodeRead IDE — 代码伪装编织引擎 (CodeWeaver)
 * 挂载到 window.__IDE_READER__.CodeWeaver
 *
 * 职责：
 * 1. 将小说章节编织为极度逼真的生产级 TypeScript / Python / Java / Go 代码文件，
 *    同时保持小说正文排版清晰、折行优雅、阅读舒适。
 * 2. 支持 comfort（舒适阅读）与 stealth（深度混排，将引号对话自然编织为日志/事件调用）双模式，
 *    以及 low / medium / high 三档穿插假代码密度与真实代码折叠组 (foldGroups)。
 * 3. 提供 generateBossCode(languageId) 生成 95~120 行纯英文零小说内容的老板键伪装代码。
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  // ==================== 确定性哈希与伪随机数 ====================

  function hashString(str) {
    let h = 2166136261 >>> 0;
    const input = String(str || '');
    for (let i = 0; i < input.length; i += 1) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function createRng(seed) {
    let state = (seed >>> 0) || 0x9e3779b9;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function randInt(rng, min, max) {
    return min + Math.floor(rng() * (max - min + 1));
  }

  function pad2(n) {
    const v = Math.max(1, Number(n) || 1);
    return v < 10 ? `0${v}` : String(v);
  }

  // ==================== 语言元数据辅助 ====================

  function getLanguageMeta(languageId) {
    const list = NS.LANGUAGES_META || [];
    return (
      list.find((l) => l.id === languageId) ||
      list[0] || {
        id: 'typescript',
        name: 'TypeScript',
        ext: '.ts',
        projectName: 'atlas-order-service',
        folderPrefix: 'src/services/pipeline',
        fileBaseNames: ['orderDispatcher']
      }
    );
  }

  function deriveChapterIndex(chapterData) {
    if (chapterData && Number.isInteger(chapterData.chapterIndex) && chapterData.chapterIndex >= 0) {
      return chapterData.chapterIndex;
    }
    const title = (chapterData && chapterData.chapterTitle) || '';
    const numMatch = title.match(/第?\s*(\d+)\s*[章节节回卷集部]?/);
    if (numMatch) {
      const parsed = parseInt(numMatch[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed - 1;
    }
    const fallbackKey = (chapterData && (chapterData.chapterId || chapterData.url || title)) || '0';
    return hashString(fallbackKey) % 24;
  }

  // ==================== 视觉宽度与优雅智能折行 ====================

  const BREAK_AFTER_STRONG = new Set(['。', '！', '？', '；', '…', '!', '?']);
  const BREAK_AFTER_SOFT = new Set(['，', '、', '：', '”', '」', '』', '）', '】', ',', ';', '.', ')', ']']);
  const NO_LINE_START = new Set([
    '，', '。', '！', '？', '；', '：', '、', '”', '’', '」', '』', '）', '】', '》', '…',
    ',', '.', '!', '?', ';', ':', ')', ']', '}'
  ]);
  const NO_LINE_END = new Set(['“', '‘', '「', '『', '（', '【', '《', '(', '[']);

  function charVisualWidth(ch) {
    const code = ch.charCodeAt(0);
    // 常见全角符号与 CJK 区域按 2 单位计算，ASCII 按 1 单位
    if (code >= 0x2e80 || (code >= 0x2018 && code <= 0x203b) || code === 0x3000) {
      return 2;
    }
    return 1;
  }

  function stringVisualWidth(str) {
    let w = 0;
    for (let i = 0; i < str.length; i += 1) {
      w += charVisualWidth(str[i]);
    }
    return w;
  }

  /**
   * 按目标视觉宽度（默认 92 单位，约 46 个汉字）智能折行，遵循中文标点避头尾规则
   */
  function wrapNovelText(text, maxWidth) {
    const target = Math.max(48, maxWidth || 92);
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];
    if (stringVisualWidth(cleaned) <= target) return [cleaned];

    const lines = [];
    let pos = 0;
    const len = cleaned.length;

    while (pos < len) {
      // 跳过行首残留空格
      while (pos < len && cleaned[pos] === ' ') pos += 1;
      if (pos >= len) break;

      let width = 0;
      let cursor = pos;
      let bestStrong = -1;
      let bestSoft = -1;
      let bestSpace = -1;
      const minBreakWidth = Math.floor(target * 0.62);

      while (cursor < len) {
        const ch = cleaned[cursor];
        const cw = charVisualWidth(ch);
        if (width + cw > target) break;

        width += cw;
        cursor += 1;

        if (width >= minBreakWidth && cursor < len) {
          const nextCh = cleaned[cursor];
          if (!NO_LINE_START.has(nextCh)) {
            if (BREAK_AFTER_STRONG.has(ch)) {
              bestStrong = cursor;
            } else if (BREAK_AFTER_SOFT.has(ch)) {
              bestSoft = cursor;
            } else if (ch === ' ') {
              bestSpace = cursor;
            }
          }
        }
      }

      if (cursor >= len) {
        lines.push(cleaned.slice(pos).trim());
        break;
      }

      let breakAt = cursor;
      if (bestStrong > pos) {
        breakAt = bestStrong;
      } else if (bestSoft > pos) {
        breakAt = bestSoft;
      } else if (bestSpace > pos) {
        breakAt = bestSpace;
      } else {
        // 避行首标点：若下一字符不能放行首，优先往后多吞 1 个标点（宽度略超 2 单位也可接受）
        if (breakAt < len && NO_LINE_START.has(cleaned[breakAt])) {
          breakAt += 1;
        }
        // 避行尾孤立开引号
        if (breakAt > pos + 4 && NO_LINE_END.has(cleaned[breakAt - 1])) {
          breakAt -= 1;
        }
        // 避免把连续英文单词拦腰截断
        if (
          breakAt < len &&
          /[a-zA-Z0-9]/.test(cleaned[breakAt - 1]) &&
          /[a-zA-Z0-9]/.test(cleaned[breakAt])
        ) {
          let back = breakAt - 1;
          while (back > pos + 6 && /[a-zA-Z0-9]/.test(cleaned[back])) {
            back -= 1;
          }
          if (back > pos + 6 && !/[a-zA-Z0-9]/.test(cleaned[back])) {
            breakAt = back + 1;
          }
        }
      }

      if (breakAt <= pos) breakAt = Math.min(len, pos + 1);
      const piece = cleaned.slice(pos, breakAt).trim();
      if (piece) lines.push(piece);
      pos = breakAt;
    }

    return lines;
  }

  // ==================== 多语言轻量高精度词法分词器 ====================

  const LANG_KEYWORDS = {
    typescript: new Set([
      'import', 'export', 'from', 'as', 'default', 'type', 'interface', 'class', 'extends',
      'implements', 'constructor', 'public', 'private', 'protected', 'readonly', 'static',
      'async', 'await', 'function', 'const', 'let', 'var', 'return', 'if', 'else', 'for',
      'of', 'in', 'while', 'switch', 'case', 'break', 'continue', 'try', 'catch', 'finally',
      'throw', 'new', 'typeof', 'keyof', 'void', 'null', 'undefined', 'true', 'false', 'this'
    ]),
    python: new Set([
      'import', 'from', 'as', 'def', 'async', 'await', 'class', 'return', 'yield', 'if',
      'elif', 'else', 'for', 'in', 'while', 'try', 'except', 'finally', 'raise', 'with',
      'pass', 'break', 'continue', 'and', 'or', 'not', 'is', 'lambda', 'None', 'True',
      'False', 'self', 'cls'
    ]),
    java: new Set([
      'package', 'import', 'public', 'private', 'protected', 'class', 'interface', 'record',
      'extends', 'implements', 'final', 'static', 'void', 'return', 'if', 'else', 'for',
      'while', 'switch', 'case', 'default', 'break', 'continue', 'try', 'catch', 'finally',
      'throw', 'throws', 'new', 'this', 'super', 'var', 'null', 'true', 'false', 'synchronized'
    ]),
    go: new Set([
      'package', 'import', 'type', 'struct', 'interface', 'func', 'var', 'const', 'return',
      'if', 'else', 'for', 'range', 'switch', 'case', 'default', 'break', 'continue', 'defer',
      'go', 'select', 'chan', 'map', 'make', 'len', 'cap', 'append', 'new', 'nil', 'true', 'false'
    ])
  };

  const LANG_TYPES = {
    typescript: new Set([
      'string', 'number', 'boolean', 'unknown', 'any', 'never', 'Record', 'Promise', 'Map',
      'Set', 'Array', 'Partial', 'Readonly', 'Date', 'Error', 'AbortSignal'
    ]),
    python: new Set([
      'str', 'int', 'float', 'bool', 'bytes', 'dict', 'list', 'set', 'tuple', 'Any',
      'Optional', 'Sequence', 'Mapping', 'Callable', 'Awaitable', 'dataclass'
    ]),
    java: new Set([
      'int', 'long', 'double', 'float', 'boolean', 'byte', 'char', 'short', 'String',
      'Integer', 'Long', 'Boolean', 'Object', 'List', 'Map', 'Set', 'Optional', 'Duration',
      'Instant', 'BigDecimal', 'CompletableFuture', 'UUID', 'Exception', 'RuntimeException'
    ]),
    go: new Set([
      'string', 'int', 'int32', 'int64', 'uint', 'uint32', 'uint64', 'float64', 'bool',
      'byte', 'rune', 'error', 'any', 'Context', 'Duration', 'Time', 'Mutex', 'WaitGroup'
    ])
  };

  const MULTI_CHAR_OPS = [
    '===', '!==', '>>>', '...', '=>', ':=', '<-', '->', '&&', '||', '<=', '>=',
    '==', '!=', '+=', '-=', '*=', '/=', '??', '?.', '::', '<<', '>>'
  ];
  const SINGLE_CHAR_OPS = new Set(['=', '+', '-', '*', '/', '%', '!', '<', '>', '&', '|', '^', '~', '?', ':']);
  const PUNC_CHARS = new Set(['(', ')', '{', '}', '[', ']', ',', ';', '.']);

  /**
   * 将一行真实代码切分为带类型的 tokens
   */
  function tokenizeCodeLine(line, language) {
    const tokens = [];
    if (!line) return tokens;

    const kwSet = LANG_KEYWORDS[language] || LANG_KEYWORDS.typescript;
    const typeSet = LANG_TYPES[language] || LANG_TYPES.typescript;
    const isPy = language === 'python';

    let i = 0;
    const n = line.length;
    let prevNonSpace = '';

    function pushToken(type, text) {
      if (!text) return;
      if (tokens.length > 0 && tokens[tokens.length - 1].type === type) {
        tokens[tokens.length - 1].text += text;
      } else {
        tokens.push({ type, text });
      }
    }

    while (i < n) {
      const ch = line[i];

      // 空白
      if (ch === ' ' || ch === '\t') {
        let j = i + 1;
        while (j < n && (line[j] === ' ' || line[j] === '\t')) j += 1;
        pushToken('plain', line.slice(i, j));
        i = j;
        continue;
      }

      // 行尾注释
      if ((isPy && ch === '#') || (!isPy && ch === '/' && line[i + 1] === '/')) {
        pushToken('comment', line.slice(i));
        break;
      }

      // 块注释（单行内）
      if (!isPy && ch === '/' && line[i + 1] === '*') {
        const end = line.indexOf('*/', i + 2);
        const sliceEnd = end === -1 ? n : end + 2;
        pushToken('comment', line.slice(i, sliceEnd));
        i = sliceEnd;
        continue;
      }

      // Python f-string / r-string / b-string 前缀 + 引号
      if (
        isPy &&
        (ch === 'f' || ch === 'r' || ch === 'b') &&
        (line[i + 1] === '"' || line[i + 1] === "'")
      ) {
        const quote = line[i + 1];
        let j = i + 2;
        while (j < n) {
          if (line[j] === '\\' && j + 1 < n) {
            j += 2;
            continue;
          }
          if (line[j] === quote) {
            j += 1;
            break;
          }
          j += 1;
        }
        pushToken('str', line.slice(i, j));
        prevNonSpace = 'str';
        i = j;
        continue;
      }

      // 字符串字面量
      if (ch === '"' || ch === "'" || ch === '`') {
        const quote = ch;
        let j = i + 1;
        while (j < n) {
          if (line[j] === '\\' && quote !== '`' && j + 1 < n) {
            j += 2;
            continue;
          }
          if (line[j] === quote) {
            j += 1;
            break;
          }
          j += 1;
        }
        pushToken('str', line.slice(i, j));
        prevNonSpace = 'str';
        i = j;
        continue;
      }

      // 注解 / 装饰器 (@Override / @dataclass)
      if (ch === '@' && /[a-zA-Z_]/.test(line[i + 1] || '')) {
        let j = i + 1;
        while (j < n && /[a-zA-Z0-9_.]/.test(line[j])) j += 1;
        pushToken('doc-tag', line.slice(i, j));
        prevNonSpace = '@';
        i = j;
        continue;
      }

      // 数字
      if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_$]/.test(line[i - 1]))) {
        let j = i + 1;
        while (j < n && /[0-9a-fA-FxXoObB._eE]/.test(line[j])) j += 1;
        if (j < n && (line[j] === 'L' || line[j] === 'n' || line[j] === 'f')) j += 1;
        pushToken('num', line.slice(i, j));
        prevNonSpace = 'num';
        i = j;
        continue;
      }

      // 标识符
      if (/[a-zA-Z_$]/.test(ch)) {
        let j = i + 1;
        while (j < n && /[a-zA-Z0-9_$]/.test(line[j])) j += 1;
        const word = line.slice(i, j);
        // 向前看是否紧跟 '('
        let k = j;
        while (k < n && line[k] === ' ') k += 1;
        const followedByParen = line[k] === '(';

        let tokType = 'var';
        if (kwSet.has(word)) {
          tokType = 'kw';
        } else if (typeSet.has(word)) {
          tokType = 'type';
        } else if (followedByParen) {
          tokType = /^[A-Z]/.test(word) && language !== 'go' ? 'type' : 'fn';
        } else if (prevNonSpace === '.') {
          tokType = 'prop';
        } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word) && !/^[A-Z0-9_]+$/.test(word)) {
          tokType = 'type';
        }

        pushToken(tokType, word);
        prevNonSpace = word;
        i = j;
        continue;
      }

      // 多字符运算符
      let matchedOp = '';
      for (let m = 0; m < MULTI_CHAR_OPS.length; m += 1) {
        const op = MULTI_CHAR_OPS[m];
        if (line.startsWith(op, i)) {
          matchedOp = op;
          break;
        }
      }
      if (matchedOp) {
        pushToken('op', matchedOp);
        prevNonSpace = matchedOp;
        i += matchedOp.length;
        continue;
      }

      // 单字符运算符
      if (SINGLE_CHAR_OPS.has(ch)) {
        pushToken('op', ch);
        prevNonSpace = ch;
        i += 1;
        continue;
      }

      // 标点
      if (PUNC_CHARS.has(ch)) {
        pushToken('punc', ch);
        prevNonSpace = ch;
        i += 1;
        continue;
      }

      pushToken('plain', ch);
      prevNonSpace = ch;
      i += 1;
    }

    return tokens;
  }

  /**
   * 计算一行缩进层级 (0..4)
   */
  function detectIndentLevel(rawLine, language) {
    const spacesMatch = rawLine.match(/^(\s*)/);
    const ws = spacesMatch ? spacesMatch[1] : '';
    let spaces = 0;
    for (let i = 0; i < ws.length; i += 1) {
      spaces += ws[i] === '\t' ? 4 : 1;
    }
    const unit = language === 'typescript' ? 2 : 4;
    return Math.min(4, Math.floor(spaces / unit));
  }

  // ==================== 行构建器（自动管理行号与折叠块） ====================

  function createDocumentBuilder(language) {
    const lines = [];
    const foldGroups = {};
    let foldCounter = 0;

    function nextFoldId(prefix) {
      foldCounter += 1;
      return `${prefix}_${foldCounter}`;
    }

    function addLine(opts) {
      const lineNumber = lines.length + 1;
      const entry = {
        lineNumber,
        kind: opts.kind || 'code',
        indent: Math.max(0, Math.min(4, opts.indent || 0)),
        tokens: opts.tokens || []
      };
      if (opts.foldStart) entry.foldStart = true;
      if (opts.foldGroupId) entry.foldGroupId = opts.foldGroupId;
      if (typeof opts.paragraphIndex === 'number') entry.paragraphIndex = opts.paragraphIndex;
      lines.push(entry);
      return lineNumber;
    }

    function addBlank(indent) {
      return addLine({ kind: 'blank', indent: indent || 0, tokens: [] });
    }

    function addCodeLine(rawLine, kind) {
      if (!rawLine || !rawLine.trim()) {
        return addBlank(0);
      }
      return addLine({
        kind: kind || 'code',
        indent: detectIndentLevel(rawLine, language),
        tokens: tokenizeCodeLine(rawLine, language)
      });
    }

    function addCodeBlock(rawLines, foldPrefix, foldSummary, kind) {
      if (!rawLines || rawLines.length === 0) return null;
      const startLine = lines.length + 1;
      for (let i = 0; i < rawLines.length; i += 1) {
        addCodeLine(rawLines[i], kind || 'code');
      }
      const endLine = lines.length;
      if (foldPrefix && endLine > startLine) {
        const groupId = nextFoldId(foldPrefix);
        lines[startLine - 1].foldStart = true;
        lines[startLine - 1].foldGroupId = groupId;
        foldGroups[groupId] = {
          startLine,
          endLine,
          summary: foldSummary || `${endLine - startLine + 1} lines`
        };
        return groupId;
      }
      return null;
    }

    function registerFoldRange(startLine, endLine, prefix, summary) {
      if (endLine <= startLine || startLine < 1 || endLine > lines.length) return null;
      const groupId = nextFoldId(prefix);
      // 仅当起始行尚未挂载 foldGroupId 时挂载，避免覆盖子块
      if (!lines[startLine - 1].foldGroupId) {
        lines[startLine - 1].foldStart = true;
        lines[startLine - 1].foldGroupId = groupId;
      }
      foldGroups[groupId] = {
        startLine,
        endLine,
        summary: summary || `${endLine - startLine + 1} lines`
      };
      return groupId;
    }

    return {
      lines,
      foldGroups,
      addLine,
      addBlank,
      addCodeLine,
      addCodeBlock,
      registerFoldRange,
      currentLineNumber() {
        return lines.length;
      }
    };
  }

  // ==================== 4 种语言的逼真业务片段池（每种 12 套，含多档行数） ====================

  const SNIPPET_POOLS = {
    typescript: [
      {
        summary: 'validate payload & tenant quota',
        compact: [
          '  if (!ctx.tenantId || payload.items.length === 0) {',
          '    throw new ValidationError("ERR_EMPTY_DISPATCH_BATCH");',
          '  }'
        ],
        standard: [
          '  const quota = await quotaGuard.check(ctx.tenantId, payload.items.length);',
          '  if (!quota.allowed) {',
          '    metrics.increment("dispatch.quota_rejected", { tenant: ctx.tenantId });',
          '    throw new RateLimitError(`Quota exceeded: ${quota.remaining} left`);',
          '  }'
        ],
        extended: [
          '  const quota = await quotaGuard.check(ctx.tenantId, payload.items.length);',
          '  if (!quota.allowed || payload.priority < 0) {',
          '    metrics.increment("dispatch.quota_rejected", { tenant: ctx.tenantId });',
          '    auditLog.warn({ traceId: ctx.traceId, remaining: quota.remaining });',
          '    throw new RateLimitError(`Quota exceeded: ${quota.remaining} left`);',
          '  }'
        ]
      },
      {
        summary: 'lookup distributed idempotency cache',
        compact: [
          '  const cached = await redisCache.get<DispatchReceipt>(idempotencyKey);',
          '  if (cached && cached.status === "COMMITTED") return cached;'
        ],
        standard: [
          '  const cached = await redisCache.get<DispatchReceipt>(idempotencyKey);',
          '  if (cached && cached.status === "COMMITTED") {',
          '    metrics.increment("dispatch.idempotency_hit");',
          '    return cached;',
          '  }'
        ],
        extended: [
          '  const cacheStart = performance.now();',
          '  const cached = await redisCache.get<DispatchReceipt>(idempotencyKey);',
          '  metrics.timing("dispatch.cache_lookup_ms", performance.now() - cacheStart);',
          '  if (cached && cached.status === "COMMITTED") {',
          '    return { ...cached, replayed: true };',
          '  }'
        ]
      },
      {
        summary: 'acquire shard lease with ttl',
        compact: [
          '  const lease = await lockManager.acquire(shardKey, 3500);',
          '  if (!lease.acquired) throw new ConflictError("SHARD_LOCK_BUSY");'
        ],
        standard: [
          '  const lease = await lockManager.acquire(shardKey, { ttlMs: 3500, retries: 2 });',
          '  if (!lease.acquired) {',
          '    metrics.increment("lock.contention", { shard: shardKey });',
          '    throw new ConflictError("SHARD_LOCK_BUSY");',
          '  }'
        ],
        extended: [
          '  const lease = await lockManager.acquire(shardKey, { ttlMs: 3500, retries: 2 });',
          '  if (!lease.acquired) {',
          '    metrics.increment("lock.contention", { shard: shardKey });',
          '    await backoffJitter(120, ctx.signal);',
          '    throw new ConflictError(`Shard busy: ${shardKey}`);',
          '  }'
        ]
      },
      {
        summary: 'reconcile ledger checksum',
        compact: [
          '  const digest = computeSha256(payload.entries);',
          '  if (digest !== payload.expectedDigest) throw new IntegrityError("DIGEST_MISMATCH");'
        ],
        standard: [
          '  const digest = computeSha256(payload.entries);',
          '  if (digest !== payload.expectedDigest) {',
          '    metrics.increment("ledger.integrity_failure");',
          '    throw new IntegrityError(`Checksum mismatch on ${ctx.traceId}`);',
          '  }'
        ],
        extended: [
          '  const digest = computeSha256(payload.entries);',
          '  if (digest !== payload.expectedDigest) {',
          '    metrics.increment("ledger.integrity_failure", { region: ctx.region });',
          '    await deadLetterQueue.publish({ traceId: ctx.traceId, digest });',
          '    throw new IntegrityError(`Checksum mismatch on ${ctx.traceId}`);',
          '  }'
        ]
      },
      {
        summary: 'transition workflow state machine',
        compact: [
          '  const nextState = transitionState(snapshot.status, "PROCESSING");',
          '  await stateStore.compareAndSwap(snapshot.id, snapshot.version, nextState);'
        ],
        standard: [
          '  const nextState = transitionState(snapshot.status, "PROCESSING");',
          '  const updated = await stateStore.compareAndSwap(snapshot.id, snapshot.version, nextState);',
          '  if (!updated) {',
          '    throw new OptimisticLockError(`Stale version ${snapshot.version}`);',
          '  }'
        ],
        extended: [
          '  const nextState = transitionState(snapshot.status, "PROCESSING");',
          '  const updated = await stateStore.compareAndSwap(snapshot.id, snapshot.version, nextState);',
          '  if (!updated) {',
          '    metrics.increment("state.cas_conflict", { entity: snapshot.id });',
          '    throw new OptimisticLockError(`Stale version ${snapshot.version}`);',
          '  }',
          '  snapshot.version += 1;'
        ]
      },
      {
        summary: 'fan-out async worker batch',
        compact: [
          '  const settled = await Promise.allSettled(chunks.map((c) => workerPool.submit(c)));',
          '  const failedCount = settled.filter((r) => r.status === "rejected").length;'
        ],
        standard: [
          '  const settled = await Promise.allSettled(',
          '    chunks.map((chunk) => workerPool.submit(chunk, { signal: ctx.signal }))',
          '  );',
          '  const failedCount = settled.filter((r) => r.status === "rejected").length;',
          '  metrics.gauge("dispatch.chunk_failures", failedCount);'
        ],
        extended: [
          '  const settled = await Promise.allSettled(',
          '    chunks.map((chunk) => workerPool.submit(chunk, { signal: ctx.signal }))',
          '  );',
          '  const failures = settled.filter((r) => r.status === "rejected");',
          '  if (failures.length > 0) {',
          '    metrics.gauge("dispatch.chunk_failures", failures.length);',
          '  }'
        ]
      },
      {
        summary: 'evaluate circuit breaker & upstream health',
        compact: [
          '  if (circuitBreaker.isOpen(upstreamRoute)) {',
          '    return fallbackRouter.routeDegraded(payload, ctx);',
          '  }'
        ],
        standard: [
          '  if (circuitBreaker.isOpen(upstreamRoute)) {',
          '    metrics.increment("upstream.circuit_open", { route: upstreamRoute });',
          '    return fallbackRouter.routeDegraded(payload, ctx);',
          '  }'
        ],
        extended: [
          '  if (circuitBreaker.isOpen(upstreamRoute)) {',
          '    metrics.increment("upstream.circuit_open", { route: upstreamRoute });',
          '    const degraded = await fallbackRouter.routeDegraded(payload, ctx);',
          '    if (degraded.accepted) return degraded;',
          '    throw new UpstreamUnavailableError(upstreamRoute);',
          '  }'
        ]
      },
      {
        summary: 'retry transient RPC with jitter',
        compact: [
          '  const rpcResult = await withRetry(() => gatewayClient.commit(batchReq), {',
          '    maxAttempts: 3, baseDelayMs: 80',
          '  });'
        ],
        standard: [
          '  const rpcResult = await withRetry(',
          '    () => gatewayClient.commit(batchReq, { timeoutMs: 1800 }),',
          '    { maxAttempts: 3, baseDelayMs: 80, retryOn: isTransientRpcError }',
          '  );'
        ],
        extended: [
          '  const rpcResult = await withRetry(',
          '    () => gatewayClient.commit(batchReq, { timeoutMs: 1800 }),',
          '    { maxAttempts: 3, baseDelayMs: 80, retryOn: isTransientRpcError }',
          '  );',
          '  if (!rpcResult.acknowledged) {',
          '    throw new GatewayAckError(rpcResult.errorCode);',
          '  }'
        ]
      },
      {
        summary: 'emit telemetry latency histogram',
        compact: [
          '  const elapsedMs = Math.round(performance.now() - stageStartedAt);',
          '  metrics.histogram("pipeline.stage_latency_ms", elapsedMs, { region: ctx.region });'
        ],
        standard: [
          '  const elapsedMs = Math.round(performance.now() - stageStartedAt);',
          '  metrics.histogram("pipeline.stage_latency_ms", elapsedMs, {',
          '    region: ctx.region,',
          '    tier: payload.tier',
          '  });'
        ],
        extended: [
          '  const elapsedMs = Math.round(performance.now() - stageStartedAt);',
          '  metrics.histogram("pipeline.stage_latency_ms", elapsedMs, {',
          '    region: ctx.region,',
          '    tier: payload.tier',
          '  });',
          '  if (elapsedMs > SLA_BUDGET_MS) span.setAttribute("sla.breached", true);'
        ]
      },
      {
        summary: 'normalize feature flags & routing overrides',
        compact: [
          '  const flags = featureResolver.snapshot(ctx.tenantId);',
          '  const batchCap = flags.enableFastPath ? 256 : DEFAULT_BATCH_CAP;'
        ],
        standard: [
          '  const flags = featureResolver.snapshot(ctx.tenantId);',
          '  const batchCap = flags.enableFastPath ? 256 : DEFAULT_BATCH_CAP;',
          '  const routingWeight = clampNumber(flags.canaryWeight ?? 0, 0, 100);',
          '  span.setAttribute("routing.weight", routingWeight);'
        ],
        extended: [
          '  const flags = featureResolver.snapshot(ctx.tenantId);',
          '  const batchCap = flags.enableFastPath ? 256 : DEFAULT_BATCH_CAP;',
          '  const routingWeight = clampNumber(flags.canaryWeight ?? 0, 0, 100);',
          '  if (flags.shadowMirrorEnabled) {',
          '    shadowTap.mirrorAsync(payload, routingWeight);',
          '  }'
        ]
      },
      {
        summary: 'persist outbox domain event',
        compact: [
          '  await outboxRepo.append({',
          '    aggregateId: snapshot.id, topic: "orders.reconciled", version: snapshot.version',
          '  });'
        ],
        standard: [
          '  await outboxRepo.append({',
          '    aggregateId: snapshot.id,',
          '    topic: "orders.reconciled",',
          '    occurredAt: Date.now(),',
          '    version: snapshot.version',
          '  });'
        ],
        extended: [
          '  const eventEnvelope = buildOutboxEnvelope(snapshot, ctx.traceId);',
          '  await outboxRepo.append({',
          '    ...eventEnvelope,',
          '    topic: "orders.reconciled",',
          '    partitionKey: ctx.tenantId',
          '  });',
          '  metrics.increment("outbox.appended");'
        ]
      },
      {
        summary: 'refresh local hot-key cache',
        compact: [
          '  hotKeyLru.set(cacheKey, { checksum: snapshot.checksum, updatedAt: Date.now() });',
          '  span.addEvent("cache.warmed");'
        ],
        standard: [
          '  hotKeyLru.set(cacheKey, {',
          '    checksum: snapshot.checksum,',
          '    updatedAt: Date.now()',
          '  });',
          '  span.addEvent("cache.warmed", { size: hotKeyLru.size });'
        ],
        extended: [
          '  if (hotKeyLru.size >= MAX_HOT_CACHE_ENTRIES) {',
          '    hotKeyLru.evictExpired(Date.now() - HOT_CACHE_TTL_MS);',
          '  }',
          '  hotKeyLru.set(cacheKey, { checksum: snapshot.checksum, updatedAt: Date.now() });',
          '  span.addEvent("cache.warmed", { size: hotKeyLru.size });'
        ]
      }
    ],

    python: [
      {
        summary: 'validate batch schema & window bounds',
        compact: [
          '    if not records or ctx.window_ms <= 0:',
          '        raise ValueError("empty_feature_batch")'
        ],
        standard: [
          '    if not records or ctx.window_ms <= 0:',
          '        metrics.incr("worker.invalid_batch", tenant=ctx.tenant_id)',
          '        raise ValueError(f"invalid batch for tenant={ctx.tenant_id}")'
        ],
        extended: [
          '    if not records or ctx.window_ms <= 0:',
          '        metrics.incr("worker.invalid_batch", tenant=ctx.tenant_id)',
          '        logger.warning("skipping empty batch", extra={"trace_id": ctx.trace_id})',
          '        return BatchResult(status="skipped", processed=0)'
        ]
      },
      {
        summary: 'probe redis feature store cache',
        compact: [
          '    cached = await feature_cache.get(cache_key)',
          '    if cached is not None: return cached'
        ],
        standard: [
          '    cached = await feature_cache.get(cache_key)',
          '    if cached is not None:',
          '        metrics.incr("feature_cache.hit", namespace=ctx.namespace)',
          '        return cached'
        ],
        extended: [
          '    t0 = time.perf_counter()',
          '    cached = await feature_cache.get(cache_key)',
          '    metrics.timing("feature_cache.ms", (time.perf_counter() - t0) * 1000.0)',
          '    if cached is not None:',
          '        metrics.incr("feature_cache.hit")',
          '        return cached'
        ]
      },
      {
        summary: 'acquire distributed checkpoint lease',
        compact: [
          '    lease = await coordinator.acquire_lease(partition_key, ttl_sec=15)',
          '    if not lease.granted: raise LeaseConflictError(partition_key)'
        ],
        standard: [
          '    lease = await coordinator.acquire_lease(partition_key, ttl_sec=15)',
          '    if not lease.granted:',
          '        metrics.incr("lease.contention", partition=partition_key)',
          '        raise LeaseConflictError(f"partition busy: {partition_key}")'
        ],
        extended: [
          '    lease = await coordinator.acquire_lease(partition_key, ttl_sec=15)',
          '    if not lease.granted:',
          '        metrics.incr("lease.contention", partition=partition_key)',
          '        await asyncio.sleep(0.08)',
          '        raise LeaseConflictError(f"partition busy: {partition_key}")'
        ]
      },
      {
        summary: 'verify vector checksum integrity',
        compact: [
          '    digest = hashlib.sha256(payload_bytes).hexdigest()',
          '    if digest != expected_digest: raise ChecksumError(digest)'
        ],
        standard: [
          '    digest = hashlib.sha256(payload_bytes).hexdigest()',
          '    if digest != expected_digest:',
          '        metrics.incr("vector.checksum_mismatch")',
          '        raise ChecksumError(f"digest mismatch: {digest[:12]}")'
        ],
        extended: [
          '    digest = hashlib.sha256(payload_bytes).hexdigest()',
          '    if digest != expected_digest:',
          '        metrics.incr("vector.checksum_mismatch", shard=ctx.shard_id)',
          '        await dlq_sink.publish({"trace_id": ctx.trace_id, "digest": digest})',
          '        raise ChecksumError(f"digest mismatch: {digest[:12]}")'
        ]
      },
      {
        summary: 'advance state machine with optimistic lock',
        compact: [
          '    next_ver = state.version + 1',
          '    ok = await state_repo.cas_status(state.job_id, state.version, "RUNNING")'
        ],
        standard: [
          '    ok = await state_repo.cas_status(state.job_id, state.version, "RUNNING")',
          '    if not ok:',
          '        raise StaleVersionError(f"job={state.job_id} v={state.version}")',
          '    state.version += 1'
        ],
        extended: [
          '    ok = await state_repo.cas_status(state.job_id, state.version, "RUNNING")',
          '    if not ok:',
          '        metrics.incr("state.cas_conflict", job_id=state.job_id)',
          '        raise StaleVersionError(f"job={state.job_id} v={state.version}")',
          '    state.version += 1',
          '    state.updated_at = time.time()'
        ]
      },
      {
        summary: 'execute bounded asyncio task fanout',
        compact: [
          '    async with asyncio.Semaphore(MAX_CONCURRENCY):',
          '        chunk_results = await asyncio.gather(*tasks, return_exceptions=True)'
        ],
        standard: [
          '    sem = asyncio.Semaphore(MAX_CONCURRENCY)',
          '    chunk_results = await asyncio.gather(',
          '        *(run_chunk(sem, c) for c in chunks), return_exceptions=True',
          '    )',
          '    failed = [r for r in chunk_results if isinstance(r, Exception)]'
        ],
        extended: [
          '    sem = asyncio.Semaphore(MAX_CONCURRENCY)',
          '    chunk_results = await asyncio.gather(',
          '        *(run_chunk(sem, c) for c in chunks), return_exceptions=True',
          '    )',
          '    failed = [r for r in chunk_results if isinstance(r, Exception)]',
          '    if failed:',
          '        metrics.gauge("worker.chunk_errors", len(failed))'
        ]
      },
      {
        summary: 'retry transient inference endpoint',
        compact: [
          '    for attempt in range(1, MAX_RETRIES + 1):',
          '        resp = await rpc_client.score_batch(records, timeout=2.5)'
        ],
        standard: [
          '    for attempt in range(1, MAX_RETRIES + 1):',
          '        try:',
          '            resp = await rpc_client.score_batch(records, timeout=2.5)',
          '            break',
          '        except TimeoutError: await asyncio.sleep(0.05 * attempt)'
        ],
        extended: [
          '    resp = None',
          '    for attempt in range(1, MAX_RETRIES + 1):',
          '        try:',
          '            resp = await rpc_client.score_batch(records, timeout=2.5)',
          '            break',
          '        except TimeoutError:',
          '            await asyncio.sleep(0.05 * (2 ** attempt))'
        ]
      },
      {
        summary: 'record prometheus latency distribution',
        compact: [
          '    elapsed_ms = (time.perf_counter() - started_at) * 1000.0',
          '    metrics.histogram("pipeline.stage_ms", elapsed_ms, env=ctx.env)'
        ],
        standard: [
          '    elapsed_ms = (time.perf_counter() - started_at) * 1000.0',
          '    metrics.histogram("pipeline.stage_ms", elapsed_ms, env=ctx.env)',
          '    if elapsed_ms > SLA_WARN_MS:',
          '        span.set_tag("sla.degraded", True)'
        ],
        extended: [
          '    elapsed_ms = (time.perf_counter() - started_at) * 1000.0',
          '    metrics.histogram("pipeline.stage_ms", elapsed_ms, env=ctx.env)',
          '    if elapsed_ms > SLA_WARN_MS:',
          '        span.set_tag("sla.degraded", True)',
          '        metrics.incr("pipeline.sla_breach", stage=stage_name)'
        ]
      },
      {
        summary: 'normalize feature vector weights',
        compact: [
          '    norm_scale = max(1e-6, sum(abs(v) for v in weights))',
          '    normalized = [round(v / norm_scale, 6) for v in weights]'
        ],
        standard: [
          '    norm_scale = max(1e-6, sum(abs(v) for v in weights))',
          '    normalized = [round(v / norm_scale, 6) for v in weights]',
          '    if len(normalized) != EXPECTED_DIM:',
          '        raise DimensionError(len(normalized))'
        ],
        extended: [
          '    norm_scale = max(1e-6, sum(abs(v) for v in weights))',
          '    normalized = [round(v / norm_scale, 6) for v in weights]',
          '    if len(normalized) != EXPECTED_DIM:',
          '        metrics.incr("feature.dim_mismatch")',
          '        raise DimensionError(f"expected {EXPECTED_DIM}, got {len(normalized)}")'
        ]
      },
      {
        summary: 'evaluate circuit breaker state',
        compact: [
          '    if breaker.is_open(upstream_pool):',
          '        return await fallback_scorer.evaluate(records)'
        ],
        standard: [
          '    if breaker.is_open(upstream_pool):',
          '        metrics.incr("breaker.open", pool=upstream_pool)',
          '        return await fallback_scorer.evaluate(records)'
        ],
        extended: [
          '    if breaker.is_open(upstream_pool):',
          '        metrics.incr("breaker.open", pool=upstream_pool)',
          '        degraded = await fallback_scorer.evaluate(records)',
          '        degraded.metadata["fallback"] = True',
          '        return degraded'
        ]
      },
      {
        summary: 'publish audit trail event',
        compact: [
          '    await audit_bus.emit("batch.checkpoint", {"trace_id": ctx.trace_id})',
          '    metrics.incr("audit.emitted")'
        ],
        standard: [
          '    event = {"trace_id": ctx.trace_id, "version": state.version, "ts": int(time.time())}',
          '    await audit_bus.emit("batch.checkpoint", event)',
          '    metrics.incr("audit.emitted", namespace=ctx.namespace)'
        ],
        extended: [
          '    event = {',
          '        "trace_id": ctx.trace_id,',
          '        "version": state.version,',
          '        "processed": len(records),',
          '    }',
          '    await audit_bus.emit("batch.checkpoint", event)'
        ]
      },
      {
        summary: 'evict expired local snapshot entries',
        compact: [
          '    if len(local_cache) > MAX_CACHE_ITEMS:',
          '        local_cache.pop(next(iter(local_cache)))'
        ],
        standard: [
          '    now_ts = time.monotonic()',
          '    if len(local_cache) > MAX_CACHE_ITEMS:',
          '        expired = [k for k, v in local_cache.items() if v.expires_at < now_ts]',
          '        for k in expired: local_cache.pop(k, None)'
        ],
        extended: [
          '    now_ts = time.monotonic()',
          '    if len(local_cache) > MAX_CACHE_ITEMS:',
          '        expired = [k for k, v in local_cache.items() if v.expires_at < now_ts]',
          '        for k in expired:',
          '            local_cache.pop(k, None)',
          '        metrics.gauge("local_cache.size", len(local_cache))'
        ]
      }
    ],

    java: [
      {
        summary: 'validate settlement request preconditions',
        compact: [
          '        if (request == null || request.entries().isEmpty()) {',
          '            throw new IllegalArgumentException("ERR_EMPTY_SETTLEMENT");',
          '        }'
        ],
        standard: [
          '        if (request == null || request.entries().isEmpty()) {',
          '            meterRegistry.counter("settlement.rejected", "reason", "empty").increment();',
          '            throw new IllegalArgumentException("ERR_EMPTY_SETTLEMENT");',
          '        }'
        ],
        extended: [
          '        if (request == null || request.entries().isEmpty()) {',
          '            meterRegistry.counter("settlement.rejected", "reason", "empty").increment();',
          '            log.warn("Rejected empty batch traceId={}", ctx.traceId());',
          '            throw new IllegalArgumentException("ERR_EMPTY_SETTLEMENT");',
          '        }'
        ]
      },
      {
        summary: 'check idempotency receipt cache',
        compact: [
          '        var cached = idempotencyCache.getIfPresent(request.idempotencyKey());',
          '        if (cached != null) return cached;'
        ],
        standard: [
          '        var cached = idempotencyCache.getIfPresent(request.idempotencyKey());',
          '        if (cached != null && cached.isFinalized()) {',
          '            meterRegistry.counter("settlement.idempotency_hit").increment();',
          '            return cached;',
          '        }'
        ],
        extended: [
          '        long lookupStart = System.nanoTime();',
          '        var cached = idempotencyCache.getIfPresent(request.idempotencyKey());',
          '        recordNanos("settlement.cache_lookup", System.nanoTime() - lookupStart);',
          '        if (cached != null && cached.isFinalized()) {',
          '            return cached.withReplayed(true);',
          '        }'
        ]
      },
      {
        summary: 'acquire distributed shard lock',
        compact: [
          '        boolean locked = lockService.tryLock(shardKey, Duration.ofSeconds(3));',
          '        if (!locked) throw new ShardBusyException(shardKey);'
        ],
        standard: [
          '        boolean locked = lockService.tryLock(shardKey, Duration.ofSeconds(3));',
          '        if (!locked) {',
          '            meterRegistry.counter("lock.contention", "shard", shardKey).increment();',
          '            throw new ShardBusyException(shardKey);',
          '        }'
        ],
        extended: [
          '        boolean locked = lockService.tryLock(shardKey, Duration.ofSeconds(3));',
          '        if (!locked) {',
          '            meterRegistry.counter("lock.contention", "shard", shardKey).increment();',
          '            auditTrail.recordConflict(ctx.traceId(), shardKey);',
          '            throw new ShardBusyException("Lock busy for " + shardKey);',
          '        }'
        ]
      },
      {
        summary: 'verify ledger balance invariant',
        compact: [
          '        BigDecimal delta = debitTotal.subtract(creditTotal);',
          '        if (delta.signum() != 0) throw new LedgerMismatchException(delta);'
        ],
        standard: [
          '        BigDecimal delta = debitTotal.subtract(creditTotal);',
          '        if (delta.signum() != 0) {',
          '            meterRegistry.counter("ledger.imbalance").increment();',
          '            throw new LedgerMismatchException("Unbalanced delta=" + delta);',
          '        }'
        ],
        extended: [
          '        BigDecimal delta = debitTotal.subtract(creditTotal);',
          '        if (delta.signum() != 0) {',
          '            meterRegistry.counter("ledger.imbalance", "currency", ctx.currency()).increment();',
          '            deadLetterPublisher.emit(ctx.traceId(), delta);',
          '            throw new LedgerMismatchException("Unbalanced delta=" + delta);',
          '        }'
        ]
      },
      {
        summary: 'compare-and-swap ledger state transition',
        compact: [
          '        int updated = ledgerRepo.casState(batchId, expectedVersion, BatchState.CLEARING);',
          '        if (updated == 0) throw new OptimisticLockException(batchId);'
        ],
        standard: [
          '        int updated = ledgerRepo.casState(batchId, expectedVersion, BatchState.CLEARING);',
          '        if (updated == 0) {',
          '            meterRegistry.counter("ledger.cas_conflict").increment();',
          '            throw new OptimisticLockException("Stale batch " + batchId);',
          '        }'
        ],
        extended: [
          '        int updated = ledgerRepo.casState(batchId, expectedVersion, BatchState.CLEARING);',
          '        if (updated == 0) {',
          '            meterRegistry.counter("ledger.cas_conflict", "shard", shardKey).increment();',
          '            throw new OptimisticLockException("Stale batch " + batchId);',
          '        }',
          '        expectedVersion++;'
        ]
      },
      {
        summary: 'evaluate risk engine threshold',
        compact: [
          '        RiskScore score = riskEngine.evaluate(request, ctx.merchantId());',
          '        if (score.isBlocked()) throw new RiskRejectedException(score.ruleId());'
        ],
        standard: [
          '        RiskScore score = riskEngine.evaluate(request, ctx.merchantId());',
          '        if (score.isBlocked()) {',
          '            meterRegistry.counter("risk.blocked", "rule", score.ruleId()).increment();',
          '            throw new RiskRejectedException(score.ruleId());',
          '        }'
        ],
        extended: [
          '        RiskScore score = riskEngine.evaluate(request, ctx.merchantId());',
          '        if (score.isBlocked()) {',
          '            meterRegistry.counter("risk.blocked", "rule", score.ruleId()).increment();',
          '            auditTrail.recordRiskBlock(ctx.traceId(), score);',
          '            throw new RiskRejectedException("Blocked by " + score.ruleId());',
          '        }'
        ]
      },
      {
        summary: 'dispatch async clearance futures',
        compact: [
          '        var futures = partitions.stream().map(this::submitPartition).toList();',
          '        CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();'
        ],
        standard: [
          '        var futures = partitions.stream()',
          '            .map(part -> submitPartition(part, ctx))',
          '            .toList();',
          '        CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new)).join();'
        ],
        extended: [
          '        var futures = partitions.stream()',
          '            .map(part -> submitPartition(part, ctx))',
          '            .toList();',
          '        CompletableFuture.allOf(futures.toArray(CompletableFuture[]::new))',
          '            .orTimeout(3500, TimeUnit.MILLISECONDS)',
          '            .join();'
        ]
      },
      {
        summary: 'check upstream gateway circuit breaker',
        compact: [
          '        if (circuitBreaker.isOpen(channelCode)) {',
          '            return fallbackGateway.route(request, ctx);',
          '        }'
        ],
        standard: [
          '        if (circuitBreaker.isOpen(channelCode)) {',
          '            meterRegistry.counter("gateway.circuit_open", "ch", channelCode).increment();',
          '            return fallbackGateway.route(request, ctx);',
          '        }'
        ],
        extended: [
          '        if (circuitBreaker.isOpen(channelCode)) {',
          '            meterRegistry.counter("gateway.circuit_open", "ch", channelCode).increment();',
          '            SettlementReceipt degraded = fallbackGateway.route(request, ctx);',
          '            if (degraded.isAccepted()) return degraded;',
          '            throw new ChannelUnavailableException(channelCode);',
          '        }'
        ]
      },
      {
        summary: 'record latency timer & sla tag',
        compact: [
          '        long elapsedMs = Duration.between(stageStart, Instant.now()).toMillis();',
          '        meterRegistry.timer("settlement.stage_ms").record(elapsedMs, TimeUnit.MILLISECONDS);'
        ],
        standard: [
          '        long elapsedMs = Duration.between(stageStart, Instant.now()).toMillis();',
          '        meterRegistry.timer("settlement.stage_ms").record(elapsedMs, TimeUnit.MILLISECONDS);',
          '        if (elapsedMs > SLA_THRESHOLD_MS) {',
          '            span.tag("sla.breached", "true");',
          '        }'
        ],
        extended: [
          '        long elapsedMs = Duration.between(stageStart, Instant.now()).toMillis();',
          '        meterRegistry.timer("settlement.stage_ms").record(elapsedMs, TimeUnit.MILLISECONDS);',
          '        if (elapsedMs > SLA_THRESHOLD_MS) {',
          '            span.tag("sla.breached", "true");',
          '            meterRegistry.counter("settlement.sla_breach").increment();',
          '        }'
        ]
      },
      {
        summary: 'verify webhook hmac signature',
        compact: [
          '        String expectedSig = hmacSigner.sign(ctx.payloadDigest(), secretKey);',
          '        if (!MessageDigest.isEqual(expectedSig.getBytes(), sigBytes)) throw new SecurityException();'
        ],
        standard: [
          '        String expectedSig = hmacSigner.sign(ctx.payloadDigest(), secretKey);',
          '        if (!hmacSigner.constantTimeEquals(expectedSig, ctx.signature())) {',
          '            meterRegistry.counter("signature.invalid").increment();',
          '            throw new SignatureMismatchException(ctx.traceId());',
          '        }'
        ],
        extended: [
          '        String expectedSig = hmacSigner.sign(ctx.payloadDigest(), secretKey);',
          '        if (!hmacSigner.constantTimeEquals(expectedSig, ctx.signature())) {',
          '            meterRegistry.counter("signature.invalid", "merchant", ctx.merchantId()).increment();',
          '            auditTrail.recordTamperAlert(ctx.traceId());',
          '            throw new SignatureMismatchException(ctx.traceId());',
          '        }'
        ]
      },
      {
        summary: 'append transactional outbox event',
        compact: [
          '        outboxRepository.save(OutboxEvent.of(batchId, "SETTLEMENT_CLEARED", Instant.now()));',
          '        meterRegistry.counter("outbox.saved").increment();'
        ],
        standard: [
          '        OutboxEvent event = OutboxEvent.of(batchId, "SETTLEMENT_CLEARED", Instant.now());',
          '        outboxRepository.save(event);',
          '        meterRegistry.counter("outbox.saved", "topic", event.topic()).increment();'
        ],
        extended: [
          '        OutboxEvent event = OutboxEvent.builder()',
          '            .aggregateId(batchId)',
          '            .topic("settlement.cleared")',
          '            .occurredAt(Instant.now())',
          '            .build();',
          '        outboxRepository.save(event);'
        ]
      },
      {
        summary: 'enforce per-merchant rate limit',
        compact: [
          '        if (!rateLimiter.tryAcquire(ctx.merchantId(), 1)) {',
          '            throw new QuotaExceededException(ctx.merchantId());',
          '        }'
        ],
        standard: [
          '        if (!rateLimiter.tryAcquire(ctx.merchantId(), request.entries().size())) {',
          '            meterRegistry.counter("quota.throttled", "m", ctx.merchantId()).increment();',
          '            throw new QuotaExceededException(ctx.merchantId());',
          '        }'
        ],
        extended: [
          '        int permits = Math.max(1, request.entries().size());',
          '        if (!rateLimiter.tryAcquire(ctx.merchantId(), permits)) {',
          '            meterRegistry.counter("quota.throttled", "m", ctx.merchantId()).increment();',
          '            throw new QuotaExceededException("Throttled merchant=" + ctx.merchantId());',
          '        }'
        ]
      }
    ],

    go: [
      {
        summary: 'check context deadline & cancellation',
        compact: [
          '\tif err := ctx.Err(); err != nil {',
          '\t\treturn nil, fmt.Errorf("segment aborted: %w", err)',
          '\t}'
        ],
        standard: [
          '\tif err := ctx.Err(); err != nil {',
          '\t\ts.metrics.Inc("proxy.ctx_canceled", req.Cluster)',
          '\t\treturn nil, fmt.Errorf("segment aborted: %w", err)',
          '\t}'
        ],
        extended: [
          '\tif err := ctx.Err(); err != nil {',
          '\t\ts.metrics.Inc("proxy.ctx_canceled", req.Cluster)',
          '\t\tspan.SetStatus(codes.Error, err.Error())',
          '\t\treturn nil, fmt.Errorf("segment aborted: %w", err)',
          '\t}'
        ]
      },
      {
        summary: 'lookup connection pool hot cache',
        compact: [
          '\tif cached, ok := s.routeCache.Get(routeKey); ok {',
          '\t\treturn cached, nil',
          '\t}'
        ],
        standard: [
          '\tif cached, ok := s.routeCache.Get(routeKey); ok {',
          '\t\ts.metrics.Inc("route_cache.hit", req.Cluster)',
          '\t\treturn cached, nil',
          '\t}'
        ],
        extended: [
          '\tlookupStart := time.Now()',
          '\tif cached, ok := s.routeCache.Get(routeKey); ok {',
          '\t\ts.metrics.Observe("route_cache.ms", time.Since(lookupStart).Seconds()*1000)',
          '\t\ts.metrics.Inc("route_cache.hit", req.Cluster)',
          '\t\treturn cached, nil',
          '\t}'
        ]
      },
      {
        summary: 'acquire token bucket rate limiter',
        compact: [
          '\tif !s.limiter.Allow(req.TenantID) {',
          '\t\treturn nil, ErrRateLimited',
          '\t}'
        ],
        standard: [
          '\tif !s.limiter.Allow(req.TenantID) {',
          '\t\ts.metrics.Inc("ratelimit.rejected", req.TenantID)',
          '\t\treturn nil, fmt.Errorf("%w: tenant=%s", ErrRateLimited, req.TenantID)',
          '\t}'
        ],
        extended: [
          '\tif !s.limiter.Allow(req.TenantID) {',
          '\t\ts.metrics.Inc("ratelimit.rejected", req.TenantID)',
          '\t\tspan.AddEvent("rate_limited")',
          '\t\treturn nil, fmt.Errorf("%w: tenant=%s", ErrRateLimited, req.TenantID)',
          '\t}'
        ]
      },
      {
        summary: 'select healthy upstream endpoint',
        compact: [
          '\tendpoint, err := s.balancer.Pick(req.Cluster, req.HashKey)',
          '\tif err != nil { return nil, err }'
        ],
        standard: [
          '\tendpoint, err := s.balancer.Pick(req.Cluster, req.HashKey)',
          '\tif err != nil {',
          '\t\ts.metrics.Inc("balancer.no_upstream", req.Cluster)',
          '\t\treturn nil, fmt.Errorf("pick upstream: %w", err)',
          '\t}'
        ],
        extended: [
          '\tendpoint, err := s.balancer.Pick(req.Cluster, req.HashKey)',
          '\tif err != nil {',
          '\t\ts.metrics.Inc("balancer.no_upstream", req.Cluster)',
          '\t\ts.healthProbe.TriggerAsync(req.Cluster)',
          '\t\treturn nil, fmt.Errorf("pick upstream: %w", err)',
          '\t}'
        ]
      },
      {
        summary: 'verify frame crc32 checksum',
        compact: [
          '\tif crc32.ChecksumIEEE(frame.Payload) != frame.CRC {',
          '\t\treturn nil, ErrCorruptFrame',
          '\t}'
        ],
        standard: [
          '\tif got := crc32.ChecksumIEEE(frame.Payload); got != frame.CRC {',
          '\t\ts.metrics.Inc("frame.crc_mismatch", req.Cluster)',
          '\t\treturn nil, fmt.Errorf("%w: got=%x want=%x", ErrCorruptFrame, got, frame.CRC)',
          '\t}'
        ],
        extended: [
          '\tif got := crc32.ChecksumIEEE(frame.Payload); got != frame.CRC {',
          '\t\ts.metrics.Inc("frame.crc_mismatch", req.Cluster)',
          '\t\ts.audit.RecordCorruptFrame(req.TraceID, got, frame.CRC)',
          '\t\treturn nil, fmt.Errorf("%w: got=%x want=%x", ErrCorruptFrame, got, frame.CRC)',
          '\t}'
        ]
      },
      {
        summary: 'guard circuit breaker threshold',
        compact: [
          '\tif s.breaker.State(endpoint.Addr) == StateOpen {',
          '\t\treturn s.fallbackProxy.Forward(ctx, req)',
          '\t}'
        ],
        standard: [
          '\tif s.breaker.State(endpoint.Addr) == StateOpen {',
          '\t\ts.metrics.Inc("breaker.open", endpoint.Addr)',
          '\t\treturn s.fallbackProxy.Forward(ctx, req)',
          '\t}'
        ],
        extended: [
          '\tif s.breaker.State(endpoint.Addr) == StateOpen {',
          '\t\ts.metrics.Inc("breaker.open", endpoint.Addr)',
          '\t\tresp, fbErr := s.fallbackProxy.Forward(ctx, req)',
          '\t\tif fbErr == nil { return resp, nil }',
          '\t\treturn nil, fmt.Errorf("upstream open & fallback failed: %w", fbErr)',
          '\t}'
        ]
      },
      {
        summary: 'retry transient dial with backoff',
        compact: [
          '\tconn, err := s.pool.DialWithRetry(ctx, endpoint.Addr, 3)',
          '\tif err != nil { return nil, err }'
        ],
        standard: [
          '\tconn, err := s.pool.DialWithRetry(ctx, endpoint.Addr, 3)',
          '\tif err != nil {',
          '\t\ts.breaker.RecordFailure(endpoint.Addr)',
          '\t\treturn nil, fmt.Errorf("dial %s: %w", endpoint.Addr, err)',
          '\t}'
        ],
        extended: [
          '\tconn, err := s.pool.DialWithRetry(ctx, endpoint.Addr, 3)',
          '\tif err != nil {',
          '\t\ts.breaker.RecordFailure(endpoint.Addr)',
          '\t\ts.metrics.Inc("pool.dial_error", endpoint.Addr)',
          '\t\treturn nil, fmt.Errorf("dial %s: %w", endpoint.Addr, err)',
          '\t}',
          '\tdefer s.pool.Release(conn)'
        ]
      },
      {
        summary: 'atomic state version cas update',
        compact: [
          '\tif !atomic.CompareAndSwapUint64(&s.epoch, prevEpoch, prevEpoch+1) {',
          '\t\treturn nil, ErrEpochConflict',
          '\t}'
        ],
        standard: [
          '\tif !atomic.CompareAndSwapUint64(&s.epoch, prevEpoch, prevEpoch+1) {',
          '\t\ts.metrics.Inc("raft.epoch_conflict", req.Cluster)',
          '\t\treturn nil, ErrEpochConflict',
          '\t}'
        ],
        extended: [
          '\tprevEpoch := atomic.LoadUint64(&s.epoch)',
          '\tif !atomic.CompareAndSwapUint64(&s.epoch, prevEpoch, prevEpoch+1) {',
          '\t\ts.metrics.Inc("raft.epoch_conflict", req.Cluster)',
          '\t\treturn nil, fmt.Errorf("%w: epoch=%d", ErrEpochConflict, prevEpoch)',
          '\t}'
        ]
      },
      {
        summary: 'record histogram latency metric',
        compact: [
          '\telapsedMs := float64(time.Since(startedAt).Microseconds()) / 1000.0',
          '\ts.metrics.Observe("proxy.stage_ms", elapsedMs)'
        ],
        standard: [
          '\telapsedMs := float64(time.Since(startedAt).Microseconds()) / 1000.0',
          '\ts.metrics.Observe("proxy.stage_ms", elapsedMs)',
          '\tif elapsedMs > s.cfg.SlowThresholdMs {',
          '\t\tspan.SetAttribute("proxy.slow", true)',
          '\t}'
        ],
        extended: [
          '\telapsedMs := float64(time.Since(startedAt).Microseconds()) / 1000.0',
          '\ts.metrics.Observe("proxy.stage_ms", elapsedMs)',
          '\tif elapsedMs > s.cfg.SlowThresholdMs {',
          '\t\tspan.SetAttribute("proxy.slow", true)',
          '\t\ts.metrics.Inc("proxy.slow_requests", req.Cluster)',
          '\t}'
        ]
      },
      {
        summary: 'acquire distributed lease lock',
        compact: [
          '\tlease, err := s.leases.Acquire(ctx, shardKey, 3*time.Second)',
          '\tif err != nil { return nil, err }'
        ],
        standard: [
          '\tlease, err := s.leases.Acquire(ctx, shardKey, 3*time.Second)',
          '\tif err != nil {',
          '\t\ts.metrics.Inc("lease.acquire_failed", shardKey)',
          '\t\treturn nil, fmt.Errorf("acquire lease: %w", err)',
          '\t}'
        ],
        extended: [
          '\tlease, err := s.leases.Acquire(ctx, shardKey, 3*time.Second)',
          '\tif err != nil {',
          '\t\ts.metrics.Inc("lease.acquire_failed", shardKey)',
          '\t\treturn nil, fmt.Errorf("acquire lease: %w", err)',
          '\t}',
          '\tdefer lease.Release(context.Background())'
        ]
      },
      {
        summary: 'emit async audit event to ring buffer',
        compact: [
          '\ts.auditSink.TryEnqueue(AuditEvent{TraceID: req.TraceID, Epoch: prevEpoch})',
          '\ts.metrics.Inc("audit.enqueued", req.Cluster)'
        ],
        standard: [
          '\tevt := AuditEvent{TraceID: req.TraceID, Cluster: req.Cluster, Timestamp: time.Now()}',
          '\tif !s.auditSink.TryEnqueue(evt) {',
          '\t\ts.metrics.Inc("audit.dropped", req.Cluster)',
          '\t}'
        ],
        extended: [
          '\tevt := AuditEvent{',
          '\t\tTraceID:   req.TraceID,',
          '\t\tCluster:   req.Cluster,',
          '\t\tTimestamp: time.Now().UTC(),',
          '\t}',
          '\ts.auditSink.TryEnqueue(evt)'
        ]
      },
      {
        summary: 'prune idle pool connections',
        compact: [
          '\tif s.pool.IdleCount() > s.cfg.MaxIdleConns {',
          '\t\ts.pool.PruneOlderThan(30 * time.Second)',
          '\t}'
        ],
        standard: [
          '\tif idle := s.pool.IdleCount(); idle > s.cfg.MaxIdleConns {',
          '\t\tpruned := s.pool.PruneOlderThan(30 * time.Second)',
          '\t\ts.metrics.Gauge("pool.pruned", float64(pruned))',
          '\t}'
        ],
        extended: [
          '\tif idle := s.pool.IdleCount(); idle > s.cfg.MaxIdleConns {',
          '\t\tpruned := s.pool.PruneOlderThan(30 * time.Second)',
          '\t\ts.metrics.Gauge("pool.pruned", float64(pruned))',
          '\t\ts.metrics.Gauge("pool.idle", float64(idle-pruned))',
          '\t}'
        ]
      }
    ]
  };

  // ==================== 章节头部与尾部脚手架 ====================

  function buildChapterScaffold(language, fileName, stageTag, chapterTitle, bookTitle) {
    const baseName = fileName.replace(/\.[^.]+$/, '');
    const className = baseName.charAt(0).toUpperCase() + baseName.slice(1);
    const safeBook = String(bookTitle || 'CorePipeline').replace(/\*\//g, '').replace(/"""/g, '');
    const safeTitle = String(chapterTitle || `Stage ${stageTag}`).replace(/\*\//g, '').replace(/"""/g, '');

    if (language === 'python') {
      return {
        imports: [
          'from __future__ import annotations',
          '',
          'import asyncio',
          'import hashlib',
          'import logging',
          'import time',
          'from dataclasses import dataclass, field',
          'from typing import Any, Mapping, Sequence',
          '',
          'from app.core.telemetry import metrics, tracer',
          'from app.infra.cache import feature_cache, coordinator'
        ],
        typeDef: [
          '@dataclass(slots=True)',
          'class PipelineContext:',
          '    trace_id: str',
          '    tenant_id: str',
          '    namespace: str = "prod-core"',
          '    shard_id: int = 0',
          '    window_ms: int = 1500'
        ],
        fnSignature: `async def process_batch_${stageTag}(ctx: PipelineContext, records: Sequence[Mapping[str, Any]]) -> dict[str, Any]:`,
        fnPreamble: [
          '    started_at = time.perf_counter()',
          `    stage_name = "stage_${stageTag}"`,
          '    cache_key = f"{ctx.namespace}:{ctx.tenant_id}:{stage_name}"',
          '    partition_key = f"part:{ctx.shard_id}"',
          '    span = tracer.current_span()'
        ],
        fnOutro: [
          '    elapsed_ms = round((time.perf_counter() - started_at) * 1000.0, 2)',
          '    metrics.histogram("worker.batch_total_ms", elapsed_ms, stage=stage_name)',
          '    return {',
          '        "status": "committed",',
          '        "stage": stage_name,',
          '        "processed": len(records),',
          '        "elapsed_ms": elapsed_ms,',
          '    }'
        ],
        headerDocLines: [
          `Module: ${safeBook} / ${safeTitle}`,
          `Pipeline stage_${stageTag} asynchronous reconciliation worker.`
        ]
      };
    }

    if (language === 'java') {
      return {
        imports: [
          'package com.nebula.core.settlement;',
          '',
          'import com.nebula.core.audit.AuditTrailRepository;',
          'import com.nebula.core.guard.CircuitBreakerRegistry;',
          'import com.nebula.core.guard.QuotaRateLimiter;',
          'import com.nebula.core.ledger.LedgerRepository;',
          'import io.micrometer.core.instrument.MeterRegistry;',
          'import java.math.BigDecimal;',
          'import java.time.Duration;',
          'import java.time.Instant;',
          'import java.util.List;',
          'import java.util.concurrent.CompletableFuture;',
          'import java.util.concurrent.TimeUnit;'
        ],
        typeDef: [
          `public final class ${className} {`,
          '    private static final long SLA_THRESHOLD_MS = 450L;',
          '    private final LedgerRepository ledgerRepo;',
          '    private final MeterRegistry meterRegistry;',
          '    private final AuditTrailRepository auditTrail;'
        ],
        fnSignature: `    public SettlementReceipt reconcileBatch${stageTag}(ExecutionContext ctx, SettlementRequest request) {`,
        fnPreamble: [
          '        final Instant stageStart = Instant.now();',
          `        final String shardKey = "shard-" + ctx.merchantId() + "-${stageTag}";`,
          '        long expectedVersion = request.version();'
        ],
        fnOutro: [
          '        long totalMs = Duration.between(stageStart, Instant.now()).toMillis();',
          '        meterRegistry.timer("settlement.total_ms").record(totalMs, TimeUnit.MILLISECONDS);',
          '        return SettlementReceipt.committed(ctx.traceId(), request.entries().size(), totalMs);',
          '    }',
          '}'
        ],
        headerDocLines: [
          `${safeBook} — ${safeTitle}`,
          `@param ctx execution tracing context for batch ${stageTag}`,
          `@return finalized settlement receipt`
        ]
      };
    }

    if (language === 'go') {
      return {
        imports: [
          'package handler',
          '',
          'import (',
          '\t"context"',
          '\t"fmt"',
          '\t"hash/crc32"',
          '\t"log"',
          '\t"sync/atomic"',
          '\t"time"',
          '',
          '\t"kestrel/internal/proxy/metrics"',
          '\t"kestrel/internal/proxy/pool"',
          ')'
        ],
        typeDef: [
          'type SegmentResponse struct {',
          '\tTraceID   string',
          '\tStatus    string',
          '\tLatencyMs float64',
          '\tEpoch     uint64',
          '}'
        ],
        fnSignature: `func (s *MeshRouter) HandleSegment${stageTag}(ctx context.Context, req *SegmentRequest) (*SegmentResponse, error) {`,
        fnPreamble: [
          '\tstartedAt := time.Now()',
          `\trouteKey := fmt.Sprintf("%s:%s:s${stageTag}", req.Cluster, req.HashKey)`,
          '\tshardKey := fmt.Sprintf("lease:%s:%d", req.Cluster, req.Partition)',
          '\tspan := s.tracer.StartSpan(ctx, "mesh.handle_segment")',
          '\tdefer span.End()'
        ],
        fnOutro: [
          '\ttotalMs := float64(time.Since(startedAt).Microseconds()) / 1000.0',
          '\ts.metrics.Observe("mesh.segment_total_ms", totalMs)',
          '\treturn &SegmentResponse{',
          '\t\tTraceID:   req.TraceID,',
          '\t\tStatus:    "COMMITTED",',
          '\t\tLatencyMs: totalMs,',
          '\t\tEpoch:     atomic.LoadUint64(&s.epoch),',
          '\t}, nil',
          '}'
        ],
        headerDocLines: [
          `HandleSegment${stageTag} — ${safeBook} / ${safeTitle}`,
          `Executes deterministic upstream routing and health-checked forwarding.`
        ]
      };
    }

    // 默认 TypeScript
    return {
      imports: [
        'import { performance } from "node:perf_hooks";',
        'import type { DispatchPayload, DispatchReceipt, ExecutionContext } from "../types/dispatch";',
        'import { redisCache, hotKeyLru } from "../infra/cache";',
        'import { lockManager, quotaGuard, circuitBreaker } from "../infra/guards";',
        'import { metrics, tracer, logger, audit } from "../infra/telemetry";',
        'import { withRetry, computeSha256, transitionState } from "../utils/runtime";'
      ],
      typeDef: [
        'export interface StageExecutionOptions {',
        '  readonly dryRun?: boolean;',
        '  readonly timeoutMs?: number;',
        '  readonly maxConcurrency?: number;',
        '}'
      ],
      fnSignature: `export async function executeStage${stageTag}Pipeline(ctx: ExecutionContext, payload: DispatchPayload): Promise<DispatchReceipt> {`,
      fnPreamble: [
        '  const stageStartedAt = performance.now();',
        `  const idempotencyKey = \`dispatch:\${ctx.tenantId}:s${stageTag}:\${payload.batchId}\`;`,
        `  const shardKey = \`shard:\${ctx.region}:s${stageTag}\`;`,
        '  const span = tracer.startSpan("pipeline.execute");'
      ],
      fnOutro: [
        '  const totalLatencyMs = Math.round(performance.now() - stageStartedAt);',
        '  metrics.histogram("pipeline.total_ms", totalLatencyMs, { region: ctx.region });',
        '  span.end();',
        '  return {',
        '    traceId: ctx.traceId,',
        '    status: "COMMITTED",',
        '    processed: payload.items.length,',
        '    latencyMs: totalLatencyMs',
        '  };',
        '}'
      ],
      headerDocLines: [
        `${safeBook} — ${safeTitle}`,
        `@module ${baseName}`,
        `@param ctx - Execution context with tenant isolation & trace propagation`
      ]
    };
  }

  // ==================== 章节头部文档注释输出 ====================

  function emitHeaderDoc(builder, language, headerDocLines) {
    const startLine = builder.currentLineNumber() + 1;

    if (language === 'python') {
      builder.addLine({
        kind: 'header',
        indent: 1,
        tokens: [
          { type: 'plain', text: '    ' },
          { type: 'comment', text: '"""' }
        ]
      });
      for (let i = 0; i < headerDocLines.length; i += 1) {
        builder.addLine({
          kind: 'header',
          indent: 1,
          tokens: [
            { type: 'plain', text: '    ' },
            { type: 'comment', text: headerDocLines[i] }
          ]
        });
      }
      builder.addLine({
        kind: 'header',
        indent: 1,
        tokens: [
          { type: 'plain', text: '    ' },
          { type: 'comment', text: '"""' }
        ]
      });
    } else if (language === 'go') {
      for (let i = 0; i < headerDocLines.length; i += 1) {
        builder.addLine({
          kind: 'header',
          indent: 0,
          tokens: [{ type: 'comment', text: `// ${headerDocLines[i]}` }]
        });
      }
    } else {
      const pad = language === 'java' ? '    ' : '';
      const indent = language === 'java' ? 1 : 0;
      builder.addLine({
        kind: 'header',
        indent,
        tokens: [
          ...(pad ? [{ type: 'plain', text: pad }] : []),
          { type: 'comment', text: '/**' }
        ]
      });
      for (let i = 0; i < headerDocLines.length; i += 1) {
        const lineText = headerDocLines[i];
        const tagMatch = lineText.match(/^(@[a-zA-Z]+)(.*)$/);
        const tokens = [];
        if (pad) tokens.push({ type: 'plain', text: pad });
        tokens.push({ type: 'comment', text: ' * ' });
        if (tagMatch) {
          tokens.push({ type: 'doc-tag', text: tagMatch[1] });
          tokens.push({ type: 'comment', text: tagMatch[2] });
        } else {
          tokens.push({ type: 'comment', text: lineText });
        }
        builder.addLine({ kind: 'header', indent, tokens });
      }
      builder.addLine({
        kind: 'header',
        indent,
        tokens: [
          ...(pad ? [{ type: 'plain', text: pad }] : []),
          { type: 'comment', text: ' */' }
        ]
      });
    }

    const endLine = builder.currentLineNumber();
    if (endLine > startLine) {
      builder.registerFoldRange(startLine, endLine, 'doc_header', '/** chapter metadata */');
    }
  }

  // ==================== 小说段落渲染：comfort 模式 ====================

  /**
   * 舒适阅读模式：把连续的一组段落放进一个优雅、可折叠、呼吸感清晰的文档注释块
   */
  function emitComfortNovelGroup(builder, language, groupItems) {
    if (!groupItems || groupItems.length === 0) return;

    const startLine = builder.currentLineNumber() + 1;
    const isJava = language === 'java';
    const isTs = language === 'typescript';
    const isPy = language === 'python';
    const isGo = language === 'go';

    const indent = isJava ? 2 : 1;
    const pad = isJava ? '        ' : isTs ? '  ' : isPy ? '    ' : '\t';
    const wrapWidth = isJava ? 88 : 92;

    if (isTs || isJava) {
      builder.addLine({
        kind: 'comment',
        indent,
        tokens: [
          { type: 'plain', text: pad },
          { type: 'comment', text: '/**' }
        ]
      });
      for (let g = 0; g < groupItems.length; g += 1) {
        const { text, paragraphIndex } = groupItems[g];
        const wrapped = wrapNovelText(text, wrapWidth);
        for (let w = 0; w < wrapped.length; w += 1) {
          builder.addLine({
            kind: 'novel',
            indent,
            paragraphIndex,
            tokens: [
              { type: 'plain', text: pad },
              { type: 'comment', text: ' * ' },
              { type: 'novel', text: wrapped[w] }
            ]
          });
        }
        if (g < groupItems.length - 1) {
          builder.addLine({
            kind: 'comment',
            indent,
            tokens: [
              { type: 'plain', text: pad },
              { type: 'comment', text: ' *' }
            ]
          });
        }
      }
      builder.addLine({
        kind: 'comment',
        indent,
        tokens: [
          { type: 'plain', text: pad },
          { type: 'comment', text: ' */' }
        ]
      });
    } else if (isPy) {
      builder.addLine({
        kind: 'comment',
        indent,
        tokens: [
          { type: 'plain', text: pad },
          { type: 'comment', text: '"""' }
        ]
      });
      for (let g = 0; g < groupItems.length; g += 1) {
        const { text, paragraphIndex } = groupItems[g];
        const wrapped = wrapNovelText(text, wrapWidth);
        for (let w = 0; w < wrapped.length; w += 1) {
          builder.addLine({
            kind: 'novel',
            indent,
            paragraphIndex,
            tokens: [
              { type: 'plain', text: pad },
              { type: 'novel', text: wrapped[w] }
            ]
          });
        }
        if (g < groupItems.length - 1) {
          builder.addBlank(indent);
        }
      }
      builder.addLine({
        kind: 'comment',
        indent,
        tokens: [
          { type: 'plain', text: pad },
          { type: 'comment', text: '"""' }
        ]
      });
    } else if (isGo) {
      for (let g = 0; g < groupItems.length; g += 1) {
        const { text, paragraphIndex } = groupItems[g];
        const wrapped = wrapNovelText(text, wrapWidth);
        for (let w = 0; w < wrapped.length; w += 1) {
          builder.addLine({
            kind: 'novel',
            indent,
            paragraphIndex,
            tokens: [
              { type: 'plain', text: pad },
              { type: 'comment', text: '// ' },
              { type: 'novel', text: wrapped[w] }
            ]
          });
        }
        if (g < groupItems.length - 1) {
          builder.addLine({
            kind: 'comment',
            indent,
            tokens: [
              { type: 'plain', text: pad },
              { type: 'comment', text: '//' }
            ]
          });
        }
      }
    }

    const endLine = builder.currentLineNumber();
    if (endLine > startLine) {
      builder.registerFoldRange(
        startLine,
        endLine,
        'doc_block',
        `// notes (${groupItems.length} paragraphs)`
      );
    }
  }

  // ==================== 小说段落渲染：stealth 深度混排模式 ====================

  /**
   * 拆分段落中的旁白与中文引号对话（支持 “...” 与 「...」）
   */
  function splitNarrationAndDialogue(paragraph) {
    const segments = [];
    const dialogueRe = /“([^”]{2,})”|「([^」]{2,})」/g;
    let lastIndex = 0;
    let match = null;

    while ((match = dialogueRe.exec(paragraph)) !== null) {
      const before = paragraph.slice(lastIndex, match.index).trim();
      if (before) {
        segments.push({ isDialogue: false, text: before });
      }
      const spoken = (match[1] || match[2] || '').trim();
      if (spoken) {
        segments.push({ isDialogue: true, text: spoken });
      }
      lastIndex = dialogueRe.lastIndex;
    }

    const tail = paragraph.slice(lastIndex).trim();
    if (tail) {
      segments.push({ isDialogue: false, text: tail });
    }

    return segments.length > 0 ? segments : [{ isDialogue: false, text: paragraph }];
  }

  function escapeDoubleQuoted(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  }

  /**
   * 将一段对话编织为对应语言的真实日志/事件调用语句
   */
  function emitStealthDialogue(builder, language, spokenText, paragraphIndex, rng, stageTag) {
    const isJava = language === 'java';
    const isTs = language === 'typescript';
    const isPy = language === 'python';
    const indent = isJava ? 2 : 1;
    const pad = isJava ? '        ' : isTs ? '  ' : isPy ? '    ' : '\t';
    const contPad = isJava ? '            ' : isTs ? '    ' : isPy ? '        ' : '\t\t';

    const templates = {
      typescript: [
        { head: 'logger.debug(', tail: ');' },
        { head: 'ctx.emit("trace.note", ', tail: ');' },
        { head: 'audit.record(', tail: ');' },
        { head: 'span.addEvent(', tail: ');' }
      ],
      python: [
        { head: 'logger.debug(', tail: ')' },
        { head: 'ctx.emit("trace.note", ', tail: ')' },
        { head: 'audit.record(', tail: ')' },
        { head: `span.log(stage="${stageTag}", msg=`, tail: ')' }
      ],
      java: [
        { head: 'log.debug(', tail: ');' },
        { head: 'auditTrail.record(ctx.traceId(), ', tail: ');' },
        { head: 'eventBus.publish("trace.msg", ', tail: ');' },
        { head: 'span.annotate(', tail: ');' }
      ],
      go: [
        { head: 'log.Printf("%s", ', tail: ')' },
        { head: 's.audit.Record(req.TraceID, ', tail: ')' },
        { head: 'span.AddEvent(', tail: ')' },
        { head: 's.tracer.Note(ctx, ', tail: ')' }
      ]
    };

    const langTemplates = templates[language] || templates.typescript;
    const tpl = langTemplates[randInt(rng, 0, langTemplates.length - 1)];
    const headTokens = tokenizeCodeLine(pad + tpl.head, language);
    const tailTokens = tokenizeCodeLine(tpl.tail, language);

    // 留出前缀与尾缀视觉宽度，保证对话单行舒适不横向滚动
    const availableWidth = Math.max(54, 90 - stringVisualWidth(tpl.head) - stringVisualWidth(tpl.tail) - 4);
    const wrapped = wrapNovelText(spokenText, availableWidth);

    if (wrapped.length <= 1) {
      const escaped = escapeDoubleQuoted(wrapped[0] || spokenText);
      builder.addLine({
        kind: 'dialogue',
        indent,
        paragraphIndex,
        tokens: [
          ...headTokens,
          { type: 'str', text: `"${escaped}"` },
          ...tailTokens
        ]
      });
      return;
    }

    // 多行对话：保持完整语法合法（TS/Java/Go 用 + 拼接，Python 用括号内隐式拼接）
    const startLine = builder.currentLineNumber() + 1;
    builder.addLine({
      kind: 'dialogue',
      indent,
      paragraphIndex,
      tokens: headTokens
    });

    for (let i = 0; i < wrapped.length; i += 1) {
      const escaped = escapeDoubleQuoted(wrapped[i]);
      const isLast = i === wrapped.length - 1;
      const lineTokens = [
        { type: 'plain', text: contPad },
        { type: 'str', text: `"${escaped}"` }
      ];
      if (!isLast && !isPy) {
        lineTokens.push({ type: 'plain', text: ' ' });
        lineTokens.push({ type: 'op', text: '+' });
      }
      builder.addLine({
        kind: 'dialogue',
        indent: Math.min(4, indent + 1),
        paragraphIndex,
        tokens: lineTokens
      });
    }

    builder.addLine({
      kind: 'dialogue',
      indent,
      paragraphIndex,
      tokens: [{ type: 'plain', text: pad }, ...tailTokens]
    });

    const endLine = builder.currentLineNumber();
    if (endLine > startLine) {
      builder.registerFoldRange(startLine, endLine, 'dialogue_call', `${tpl.head}...${tpl.tail}`);
    }
  }

  /**
   * 深度混排模式：旁白放单行注释，引号对话编织进日志/审计/事件调用
   */
  function emitStealthNovelGroup(builder, language, groupItems, rng, stageTag) {
    if (!groupItems || groupItems.length === 0) return;

    const isJava = language === 'java';
    const isTs = language === 'typescript';
    const isPy = language === 'python';
    const indent = isJava ? 2 : 1;
    const pad = isJava ? '        ' : isTs ? '  ' : isPy ? '    ' : '\t';
    const lineCommentPrefix = isPy ? '# ' : '// ';
    const wrapWidth = isJava ? 86 : 90;

    for (let g = 0; g < groupItems.length; g += 1) {
      const { text, paragraphIndex } = groupItems[g];
      const segments = splitNarrationAndDialogue(text);

      for (let s = 0; s < segments.length; s += 1) {
        const seg = segments[s];
        if (seg.isDialogue) {
          emitStealthDialogue(builder, language, seg.text, paragraphIndex, rng, stageTag);
        } else {
          const wrapped = wrapNovelText(seg.text, wrapWidth);
          for (let w = 0; w < wrapped.length; w += 1) {
            builder.addLine({
              kind: 'novel',
              indent,
              paragraphIndex,
              tokens: [
                { type: 'plain', text: pad },
                { type: 'comment', text: lineCommentPrefix },
                { type: 'novel', text: wrapped[w] }
              ]
            });
          }
        }
      }

      if (g < groupItems.length - 1) {
        builder.addBlank(indent);
      }
    }
  }

  // ==================== 代码密度参数 ====================

  function getDensityProfile(density) {
    if (density === 'low') {
      return { minStep: 4, maxStep: 5, minChars: 340, maxParagraphs: 10, variant: 'compact' };
    }
    if (density === 'high') {
      return { minStep: 1, maxStep: 2, minChars: 110, maxParagraphs: 4, variant: 'extended' };
    }
    return { minStep: 2, maxStep: 3, minChars: 210, maxParagraphs: 7, variant: 'standard' };
  }

  // ==================== 老板键纯英文生产级代码库（每种严格 104~116 行，满足 95~120 行要求） ====================

  const BOSS_CODE_TEMPLATES = {
    typescript: {
      fileName: 'orderDispatchCoordinator.ts',
      lines: [
        'import { performance } from "node:perf_hooks";',
        'import { createHash, randomUUID } from "node:crypto";',
        'import type { Logger } from "../infra/logger";',
        'import type { MetricsClient } from "../infra/metrics";',
        'import type { RedisLockManager } from "../infra/redisLock";',
        'import type { OutboxRepository } from "../repositories/outboxRepo";',
        'import type { LedgerClient, LedgerCommitResult } from "../clients/ledgerClient";',
        '',
        'export type DispatchStatus = "PENDING" | "COMMITTED" | "DEGRADED" | "FAILED";',
        '',
        'export interface OrderLineItem {',
        '  readonly skuId: string;',
        '  readonly quantity: number;',
        '  readonly unitPriceCents: number;',
        '}',
        '',
        'export interface DispatchRequest {',
        '  readonly idempotencyKey: string;',
        '  readonly tenantId: string;',
        '  readonly region: string;',
        '  readonly expectedChecksum: string;',
        '  readonly items: readonly OrderLineItem[];',
        '}',
        '',
        'export interface DispatchReceipt {',
        '  readonly traceId: string;',
        '  readonly status: DispatchStatus;',
        '  readonly ledgerTxId: string;',
        '  readonly totalAmountCents: number;',
        '  readonly latencyMs: number;',
        '  readonly replayed: boolean;',
        '}',
        '',
        'const DEFAULT_LEASE_TTL_MS = 4000;',
        'const MAX_RETRY_ATTEMPTS = 3;',
        'const SLA_LATENCY_BUDGET_MS = 350;',
        'const MAX_BATCH_ITEMS = 250;',
        '',
        'export class OrderDispatchCoordinator {',
        '  private readonly receiptCache = new Map<string, DispatchReceipt>();',
        '',
        '  constructor(',
        '    private readonly ledgerClient: LedgerClient,',
        '    private readonly lockManager: RedisLockManager,',
        '    private readonly outboxRepo: OutboxRepository,',
        '    private readonly metrics: MetricsClient,',
        '    private readonly logger: Logger',
        '  ) {}',
        '',
        '  public async dispatchOrder(request: DispatchRequest, signal?: AbortSignal): Promise<DispatchReceipt> {',
        '    const startedAt = performance.now();',
        '    const traceId = randomUUID();',
        '    this.validateRequest(request);',
        '',
        '    const cached = this.receiptCache.get(request.idempotencyKey);',
        '    if (cached && cached.status === "COMMITTED") {',
        '      this.metrics.increment("dispatch.idempotency_hit", { region: request.region });',
        '      return { ...cached, replayed: true };',
        '    }',
        '',
        '    const shardKey = `dispatch:${request.tenantId}:${request.region}`;',
        '    const lease = await this.lockManager.acquire(shardKey, { ttlMs: DEFAULT_LEASE_TTL_MS });',
        '    if (!lease.acquired) {',
        '      this.metrics.increment("dispatch.lock_contention", { shard: shardKey });',
        '      throw new Error(`Shard lease busy: ${shardKey}`);',
        '    }',
        '',
        '    try {',
        '      const totalAmountCents = request.items.reduce((s, i) => s + i.quantity * i.unitPriceCents, 0);',
        '      const commitRes = await this.commitWithRetry(traceId, request, totalAmountCents, signal);',
        '      await this.outboxRepo.append({',
        '        aggregateId: commitRes.transactionId,',
        '        topic: "orders.dispatched.v2",',
        '        partitionKey: request.tenantId,',
        '        occurredAt: Date.now()',
        '      });',
        '      const latencyMs = Math.round(performance.now() - startedAt);',
        '      this.metrics.histogram("dispatch.latency_ms", latencyMs, { region: request.region });',
        '      if (latencyMs > SLA_LATENCY_BUDGET_MS) {',
        '        this.logger.warn({ traceId, latencyMs }, "Dispatch latency exceeded SLA budget");',
        '      }',
        '      const receipt: DispatchReceipt = {',
        '        traceId,',
        '        status: "COMMITTED",',
        '        ledgerTxId: commitRes.transactionId,',
        '        totalAmountCents,',
        '        latencyMs,',
        '        replayed: false',
        '      };',
        '      this.receiptCache.set(request.idempotencyKey, receipt);',
        '      return receipt;',
        '    } finally {',
        '      await lease.release();',
        '    }',
        '  }',
        '',
        '  private validateRequest(request: DispatchRequest): void {',
        '    if (!request.tenantId || !request.idempotencyKey) throw new Error("ERR_MISSING_KEY");',
        '    if (request.items.length === 0 || request.items.length > MAX_BATCH_ITEMS) {',
        '      throw new Error("ERR_INVALID_ITEM_COUNT");',
        '    }',
        '    const canonical = request.items.map((i) => `${i.skuId}:${i.quantity}:${i.unitPriceCents}`).join("|");',
        '    const digest = createHash("sha256").update(canonical).digest("hex");',
        '    if (digest !== request.expectedChecksum) throw new Error("ERR_CHECKSUM_MISMATCH");',
        '  }',
        '',
        '  private async commitWithRetry(traceId: string, req: DispatchRequest, amount: number, signal?: AbortSignal): Promise<LedgerCommitResult> {',
        '    let lastError: unknown;',
        '    for (let attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt += 1) {',
        '      if (signal?.aborted) throw new Error("ERR_REQUEST_ABORTED");',
        '      try {',
        '        return await this.ledgerClient.commit({ traceId, tenantId: req.tenantId, amountCents: amount });',
        '      } catch (err) {',
        '        lastError = err;',
        '        this.metrics.increment("ledger.retry", { attempt: String(attempt) });',
        '      }',
        '    }',
        '    throw lastError;',
        '  }',
        '}'
      ],
      folds: [
        [1, 7, 'import ...'],
        [11, 15, 'interface OrderLineItem'],
        [17, 23, 'interface DispatchRequest'],
        [25, 32, 'interface DispatchReceipt'],
        [39, 120, 'class OrderDispatchCoordinator'],
        [50, 95, 'dispatchOrder(...)'],
        [97, 105, 'validateRequest(...)'],
        [107, 119, 'commitWithRetry(...)']
      ]
    },

    python: {
      fileName: 'feature_batch_scheduler.py',
      lines: [
        'from __future__ import annotations',
        '',
        'import asyncio',
        'import hashlib',
        'import logging',
        'import time',
        'from dataclasses import dataclass, field',
        'from typing import Any, Mapping, Optional, Sequence',
        '',
        'from app.core.metrics import MetricsRecorder',
        'from app.infra.cache import AsyncFeatureCache',
        'from app.infra.coordinator import PartitionLeaseManager',
        '',
        'logger = logging.getLogger(__name__)',
        'DEFAULT_LEASE_TTL_SEC = 15.0',
        'MAX_CONCURRENT_CHUNKS = 8',
        'MAX_RETRY_ATTEMPTS = 3',
        'SLA_WARN_THRESHOLD_MS = 280.0',
        '',
        '',
        '@dataclass(frozen=True, slots=True)',
        'class FeatureRecord:',
        '    entity_id: str',
        '    namespace: str',
        '    vector: tuple[float, ...]',
        '    version: int',
        '',
        '',
        '@dataclass(slots=True)',
        'class ScheduleSummary:',
        '    batch_id: str',
        '    processed_count: int',
        '    cache_hits: int',
        '    failed_count: int',
        '    elapsed_ms: float',
        '    checksum: str',
        '    metadata: dict[str, Any] = field(default_factory=dict)',
        '',
        '',
        'class FeatureBatchScheduler:',
        '    def __init__(self, cache: AsyncFeatureCache, leases: PartitionLeaseManager, metrics: MetricsRecorder, scorer: Any) -> None:',
        '        self._cache = cache',
        '        self._leases = leases',
        '        self._metrics = metrics',
        '        self._scorer = scorer',
        '        self._semaphore = asyncio.Semaphore(MAX_CONCURRENT_CHUNKS)',
        '',
        '    async def execute_batch(self, batch_id: str, partition: str, records: Sequence[FeatureRecord]) -> ScheduleSummary:',
        '        started_at = time.perf_counter()',
        '        self._validate_records(batch_id, records)',
        '        lease = await self._leases.acquire(partition, ttl_sec=DEFAULT_LEASE_TTL_SEC)',
        '        if not lease.granted:',
        '            self._metrics.incr("scheduler.lease_contention", partition=partition)',
        '            raise RuntimeError(f"Partition lease busy: {partition}")',
        '',
        '        cache_hits = 0',
        '        pending: list[FeatureRecord] = []',
        '        try:',
        '            for rec in records:',
        '                cached = await self._cache.get(self._cache_key(rec))',
        '                if cached is not None:',
        '                    cache_hits += 1',
        '                else:',
        '                    pending.append(rec)',
        '',
        '            results = await asyncio.gather(',
        '                *(self._score_record_bounded(rec) for rec in pending),',
        '                return_exceptions=True,',
        '            )',
        '            failed = [r for r in results if isinstance(r, Exception)]',
        '            elapsed_ms = round((time.perf_counter() - started_at) * 1000.0, 2)',
        '            self._metrics.histogram("scheduler.batch_ms", elapsed_ms, partition=partition)',
        '            if elapsed_ms > SLA_WARN_THRESHOLD_MS:',
        '                logger.warning("Batch exceeded SLA budget", extra={"batch_id": batch_id})',
        '',
        '            return ScheduleSummary(',
        '                batch_id=batch_id,',
        '                processed_count=len(records) - len(failed),',
        '                cache_hits=cache_hits,',
        '                failed_count=len(failed),',
        '                elapsed_ms=elapsed_ms,',
        '                checksum=self._compute_batch_checksum(records),',
        '            )',
        '        finally:',
        '            await lease.release()',
        '',
        '    async def _score_record_bounded(self, record: FeatureRecord) -> Mapping[str, float]:',
        '        async with self._semaphore:',
        '            last_error: Optional[Exception] = None',
        '            for attempt in range(1, MAX_RETRY_ATTEMPTS + 1):',
        '                try:',
        '                    scored = await self._scorer.evaluate(record.entity_id, record.vector)',
        '                    await self._cache.set(self._cache_key(record), scored, ttl_sec=300)',
        '                    return scored',
        '                except TimeoutError as exc:',
        '                    last_error = exc',
        '                    await asyncio.sleep(0.04 * (2 ** attempt))',
        '            raise RuntimeError(f"Scoring failed for {record.entity_id}") from last_error',
        '',
        '    def _validate_records(self, batch_id: str, records: Sequence[FeatureRecord]) -> None:',
        '        if not batch_id or not records:',
        '            raise ValueError("Batch identifier and records must be non-empty")',
        '        for rec in records:',
        '            if len(rec.vector) == 0:',
        '                raise ValueError(f"Empty vector for entity={rec.entity_id}")',
        '',
        '    def _cache_key(self, record: FeatureRecord) -> str:',
        '        return f"feat:{record.namespace}:{record.entity_id}:v{record.version}"',
        '',
        '    def _compute_batch_checksum(self, records: Sequence[FeatureRecord]) -> str:',
        '        joined = "|".join(f"{r.entity_id}:{r.version}" for r in records)',
        '        return hashlib.sha256(joined.encode("utf-8")).hexdigest()'
      ],
      folds: [
        [1, 12, 'imports ...'],
        [21, 26, 'class FeatureRecord'],
        [29, 37, 'class ScheduleSummary'],
        [40, 112, 'class FeatureBatchScheduler'],
        [48, 85, 'execute_batch(...)'],
        [87, 98, '_score_record_bounded(...)']
      ]
    },

    java: {
      fileName: 'SettlementOrchestrator.java',
      lines: [
        'package com.nebula.core.settlement;',
        '',
        'import com.nebula.core.audit.AuditTrailRepository;',
        'import com.nebula.core.guard.CircuitBreakerRegistry;',
        'import com.nebula.core.guard.DistributedLockService;',
        'import com.nebula.core.ledger.LedgerEntry;',
        'import com.nebula.core.ledger.LedgerRepository;',
        'import io.micrometer.core.instrument.MeterRegistry;',
        'import java.math.BigDecimal;',
        'import java.time.Duration;',
        'import java.time.Instant;',
        'import java.util.List;',
        'import java.util.Map;',
        'import java.util.Objects;',
        'import java.util.concurrent.ConcurrentHashMap;',
        'import java.util.concurrent.TimeUnit;',
        '',
        'public final class SettlementOrchestrator {',
        '    private static final Duration LOCK_TTL = Duration.ofSeconds(4);',
        '    private static final long SLA_BUDGET_MS = 400L;',
        '    private static final int MAX_ENTRIES_PER_BATCH = 500;',
        '',
        '    private final LedgerRepository ledgerRepo;',
        '    private final DistributedLockService lockService;',
        '    private final CircuitBreakerRegistry circuitBreakers;',
        '    private final AuditTrailRepository auditTrail;',
        '    private final MeterRegistry meterRegistry;',
        '    private final Map<String, SettlementReceipt> receiptCache = new ConcurrentHashMap<>();',
        '',
        '    public SettlementOrchestrator(LedgerRepository ledgerRepo, DistributedLockService lockService,',
        '            CircuitBreakerRegistry circuitBreakers, AuditTrailRepository auditTrail, MeterRegistry meterRegistry) {',
        '        this.ledgerRepo = Objects.requireNonNull(ledgerRepo);',
        '        this.lockService = Objects.requireNonNull(lockService);',
        '        this.circuitBreakers = Objects.requireNonNull(circuitBreakers);',
        '        this.auditTrail = Objects.requireNonNull(auditTrail);',
        '        this.meterRegistry = Objects.requireNonNull(meterRegistry);',
        '    }',
        '',
        '    public SettlementReceipt orchestrate(SettlementRequest request) {',
        '        final Instant startedAt = Instant.now();',
        '        validatePreconditions(request);',
        '        SettlementReceipt existing = receiptCache.get(request.idempotencyKey());',
        '        if (existing != null && existing.isCommitted()) {',
        '            meterRegistry.counter("settlement.idempotency_hit").increment();',
        '            return existing.withReplayed(true);',
        '        }',
        '        if (circuitBreakers.isOpen(request.channelCode())) {',
        '            meterRegistry.counter("settlement.circuit_open", "ch", request.channelCode()).increment();',
        '            throw new ChannelUnavailableException(request.channelCode());',
        '        }',
        '        final String shardKey = "settlement:" + request.merchantId() + ":" + request.currency();',
        '        if (!lockService.tryLock(shardKey, LOCK_TTL)) {',
        '            meterRegistry.counter("settlement.lock_busy", "shard", shardKey).increment();',
        '            throw new ShardBusyException(shardKey);',
        '        }',
        '        try {',
        '            BigDecimal netBalance = verifyDoubleEntryBalance(request.entries());',
        '            int updated = ledgerRepo.casState(request.batchId(), request.expectedVersion(), BatchState.CLEARING);',
        '            if (updated == 0) {',
        '                meterRegistry.counter("settlement.cas_conflict").increment();',
        '                throw new OptimisticLockException(request.batchId());',
        '            }',
        '            ledgerRepo.commitEntries(request.batchId(), request.entries());',
        '            auditTrail.appendClearedEvent(request.batchId(), request.merchantId(), netBalance);',
        '            long elapsedMs = Duration.between(startedAt, Instant.now()).toMillis();',
        '            meterRegistry.timer("settlement.latency_ms").record(elapsedMs, TimeUnit.MILLISECONDS);',
        '            if (elapsedMs > SLA_BUDGET_MS) {',
        '                meterRegistry.counter("settlement.sla_breach").increment();',
        '            }',
        '            SettlementReceipt receipt = SettlementReceipt.committed(',
        '                request.batchId(), request.entries().size(), elapsedMs',
        '            );',
        '            receiptCache.put(request.idempotencyKey(), receipt);',
        '            return receipt;',
        '        } finally {',
        '            lockService.unlock(shardKey);',
        '        }',
        '    }',
        '',
        '    private void validatePreconditions(SettlementRequest request) {',
        '        if (request == null || request.entries() == null || request.entries().isEmpty()) {',
        '            throw new IllegalArgumentException("ERR_EMPTY_SETTLEMENT_REQUEST");',
        '        }',
        '        if (request.entries().size() > MAX_ENTRIES_PER_BATCH) {',
        '            throw new IllegalArgumentException("ERR_BATCH_SIZE_EXCEEDED");',
        '        }',
        '    }',
        '',
        '    private BigDecimal verifyDoubleEntryBalance(List<LedgerEntry> entries) {',
        '        BigDecimal debit = BigDecimal.ZERO;',
        '        BigDecimal credit = BigDecimal.ZERO;',
        '        for (LedgerEntry entry : entries) {',
        '            if (entry.isDebit()) {',
        '                debit = debit.add(entry.amount());',
        '            } else {',
        '                credit = credit.add(entry.amount());',
        '            }',
        '        }',
        '        BigDecimal delta = debit.subtract(credit);',
        '        if (delta.signum() != 0) {',
        '            throw new LedgerMismatchException("Double-entry imbalance: " + delta);',
        '        }',
        '        return debit;',
        '    }',
        '}'
      ],
      folds: [
        [3, 16, 'import ...'],
        [18, 105, 'class SettlementOrchestrator'],
        [30, 37, 'SettlementOrchestrator(...)'],
        [39, 78, 'orchestrate(...)'],
        [89, 104, 'verifyDoubleEntryBalance(...)']
      ]
    },

    go: {
      fileName: 'upstream_mesh_router.go',
      lines: [
        'package handler',
        '',
        'import (',
        '\t"context"',
        '\t"errors"',
        '\t"fmt"',
        '\t"hash/crc32"',
        '\t"sync"',
        '\t"sync/atomic"',
        '\t"time"',
        '',
        '\t"kestrel/internal/proxy/balancer"',
        '\t"kestrel/internal/proxy/breaker"',
        '\t"kestrel/internal/proxy/metrics"',
        '\t"kestrel/internal/proxy/pool"',
        ')',
        '',
        'var (',
        '\tErrRateLimited  = errors.New("proxy: tenant rate limited")',
        '\tErrCorruptFrame = errors.New("proxy: frame checksum mismatch")',
        '\tErrCircuitOpen  = errors.New("proxy: upstream circuit open")',
        ')',
        '',
        'type RouterConfig struct {',
        '\tDialTimeout     time.Duration',
        '\tSlowThresholdMs float64',
        '\tMaxRetries      int',
        '}',
        '',
        'type RouteRequest struct {',
        '\tTraceID  string',
        '\tTenantID string',
        '\tCluster  string',
        '\tHashKey  string',
        '\tPayload  []byte',
        '\tChecksum uint32',
        '}',
        '',
        'type RouteResponse struct {',
        '\tTraceID    string',
        '\tUpstream   string',
        '\tStatusCode int',
        '\tLatencyMs  float64',
        '\tEpoch      uint64',
        '}',
        '',
        'type UpstreamMeshRouter struct {',
        '\tcfg      RouterConfig',
        '\tbalancer balancer.Picker',
        '\tbreaker  breaker.Registry',
        '\tpool     pool.ConnPool',
        '\tmetrics  metrics.Sink',
        '\tepoch    uint64',
        '\tmu       sync.RWMutex',
        '\tcache    map[string]RouteResponse',
        '}',
        '',
        'func NewUpstreamMeshRouter(cfg RouterConfig, b balancer.Picker, p pool.ConnPool, m metrics.Sink) *UpstreamMeshRouter {',
        '\tif cfg.MaxRetries <= 0 {',
        '\t\tcfg.MaxRetries = 3',
        '\t}',
        '\treturn &UpstreamMeshRouter{cfg: cfg, balancer: b, pool: p, metrics: m, cache: make(map[string]RouteResponse, 256)}',
        '}',
        '',
        'func (r *UpstreamMeshRouter) Forward(ctx context.Context, req *RouteRequest) (*RouteResponse, error) {',
        '\tstartedAt := time.Now()',
        '\tif err := ctx.Err(); err != nil {',
        '\t\treturn nil, fmt.Errorf("context expired before forward: %w", err)',
        '\t}',
        '\tif got := crc32.ChecksumIEEE(req.Payload); got != req.Checksum {',
        '\t\tr.metrics.Inc("proxy.crc_mismatch", req.Cluster)',
        '\t\treturn nil, fmt.Errorf("%w: got=%x want=%x", ErrCorruptFrame, got, req.Checksum)',
        '\t}',
        '\tendpoint, err := r.balancer.Pick(req.Cluster, req.HashKey)',
        '\tif err != nil {',
        '\t\tr.metrics.Inc("proxy.no_healthy_upstream", req.Cluster)',
        '\t\treturn nil, fmt.Errorf("pick upstream: %w", err)',
        '\t}',
        '\tif r.breaker.IsOpen(endpoint.Addr) {',
        '\t\tr.metrics.Inc("proxy.circuit_open", endpoint.Addr)',
        '\t\treturn nil, fmt.Errorf("%w: %s", ErrCircuitOpen, endpoint.Addr)',
        '\t}',
        '\tstatusCode, err := r.dispatchWithRetry(ctx, endpoint.Addr, req.Payload)',
        '\tif err != nil {',
        '\t\tr.breaker.RecordFailure(endpoint.Addr)',
        '\t\treturn nil, err',
        '\t}',
        '\tr.breaker.RecordSuccess(endpoint.Addr)',
        '\tlatencyMs := float64(time.Since(startedAt).Microseconds()) / 1000.0',
        '\tr.metrics.Observe("proxy.forward_ms", latencyMs)',
        '\tresp := RouteResponse{',
        '\t\tTraceID: req.TraceID, Upstream: endpoint.Addr, StatusCode: statusCode,',
        '\t\tLatencyMs: latencyMs, Epoch: atomic.AddUint64(&r.epoch, 1),',
        '\t}',
        '\tr.storeCache(req.HashKey, resp)',
        '\treturn &resp, nil',
        '}',
        '',
        'func (r *UpstreamMeshRouter) dispatchWithRetry(ctx context.Context, addr string, payload []byte) (int, error) {',
        '\tvar lastErr error',
        '\tfor attempt := 1; attempt <= r.cfg.MaxRetries; attempt++ {',
        '\t\tconn, err := r.pool.Acquire(ctx, addr, r.cfg.DialTimeout)',
        '\t\tif err != nil {',
        '\t\t\tlastErr = err',
        '\t\t\tcontinue',
        '\t\t}',
        '\t\tcode, writeErr := conn.SendFrame(ctx, payload)',
        '\t\tr.pool.Release(conn)',
        '\t\tif writeErr == nil { return code, nil }',
        '\t\tlastErr = writeErr',
        '\t}',
        '\treturn 0, fmt.Errorf("upstream %s failed after retries: %w", addr, lastErr)',
        '}',
        '',
        'func (r *UpstreamMeshRouter) storeCache(key string, resp RouteResponse) {',
        '\tr.mu.Lock()',
        '\tdefer r.mu.Unlock()',
        '\tr.cache[key] = resp',
        '}'
      ],
      folds: [
        [3, 16, 'import (...)'],
        [24, 28, 'type RouterConfig struct'],
        [30, 37, 'type RouteRequest struct'],
        [47, 56, 'type UpstreamMeshRouter struct'],
        [65, 97, 'func (r *UpstreamMeshRouter) Forward(...)'],
        [99, 113, 'func (r *UpstreamMeshRouter) dispatchWithRetry(...)']
      ]
    }
  };

  // 语义提取黑名单：语言关键字、标准库与常见保留词，严禁被当作业务词映射造成语法冲突
  const RESERVED_IDENTIFIERS = new Set([
    'abstract', 'any', 'as', 'async', 'await', 'boolean', 'break', 'byte', 'case', 'catch',
    'char', 'class', 'const', 'continue', 'debugger', 'default', 'defer', 'def', 'del',
    'delete', 'do', 'double', 'elif', 'else', 'enum', 'error', 'eval', 'except', 'export',
    'extends', 'false', 'final', 'finally', 'float', 'for', 'from', 'func', 'function',
    'get', 'global', 'go', 'goto', 'if', 'implements', 'import', 'in', 'instanceof', 'int',
    'interface', 'is', 'lambda', 'let', 'long', 'make', 'map', 'match', 'module', 'native',
    'new', 'nil', 'none', 'not', 'null', 'number', 'object', 'of', 'or', 'override', 'package',
    'pass', 'private', 'protected', 'public', 'raise', 'range', 'readonly', 'return', 'select',
    'self', 'set', 'short', 'static', 'str', 'string', 'struct', 'super', 'switch', 'symbol',
    'synchronized', 'this', 'throw', 'throws', 'true', 'try', 'type', 'typeof', 'undefined',
    'unknown', 'using', 'var', 'void', 'volatile', 'while', 'with', 'yield',
    'Array', 'Boolean', 'Date', 'Error', 'Function', 'JSON', 'Map', 'Math', 'Number', 'Object',
    'Promise', 'RegExp', 'Set', 'String', 'Symbol', 'WeakMap', 'WeakSet', 'Record', 'Partial',
    'Required', 'Readonly', 'Pick', 'Omit', 'Buffer', 'URL', 'URLSearchParams', 'Console',
    'List', 'Dict', 'Tuple', 'Optional', 'Union', 'Sequence', 'Mapping', 'Callable', 'Any',
    'Exception', 'RuntimeException', 'IllegalStateException', 'IllegalArgumentException',
    'Override', 'Deprecated', 'SuppressWarnings', 'BigDecimal', 'Instant', 'Duration',
    'CompletableFuture', 'TimeUnit', 'Collections', 'Arrays', 'Objects', 'System', 'Thread',
    'Integer', 'Long', 'Double', 'Float', 'Short', 'Byte', 'Character', 'Throwable',
    'Context', 'Writer', 'Reader', 'Closer', 'Builder', 'Factory', 'Main', 'Test', 'Spec',
    'console', 'window', 'document', 'location', 'navigator', 'history', 'chrome', 'process',
    'require', 'exports', 'length', 'value', 'values', 'keys', 'entries', 'items', 'index',
    'result', 'results', 'data', 'info', 'name', 'title', 'text', 'body', 'head', 'node',
    'list', 'args', 'kwargs', 'opts', 'options', 'config', 'state', 'props', 'event', 'target',
    'source', 'input', 'output', 'status', 'code', 'message', 'reason', 'count', 'total',
    'size', 'width', 'height', 'start', 'end', 'prev', 'next', 'first', 'last', 'current',
    'active', 'enabled', 'disabled', 'visible', 'hidden', 'valid', 'ready', 'done', 'ok',
    'err', 'ctx', 'req', 'res', 'rep', 'ret', 'tmp', 'val', 'key', 'idx', 'num', 'pos', 'len',
    'fmt', 'log', 'time', 'sync', 'atomic', 'context', 'errors', 'strings', 'bytes', 'json',
    'http', 'math', 'sort', 'path', 'os', 'io', 'net', 'url', 're', 'sys', 'asyncio', 'hashlib',
    'logging', 'typing', 'dataclasses', 'dataclass', 'field', 'annotations', 'performance',
    '__init__', '__str__', '__repr__', '__main__', 'main', 'init', 'toString', 'valueOf',
    'equals', 'hashCode', 'constructor', 'prototype', 'render', 'mount', 'unmount', 'destroy'
  ]);

  function toCamelCase(str) {
    const clean = String(str || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/[^A-Za-z0-9_$-]/g, ' ')
      .replace(/[-_]+/g, ' ')
      .trim();
    if (!clean) return '';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '';
    return parts
      .map((p, idx) => {
        const lower = p.toLowerCase();
        if (idx === 0) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join('');
  }

  function toPascalCase(str) {
    const camel = toCamelCase(str);
    return camel ? camel.charAt(0).toUpperCase() + camel.slice(1) : '';
  }

  function toSnakeCase(str) {
    return String(str || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .toLowerCase();
  }

  function isValidBusinessIdent(name, style) {
    if (!name || typeof name !== 'string') return false;
    if (name.length < 4 || name.length > 26) return false;
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return false;
    if (RESERVED_IDENTIFIERS.has(name) || RESERVED_IDENTIFIERS.has(name.toLowerCase())) return false;
    if (/^(?:test|mock|stub|dummy|temp|foo|bar|baz)/i.test(name)) return false;
    if (style === 'pascal') {
      return /^[A-Z][A-Za-z0-9]{3,25}$/.test(name) && !/^[A-Z0-9_]+$/.test(name);
    }
    return true;
  }

  function applyReplacementsToLine(rawLine, replacements) {
    if (!rawLine || !replacements || replacements.length === 0) return rawLine;
    let out = rawLine;
    for (let i = 0; i < replacements.length; i += 1) {
      const [pattern, replacement] = replacements[i];
      out = out.replace(pattern, replacement);
    }
    return out;
  }

  function buildDomainReplacements(language, profile, chapterIndex, currentFileName) {
    if (!profile || typeof profile !== 'object') return [];

    const usedLower = new Set();
    if (currentFileName) {
      const base = String(currentFileName).replace(/\.[^.]+$/, '');
      if (base) usedLower.add(base.toLowerCase());
    }

    const pickUnique = (pool, used, transform, fallbackList) => {
      const merged = (Array.isArray(pool) ? pool : []).concat(fallbackList || []);
      for (let i = 0; i < merged.length; i += 1) {
        const raw = merged[(i + chapterIndex) % merged.length];
        const val = transform ? transform(raw) : raw;
        const low = val ? val.toLowerCase() : '';
        if (val && val.length >= 4 && val.length <= 26 && !used.has(low) && !RESERVED_IDENTIFIERS.has(val) && !RESERVED_IDENTIFIERS.has(low)) {
          used.add(low);
          return val;
        }
      }
      return null;
    };

    const used = usedLower;
    const reps = [];
    const addWordRep = (from, to) => {
      if (!from || !to || from === to) return;
      reps.push([new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), to]);
    };
    const addLiteralRep = (from, to) => {
      if (!from || !to || from === to) return;
      reps.push([new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), to]);
    };

    const metricsPrefix = (profile.metricsPrefix || toSnakeCase(profile.projectName) || 'core_service').slice(0, 18);
    const pascalPool = profile.types || [];
    const varCamelPool = (profile.vars || []).concat(profile.funcs || []);
    const funcCamelPool = (profile.funcs || []).concat(profile.vars || []);
    const varSnakePool = (profile.vars || []).concat(profile.funcs || []).map(toSnakeCase);
    const funcSnakePool = (profile.funcs || []).concat(profile.vars || []).map(toSnakeCase);

    if (language === 'typescript') {
      const tPayload = pickUnique(pascalPool, used, toPascalCase, ['DomainPayload', 'TaskPayload']);
      const tReceipt = pickUnique(pascalPool, used, toPascalCase, ['DomainReceipt', 'SyncReceipt']);
      const tContext = pickUnique(pascalPool, used, toPascalCase, ['RuntimeContext', 'ServiceContext']);
      const tOptions = pickUnique(pascalPool, used, toPascalCase, ['StageOptions', 'RunOptions']);

      const vCache = pickUnique(varCamelPool, used, toCamelCase, ['stateCache', 'localStore']);
      const vLru = pickUnique(varCamelPool, used, toCamelCase, ['entryIndex', 'hotStore']);
      const vLock = pickUnique(varCamelPool, used, toCamelCase, ['leaseGuard', 'syncLock']);
      const vQuota = pickUnique(varCamelPool, used, toCamelCase, ['ratePolicy', 'limitGuard']);
      const vBreaker = pickUnique(varCamelPool, used, toCamelCase, ['healthGuard', 'routeBreaker']);
      const vOutbox = pickUnique(varCamelPool, used, toCamelCase, ['eventStore', 'recordRepo']);
      const vRouter = pickUnique(varCamelPool, used, toCamelCase, ['routeEngine', 'edgeRouter']);
      const vPool = pickUnique(varCamelPool, used, toCamelCase, ['taskRunner', 'execPool']);

      const modSlug = toCamelCase(profile.projectName || 'core') || 'core';
      const seg0 = toCamelCase(profile.folderSegments && profile.folderSegments[0]) || 'store';
      const seg1 = toCamelCase(profile.folderSegments && profile.folderSegments[1]) || 'guards';
      addLiteralRep('../types/dispatch', `../types/${modSlug}`);
      addLiteralRep('../infra/cache', `../core/${seg0}`);
      addLiteralRep('../infra/guards', `../core/${seg1}`);
      addLiteralRep('"dispatch.', `"${metricsPrefix}.`);
      addLiteralRep('`dispatch:', `\`${metricsPrefix}:`);
      addLiteralRep('"pipeline.', `"${metricsPrefix}.`);
      addLiteralRep('"orders.', `"${metricsPrefix}.`);

      addWordRep('DispatchPayload', tPayload);
      addWordRep('DispatchReceipt', tReceipt);
      addWordRep('ExecutionContext', tContext);
      addWordRep('StageExecutionOptions', tOptions);
      addWordRep('redisCache', vCache);
      addWordRep('hotKeyLru', vLru);
      addWordRep('lockManager', vLock);
      addWordRep('quotaGuard', vQuota);
      addWordRep('circuitBreaker', vBreaker);
      addWordRep('outboxRepo', vOutbox);
      addWordRep('fallbackRouter', vRouter);
      addWordRep('workerPool', vPool);
      return reps;
    }

    if (language === 'python') {
      const pyPkg = profile.pythonPackage || toSnakeCase(profile.projectName) || 'core_app';
      const tCtx = pickUnique(pascalPool, used, toPascalCase, ['ServiceContext', 'WorkerContext']);
      const vCache = pickUnique(varSnakePool, used, toSnakeCase, ['state_cache', 'result_cache']);
      const vCoord = pickUnique(varSnakePool, used, toSnakeCase, ['task_coordinator', 'sync_manager']);
      const fnPrefix = pickUnique(funcSnakePool, used, toSnakeCase, ['run_pipeline', 'execute_job']);

      addLiteralRep('from app.core.telemetry', `from ${pyPkg}.telemetry`);
      addLiteralRep('from app.infra.cache', `from ${pyPkg}.cache`);
      addLiteralRep('"worker.', `"${metricsPrefix}.`);
      addLiteralRep('"prod-core"', `"${metricsPrefix}"`);
      addWordRep('PipelineContext', tCtx);
      addWordRep('feature_cache', vCache);
      addWordRep('coordinator', vCoord);
      if (fnPrefix) {
        reps.push([/\bprocess_batch_(\d+)\b/g, `${fnPrefix}_$1`]);
      }
      return reps;
    }

    if (language === 'java') {
      const javaPkg = profile.javaPackage || `com.${toCamelCase(profile.projectName || 'app').toLowerCase()}.core`;
      const tRepo = pickUnique(pascalPool, used, toPascalCase, ['DomainRepository', 'EntityStore']);
      const tAudit = pickUnique(pascalPool, used, toPascalCase, ['EventAuditStore', 'TraceRepository']);
      const tReceipt = pickUnique(pascalPool, used, toPascalCase, ['ExecutionReceipt', 'TaskResult']);
      const tRequest = pickUnique(pascalPool, used, toPascalCase, ['ServiceRequest', 'CommandPayload']);
      const tCtx = pickUnique(pascalPool, used, toPascalCase, ['ServiceContext', 'RequestContext']);
      const fnVerb = pickUnique(funcCamelPool, used, toCamelCase, ['processBatch', 'executeStage']);

      addLiteralRep('package com.nebula.core.settlement;', `package ${javaPkg};`);
      addLiteralRep('com.nebula.core.audit.', `${javaPkg}.audit.`);
      addLiteralRep('com.nebula.core.guard.', `${javaPkg}.guard.`);
      addLiteralRep('com.nebula.core.ledger.', `${javaPkg}.repo.`);
      addLiteralRep('"settlement.', `"${metricsPrefix}.`);

      addWordRep('LedgerRepository', tRepo);
      addWordRep('AuditTrailRepository', tAudit);
      addWordRep('SettlementReceipt', tReceipt);
      addWordRep('SettlementRequest', tRequest);
      addWordRep('ExecutionContext', tCtx);
      if (fnVerb) {
        reps.push([/\breconcileBatch(\d+)\b/g, `${fnVerb}$1`]);
      }
      return reps;
    }

    if (language === 'go') {
      const goMod = profile.goModule || toSnakeCase(profile.projectName).replace(/_/g, '-') || 'service';
      const tRouter = pickUnique(pascalPool, used, toPascalCase, ['ServiceRouter', 'CoreHandler']);
      const tResp = pickUnique(pascalPool, used, toPascalCase, ['HandlerResponse', 'TaskResponse']);
      const tReq = pickUnique(pascalPool, used, toPascalCase, ['HandlerRequest', 'TaskRequest']);
      const fnVerb = pickUnique(funcCamelPool, used, toPascalCase, ['ProcessStage', 'ExecuteSegment']);

      addLiteralRep('"kestrel/internal/proxy/', `"${goMod}/internal/`);
      addLiteralRep('"mesh.', `"${metricsPrefix}.`);
      addWordRep('MeshRouter', tRouter);
      addWordRep('SegmentResponse', tResp);
      addWordRep('SegmentRequest', tReq);
      if (fnVerb) {
        reps.push([/\bHandleSegment(\d+)\b/g, `${fnVerb}$1`]);
      }
      return reps;
    }

    return reps;
  }

  // ==================== 对外核心 API ====================

  const CodeWeaver = {
    /**
     * 将小说章节编织为高仿真生产级代码视图模型
     * 支持可选 domainProfile（从本地项目提取的纯净语义画像），保持 100% 内置库级别闭合工整结构
     */
    weaveChapter(chapterData, settings, domainProfile) {
      const merged = typeof NS.mergeSettings === 'function' ? NS.mergeSettings(settings) : Object.assign({}, settings);
      const activeProfile =
        domainProfile && Array.isArray(domainProfile.fileNames) && domainProfile.fileNames.length > 0
          ? domainProfile
          : null;
      const effectiveLangId = activeProfile && activeProfile.language ? activeProfile.language : merged.language;
      const langMeta = getLanguageMeta(effectiveLangId);
      const language = langMeta.id;
      const weaveMode = merged.weaveMode === 'stealth' ? 'stealth' : 'comfort';
      const densityProfile = getDensityProfile(merged.codeDensity);

      const safeChapter = chapterData || {};
      const paragraphs = Array.isArray(safeChapter.paragraphs) ? safeChapter.paragraphs : [];
      const chapterIndex = deriveChapterIndex(safeChapter);
      const stageTag = pad2(chapterIndex + 1);

      let fileName =
        typeof NS.getFakeFileName === 'function'
          ? NS.getFakeFileName(chapterIndex, language)
          : `pipelineStage${stageTag}${langMeta.ext || '.ts'}`;
      let folderPath = langMeta.folderPrefix;
      let projectName = langMeta.projectName;

      if (activeProfile) {
        const idx = chapterIndex % activeProfile.fileNames.length;
        const cycle = Math.floor(chapterIndex / activeProfile.fileNames.length);
        const origName = activeProfile.fileNames[idx];
        if (cycle === 0) {
          fileName = origName;
        } else {
          const dot = origName.lastIndexOf('.');
          fileName =
            dot > 0
              ? `${origName.slice(0, dot)}_v${cycle + 1}${origName.slice(dot)}`
              : `${origName}_v${cycle + 1}`;
        }
        if (Array.isArray(activeProfile.folderPaths) && activeProfile.folderPaths.length > 0) {
          folderPath = activeProfile.folderPaths[idx % activeProfile.folderPaths.length];
        }
        if (activeProfile.projectName) {
          projectName = activeProfile.projectName;
        }
      }

      const seedStr = `${safeChapter.bookId || ''}:${safeChapter.chapterId || chapterIndex}:${language}`;
      const rng = createRng(hashString(seedStr));
      const domainReps = activeProfile ? buildDomainReplacements(language, activeProfile, chapterIndex, fileName) : [];
      const mapLine = (line) => (domainReps.length ? applyReplacementsToLine(line, domainReps) : line);
      const mapBlock = (arr) => (domainReps.length ? arr.map(mapLine) : arr);

      const scaffold = buildChapterScaffold(
        language,
        fileName,
        stageTag,
        safeChapter.chapterTitle,
        safeChapter.bookTitle
      );
      const pool = SNIPPET_POOLS[language] || SNIPPET_POOLS.typescript;

      // 生成确定性打乱的片段池索引顺序，保证同章内容稳定且相邻代码片段不重复
      const poolOrder = pool.map((_, idx) => idx);
      for (let i = poolOrder.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = poolOrder[i];
        poolOrder[i] = poolOrder[j];
        poolOrder[j] = tmp;
      }
      let poolCursor = 0;

      const builder = createDocumentBuilder(language);

      // 1. 文件头导入区
      builder.addCodeBlock(mapBlock(scaffold.imports), 'imports', 'imports ...', 'header');
      builder.addBlank(0);

      // 2. 类型/类/接口定义（Java 类体延续到文件末尾闭合，在收尾处注册完整折叠区间）
      const typeDefStartLine = builder.currentLineNumber() + 1;
      const mappedTypeDef = mapBlock(scaffold.typeDef);
      if (language === 'java') {
        builder.addCodeBlock(mappedTypeDef, null, null, 'code');
      } else {
        builder.addCodeBlock(mappedTypeDef, 'type_def', 'type / class definition', 'code');
      }
      builder.addBlank(0);

      // 3. 章节元信息文档注释（TS / Java / Go 放在方法签名上方；Python 放函数体内 docstring）
      if (language !== 'python') {
        emitHeaderDoc(builder, language, scaffold.headerDocLines);
      }

      // 4. 主入口方法签名 + 初始化语句
      const mappedFnSig = mapLine(scaffold.fnSignature);
      const mainFnStartLine = builder.addCodeLine(mappedFnSig, 'code');
      if (language === 'python') {
        emitHeaderDoc(builder, language, scaffold.headerDocLines);
      }
      builder.addCodeBlock(mapBlock(scaffold.fnPreamble), null, null, 'code');
      builder.addBlank(1);

      // 5. 按「段落数 + 累计正文字数」双阈值规划分组，避免短对话被假代码频繁打断
      let pIdx = 0;
      while (pIdx < paragraphs.length) {
        const targetMinParas = randInt(rng, densityProfile.minStep, densityProfile.maxStep);
        const group = [];
        let groupChars = 0;
        while (pIdx < paragraphs.length) {
          const text = String(paragraphs[pIdx] || '');
          group.push({ text, paragraphIndex: pIdx });
          groupChars += text.replace(/\s+/g, '').length;
          pIdx += 1;

          const reachedMinParas = group.length >= targetMinParas;
          const reachedMinChars = groupChars >= densityProfile.minChars;
          const reachedHardCap = group.length >= densityProfile.maxParagraphs;
          if ((reachedMinParas && reachedMinChars) || reachedHardCap) {
            break;
          }
        }

        if (weaveMode === 'stealth') {
          emitStealthNovelGroup(builder, language, group, rng, stageTag);
        } else {
          emitComfortNovelGroup(builder, language, group);
        }

        builder.addBlank(1);

        // 在下一组段落前（或最后一段后收尾前）插入一套逼真的业务代码片段
        const snippet = pool[poolOrder[poolCursor % poolOrder.length]];
        poolCursor += 1;
        const snippetLines = mapBlock(snippet[densityProfile.variant] || snippet.standard);
        builder.addCodeBlock(snippetLines, 'code_block', snippet.summary, 'code');
        builder.addBlank(1);
      }

      // 6. 方法收尾与返回语句
      builder.addCodeBlock(mapBlock(scaffold.fnOutro), null, null, 'code');
      const mainFnEndLine =
        language === 'java' ? builder.currentLineNumber() - 1 : builder.currentLineNumber();
      builder.registerFoldRange(mainFnStartLine, mainFnEndLine, 'main_fn', mappedFnSig.trim());
      if (language === 'java') {
        builder.registerFoldRange(
          typeDefStartLine,
          builder.currentLineNumber(),
          'class_def',
          mappedTypeDef[0].trim()
        );
      }

      // 7. 汇总统计
      let novelLines = 0;
      for (let i = 0; i < builder.lines.length; i += 1) {
        const kind = builder.lines[i].kind;
        if (kind === 'novel' || kind === 'dialogue') {
          novelLines += 1;
        }
      }

      const wordCount =
        typeof safeChapter.wordCount === 'number'
          ? safeChapter.wordCount
          : paragraphs.reduce((acc, p) => acc + p.replace(/\s+/g, '').length, 0);

      return {
        fileName,
        folderPath,
        projectName,
        language,
        chapterTitle: safeChapter.chapterTitle || `Stage ${stageTag}`,
        bookTitle: safeChapter.bookTitle || projectName,
        isCustomDomain: Boolean(activeProfile),
        lines: builder.lines,
        foldGroups: builder.foldGroups,
        stats: {
          totalLines: builder.lines.length,
          novelLines,
          wordCount
        }
      };
    },

    /**
     * 生成 95~120 行纯英文零小说内容的生产级核心后端服务代码（供老板键秒切）
     * 若启用了项目语义画像，同样以 100% 闭合工整骨架呈现，并融入用户真实项目符号。
     */
    generateBossCode(languageId, domainProfile) {
      const activeProfile =
        domainProfile && Array.isArray(domainProfile.fileNames) && domainProfile.fileNames.length > 0
          ? domainProfile
          : null;
      const effectiveLang = activeProfile && activeProfile.language ? activeProfile.language : languageId;
      const langMeta = getLanguageMeta(effectiveLang);
      const language = langMeta.id;
      const tpl = BOSS_CODE_TEMPLATES[language] || BOSS_CODE_TEMPLATES.typescript;
      const fileName = activeProfile ? activeProfile.fileNames[0] : tpl.fileName;
      const domainReps = activeProfile ? buildDomainReplacements(language, activeProfile, 0, fileName) : [];
      const builder = createDocumentBuilder(language);

      for (let i = 0; i < tpl.lines.length; i += 1) {
        const rawLine = domainReps.length ? applyReplacementsToLine(tpl.lines[i], domainReps) : tpl.lines[i];
        const kind = i < 16 && (rawLine.startsWith('import') || rawLine.startsWith('from ') || rawLine.startsWith('package '))
          ? 'header'
          : rawLine.trim() === ''
            ? 'blank'
            : 'code';
        builder.addCodeLine(rawLine, kind);
      }

      if (Array.isArray(tpl.folds)) {
        for (let i = 0; i < tpl.folds.length; i += 1) {
          const [start, end, summary] = tpl.folds[i];
          builder.registerFoldRange(start, end, 'boss_fold', summary);
        }
      }

      const folderPath =
        activeProfile && Array.isArray(activeProfile.folderPaths) && activeProfile.folderPaths.length > 0
          ? activeProfile.folderPaths[0]
          : langMeta.folderPrefix;
      const projectName = (activeProfile && activeProfile.projectName) || langMeta.projectName;

      return {
        fileName,
        folderPath,
        projectName,
        language,
        chapterTitle: fileName,
        bookTitle: projectName,
        lines: builder.lines,
        foldGroups: builder.foldGroups,
        stats: {
          totalLines: builder.lines.length,
          novelLines: 0,
          wordCount: 0
        }
      };
    },

    /**
     * 语义画像提取器：从本地项目代码仓中提取纯净的工程名、目录、文件名、包名、类型名、函数名与变量名，
     * 绝不直接粘贴任何残缺源码行，从而保证生成的代码 100% 达到内置库级别的语法完整与视觉工整。
     */
    extractDomainProfile(rawFiles, options) {
      if (!Array.isArray(rawFiles) || rawFiles.length === 0) return null;
      const opts = options || {};

      const inferLang = (fileName) => {
        const lower = String(fileName || '').toLowerCase();
        if (/\.(py|pyw)$/i.test(lower)) return 'python';
        if (/\.(java|kt|kts|cs|cpp|cc|cxx|c|h|hpp|rs|swift|php|scala)$/i.test(lower)) return 'java';
        if (/\.go$/i.test(lower)) return 'go';
        return 'typescript';
      };

      const langCounts = {};
      const normalizedItems = [];
      let projectName = String(opts.projectName || '').trim().replace(/[^A-Za-z0-9._-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);

      for (let i = 0; i < rawFiles.length && normalizedItems.length < 40; i += 1) {
        const item = rawFiles[i];
        if (!item || typeof item.content !== 'string') continue;
        const rel = String(item.relPath || item.name || '').replace(/\\/g, '/').replace(/^\/+/, '');
        const parts = rel.split('/').filter(Boolean);
        if (!projectName && parts.length >= 2) {
          projectName = parts[0].replace(/[^A-Za-z0-9._-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 36);
        }
        const name = String(item.name || (parts.length ? parts[parts.length - 1] : '')).trim();
        if (!name || !/^[A-Za-z0-9._-]+$/.test(name)) continue;

        const lang = inferLang(name);
        langCounts[lang] = (langCounts[lang] || 0) + 1;
        const folderPath = parts.length >= 3 ? parts.slice(1, -1).join('/') : '';
        normalizedItems.push({ name, folderPath, lang, content: item.content.slice(0, 40000) });
      }

      if (normalizedItems.length === 0) return null;

      let dominantLang = 'typescript';
      let bestCount = 0;
      Object.keys(langCounts).forEach((k) => {
        if (langCounts[k] > bestCount) {
          bestCount = langCounts[k];
          dominantLang = k;
        }
      });

      const primaryItems = normalizedItems.filter((it) => it.lang === dominantLang);
      const sourceItems = primaryItems.length > 0 ? primaryItems : normalizedItems;

      const fileNames = [];
      const fileNameSet = new Set();
      const folderPaths = [];
      const folderPathSet = new Set();
      const folderSegments = [];
      const folderSegSet = new Set();

      const typeFreq = new Map();
      const funcFreq = new Map();
      const varFreq = new Map();
      let javaPackage = '';
      let goModule = '';
      let pythonPackage = '';

      const bump = (map, val) => {
        const low = val.toLowerCase();
        if (!map.has(low)) {
          map.set(low, { name: val, count: 1 });
        } else {
          const rec = map.get(low);
          rec.count += 1;
          // 优先保留带标准大小写驼峰的原名
          if (/[A-Z]/.test(val) && !/[A-Z]/.test(rec.name)) {
            rec.name = val;
          }
        }
      };

      for (let i = 0; i < sourceItems.length; i += 1) {
        const { name, folderPath, content } = sourceItems[i];
        if (!fileNameSet.has(name) && fileNames.length < 24) {
          fileNameSet.add(name);
          fileNames.push(name);
        }
        if (folderPath && /^[A-Za-z0-9/_.-]+$/.test(folderPath) && !folderPathSet.has(folderPath)) {
          folderPathSet.add(folderPath);
          folderPaths.push(folderPath);
          folderPath.split('/').forEach((seg) => {
            if (/^[A-Za-z][A-Za-z0-9_-]{2,20}$/.test(seg) && !folderSegSet.has(seg)) {
              folderSegSet.add(seg);
              folderSegments.push(seg);
            }
          });
        }

        const stripped = content
          .replace(/\/\*[\s\S]*?\*\//g, ' ')
          .replace(/\/\/[^\n]*/g, ' ')
          .replace(/#[^\n]*/g, ' ')
          .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, ' ');

        if (!javaPackage) {
          const pm = content.match(/^\s*package\s+([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){1,4})\s*;/m);
          if (pm) javaPackage = pm[1];
        }
        if (!pythonPackage && folderPath) {
          const pSegs = folderPath.split('/').filter((s) => /^[a-z_][a-z0-9_]*$/i.test(s));
          if (pSegs.length > 0) pythonPackage = pSegs.slice(0, 2).join('.').toLowerCase();
        }
        if (!goModule) {
          const gm = content.match(/"([a-z0-9._-]+\/[a-z0-9._/-]+?)\/internal\//i);
          if (gm) goModule = gm[1];
        }

        const typeRe = /\b(?:class|interface|type|struct|enum|record)\s+([A-Z][A-Za-z0-9]{3,25})\b/g;
        let m;
        while ((m = typeRe.exec(stripped)) !== null) {
          if (isValidBusinessIdent(m[1], 'pascal')) bump(typeFreq, m[1]);
        }

        const funcRe = /\b(?:function|def|func)\s+(?:\([^)]*\)\s*)?([A-Za-z][A-Za-z0-9_]{3,25})\s*\(|\b(?:async|public|private|protected)\s+(?:static\s+)?(?:[A-Za-z0-9_<>,\s]+\s+)?([a-z][A-Za-z0-9_]{3,25})\s*\(/g;
        while ((m = funcRe.exec(stripped)) !== null) {
          const fn = m[1] || m[2];
          if (isValidBusinessIdent(fn)) bump(funcFreq, fn);
        }

        const varRe = /\b(?:const|let|var|val|final\s+[A-Z][A-Za-z0-9<>]*)\s+([a-z][A-Za-z0-9_]{3,25})\b|self\.([a-z][a-z0-9_]{3,25})\s*=/g;
        while ((m = varRe.exec(stripped)) !== null) {
          const vn = m[1] || m[2];
          if (isValidBusinessIdent(vn)) bump(varFreq, vn);
        }

        const base = name.replace(/\.[^.]+$/, '');
        const pFromFile = toPascalCase(base);
        if (isValidBusinessIdent(pFromFile, 'pascal')) bump(typeFreq, pFromFile);
      }

      const topKeys = (map, limit) =>
        Array.from(map.values())
          .sort((a, b) => b.count - a.count)
          .map((e) => e.name)
          .slice(0, limit);

      const finalProject = projectName || 'workspace-core';
      const types = topKeys(typeFreq, 24);
      const funcs = topKeys(funcFreq, 24);
      const vars = topKeys(varFreq, 24);

      if (fileNames.length === 0) return null;

      // 合并大仓抽样顺带收集的同语言真实文件名/目录路径（不读文件内容，零 IO 成本）
      const extraFileNames = Array.isArray(opts.extraFileNames) ? opts.extraFileNames : [];
      for (let i = 0; i < extraFileNames.length && fileNames.length < 24; i += 1) {
        const extraName = String(extraFileNames[i] || '').trim();
        if (!extraName || !/^[A-Za-z0-9._-]+$/.test(extraName)) continue;
        if (inferLang(extraName) !== dominantLang) continue;
        if (!fileNameSet.has(extraName)) {
          fileNameSet.add(extraName);
          fileNames.push(extraName);
        }
      }
      const extraFolderPaths = Array.isArray(opts.extraFolderPaths) ? opts.extraFolderPaths : [];
      for (let i = 0; i < extraFolderPaths.length && folderPaths.length < 12; i += 1) {
        const fp = String(extraFolderPaths[i] || '').trim();
        if (fp && /^[A-Za-z0-9/_.-]+$/.test(fp) && !folderPathSet.has(fp)) {
          folderPathSet.add(fp);
          folderPaths.push(fp);
          fp.split('/').forEach((seg) => {
            if (/^[A-Za-z][A-Za-z0-9_-]{2,20}$/.test(seg) && !folderSegSet.has(seg)) {
              folderSegSet.add(seg);
              folderSegments.push(seg);
            }
          });
        }
      }

      // ===== 极小代码库同域智能补全引擎 =====
      // 当项目文件较少或符号匮乏时，基于已提取的真实领域词根按语言规范自动补齐至完整工程规模，避免 _v2/_v3 刷屏与词表干瘪
      const realFileCount = sourceItems.length;
      const realFileNameCount = fileNames.length;
      let didEnrich = false;

      const GENERIC_STEMS = new Set([
        'index', 'main', 'app', 'util', 'utils', 'helper', 'helpers', 'common',
        'base', 'core', 'demo', 'sample', 'test', 'tests', 'init', 'setup',
        'config', 'settings', 'types', 'model', 'models', 'mod', 'lib', 'run', 'cli', 'script',
        'mini', 'tiny', 'small', 'simple', 'basic', 'quick', 'fast', 'new', 'old', 'my',
        'project', 'repo', 'code', 'workspace', 'example', 'starter', 'template'
      ]);

      // 提取项目核心英文词根（用于小仓衍生同域模块与符号）
      const stemCandidates = [];
      const pushStem = (raw) => {
        const clean = String(raw || '').replace(/\.[^.]+$/, '');
        const tokens = clean
          .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
          .replace(/[^A-Za-z0-9]+/g, ' ')
          .trim()
          .split(/\s+/)
          .filter((t) => /^[A-Za-z][A-Za-z0-9]{2,14}$/.test(t));
        for (let i = 0; i < tokens.length; i += 1) {
          const low = tokens[i].toLowerCase();
          if (!GENERIC_STEMS.has(low) && !RESERVED_IDENTIFIERS.has(low) && !stemCandidates.includes(low)) {
            stemCandidates.push(low);
          }
        }
      };

      fileNames.forEach(pushStem);
      types.slice(0, 6).forEach(pushStem);
      folderSegments.slice(0, 4).forEach(pushStem);
      pushStem(finalProject);

      const langFallbackStems = {
        typescript: ['runtime', 'session', 'ledger'],
        python: ['pipeline', 'feature', 'worker'],
        java: ['domain', 'account', 'ledger'],
        go: ['mesh', 'shard', 'stream']
      };
      const fallbackPool = langFallbackStems[dominantLang] || langFallbackStems.typescript;
      fallbackPool.forEach((s) => {
        if (!stemCandidates.includes(s)) stemCandidates.push(s);
      });

      const primaryStem = stemCandidates[0] || 'runtime';
      const secondaryStem = stemCandidates[1] || primaryStem;

      // 保持与用户原有文件一致的主扩展名（如 .js / .tsx / .ts / .py / .java / .go）
      const extCounts = {};
      fileNames.forEach((fn) => {
        const m = fn.match(/(\.[A-Za-z0-9]+)$/);
        if (m) extCounts[m[1]] = (extCounts[m[1]] || 0) + 1;
      });
      let dominantExt = dominantLang === 'python' ? '.py' : dominantLang === 'java' ? '.java' : dominantLang === 'go' ? '.go' : '.ts';
      let maxExtCount = 0;
      Object.keys(extCounts).forEach((ext) => {
        if (extCounts[ext] > maxExtCount) {
          maxExtCount = extCounts[ext];
          dominantExt = ext;
        }
      });

      const fileNameLowerSet = new Set(fileNames.map((n) => n.toLowerCase()));
      const MIN_TARGET_FILES = 12;

      if (fileNames.length < MIN_TARGET_FILES) {
        didEnrich = true;
        const roleTemplates = {
          typescript: [
            'Dispatcher', 'Repository', 'Validator', 'Client', 'Store', 'Coordinator',
            'Guard', 'Scheduler', 'Router', 'Middleware', 'Reconciler', 'Collector',
            'Resolver', 'Builder'
          ],
          python: [
            'worker', 'scheduler', 'parser', 'store', 'client', 'validator',
            'pipeline', 'cache', 'router', 'metrics', 'registry', 'coordinator',
            'handler', 'service'
          ],
          java: [
            'Service', 'Repository', 'Controller', 'Validator', 'Client', 'Coordinator',
            'Processor', 'Registry', 'Guard', 'Dispatcher', 'Scheduler', 'Metrics',
            'Handler', 'Store'
          ],
          go: [
            'handler', 'router', 'store', 'client', 'worker', 'pool',
            'guard', 'scheduler', 'metrics', 'codec', 'registry', 'syncer',
            'limiter', 'proxy'
          ]
        };
        const roles = roleTemplates[dominantLang] || roleTemplates.typescript;

        for (let i = 0; i < roles.length && fileNames.length < MIN_TARGET_FILES; i += 1) {
          const stem = i % 3 === 2 ? secondaryStem : primaryStem;
          const role = roles[i];
          let candidate = '';
          if (dominantLang === 'typescript') {
            const camelStem = toCamelCase(stem) || 'core';
            candidate = `${camelStem}${role}${dominantExt}`;
          } else if (dominantLang === 'java') {
            const pascalStem = toPascalCase(stem) || 'Core';
            candidate = `${pascalStem}${role}${dominantExt}`;
          } else {
            const snakeStem = toSnakeCase(stem) || 'core';
            candidate = `${snakeStem}_${role}${dominantExt}`;
          }
          const low = candidate.toLowerCase();
          if (candidate.length <= 32 && !fileNameLowerSet.has(low)) {
            fileNameLowerSet.add(low);
            fileNames.push(candidate);
          }
        }
      }

      // 补齐类型词表至至少 10 个
      const typeLowerSet = new Set(types.map((t) => t.toLowerCase()));
      if (types.length < 10) {
        didEnrich = true;
        const typeSuffixes = [
          'Context', 'Payload', 'Receipt', 'Options', 'Snapshot', 'Record',
          'Policy', 'Session', 'Request', 'Response', 'Repository', 'Coordinator'
        ];
        for (let i = 0; i < typeSuffixes.length && types.length < 10; i += 1) {
          const stem = i % 3 === 2 ? secondaryStem : primaryStem;
          const cand = `${toPascalCase(stem)}${typeSuffixes[i]}`;
          if (isValidBusinessIdent(cand, 'pascal') && !typeLowerSet.has(cand.toLowerCase())) {
            typeLowerSet.add(cand.toLowerCase());
            types.push(cand);
          }
        }
      }

      // 补齐函数词表至至少 10 个
      const funcLowerSet = new Set(funcs.map((f) => f.toLowerCase()));
      if (funcs.length < 10) {
        didEnrich = true;
        const verbs = [
          'dispatch', 'reconcile', 'validate', 'resolve', 'sync',
          'publish', 'commit', 'refresh', 'collect', 'evaluate', 'schedule', 'process'
        ];
        for (let i = 0; i < verbs.length && funcs.length < 10; i += 1) {
          const stem = i % 3 === 2 ? secondaryStem : primaryStem;
          const cand = dominantLang === 'python'
            ? `${verbs[i]}_${toSnakeCase(stem)}`
            : `${verbs[i]}${toPascalCase(stem)}`;
          if (isValidBusinessIdent(cand) && !funcLowerSet.has(cand.toLowerCase())) {
            funcLowerSet.add(cand.toLowerCase());
            funcs.push(cand);
          }
        }
      }

      // 补齐变量词表至至少 10 个
      const varLowerSet = new Set(vars.map((v) => v.toLowerCase()));
      if (vars.length < 10) {
        didEnrich = true;
        const varSuffixes = [
          'Cache', 'Store', 'Guard', 'Router', 'Pool',
          'Lock', 'Index', 'Queue', 'Repo', 'Limiter', 'Broker', 'Registry'
        ];
        for (let i = 0; i < varSuffixes.length && vars.length < 10; i += 1) {
          const stem = i % 3 === 2 ? secondaryStem : primaryStem;
          const cand = dominantLang === 'python' || dominantLang === 'go'
            ? `${toSnakeCase(stem)}_${varSuffixes[i].toLowerCase()}`
            : `${toCamelCase(stem)}${varSuffixes[i]}`;
          if (isValidBusinessIdent(cand) && !varLowerSet.has(cand.toLowerCase())) {
            varLowerSet.add(cand.toLowerCase());
            vars.push(cand);
          }
        }
      }

      // 补齐默认包名与目录路径，避免极小仓在根目录只有一个文件时回退成硬编码的 atlas/nebula/kestrel
      const stemSnake = toSnakeCase(primaryStem) || 'core';
      const projCompact = (toCamelCase(finalProject) || stemSnake).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14) || 'app';
      if (!javaPackage && dominantLang === 'java') {
        javaPackage = `com.${projCompact}.${stemSnake.replace(/_/g, '')}`;
      }
      if (!pythonPackage && dominantLang === 'python') {
        pythonPackage = `${toSnakeCase(finalProject).slice(0, 16) || 'app'}.${stemSnake}`;
      }
      if (!goModule && dominantLang === 'go') {
        goModule = toSnakeCase(finalProject).replace(/_/g, '-').slice(0, 20) || 'service';
      }
      if (folderPaths.length === 0) {
        didEnrich = true;
        if (dominantLang === 'python') {
          folderPaths.push(`app/${stemSnake}`, 'app/core');
        } else if (dominantLang === 'java') {
          folderPaths.push(`src/main/java/${(javaPackage || `com.${projCompact}.core`).replace(/\./g, '/')}`);
        } else if (dominantLang === 'go') {
          folderPaths.push(`internal/${stemSnake}`, 'pkg/core');
        } else {
          folderPaths.push(`src/${stemSnake}`, 'src/core');
        }
        if (folderSegments.length === 0) {
          folderSegments.push(stemSnake, 'core');
        }
      }

      return {
        projectName: finalProject,
        language: dominantLang,
        metricsPrefix: toSnakeCase(finalProject).slice(0, 18) || 'service',
        fileNames,
        folderPaths,
        folderSegments,
        javaPackage,
        goModule,
        pythonPackage,
        types,
        funcs,
        vars,
        sourceFileCount: realFileCount,
        realFileCount,
        realFileNameCount,
        enriched: didEnrich,
        enrichedFileCount: Math.max(0, fileNames.length - realFileNameCount),
        sampledEarlyStop: Boolean(opts.earlyStopped),
        scannedEntries: Number(opts.scannedEntries || 0),
        elapsedMs: Number(opts.elapsedMs || 0),
        extractedSymbolCount: types.length + funcs.length + vars.length,
        updatedAt: Date.now()
      };
    }
  };

  NS.CodeWeaver = CodeWeaver;
})(typeof globalThis !== 'undefined' ? globalThis : window);
