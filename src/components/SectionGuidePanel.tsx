import { useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, Compass } from 'lucide-react';
import { GuideSectionId, SECTION_GUIDES } from '../lib/sectionGuides';

interface SectionGuidePanelProps {
  sectionId: GuideSectionId;
  compact?: boolean;
  defaultOpen?: boolean;
}

export function SectionGuidePanel({
  sectionId,
  compact = false,
  defaultOpen = false,
}: SectionGuidePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const guide = SECTION_GUIDES[sectionId];

  return (
    <div
      data-testid={`section-guide-${sectionId}`}
      className={`rounded-2xl border border-black/[0.08] dark:border-white/[0.09] overflow-hidden ${
        compact
          ? 'bg-black/[0.02] dark:bg-white/[0.02]'
          : 'ac-surface'
      }`}
    >
      <button
        type="button"
        data-testid={`section-guide-toggle-${sectionId}`}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-4 h-4 text-[#2A8556] dark:text-[#5DBE8A] shrink-0" aria-hidden="true" />
          <span className="text-xs font-display font-semibold text-[#161B18] dark:text-[#E8ECE9] truncate">
            {guide.title}
          </span>
          <span className="hidden sm:inline-block text-[11px] font-mono text-[#646D67] dark:text-[#8E9892] truncate">
            · Step-by-step &amp; Terminology
          </span>
        </div>

        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#2A8556] dark:text-[#5DBE8A] shrink-0">
          <span>{open ? 'Hide Guide' : 'How to Use'}</span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </div>
      </button>

      {open && (
        <div
          data-testid={`section-guide-body-${sectionId}`}
          className="px-4 pb-4 pt-3 border-t border-black/[0.07] dark:border-white/[0.07] space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 ac-surface-muted rounded-xl p-3 space-y-1">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#2A8556] dark:text-[#5DBE8A]">
                What This Section Does
              </div>
              <p className="text-[#161B18] dark:text-[#E8ECE9] leading-relaxed">{guide.purpose}</p>
            </div>
            <div className="lg:col-span-5 ac-surface-muted rounded-xl p-3 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-teal-700 dark:text-cyan-300">
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                Where to Start
              </div>
              <p className="text-[#353C38] dark:text-[#CBD3CE] leading-relaxed">{guide.whereToStart}</p>
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892] mb-2">
              Step-by-Step Workflow
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
              {guide.steps.map((s) => (
                <div key={s.step} className="ac-surface-muted rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#2A8556] dark:text-[#5DBE8A]">
                      {s.step}
                    </span>
                  </div>
                  <div className="font-semibold text-[#161B18] dark:text-[#E8ECE9]">{s.action}</div>
                  <p className="text-[11px] text-[#646D67] dark:text-[#8E9892] leading-relaxed">{s.detail}</p>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#646D67] dark:text-[#8E9892] mb-2">
              Terminology &amp; Definitions
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {guide.terminology.map((item) => (
                <div
                  key={item.term}
                  className="rounded-xl px-3 py-2 bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.06]"
                >
                  <div className="font-mono font-semibold text-[11px] text-teal-700 dark:text-cyan-300">
                    {item.term}
                  </div>
                  <div className="text-[11px] text-[#353C38] dark:text-[#CBD3CE] mt-0.5 leading-relaxed">
                    {item.meaning}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
