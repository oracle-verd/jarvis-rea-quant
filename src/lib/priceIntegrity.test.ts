import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditReportPriceIntegrity,
  computeVerifiedPriceEnvelope,
  filterFramesForSymbol,
  isFrameMatchingSymbol,
  verifyChartLoadReadiness,
} from './priceIntegrity.ts';

test('isFrameMatchingSymbol and filterFramesForSymbol isolate frames per asset', () => {
  assert.equal(
    isFrameMatchingSymbol({ symbol: 'WELTRADE:PlusX-1', source: 'live_feed' }, 'PlusX-1'),
    true,
  );
  assert.equal(
    isFrameMatchingSymbol({ symbol: 'NASDAQ:US100', source: 'live_feed' }, 'WELTRADE:PlusX-1'),
    false,
  );
  // Untagged manual upload/paste passes, whereas untagged live_feed is rejected
  assert.equal(isFrameMatchingSymbol({ source: 'manual_upload' }, 'WELTRADE:PlusX-1'), true);
  assert.equal(isFrameMatchingSymbol({ source: 'live_feed' }, 'WELTRADE:PlusX-1'), false);

  const filtered = filterFramesForSymbol(
    [
      { timeframe: 'Daily', symbol: 'WELTRADE:PlusX-1', source: 'live_feed' },
      { timeframe: '5M', symbol: 'NASDAQ:US100', source: 'live_feed' },
      { timeframe: '15M', symbol: 'WELTRADE:PlusX-1', source: 'live_feed' },
    ],
    'WELTRADE:PlusX-1',
  );
  assert.equal(filtered.matching.length, 2);
  assert.equal(filtered.rejectedCount, 1);
});

test('computeVerifiedPriceEnvelope handles OHLCV bars and WS liveQuote fallback', () => {
  const fromBars = computeVerifiedPriceEnvelope({
    symbol: 'WELTRADE:PlusX-1',
    precision: 2,
    feeds: [
      {
        timeframe: '5M',
        ok: true,
        tvSymbol: 'WELTRADE:PlusX-1',
        precision: 2,
        candles: [
          { timestamp: '10:00', open: 85680, high: 85760, low: 85640, close: 85725 },
          { timestamp: '10:05', open: 85725, high: 85810, low: 85700, close: 85790 },
        ],
      },
      // Foreign symbol feed must be ignored
      {
        timeframe: '5M',
        ok: true,
        tvSymbol: 'NASDAQ:US100',
        candles: [{ timestamp: '10:05', open: 21400, high: 21450, low: 21380, close: 21410 }],
      },
    ],
  });

  assert.ok(fromBars !== null);
  assert.equal(fromBars.symbol, 'WELTRADE:PlusX-1');
  assert.equal(fromBars.minLow, 85640);
  assert.equal(fromBars.maxHigh, 85810);
  assert.equal(fromBars.lastClose, 85790);
  assert.equal(fromBars.quoteSource, 'ohlcv');

  const fromWsFallback = computeVerifiedPriceEnvelope({
    symbol: 'WELTRADE:PlusX-1',
    precision: 2,
    feeds: [{ timeframe: '5M', ok: false, candles: [] }],
    liveQuote: { ok: true, tvSymbol: 'WELTRADE:PlusX-1', mid: 85729.5, bid: 85728, ask: 85731 },
  });

  assert.ok(fromWsFallback !== null);
  assert.equal(fromWsFallback.hasOhlcvBars, false);
  assert.equal(fromWsFallback.quoteSource, 'live_ws_quote');
  assert.equal(fromWsFallback.lastClose, 85729.5);
});

test('auditReportPriceIntegrity blocks hallucinated 111,000 price on ~85K PlusX-1 while passing valid SD levels', () => {
  const envelope = computeVerifiedPriceEnvelope({
    symbol: 'WELTRADE:PlusX-1',
    precision: 2,
    feeds: [],
    liveQuote: { ok: true, tvSymbol: 'WELTRADE:PlusX-1', mid: 85729.5 },
  });
  assert.ok(envelope !== null);

  const badReport = [
    '1. Algorithmic Narrative & Historical Context',
    'Monthly Open: 111,000.00, High: 112,450.00, Current: 85,729.50',
    '9. Trade Plan: Buy Limit 110,800.00, Stop Loss 109,900.00, TP1 112,000.00',
  ].join('\n');

  const badAudit = auditReportPriceIntegrity({ reportText: badReport, envelope });
  assert.equal(badAudit.ok, false);
  assert.ok(badAudit.suspiciousPrices.includes(111000));
  assert.ok(badAudit.suspiciousPrices.includes(110800));

  const validReport = [
    '1. Algorithmic Narrative & Historical Context',
    'Asset: WELTRADE:PlusX-1 delivering at Current: 85,729.50 on 2026-12-06 10:30 NY time.',
    'Confluence Score: 8/10 | Risk Guardrail: 1.00% | Risk:Reward 3.2:1 | Target +3.2R',
    '7. DexterLab Standard Deviation: -1.0 SD 85,120.00 | -2.0 SD 84,650.00 | -4.0 SD 83,710.00',
    '9. Trade Plan: Entry Execution 85,740.00 | Hard Stop Loss 85,990.00 | TP1 85,120.00',
  ].join('\n');

  const goodAudit = auditReportPriceIntegrity({ reportText: validReport, envelope });
  assert.equal(goodAudit.ok, true);
  assert.equal(goodAudit.suspiciousPrices.length, 0);
});

test('verifyChartLoadReadiness enforces symbol match across terminal and market feed', () => {
  const notReady = verifyChartLoadReadiness({
    targetSymbol: 'WELTRADE:PlusX-1',
    iframeLoaded: true,
    iframeLoadedSymbol: 'NASDAQ:US100',
    liveFeedOk: false,
    liveQuoteOk: false,
    uploadedFramesCount: 0,
  });
  assert.equal(notReady.ready, false);

  const readyWithWsAndIframe = verifyChartLoadReadiness({
    targetSymbol: 'WELTRADE:PlusX-1',
    iframeLoaded: true,
    iframeLoadedSymbol: 'WELTRADE:PlusX-1',
    liveQuoteOk: true,
    liveQuoteSymbol: 'WELTRADE:PlusX-1',
  });
  assert.equal(readyWithWsAndIframe.ready, true);

  const readyWithBars = verifyChartLoadReadiness({
    targetSymbol: 'WELTRADE:PlusX-1',
    liveFeedOk: true,
    liveFeedSymbol: 'WELTRADE:PlusX-1',
    liveFeedCandlesCount: 40,
  });
  assert.equal(readyWithBars.ready, true);
});
