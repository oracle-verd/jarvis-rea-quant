import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMasterStandardReport } from './masterReportParser.ts';

const SAMPLE_REPORT = `**MASTER STANDARD ANALYSIS**
**Active Scenario: #2 – Deep Manipulation / Retracement Profile**
*(Scenario #1 Continuation/Trend | Scenario #2 Deep Manipulation / Retracement Profile | Scenario #3 Range / Consolidated Equilibrium | Scenario #4 Expansion Reversal / Terminus)*

---

### **1. Algorithmic Narrative & Historical Context**
- **Macro Structural State:**
  - **Monthly Timeframe:** Bullish expansion holding demand baseline at **86,800.00 – 87,000.00**.
  - **Daily Timeframe:** Bearish displacement into **87,040.00** SSL pool.

---

### **6. Multi-Timeframe PO3 Bias Hierarchy & PD Array Matrix**
- **PD Array Confluence Matrix:**
| Array Level | Price Level | Description / Institutional Role |
| --- | --- | --- |
| 15M Bullish OB | **87,040.00** | Deep discount anchor |
| 1M Bullish FVG | **87,120.00** | Re-accumulation C.E. |
- **Hierarchy & Confluence Score:** **9/10** (Unicorn > FVG aligned)

---

### **8. Active Scenario Classification & Rules Engine**
- **Classification Decision Tree Audit:**
  1. HTF/LTF structural conflict present? **NO – HTF discount aligns with LTF CISD.**
  2. Price compressed inside 0.5–1.0 STDV equilibrium range? **NO – deep sweep completed.**

---

### **10. Precision Trade Execution Protocols**
- **Current Operational Status:** **EXECUTE MARKET BUY**
- **Execution Parameters:**
  - **Entry Execution:** **87,120.00** (Market at 1M FVG C.E.)
  - **Hard Stop Loss (SL):** **87,035.00**
  - **TP1 (-1.0 SD / Internal DOL):** **87,210.00** (**1:1.06**)
  - **TP2 (-2.0 SD / Primary DOL):** **87,320.00** (**1:2.35**)
`;

test('parseMasterStandardReport preserves all sections, tables, numbered audits, and metadata', () => {
  const parsed = parseMasterStandardReport(SAMPLE_REPORT);
  assert.equal(parsed.title, 'MASTER STANDARD ANALYSIS');
  assert.match(parsed.activeScenario, /Scenario:?\s*#2|#2 – Deep Manipulation/i);
  assert.equal(parsed.operationalStatus, 'EXECUTE MARKET BUY');
  assert.equal(parsed.confluenceScore, 9);
  assert.equal(parsed.biasDirection, 'BULLISH');
  assert.equal(parsed.sections.length, 4);

  const sec6 = parsed.sections.find((s) => s.number === 6);
  assert.ok(sec6);
  const table = sec6.blocks.find((b) => b.kind === 'table');
  assert.ok(table && table.kind === 'table');
  assert.equal(table.headers.length, 3);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][1], '**87,040.00**');

  const sec8 = parsed.sections.find((s) => s.number === 8);
  assert.ok(sec8);
  const numbered = sec8.blocks.filter((b) => b.kind === 'numbered');
  assert.equal(numbered.length, 2);
});

test('parseMasterStandardReport handles Section 9.5, unbolded key-value bullets, STANDBY status, and [cite: N] cleanup', () => {
  const updatedTemplate = `**MASTER STANDARD ANALYSIS**
**Active Scenario: #1 – Bearish Distribution**

### **1. Algorithmic Narrative & Historical Context**
Macro Structural State: Bearish order flow across HTF arrays [cite: 2].
Monthly Timeframe: Open: 88,490.00, High: 90,012.00, Low: 86,226.00, Current: 86,379.00.

### **9. Higher-Timeframe Context Summary and Forward Outlook**
Price expects rebalancing into 1H bearish FVG prior to downside continuation.

### **9.5 LTF Live Monitoring & Micro-Structure Status**
- Continuity State: Micro-accumulation ascending channel remains intact.
- Current Micro-Action: Repricing above 86,420.00 toward 15M premium OB.
- Algorithmic Assessment: Await MSS break at 86,650.00 before shorting.

### **10. Precision Trade Execution Protocols**
- Current Operational Status: [STANDBY – TARGET REACHED / AWAITING RE-ENTRY TRIGGERS]
- Execution Parameters: Sell Limit at 86,650.00 with Stop Loss at 86,820.00.
- Take Profit Targets: 86,350.00 (TP1), 86,000.00 (TP2), and 85,500.00 (TP3).
- Confluence Score: 8/10
`;

  const parsed = parseMasterStandardReport(updatedTemplate);
  assert.equal(parsed.sections.length, 4);
  assert.equal(parsed.operationalStatus, '[STANDBY – TARGET REACHED / AWAITING RE-ENTRY TRIGGERS]');
  assert.equal(parsed.confluenceScore, 8);
  assert.equal(parsed.biasDirection, 'BEARISH');

  const sec1 = parsed.sections.find((s) => s.number === 1);
  assert.ok(sec1);
  const firstBullet = sec1.blocks[0];
  assert.ok(firstBullet.kind === 'bullet');
  assert.equal(firstBullet.label, 'Macro Structural State');
  assert.ok(!firstBullet.text.includes('[cite:'), 'Expected [cite: N] to be stripped');

  const sec95 = parsed.sections.find((s) => s.number === 9.5);
  assert.ok(sec95, 'Expected Section 9.5 to be parsed');
  assert.equal(sec95.displayNumber, '09.5');
  assert.equal(sec95.accentTheme, 'amber');
  assert.equal(sec95.blocks.length, 3);
});

