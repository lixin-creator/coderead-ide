/**
 * CodeRead IDE — 共享配置、元数据与全局命名空间契约
 * 挂在 window.__IDE_READER__ 上，同时可在 popup / service-worker 中引用。
 */
(function (root) {
  'use strict';

  const NS = (root.__IDE_READER__ = root.__IDE_READER__ || {});

  NS.STORAGE_KEY = 'coderead_ide_settings_v1';
  NS.PROGRESS_KEY = 'coderead_ide_progress_v1';

  /**
   * 默认用户设置
   */
  NS.DEFAULT_SETTINGS = {
    enabled: true,              // 总开关（是否在努努书坊章节页启用 IDE 伪装）
    theme: 'vscode-dark',       // 'vscode-dark' | 'vscode-light' | 'idea-darcula' | 'github-dark'
    language: 'typescript',     // 'typescript' | 'python' | 'java' | 'go'
    weaveMode: 'comfort',       // 'comfort'（舒适阅读，正文清晰低噪） | 'stealth'（深度混排，对话转字符串/日志）
    codeDensity: 'medium',      // 'low' | 'medium' | 'high'（穿插假代码密度）
    fontSize: 14,               // 编辑区字号 (12 - 20)
    lineHeight: 1.7,            // 行高 (1.4 - 2.2)
    commentOpacity: 0.92,       // 正文（注释）清晰度 (0.55 - 1.0)
    codeOpacity: 0.72,          // 干扰假代码柔和度 (0.35 - 1.0)
    showSidebar: true,          // 是否显示左侧文件树（目录）
    showTerminal: false,        // 是否展开底部模拟终端
    showMinimap: true,          // 是否显示右侧代码缩略图
    tabDisguise: 'auto',        // 'auto' | 'vscode' | 'github' | 'idea' | 'off'
    customTabTitle: '',         // 自定义伪装标签页标题（留空按当前伪装文件名自动生成）
    bossKeyEnabled: true        // 是否启用老板键（Alt+H 或双击 Esc）
  };

  /**
   * 支持的伪装 IDE 风格元数据（供 Popup 与顶部菜单共用）
   */
  NS.THEMES_META = [
    {
      id: 'vscode-dark',
      name: 'VS Code Dark+',
      shortName: 'VS Code 暗色',
      ideBrand: 'Visual Studio Code',
      layoutStyle: 'vscode',
      isDark: true,
      swatches: ['#1e1e1e', '#252526', '#007acc', '#6a9955']
    },
    {
      id: 'vscode-light',
      name: 'VS Code Light+',
      shortName: 'VS Code 亮色',
      ideBrand: 'Visual Studio Code',
      layoutStyle: 'vscode',
      isDark: false,
      swatches: ['#ffffff', '#f3f3f3', '#007acc', '#008000']
    },
    {
      id: 'idea-darcula',
      name: 'JetBrains Darcula',
      shortName: 'IntelliJ IDEA',
      ideBrand: 'IntelliJ IDEA 2025.3',
      layoutStyle: 'jetbrains',
      isDark: true,
      swatches: ['#2b2b2b', '#3c3f41', '#cc7832', '#6a8759']
    },
    {
      id: 'github-dark',
      name: 'GitHub Dark Default',
      shortName: 'GitHub 暗色',
      ideBrand: 'GitHub Codespaces',
      layoutStyle: 'vscode',
      isDark: true,
      swatches: ['#0d1117', '#161b22', '#58a6ff', '#8b949e']
    }
  ];

  /**
   * 支持的伪装编程语言元数据
   */
  NS.LANGUAGES_META = [
    {
      id: 'typescript',
      name: 'TypeScript',
      ext: '.ts',
      statusLabel: 'TypeScript JSX',
      projectName: 'atlas-order-service',
      folderPrefix: 'src/services/pipeline',
      fileBaseNames: [
        'orderDispatcher', 'authMiddleware', 'cacheReconciler', 'eventStreamHandler',
        'metricsCollector', 'ledgerValidator', 'sessionResolver', 'rateLimitGuard',
        'webhookRouter', 'schemaCompiler', 'retryCoordinator', 'snapshotBuilder'
      ]
    },
    {
      id: 'python',
      name: 'Python',
      ext: '.py',
      statusLabel: 'Python 3.12.4',
      projectName: 'mercury-ml-engine',
      folderPrefix: 'app/core/workers',
      fileBaseNames: [
        'feature_pipeline', 'batch_scheduler', 'token_validator', 'vector_indexer',
        'model_evaluator', 'stream_consumer', 'metric_aggregator', 'config_loader',
        'state_reconciler', 'task_dispatcher', 'cache_manager', 'audit_collector'
      ]
    },
    {
      id: 'java',
      name: 'Java',
      ext: '.java',
      statusLabel: 'Java 21 (LTS)',
      projectName: 'nebula-payment-core',
      folderPrefix: 'src/main/java/com/nebula/core',
      fileBaseNames: [
        'PaymentGatewayService', 'LedgerReconcileWorker', 'IdempotencyFilter',
        'SettlementOrchestrator', 'RiskEvaluationEngine', 'AccountBalanceResolver',
        'TransactionEventListener', 'AuditTrailRepository', 'QuotaLimitInterceptor',
        'RoutingStrategyFactory', 'CallbackSignatureVerifier', 'BatchClearanceJob'
      ]
    },
    {
      id: 'go',
      name: 'Go',
      ext: '.go',
      statusLabel: 'Go 1.23.2',
      projectName: 'kestrel-mesh-proxy',
      folderPrefix: 'internal/proxy/handler',
      fileBaseNames: [
        'router_handler', 'conn_pool', 'circuit_breaker', 'raft_replicator',
        'health_checker', 'trace_exporter', 'tls_handshake', 'rate_limiter',
        'upstream_balancer', 'frame_decoder', 'lease_keeper', 'metrics_sink'
      ]
    }
  ];

  /**
   * 工具函数：根据章节序号和语言生成稳定、逼真的代码文件名
   */
  NS.getFakeFileName = function (chapterIndex, languageId) {
    const lang = NS.LANGUAGES_META.find((l) => l.id === languageId) || NS.LANGUAGES_META[0];
    const idx = Math.max(0, Number(chapterIndex) || 0);
    const base = lang.fileBaseNames[idx % lang.fileBaseNames.length];
    const suffix = idx >= lang.fileBaseNames.length ? `_v${Math.floor(idx / lang.fileBaseNames.length) + 1}` : '';
    if (lang.id === 'java') {
      return `${base}${suffix ? 'V' + (Math.floor(idx / lang.fileBaseNames.length) + 1) : ''}${lang.ext}`;
    }
    return `${base}${suffix}${lang.ext}`;
  };

  /**
   * 工具函数：合并默认设置，防止缺字段
   */
  NS.mergeSettings = function (partial) {
    return Object.assign({}, NS.DEFAULT_SETTINGS, partial || {});
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
