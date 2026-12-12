import { useState } from 'react';
import { Check, ChevronDown, Lock, Minus, ShieldCheck } from 'lucide-react';
import alpineBackdrop from '../assets/images/alphachaser_alpine_mist_1796455334853.jpg';
import {
  BrokerAdapterEnvStatus,
  BrokerAdapterId,
  BrokerPermissionGuard,
  ReadinessStepState,
} from './types';

interface NonCustodialReadinessSectionProps {
  workspaceName: string;
  readinessChecklist: ReadinessStepState[];
  brokerGuard: BrokerPermissionGuard;
  brokerEnvStatus: BrokerAdapterEnvStatus[];
  onToggleReadinessStep: (stepId: ReadinessStepState['id']) => Promise<void>;
  onAutoVerifyAllReadiness: () => Promise<void>;
  onUpdateBrokerGuard: (payload: {
    adapter?: BrokerAdapterId;
    orderRoutingEnabled?: boolean;
    lockToPaperOnly?: boolean;
  }) => Promise<void>;
}

export function NonCustodialReadinessSection({
  workspaceName,
  readinessChecklist,
  brokerGuard,
  brokerEnvStatus,
  onToggleReadinessStep,
  onAutoVerifyAllReadiness,
  onUpdateBrokerGuard,
}: NonCustodialReadinessSectionProps) {
  const [expandedId, setExpandedId] = useState<ReadinessStepState['id']>('01_HTF_BIAS');
  const [busyStep, setBusyStep] = useState(false);
  const [busyGuard, setBusyGuard] = useState(false);

  const completedCount = readinessChecklist.filter((s) => s.checked).length;
  const allComplete = completedCount === readinessChecklist.length && readinessChecklist.length > 0;

  async function handleStepAction(stepId: ReadinessStepState['id']) {
    setBusyStep(true);
    try {
      await onToggleReadinessStep(stepId);
    } finally {
      setBusyStep(false);
    }
  }

  async function handleVerifyAll() {
    setBusyStep(true);
    try {
      await onAutoVerifyAllReadiness();
    } finally {
      setBusyStep(false);
    }
  }

  async function handleGuardUpdate(payload: {
    adapter?: BrokerAdapterId;
    orderRoutingEnabled?: boolean;
    lockToPaperOnly?: boolean;
  }) {
    setBusyGuard(true);
    try {
      await onUpdateBrokerGuard(payload);
    } finally {
      setBusyGuard(false);
    }
  }

  const activeAdapterMeta = brokerEnvStatus.find((b) => b.adapter === brokerGuard.adapter);

  return (
    <section
      data-testid="readiness-broker-section"
      className="ac-surface rounded-2xl p-5 sm:p-6 space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892]">
            Pre-Killzone Execution Protocol &amp; Custody Guard
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#161B18] dark:text-[#E8ECE9] mt-1 tracking-tight text-balance">
            Connected, on your terms.
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs font-mono tabular-nums text-[#646D67] dark:text-[#8E9892]">
            Readiness: {completedCount}/{readinessChecklist.length} verified
          </span>
          {!allComplete && (
            <button
              type="button"
              disabled={busyStep}
              onClick={() => void handleVerifyAll()}
              className="ac-glass-btn px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              Audit &amp; Arm All 4
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Guided 4-Step Pre-Killzone Accordion (01 - 04) */}
        <div className="lg:col-span-7 divide-y divide-black/[0.08] dark:divide-white/[0.08] border-y border-black/[0.08] dark:border-white/[0.08]">
          {readinessChecklist.map((step) => {
            const isOpen = expandedId === step.id;
            return (
              <div key={step.id} className="py-3.5">
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setExpandedId(step.id)}
                    className="flex-1 flex items-center gap-3 text-left cursor-pointer group"
                  >
                    <span className="font-mono text-xs text-[#646D67] dark:text-[#8E9892] w-6 shrink-0">
                      {step.stepNumber}
                    </span>
                    <span className="text-sm font-medium text-[#161B18] dark:text-[#E8ECE9] group-hover:text-[#2A8556] dark:group-hover:text-[#5DBE8A] transition-colors">
                      {step.title}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyStep}
                      onClick={() => void handleStepAction(step.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono cursor-pointer transition-colors ${
                        step.checked
                          ? 'bg-[#5DBE8A]/18 text-[#2A8556] dark:text-[#5DBE8A] border border-[#5DBE8A]/40'
                          : 'ac-glass-btn text-[#646D67] dark:text-[#8E9892]'
                      }`}
                    >
                      {step.checked && <Check className="w-3 h-3" aria-hidden="true" />}
                      {step.checked ? 'Verified' : 'Confirm'}
                    </button>
                    <button
                      type="button"
                      aria-label={`Toggle details for ${step.title}`}
                      onClick={() => setExpandedId(step.id)}
                      className="p-1 text-[#646D67] dark:text-[#8E9892] cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-4 h-4 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="pl-9 pr-2 pt-2 text-xs text-[#646D67] dark:text-[#8E9892] leading-relaxed">
                    {step.description}
                    {step.checkedAtUtc && (
                      <div className="mt-1 font-mono text-[11px] text-[#2A8556] dark:text-[#5DBE8A]">
                        Verified UTC: {step.checkedAtUtc.replace('T', ' ').slice(0, 19)}Z
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Right: Non-Custodial Trade-Only Guard Card over Alpine Mist Backdrop */}
        <div className="lg:col-span-5 relative rounded-2xl overflow-hidden border border-black/[0.12] dark:border-white/[0.14] min-h-[290px] flex flex-col justify-between p-5">
          <img
            src={alpineBackdrop}
            alt="Alpine ridge atmosphere"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-35 dark:opacity-55 pointer-events-none select-none"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#111714]/92 via-[#141917]/75 to-[#141917]/55 pointer-events-none" />

          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-mono text-[#E8ECE9]">
              <ShieldCheck className="w-4 h-4 text-[#5DBE8A]" aria-hidden="true" />
              <span>{workspaceName} Guard</span>
            </div>
            <span className="font-mono text-[11px] text-[#8E9892]">
              {brokerGuard.lockedToPaperOnly ? 'PAPER LOCKED' : brokerGuard.adapter}
            </span>
          </div>

          <div className="relative z-10 my-4 rounded-xl bg-[#141917]/90 backdrop-blur-md border border-white/[0.12] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between text-[#E8ECE9]">
              <span>Order routing &amp; trade limits</span>
              <span className="inline-flex items-center gap-1 font-mono text-[#5DBE8A]">
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                {brokerGuard.orderRoutingEnabled ? 'Enabled' : 'Paused'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#8E9892]">
              <span>Withdrawals &amp; transfers</span>
              <span className="inline-flex items-center gap-1 font-mono text-[#8E9892]">
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                Blocked
              </span>
            </div>
            <div className="flex items-center justify-between text-[#E8ECE9]">
              <span>Hard Risk Firewall</span>
              <span className="font-mono text-[#5DBE8A]">
                {brokerGuard.maxRiskPct.toFixed(2)}% max / trade
              </span>
            </div>

            <div className="pt-2 border-t border-white/[0.10] space-y-2">
              <label htmlFor="broker-adapter-select" className="block text-[11px] font-mono text-[#8E9892]">
                Execution Adapter Scope
              </label>
              <select
                id="broker-adapter-select"
                disabled={busyGuard}
                value={brokerGuard.adapter}
                onChange={(e) =>
                  void handleGuardUpdate({ adapter: e.target.value as BrokerAdapterId })
                }
                className="w-full bg-[#0E1310] border border-white/[0.15] rounded-lg px-2.5 py-1.5 text-xs font-mono text-[#E8ECE9] focus:outline-none"
              >
                {brokerEnvStatus.map((b) => (
                  <option key={b.adapter} value={b.adapter}>
                    {b.label} {b.configuredOnServer ? '(Ready)' : '(Paper Fallback)'}
                  </option>
                ))}
              </select>
              {activeAdapterMeta && (
                <div className="text-[11px] text-[#8E9892]">{activeAdapterMeta.detail}</div>
              )}
              {!brokerGuard.lockedToPaperOnly &&
                brokerGuard.orderRoutingEnabled &&
                brokerGuard.adapter !== 'PAPER_ONLY' && (
                  <div className="text-[11px] text-[#5DBE8A]">
                    Live driver armed ({brokerGuard.adapter}): hard SL attachment, &le;{brokerGuard.maxRiskPct.toFixed(2)}% risk cap &amp; explicit ticket confirmation enforced server-side.
                  </div>
                )}
            </div>
          </div>

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busyGuard}
              onClick={() =>
                void handleGuardUpdate({
                  orderRoutingEnabled: !brokerGuard.orderRoutingEnabled,
                })
              }
              className="px-3 py-1.5 rounded-full text-xs font-medium bg-white/10 text-[#E8ECE9] border border-white/15 hover:bg-white/15 cursor-pointer"
            >
              {brokerGuard.orderRoutingEnabled ? 'Pause Routing' : 'Resume Routing'}
            </button>

            <button
              type="button"
              data-testid="broker-kill-switch-btn"
              disabled={busyGuard}
              onClick={() => void handleGuardUpdate({ lockToPaperOnly: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-rose-500/20 text-rose-200 border border-rose-400/40 hover:bg-rose-500/30 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Lock to Paper-Only
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
