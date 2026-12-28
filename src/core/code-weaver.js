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

  // ==================== 对外核心 API ====================

  const CodeWeaver = {
    /**
     * 将小说章节编织为高仿真生产级代码视图模型
     */
    weaveChapter(chapterData, settings, customCodeBank) {
      const merged = typeof NS.mergeSettings === 'function' ? NS.mergeSettings(settings) : Object.assign({}, settings);
      const langMeta = getLanguageMeta(merged.language);
      const language = langMeta.id;
      const weaveMode = merged.weaveMode === 'stealth' ? 'stealth' : 'comfort';
      const densityProfile = getDensityProfile(merged.codeDensity);

      const safeChapter = chapterData || {};
      const paragraphs = Array.isArray(safeChapter.paragraphs) ? safeChapter.paragraphs : [];
      const chapterIndex = deriveChapterIndex(safeChapter);
      const stageTag = pad2(chapterIndex + 1);
      const fileName =
        typeof NS.getFakeFileName === 'function'
          ? NS.getFakeFileName(chapterIndex, language)
          : `pipelineStage${stageTag}${langMeta.ext || '.ts'}`;

      const seedStr = `${safeChapter.bookId || ''}:${safeChapter.chapterId || chapterIndex}:${language}`;
      const rng = createRng(hashString(seedStr));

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

      // ===== 分支：若用户已导入本地真实代码库且启用，优先使用用户真实代码骨架与片段 =====
      const customFiles =
        customCodeBank &&
        Array.isArray(customCodeBank.files) &&
        customCodeBank.files.length > 0 &&
        merged.useCustomCode !== false
          ? customCodeBank.files
          : null;

      if (customFiles) {
        const chosenFile = customFiles[chapterIndex % customFiles.length];
        const customLang = chosenFile.langId || language;
        const customLangMeta = getLanguageMeta(customLang);
        const customBuilder = createDocumentBuilder(customLang);

        const allCustomSnippets = [];
        for (let fi = 0; fi < customFiles.length; fi += 1) {
          const snips = Array.isArray(customFiles[fi].snippets) ? customFiles[fi].snippets : [];
          for (let si = 0; si < snips.length; si += 1) {
            if (Array.isArray(snips[si]) && snips[si].length > 0) {
              allCustomSnippets.push(snips[si]);
            }
          }
        }

        const customOrder = allCustomSnippets.map((_, idx) => idx);
        for (let i = customOrder.length - 1; i > 0; i -= 1) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = customOrder[i];
          customOrder[i] = customOrder[j];
          customOrder[j] = tmp;
        }
        let customCursor = 0;

        if (Array.isArray(chosenFile.headerLines) && chosenFile.headerLines.length > 0) {
          customBuilder.addCodeBlock(chosenFile.headerLines.slice(0, 7), 'imports', 'imports & declarations', 'header');
          customBuilder.addBlank(0);
        }

        const customTitleLine = `${safeChapter.bookTitle || customLangMeta.projectName} - ${safeChapter.chapterTitle || 'Stage ' + stageTag}`;
        emitHeaderDoc(customBuilder, customLang, [
          customTitleLine,
          `@file ${chosenFile.name}`
        ]);

        // 统一缩进基准（让正文注释与穿插的真实代码垂直对齐、视觉整洁清爽）
        const indentUnit = customLang === 'python' || customLang === 'java' ? '    ' : '  ';
        const normalizeSnippetForDisplay = (rawLines, maxLines) => {
          const picked = rawLines.slice(0, maxLines);
          let minLead = Infinity;
          for (let i = 0; i < picked.length; i += 1) {
            const m = picked[i].match(/^(\s*)/);
            const lead = m ? m[1].length : 0;
            if (lead < minLead) minLead = lead;
          }
          if (!Number.isFinite(minLead)) minLead = 0;
          return picked.map((l) => {
            const rel = l.slice(minLead);
            // 控制相对嵌套最多 2 级，防止视觉缩进忽左忽右
            const relMatch = rel.match(/^(\s*)(.*)$/);
            const clampedIndent = relMatch ? ' '.repeat(Math.min(relMatch[1].length, 4)) + relMatch[2] : rel;
            return indentUnit + clampedIndent;
          });
        };

        let cpIdx = 0;
        const maxSnipLines =
          densityProfile.variant === 'short' ? 2 : densityProfile.variant === 'long' ? 4 : 3;
        while (cpIdx < paragraphs.length) {
          const targetMinParas = randInt(rng, densityProfile.minStep, densityProfile.maxStep);
          const group = [];
          let groupChars = 0;
          while (cpIdx < paragraphs.length) {
            const text = String(paragraphs[cpIdx] || '');
            group.push({ text, paragraphIndex: cpIdx });
            groupChars += text.replace(/\s+/g, '').length;
            cpIdx += 1;
            const reachedMinParas = group.length >= targetMinParas;
            const reachedMinChars = groupChars >= densityProfile.minChars;
            const reachedHardCap = group.length >= densityProfile.maxParagraphs;
            if ((reachedMinParas && reachedMinChars) || reachedHardCap) {
              break;
            }
          }

          if (weaveMode === 'stealth') {
            emitStealthNovelGroup(customBuilder, customLang, group, rng, stageTag);
          } else {
            emitComfortNovelGroup(customBuilder, customLang, group);
          }
          customBuilder.addBlank(1);

          if (allCustomSnippets.length > 0) {
            const rawSnip = allCustomSnippets[customOrder[customCursor % customOrder.length]];
            customCursor += 1;
            const aligned = normalizeSnippetForDisplay(rawSnip, maxSnipLines);
            customBuilder.addCodeBlock(aligned, 'code_block', aligned[0].trim().slice(0, 48), 'code');
            customBuilder.addBlank(1);
          }
        }

        if (Array.isArray(chosenFile.footerLines) && chosenFile.footerLines.length > 0) {
          customBuilder.addCodeBlock(normalizeSnippetForDisplay(chosenFile.footerLines, 3), null, null, 'code');
        }

        let cNovelLines = 0;
        for (let i = 0; i < customBuilder.lines.length; i += 1) {
          const kind = customBuilder.lines[i].kind;
          if (kind === 'novel' || kind === 'dialogue') cNovelLines += 1;
        }
        const cWordCount =
          typeof safeChapter.wordCount === 'number'
            ? safeChapter.wordCount
            : paragraphs.reduce((acc, p) => acc + p.replace(/\s+/g, '').length, 0);

        return {
          fileName: chosenFile.name,
          folderPath: chosenFile.folderHint || customLangMeta.folderPrefix,
          projectName: customCodeBank.projectName || customLangMeta.projectName,
          language: customLang,
          chapterTitle: safeChapter.chapterTitle || `Stage ${stageTag}`,
          bookTitle: safeChapter.bookTitle || customLangMeta.projectName,
          isCustomCode: true,
          lines: customBuilder.lines,
          foldGroups: customBuilder.foldGroups,
          stats: {
            totalLines: customBuilder.lines.length,
            novelLines: cNovelLines,
            wordCount: cWordCount
          }
        };
      }

      const builder = createDocumentBuilder(language);

      // 1. 文件头导入区
      builder.addCodeBlock(scaffold.imports, 'imports', 'imports ...', 'header');
      builder.addBlank(0);

      // 2. 类型/类/接口定义（Java 类体延续到文件末尾闭合，在收尾处注册完整折叠区间）
      const typeDefStartLine = builder.currentLineNumber() + 1;
      if (language === 'java') {
        builder.addCodeBlock(scaffold.typeDef, null, null, 'code');
      } else {
        builder.addCodeBlock(scaffold.typeDef, 'type_def', 'type / class definition', 'code');
      }
      builder.addBlank(0);

      // 3. 章节元信息文档注释（TS / Java / Go 放在方法签名上方；Python 放函数体内 docstring）
      if (language !== 'python') {
        emitHeaderDoc(builder, language, scaffold.headerDocLines);
      }

      // 4. 主入口方法签名 + 初始化语句
      const mainFnStartLine = builder.addCodeLine(scaffold.fnSignature, 'code');
      if (language === 'python') {
        emitHeaderDoc(builder, language, scaffold.headerDocLines);
      }
      builder.addCodeBlock(scaffold.fnPreamble, null, null, 'code');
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
        const snippetLines = snippet[densityProfile.variant] || snippet.standard;
        builder.addCodeBlock(snippetLines, 'code_block', snippet.summary, 'code');
        builder.addBlank(1);
      }

      // 6. 方法收尾与返回语句
      builder.addCodeBlock(scaffold.fnOutro, null, null, 'code');
      const mainFnEndLine =
        language === 'java' ? builder.currentLineNumber() - 1 : builder.currentLineNumber();
      builder.registerFoldRange(mainFnStartLine, mainFnEndLine, 'main_fn', scaffold.fnSignature.trim());
      if (language === 'java') {
        builder.registerFoldRange(
          typeDefStartLine,
          builder.currentLineNumber(),
          'class_def',
          scaffold.typeDef[0].trim()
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
        folderPath: langMeta.folderPrefix,
        projectName: langMeta.projectName,
        language,
        chapterTitle: safeChapter.chapterTitle || `Stage ${stageTag}`,
        bookTitle: safeChapter.bookTitle || langMeta.projectName,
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
     * 若用户导入了本地真实代码库，则直接呈现用户真实源码原文，伪装度拉满！
     */
    generateBossCode(languageId, customCodeBank) {
      if (customCodeBank && Array.isArray(customCodeBank.files) && customCodeBank.files.length > 0) {
        const chosen = customCodeBank.files[0];
        const cLang = chosen.langId || getLanguageMeta(languageId).id;
        const cMeta = getLanguageMeta(cLang);
        const bossLines = Array.isArray(chosen.bossLines) && chosen.bossLines.length >= 8 ? chosen.bossLines : null;
        if (bossLines) {
          const cBuilder = createDocumentBuilder(cLang);
          for (let i = 0; i < bossLines.length; i += 1) {
            const rawLine = bossLines[i];
            const kind =
              i < 18 && /^(?:import|from\s+|package\s+|using\s+|#include)/.test(rawLine.trim())
                ? 'header'
                : rawLine.trim() === ''
                  ? 'blank'
                  : 'code';
            cBuilder.addCodeLine(rawLine, kind);
          }
          return {
            fileName: chosen.name,
            folderPath: chosen.folderHint || cMeta.folderPrefix,
            projectName: customCodeBank.projectName || cMeta.projectName,
            language: cLang,
            chapterTitle: chosen.name,
            bookTitle: customCodeBank.projectName || cMeta.projectName,
            isCustomCode: true,
            lines: cBuilder.lines,
            foldGroups: cBuilder.foldGroups,
            stats: {
              totalLines: cBuilder.lines.length,
              novelLines: 0,
              wordCount: 0
            }
          };
        }
      }

      const langMeta = getLanguageMeta(languageId);
      const language = langMeta.id;
      const tpl = BOSS_CODE_TEMPLATES[language] || BOSS_CODE_TEMPLATES.typescript;
      const builder = createDocumentBuilder(language);

      for (let i = 0; i < tpl.lines.length; i += 1) {
        const rawLine = tpl.lines[i];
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

      return {
        fileName: tpl.fileName,
        folderPath: langMeta.folderPrefix,
        projectName: langMeta.projectName,
        language,
        chapterTitle: tpl.fileName,
        bookTitle: langMeta.projectName,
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
     * 解析用户导入的本地真实代码文件数组 [{ name, relPath?, content }]，切分为可直接编织的结构化代码库
     */
    parseCustomCodeFiles(rawFiles, options) {
      if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
        return null;
      }

      const opts = options || {};
      const MAX_FILES = 30;
      const MAX_FILE_CHARS = 50000;
      const MAX_TOTAL_CHARS = 480000;
      let totalChars = 0;
      const parsedFiles = [];
      let totalSnippets = 0;
      let inferredProjectName = String(opts.projectName || '').trim().slice(0, 48);

      const inferLang = (fileName) => {
        const lower = String(fileName || '').toLowerCase();
        if (/\.(py|pyw|pyi|rb|sh|bash|yaml|yml|toml)$/i.test(lower)) return 'python';
        if (/\.(java|kt|kts|cs|cpp|cc|cxx|c|h|hpp|rs|swift|php|scala|groovy)$/i.test(lower)) return 'java';
        if (/\.go$/i.test(lower)) return 'go';
        return 'typescript';
      };

      for (let i = 0; i < rawFiles.length && parsedFiles.length < MAX_FILES; i += 1) {
        const item = rawFiles[i];
        if (!item || typeof item.content !== 'string') continue;

        const relRaw = String(item.relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
        const relParts = relRaw ? relRaw.split('/').filter(Boolean) : [];
        if (!inferredProjectName && relParts.length >= 2) {
          inferredProjectName = relParts[0].slice(0, 48);
        }
        const folderHint =
          relParts.length >= 3
            ? relParts.slice(1, -1).join('/')
            : relParts.length === 2
              ? 'src'
              : '';

        const name = String(item.name || (relParts.length ? relParts[relParts.length - 1] : `module_${i + 1}.ts`))
          .trim()
          .slice(0, 80);
        const content = item.content.slice(0, MAX_FILE_CHARS);
        if (!content.trim()) continue;
        if (totalChars + content.length > MAX_TOTAL_CHARS && parsedFiles.length > 0) break;
        totalChars += content.length;

        const langId = inferLang(name);
        const rawLines = content
          .replace(/\r\n?/g, '\n')
          .split('\n')
          .map((l) => l.replace(/\t/g, '  ').replace(/\s+$/, ''));

        // 清洗规则：剔除原代码里的所有注释、含中文字符的行、超长压缩行与纯符号残片，
        // 保证屏幕上只有小说正文是中文注释，彻底消除阅读干扰与视觉杂乱
        const HAS_CJK_RE = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;
        const COMMENT_LINE_RE = /^(?:\/\/|\/\*|\*\/|\*(?:\s|$)|#|"""|'''|<!--|-->|--\s)/;
        const NOISE_SYM_RE = /^[{}()\[\];,.\s]+$/;
        const BAD_START_RE = /^(?:[})\],;.]|else\b|catch\b|finally\b)/;

        const isCleanCodeLine = (line) => {
          const t = line.trim();
          if (!t) return false;
          if (t.length < 6 || line.length > 88) return false;
          if (HAS_CJK_RE.test(t)) return false;
          if (COMMENT_LINE_RE.test(t)) return false;
          if (NOISE_SYM_RE.test(t)) return false;
          // 剔除内联中文或过长纯字符串常量
          if (/['"`][^'"`]{48,}['"`]/.test(t)) return false;
          return true;
        };

        // 1. 提取精简干净的文件头（优先 import / package / from / class / interface 声明，最多 7 行）
        const headerLines = [];
        let headerEnd = 0;
        for (let k = 0; k < Math.min(40, rawLines.length); k += 1) {
          const line = rawLines[k];
          const t = line.trim();
          if (!t) {
            if (headerLines.length >= 4) {
              headerEnd = k + 1;
              break;
            }
            continue;
          }
          if (
            isCleanCodeLine(line) &&
            /^(?:import\b|from\s+|package\s+|export\s+(?:interface|type|class|const|async|function)|public\s+|private\s+|class\s+|interface\s+|type\s+|func\s+|def\s+|const\s+|let\s+|using\s+|#include)/.test(t)
          ) {
            headerLines.push(line.replace(/^\s+/, ''));
            headerEnd = k + 1;
            if (headerLines.length >= 7) break;
          }
        }

        // 2. 提取短小整齐、可直接对齐的 2~4 行纯英文业务代码段
        const snippets = [];
        let buf = [];
        const flushBuf = () => {
          if (buf.length < 2) {
            buf = [];
            return;
          }
          // 去掉开头不合法的残片行（如孤立 } / else / catch）
          while (buf.length > 0 && BAD_START_RE.test(buf[0].trim())) {
            buf.shift();
          }
          if (buf.length >= 2) {
            for (let s = 0; s < buf.length; s += 4) {
              const chunk = buf.slice(s, s + 4);
              if (chunk.length >= 2 && !BAD_START_RE.test(chunk[0].trim())) {
                snippets.push(chunk);
              }
            }
          }
          buf = [];
        };

        let inBlockComment = false;
        for (let k = headerEnd; k < rawLines.length; k += 1) {
          const line = rawLines[k];
          const t = line.trim();
          if (inBlockComment) {
            if (t.includes('*/')) inBlockComment = false;
            continue;
          }
          if (t.startsWith('/*')) {
            if (!t.includes('*/')) inBlockComment = true;
            flushBuf();
            continue;
          }
          if (!t) {
            flushBuf();
            continue;
          }
          if (!isCleanCodeLine(line)) {
            flushBuf();
            continue;
          }
          buf.push(line);
          if (buf.length >= 4) flushBuf();
        }
        flushBuf();

        if (snippets.length === 0 && headerLines.length === 0) continue;

        // 3. 尾部精简收尾行
        const footerLines = snippets.length > 0 ? snippets[snippets.length - 1].slice(0, 2) : [];

        // 4. 老板键完整真实代码原文（同样过滤掉中文字符保证老板键纯英文安全，最多 120 行）
        const bossLines = rawLines
          .filter((l) => l.length <= 140 && !HAS_CJK_RE.test(l))
          .slice(0, 120);

        totalSnippets += snippets.length;
        parsedFiles.push({
          name,
          folderHint,
          langId,
          headerLines: headerLines.slice(0, 7),
          snippets: snippets.slice(0, 40),
          footerLines,
          bossLines
        });
      }

      if (parsedFiles.length === 0) return null;

      // 锁定仓库主语言（只保留占比最高的主语言文件，防止 Python/TS/Java 混在一页显得杂乱）
      const langCounts = {};
      for (let i = 0; i < parsedFiles.length; i += 1) {
        const lid = parsedFiles[i].langId || 'typescript';
        langCounts[lid] = (langCounts[lid] || 0) + 1;
      }
      let dominantLang = parsedFiles[0].langId || 'typescript';
      let maxCount = 0;
      Object.keys(langCounts).forEach((k) => {
        if (langCounts[k] > maxCount) {
          maxCount = langCounts[k];
          dominantLang = k;
        }
      });

      const unifiedFiles = parsedFiles.filter((f) => f.langId === dominantLang);
      const finalFiles = unifiedFiles.length > 0 ? unifiedFiles : parsedFiles;
      const finalSnippets = finalFiles.reduce((acc, f) => acc + f.snippets.length, 0);

      return {
        files: finalFiles,
        totalSnippets: finalSnippets,
        projectName: inferredProjectName || 'local-workspace',
        updatedAt: Date.now()
      };
    }
  };

  NS.CodeWeaver = CodeWeaver;
})(typeof globalThis !== 'undefined' ? globalThis : window);
