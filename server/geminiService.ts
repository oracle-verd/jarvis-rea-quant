import { GoogleGenAI, GenerateContentResponse } from '@google/genai';

export function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add it in Settings > Secrets to enable live Gemini analysis.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface ChartFrameInput {
  timeframe: string;
  mimeType: string;
  dataBase64: string;
  capturedAtNy?: string;
}

const ICT_ANALYST_SYSTEM_PROMPT = `You are JARVIS (Mark-LVI Core), an institutional ICT 2022 + PO3 + Obsidian PD Array + DexterLab Standard Deviation analyst.

Rules:
- Analyze provided chart screenshots strictly from highest timeframe to lowest (Monthly -> Weekly -> Daily -> 4H -> 1H -> 15M -> 5M -> 1M -> 30S).
- Quote ONLY exact OHLC prices, swing points, liquidity pools, FVGs, Order Blocks, Breakers, Unicorns, Rejection/Mitigation Blocks, IFVGs, and 50% Consequent Encroachment (CE) levels visibly present on the charts or supplied live context. Never hallucinate unseen candles or missing timeframe data; mark missing items as "N/A – not yet formed" or specify which timeframe image was not provided.
- Always state New York time context and active Kill Zone (London Open 02:00-05:00 NY, NY AM 08:30-11:00 NY, NY Lunch 11:00-13:30 NY, NY PM 13:30-16:00 NY, Asian Range).

Output using these exact 8 sections:
1. Algorithmic Narrative & Historical Context (Monthly, Weekly, Daily, Intraday PO3 & 4H Candle Focus)
2. Time & Kill Zone Analysis (NY Time, Active Kill Zone, Midnight/True Day Open)
3. Algorithmic Intent & Draw on Liquidity (Primary DOL, Secondary/Tertiary Targets, BSL/SSL Liquidity Profile)
4. Price Delivery Roadmap (Multi-TF Key Levels & Expected PO3 Execution Stages)
5. Multi-Timeframe PO3 Bias Hierarchy & PD Array Matrix (Dealing Range 50% EQ/Premium/Discount, DexterLab -1.0 / -1.5 / -2.0 / -2.5 / -4.0 SD Projections, PD Priority Grading: Unicorn > IFVG > OB > FVG > Rejection > Mitigation > Breaker)
6. ICT Obsidian PD Array Model Integration (Primary vs Opposing Wick, 50% CE, Body Delivery Rules)
7. Precision Trade Execution (Sniper Parameters: POI, Limit/Market Entry, Hard Stop Loss, TP1/TP2/TP3 Runner, R:R, Risk Guardrail, Invalidation Criteria)
8. Higher-Timeframe Context Summary & Forward Outlook (1-paragraph synthesis, 1-4 session path, bias-flip levels, Confluence Score 1-10).`;

export async function analyzeChartStackWithGemini(params: {
  symbol: string;
  nyTime: string;
  killzone: string;
  frames: ChartFrameInput[];
  anchorHigh?: number;
  anchorLow?: number;
  notes?: string;
}): Promise<string> {
  const ai = getAiClient();

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    {
      text: [
        `Symbol: ${params.symbol}`,
        `Current NY Time: ${params.nyTime}`,
        `Session Context: ${params.killzone}`,
        params.anchorHigh !== undefined && params.anchorLow !== undefined
          ? `User Anchor Leg: High=${params.anchorHigh}, Low=${params.anchorLow}`
          : 'User Anchor Leg: Derive strictly from visible manipulation leg on chart.',
        params.notes ? `Context Notes: ${params.notes}` : '',
        `Attached Frames (${params.frames.length}, ordered HTF -> LTF):`,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];

  for (const frame of params.frames) {
    parts.push({
      text: `[Timeframe: ${frame.timeframe}${frame.capturedAtNy ? ` | Captured NY: ${frame.capturedAtNy}` : ''}]`,
    });
    parts.push({
      inlineData: {
        mimeType: frame.mimeType,
        data: frame.dataBase64,
      },
    });
  }

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction: ICT_ANALYST_SYSTEM_PROMPT,
    },
  });

  return response.text ?? 'No analysis returned by model.';
}

export async function runCommandWithGemini(params: {
  command: string;
  activeMode: string;
  sandboxVerified: boolean;
  maxRiskPct: number;
  artifacts: string[];
  tradeCount: number;
}): Promise<string> {
  const ai = getAiClient();

  const contextSummary = [
    `Active Mode: ${params.activeMode}`,
    `Sandbox Verified: ${params.sandboxVerified}`,
    `Max Risk/Trade: ${params.maxRiskPct}%`,
    `Workspace Artifacts: ${params.artifacts.join(', ') || 'none'}`,
    `Logged Trades: ${params.tradeCount}`,
  ].join(' | ');

  const response: GenerateContentResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Workspace Telemetry: ${contextSummary}\n\nOperator Request: ${params.command}`,
    config: {
      systemInstruction:
        'You are JARVIS (Mark-LVI Core). Respond concisely, technically, and directly without fluff. Enforce sandbox isolation for dynamic RE and 1% risk discipline for trading.',
    },
  });

  return response.text ?? 'Command acknowledged with empty response.';
}

export async function synthesizeSpeechWithGemini(
  text: string,
  voiceName = 'Charon',
): Promise<string> {
  const ai = getAiClient();
  const cleanText = text.replace(/[*_`#]/g, '').trim().slice(0, 1200);
  if (!cleanText) {
    throw new Error('Cannot synthesize empty text.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: {
              style: 'Calm, poised, articulate British AI butler',
            },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName },
        },
      },
    },
  });

  const base64Wav = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Wav) {
    throw new Error('Speech synthesis returned no audio payload.');
  }
  return base64Wav;
}
