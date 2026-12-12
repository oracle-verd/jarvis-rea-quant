export type GuideSectionId =
  | 'home'
  | 'scanner'
  | 'ict'
  | 'weltrade'
  | 'backtest'
  | 'journal'
  | 'core'
  | 'relab'
  | 'automation'
  | 'master_report';

export interface SectionGuideStep {
  step: string;
  action: string;
  detail: string;
}

export interface SectionTerm {
  term: string;
  meaning: string;
}

export interface SectionGuideContent {
  id: GuideSectionId;
  title: string;
  purpose: string;
  whereToStart: string;
  steps: SectionGuideStep[];
  terminology: SectionTerm[];
}

export const SECTION_GUIDES: Record<GuideSectionId, SectionGuideContent> = {
  home: {
    id: 'home',
    title: 'Overview & Command Bridge — How to Use',
    purpose:
      'Your central situational awareness bridge showing JARVIS Mark-LVII status, live NY Killzone timing, non-custodial broker risk guardrails, cumulative journal performance, and one-click voice/vision monitoring.',
    whereToStart:
      'Start by checking the NY Killzone badge at the top, verifying the 1.00% Max Risk guardrail, and connecting Voice or navigating to Killzone Scanner or ICT Desk.',
    steps: [
      {
        step: 'Step 1',
        action: 'Confirm Session & Readiness',
        detail: 'Check whether New York time is inside an active Killzone (London, NY AM, NY PM) and verify all Non-Custodial Readiness checks are green.',
      },
      {
        step: 'Step 2',
        action: 'Pick Operating Mode or Theme',
        detail: 'Switch between CORE, RE-LAB, ICT-DEXTER, or LEARNING mode depending on whether you are analyzing markets, binaries, or reviewing trades.',
      },
      {
        step: 'Step 3',
        action: 'Launch Voice + Screen Vision',
        detail: 'Enable Start Live Voice & Screen Vision if you want JARVIS to watch your loaded charts in real time while you step down timeframes.',
      },
      {
        step: 'Step 4',
        action: 'Dispatch Quick Commands',
        detail: 'Type commands in the Command Bar or jump directly into Killzone Scanner or ICT + DexterLab Desk.',
      },
    ],
    terminology: [
      { term: 'NY Killzone', meaning: 'High-volume institutional execution windows (London 02:00–05:00 NY, NY AM 08:30–11:00 NY, NY PM 13:30–16:00 NY).' },
      { term: 'Max Risk % (1.00%)', meaning: 'Hard capital ceiling per position so no single trade can risk more than 1% of workspace equity.' },
      { term: 'Non-Custodial Guard', meaning: 'Safety architecture ensuring JARVIS calculates levels and paper-tests locally without holding private broker keys or placing blind live orders.' },
      { term: 'Mark-LVII Core', meaning: 'Modular orchestration layer that coordinates Gemini multimodal vision, market feeds, persistent memory, and RE tools cleanly.' },
    ],
  },
  scanner: {
    id: 'scanner',
    title: 'Killzone Scanner, Asset Radar & Paper Execution — How to Use',
    purpose:
      'Scans multiple markets simultaneously for ICT 2022 setups, maintains the Living Smart Money Tracked Assets Matrix (past sweeps, present PO3 phase, next Draw on Liquidity), and manages risk-capped paper trades.',
    whereToStart:
      'Start at the Smart Money Tracked Assets Radar to see every asset JARVIS follows, click "Sync All Assets" or "Live Scan", then click "Open in ICT Desk" on the cleanest setup.',
    steps: [
      {
        step: 'Step 1',
        action: 'Inspect Tracked Assets Radar',
        detail: 'Review Past (what Smart Money already swept), Present (active PO3 phase & FVG POI), and Next (projected Draw on Liquidity target) across core and custom Weltrade/Deriv assets.',
      },
      {
        step: 'Step 2',
        action: 'Add Custom Assets if Needed',
        detail: 'Type any supported symbol (like WELTRADE:PlusX-1 or OANDA:NAS100USD) into the Radar box to track it permanently.',
      },
      {
        step: 'Step 3',
        action: 'Filter Watchlist & Check SMT',
        detail: 'Pick 5M/15M/1H on the 8-Asset Watchlist and sort for scores >= 7/10 with confirmed Bullish/Bearish SMT divergence.',
      },
      {
        step: 'Step 4',
        action: 'Stage Paper Trade or Open Chart',
        detail: 'Click "Chart" to run full 10-Section + 5M DexterLab analysis in ICT Desk, or "Stage" to open a risk-capped paper position and monitor TP1/TP2/SL.',
      },
    ],
    terminology: [
      { term: 'BSL / SSL', meaning: 'Buy-Side Liquidity (resting stops above swing highs) and Sell-Side Liquidity (resting stops below swing lows).' },
      { term: 'PO3 (AMD)', meaning: 'Power of Three intraday cycle: Accumulation (consolidation), Manipulation (Judas sweep), Distribution (real expansion move).' },
      { term: 'SMT Divergence', meaning: 'Smart Money Technique: correlated pairs (e.g., US100 vs US500 or EURUSD vs GBPUSD) failing to make matching highs/lows, revealing institutional accumulation/distribution.' },
      { term: 'IPDA Zone', meaning: 'Position inside the 20-Day Dealing Range: Discount (<50% EQ, favors Buys) vs Premium (>50% EQ, favors Sells).' },
      { term: 'DOL (Draw on Liquidity)', meaning: 'The magnetic opposing liquidity pool or unmitigated FVG where algorithmically delivered price is drawn next.' },
    ],
  },
  ict: {
    id: 'ict',
    title: 'ICT 2022 + DexterLab Quantitative Desk — How to Use',
    purpose:
      'Combines real TradingView / Weltrade / Deriv charting with top-down Gemini 10-Section MTF analysis AND the deterministic 5M ICT 2022 + DexterLab Standard Deviation engine, plus automatic cross-model conflict reconciliation.',
    whereToStart:
      'Start by selecting your Asset and clicking "Auto-Scan All 8 TFs (M -> 1M)", then click "Run 10-Section + 9.5 Master Analysis". Both models will synchronize and show a Conflict/Alignment banner.',
    steps: [
      {
        step: 'Step 1',
        action: 'Load Real Asset & Sync 5M Feed',
        detail: 'Pick your asset (e.g., US100, EURUSD, WELTRADE:PlusX-1, V75) and confirm the real chart + 5M candle overlay reflect the exact live market price.',
      },
      {
        step: 'Step 2',
        action: 'Capture HTF -> LTF Stack',
        detail: 'Click "Auto-Scan All 8 TFs (M -> 1M)" so JARVIS inspects Monthly, Weekly, Daily, 4H, 1H, 15M, 5M, and 1M with correlated SMT context.',
      },
      {
        step: 'Step 3',
        action: 'Run 10-Section Master Analysis',
        detail: 'Click "Run 10-Section + 9.5 Master Analysis" to generate the institutional narrative, Section 10 trade execution, and update Asset Memory.',
      },
      {
        step: 'Step 4',
        action: 'Check Cross-Model Reconciliation',
        detail: 'Always check the Reconciliation Banner linking Section 10 (1M/LTF synthesis) and the 5M DexterLab SD Targets. If they oppose each other, follow NO_TRADE_WAIT until the stated price trigger fires.',
      },
    ],
    terminology: [
      { term: 'Liquidity Sweep', meaning: 'Price spiking above an old high (BSL) or below an old low (SSL) to trigger stop orders and fuel the opposite institutional move.' },
      { term: 'Displacement', meaning: 'Energetic, wide-bodied candle expansion away from a sweep leaving a visible Fair Value Gap (FVG).' },
      { term: 'MSS / CISD', meaning: 'Market Structure Shift / Change in State of Delivery: candle body closing past the opposing swing point or down/up-close candle series.' },
      { term: 'FVG C.E. / OTE', meaning: 'Consequent Encroachment (50% midpoint of a Fair Value Gap) and Optimal Trade Entry (0.62–0.79 retracement, centered at 0.705).' },
      { term: 'DexterLab SD (-1/-2/-2.5/-4)', meaning: 'Standard Deviation projections anchored to the manipulation leg: -1.0 SD (TP1), -2.0 SD (Primary DOL), -2.5 SD (Terminus), -4.0 SD (Runner).' },
      { term: 'Cross-Model Reconciliation', meaning: 'Safety gate comparing Section 10 (LTF execution) vs 5M DexterLab Targets; blocks conflicting opposing trades and prints exact flip/entry triggers.' },
    ],
  },
  weltrade: {
    id: 'weltrade',
    title: 'Weltrade SyntX 41-Asset Fleet — How to Use',
    purpose:
      'Continuously evaluates all 41 Weltrade synthetic indices (PainX, GainX, MAX-PainX/GainX, FX-Vol, SFX-Vol, FlipX, QuadX, FiboX, BreakX, SwitchX, TrendX) using ICT 2022 + DexterLab SD + spike rules so you always know what to trade now.',
    whereToStart:
      'Filter by "Actionable Setups" to view immediate EXECUTE or LIMIT POI setups, inspect each asset’s Spike Rule and Operator Guide, then click "Open in ICT Desk" or "Stage Paper".',
    steps: [
      {
        step: 'Step 1',
        action: 'Check Actionable Setups First',
        detail: 'Click "Actionable Setups" to immediately filter to Weltrade instruments with active Sweeps, CISD, Unicorn Breakers, or Discount/Premium FVGs.',
      },
      {
        step: 'Step 2',
        action: 'Respect Instrument Spike Behavior',
        detail: 'PainX drops suddenly during upward drift; GainX surges upward during downward drift; SFX-Vol spikes around :00/:30 windows; FX-Vol delivers purest clean ICT swings.',
      },
      {
        step: 'Step 3',
        action: 'Scan Next Batch or Refresh Single',
        detail: 'Background sweeps keep disk cache warm; click "Scan Next 4 Assets" or the refresh icon on any card to force fresh 5M + 15M OHLCV bars.',
      },
      {
        step: 'Step 4',
        action: 'Launch ICT Desk or Stage Trade',
        detail: 'Click "Open in ICT Desk" for full 8-TF + 10-Section synthesis on that asset, or "Stage Paper" to open the risk-capped setup directly.',
      },
    ],
    terminology: [
      { term: 'PainX / GainX', meaning: 'Algorithmic drift synthetics punctuated by directional drop (PainX) or surge (GainX) spikes.' },
      { term: 'FX-Vol vs SFX-Vol', meaning: 'FX-Vol is smooth continuous 24/7 volatility; SFX-Vol injects ~30-minute spike shocks.' },
      { term: 'FlipX / BreakX / SwitchX / TrendX', meaning: 'Specialized regime synthetics cycling between polarity flips, range breaks, and persistent trends.' },
    ],
  },
  backtest: {
    id: 'backtest',
    title: 'Walk-Forward Backtest & AI Epoch Training — How to Use',
    purpose:
      'Tests the ICT 2022 + DexterLab rules strictly bar-by-bar on real historical candles (with zero future-peek) and trains JARVIS self-learning epochs using Train/Out-Of-Sample (OOS) validation gates.',
    whereToStart:
      'Select a Market Symbol, Timeframe (5M or 15M), and Bar Depth (600+ recommended), then click "Run Real Walk-Forward Backtest" to verify expectancy before risking live or paper capital.',
    steps: [
      {
        step: 'Step 1',
        action: 'Configure Symbol & Bar Depth',
        detail: 'Choose asset, timeframe, minimum Confluence Score threshold, and Risk % per trade (capped at 1%).',
      },
      {
        step: 'Step 2',
        action: 'Run Walk-Forward Replay',
        detail: 'JARVIS steps forward one closed bar at a time, checks sweeps, MSS, FVG entries, and tracks equity & maximum drawdown.',
      },
      {
        step: 'Step 3',
        action: 'Inspect Train vs OOS Split',
        detail: 'Verify that profit factor and expectancy remain positive on the unseen Out-Of-Sample slice—not just curve-fit to history.',
      },
      {
        step: 'Step 4',
        action: 'Train Self-Learning Epoch',
        detail: 'Use "Train Self-Learning Epoch" or keep the 24/7 Autonomous Loop ON so JARVIS logs epoch metrics and promotes only validated rule improvements.',
      },
    ],
    terminology: [
      { term: 'Causal / Walk-Forward', meaning: 'Simulation only sees past and current closed candles; zero future-candle leakage.' },
      { term: 'OOS (Out-Of-Sample)', meaning: 'Held-back slice of price data used strictly to verify that a rule edge survives on unseen market action.' },
      { term: 'Expectancy (R)', meaning: 'Average R-multiple earned per trade over many setups. Positive expectancy > +0.20R indicates a robust edge.' },
      { term: 'Max Drawdown %', meaning: 'Largest peak-to-trough percentage drop in account equity during the backtest window.' },
    ],
  },
  journal: {
    id: 'journal',
    title: 'Continuous Learning Journal & Attribution — How to Use',
    purpose:
      'Audits completed trades and asset analyses objectively—separating valid process losses from undisciplined mistakes, tracking cumulative R-trajectory, and gating rule-weight changes behind sample-size floors.',
    whereToStart:
      'Review your Top-4 Quadrant Breakdown (Good Process Win/Loss vs Bad Process Win/Loss) and click "Verify Against Live Market" on any tracked asset to grade open theses.',
    steps: [
      {
        step: 'Step 1',
        action: 'Verify Tracked Asset Theses',
        detail: 'Click "Verify Live Market" on any dossier card to check whether TP1/TP2/TP3 hit, or whether an SL hit was a Wick Stop-Run vs Body Structural Invalidation.',
      },
      {
        step: 'Step 2',
        action: 'Log New Completed Trades',
        detail: 'Record the killzone, bias, realized R-multiple, and whether ICT process rules were followed—plus honest failure tags if something broke down.',
      },
      {
        step: 'Step 3',
        action: 'Audit Failure Attribution',
        detail: 'Spot recurring root causes like Chasing Outside OTE, Counter-HTF Bias, or Missing MSS Confirmation.',
      },
      {
        step: 'Step 4',
        action: 'Propose Sample-Gated Rule Updates',
        detail: 'Propose rule weight deltas—JARVIS blocks any numeric adjustment until enough out-of-sample trades (e.g., >= 30 samples) prove the pattern.',
      },
    ],
    terminology: [
      { term: '4-Quadrant Attribution', meaning: 'Classifies every outcome by Process Quality x Result so lucky wins are corrected and valid process losses are respected.' },
      { term: 'Wick Stop-Run vs Body SL', meaning: 'Distinguishes a shallow stop-sweep past SL followed by reversal (bias intact) from a full candle body close breaking structure (thesis invalidated).' },
      { term: 'Sample-Size Gate', meaning: 'Minimum trade count floor preventing JARVIS from overfitting strategy rules off 1 or 2 emotional trades.' },
      { term: 'R-Multiple', meaning: 'Profit or loss expressed as multiples of initial stop-loss risk (e.g., +2.5R means 2.5x initial risk).' },
    ],
  },
  core: {
    id: 'core',
    title: 'Mark-LVII Neural Core & Voice Bus — How to Use',
    purpose:
      'Dedicated control center for JARVIS real-time conversational Voice, Holo Viseme avatar, HUD theme accents, host telemetry, and active module routing.',
    whereToStart:
      'Choose a voice profile and HUD accent, connect Live Voice (or wake-word listening), and verify host CPU/RAM telemetry and active mode.',
    steps: [
      {
        step: 'Step 1',
        action: 'Select Operating Mode',
        detail: 'Choose CORE, RE-LAB, ICT-DEXTER, or LEARNING to bias JARVIS conversational responses toward your immediate workflow.',
      },
      {
        step: 'Step 2',
        action: 'Connect Live Voice & Echo Guard',
        detail: 'Start bi-directional Gemini Live audio; keep Echo Guard ON when using laptop speakers so JARVIS does not trigger on its own voice.',
      },
      {
        step: 'Step 3',
        action: 'Monitor Host Telemetry & Daemons',
        detail: 'Check CPU, RAM, active background workers, and scheduled routines in one glance.',
      },
      {
        step: 'Step 4',
        action: 'Jump to Workers & Vault',
        detail: 'Click the Workers/Routines shortcut whenever you want to inspect persistent memory or scheduled market/RE jobs.',
      },
    ],
    terminology: [
      { term: 'Holo Viseme Link', meaning: 'Audio-driven facial/reactor animation reacting to JARVIS speech amplitude and listening state.' },
      { term: 'Echo Guard', meaning: 'Temporarily attenuates mic input or pauses wake detection while JARVIS is speaking to prevent feedback loops.' },
      { term: 'JSON Contract Bus', meaning: 'Structured action messaging keeping UI interactions responsive while heavy analysis runs cleanly.' },
    ],
  },
  relab: {
    id: 'relab',
    title: 'REA Reverse-Engineering Lab — How to Use',
    purpose:
      'Evidence-driven binary, web-bundle, APK, PCAP, and smart-contract inspection workbench enforcing static indicators and sandbox verification before dynamic execution.',
    whereToStart:
      'Upload or select a target artifact (or acquire a safe URL), run "Static Inspection" first, inspect the Evidence Ledger, and only unlock Dynamic Tracing inside a verified sandbox.',
    steps: [
      {
        step: 'Step 1',
        action: 'Select or Acquire Target',
        detail: 'Upload a file or submit a target URL/package so JARVIS generates hashes, file headers, strings, and entropy metrics.',
      },
      {
        step: 'Step 2',
        action: 'Run Static Analysis First',
        detail: 'Never guess behavior—always run Static Analysis to populate headers, sections, imports/exports, and suspicious strings in the Evidence Ledger.',
      },
      {
        step: 'Step 3',
        action: 'Use Sandbox Gate for Dynamic Modes',
        detail: 'Verify VM/Sandbox isolation before running Dynamic Trace, Mitmproxy, or Frida hooks on untrusted binaries.',
      },
      {
        step: 'Step 4',
        action: 'Query MCP Tools & Reconstruct Logic',
        detail: 'Run Morluto/REA MCP tools or ask Gemini to synthesize control flow strictly from verified Evidence Ledger entries.',
      },
    ],
    terminology: [
      { term: 'Evidence Ledger', meaning: 'Strict audit chain: Target Metadata -> Static Findings -> Dynamic Observations -> Reconstructed Logic -> Next Verification Step.' },
      { term: 'Shannon Entropy', meaning: 'Measure of byte randomness (0–8). High entropy (>7.2) often signals packed, compressed, or encrypted payloads.' },
      { term: 'Sandbox / VM Gate', meaning: 'Hard safety check requiring isolated virtualized execution before running untrusted code dynamically.' },
      { term: 'MCP Tools', meaning: 'Model Context Protocol plugins bridging Ghidra/Rizin/static/network inspectors directly into JARVIS.' },
    ],
  },
  automation: {
    id: 'automation',
    title: 'Zero-Reset Cloud Vault, Workers & Alerts — How to Use',
    purpose:
      'Protects all running trades, IPDA dossiers, memories, routines, and backtests across app updates or device switches via IndexedDB + Firebase Cloud Sync, plus 24/7 background workers and Telegram alerts.',
    whereToStart:
      'Sign in with Google Cloud Vault at the top (or export a JSON snapshot anytime) so nothing ever resets across updates, then configure routines or Telegram webhooks below.',
    steps: [
      {
        step: 'Step 1',
        action: 'Link Cloud Vault & Sync',
        detail: 'Sign in with Google to enable automatic cross-update Firebase Vault sync alongside instant local IndexedDB persistence.',
      },
      {
        step: 'Step 2',
        action: 'Export / Import Backups',
        detail: 'Use Export Vault JSON anytime to download an offline backup of your trades, dossiers, memories, and routines.',
      },
      {
        step: 'Step 3',
        action: 'Curate Mark-LVII Memories',
        detail: 'Save key trading preferences, project facts, or risk rules so JARVIS remembers them across sessions.',
      },
      {
        step: 'Step 4',
        action: 'Schedule Workers & Telegram Alerts',
        detail: 'Create autonomous background tasks, recurring Killzone/IPDA routines, and optional Telegram webhooks for real-time sweep/TP/SL alerts.',
      },
    ],
    terminology: [
      { term: 'Zero-Reset Vault', meaning: 'Hybrid IndexedDB + Firebase Firestore state engine preserving open trades, dossiers, and history even across code updates or server restarts.' },
      { term: 'Background Worker', meaning: 'Long-running async task (research, RE triage, market scan) you can steer or pause without blocking the UI.' },
      { term: 'Routine Cron / Interval', meaning: 'Scheduled prompt or market check running automatically at fixed minute intervals, daily NY times, or one-shot dates.' },
    ],
  },
  master_report: {
    id: 'master_report',
    title: 'How to Read the 10-Section Report vs 5M DexterLab Targets',
    purpose:
      'Explains why the AI 10-Section Report (top-down Monthly -> 1M execution) and the deterministic 5M DexterLab Targets panel both exist, and how they work together through the Cross-Model Reconciliation card.',
    whereToStart:
      'Always read the Cross-Model Reconciliation card immediately after Section 10 first—it tells you instantly whether Section 10 and the 5M DexterLab model agree or conflict.',
    steps: [
      {
        step: 'Step 1',
        action: 'Read Sections 1–5 for Macro Narrative',
        detail: 'Verify Monthly/Weekly/Daily bias, SMT divergence, active Killzone, and whether price is headed to BSL or SSL.',
      },
      {
        step: 'Step 2',
        action: 'Inspect Sections 6–8 for PD Arrays & Scenarios',
        detail: 'Check Premium vs Discount, DexterLab SD zones, Obsidian C.E., and whether we are in Scenario #1 Trend or #2 Retracement.',
      },
      {
        step: 'Step 3',
        action: 'Compare Section 10 (1M/LTF) vs 5M DexterLab Card',
        detail: 'Section 10 often triggers off 1M micro Order Blocks/FVGs, while the DexterLab card strictly computes the latest 5M leg. Both are valid on their own timeframe.',
      },
      {
        step: 'Step 4',
        action: 'Respect the Reconciliation Gate',
        detail: 'If Section 10 says Buy and 5M says Sell, treat it as TIMEFRAME_CONFLICT_STANDBY (NO_TRADE_WAIT): wait for the 1M bounce to reach the 5M OTE zone + print a 1M bearish MSS, or wait for 5M SL break before trusting Longs.',
      },
    ],
    terminology: [
      { term: 'Section 10 (LTF / 1M Execution)', meaning: 'Multimodal Gemini synthesis across all captured timeframes; frequently spots crisp 1M Order Block or micro-FVG entries.' },
      { term: '5M DexterLab Targets Card', meaning: '100% deterministic math engine running strictly on the latest 45 5M candles to compute Sweep/MSS + -1.0 to -4.0 SD levels.' },
      { term: 'Consequent Encroachment (C.E.)', meaning: 'Exact 50% equilibrium midpoint of a Fair Value Gap or Wick—institutional reaction anchor.' },
      { term: 'Obsidian Wick C.E.', meaning: '50% midpoint of an opposing institutional displacement wick; body close beyond it shifts structure.' },
    ],
  },
};
