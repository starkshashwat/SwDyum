import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

const DEFAULT_SEGMENT_COLORS = [
  'var(--chart-1, #0a5a32)',
  'var(--chart-2, #e8a83a)',
  'var(--chart-3, #10b981)',
  'var(--chart-4, #0284c7)',
  'var(--chart-5, #52645a)',
];

const DELTA_TONES = {
  positive: 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]',
  negative: 'bg-red-50 text-[#dc2626] border-red-200',
  warning: 'bg-[#fef6e7] text-[#d97706] border-[#fde68a]',
  neutral: 'bg-[#f0f5f1] text-[#52645a] border-[#e1ebe4]',
};

/**
 * BreakdownStatCard — KPI card with interactive proportional segment bar,
 * hover/click segment focus, INR (₹) formatting option, and collapsible details.
 */
export default function BreakdownStatCard({
  title,
  label,
  value,
  subtitle,
  subtext,
  delta,
  icon: Icon,
  segments = [],
  formatCurrency = false,
  defaultExpanded = true,
  onClick,
  className = '',
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [activeSegmentIdx, setActiveSegmentIdx] = useState(null);

  const heading = title || label;
  const caption = subtitle || subtext;
  const formattedValue =
    formatCurrency && typeof value === 'number'
      ? `₹${Number(value || 0).toLocaleString('en-IN')}`
      : value;

  const totalSegmentValue = segments.reduce((sum, seg) => sum + Math.max(0, Number(seg.value || 0)), 0);

  const deltaObj =
    typeof delta === 'string'
      ? { value: delta, tone: 'neutral' }
      : delta && typeof delta === 'object'
        ? delta
        : null;

  return (
    <div
      className={`sw-card p-4 flex flex-col justify-between transition-all hover:border-[#c8d8cd] ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
      onClick={onClick}
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#52645a] truncate">
              {heading}
            </p>
            <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
              <p className="text-2xl font-bold text-[#112018] tracking-tight leading-none">
                {formattedValue}
              </p>
              {deltaObj?.value && (
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    DELTA_TONES[deltaObj.tone] || DELTA_TONES.neutral
                  }`}
                >
                  {deltaObj.value}
                </span>
              )}
            </div>
            {caption && (
              <p className="mt-1.5 text-xs text-[#52645a] truncate">{caption}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {Icon && (
              <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center">
                <Icon className="w-4 h-4" />
              </div>
            )}
            {segments.length > 0 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((prev) => !prev);
                }}
                aria-label={expanded ? 'Collapse breakdown' : 'Expand breakdown'}
                aria-expanded={expanded}
                className="w-7 h-7 rounded-lg text-[#52645a] hover:bg-[#f0f5f1] hover:text-[#112018] flex items-center justify-center transition-colors"
              >
                {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        {/* Proportional Segmented Bar */}
        {segments.length > 0 && (
          <div className="mt-3.5">
            <div
              className="h-2 w-full rounded-full bg-[#f0f5f1] overflow-hidden flex gap-0.5 p-[1px]"
              role="group"
              aria-label={`${heading} breakdown bar`}
            >
              {segments.map((seg, idx) => {
                const rawVal = Math.max(0, Number(seg.value || 0));
                const pct = totalSegmentValue > 0 ? (rawVal / totalSegmentValue) * 100 : 0;
                if (pct <= 0) return null;
                const color = seg.color || DEFAULT_SEGMENT_COLORS[idx % DEFAULT_SEGMENT_COLORS.length];
                const isDimmed = activeSegmentIdx !== null && activeSegmentIdx !== idx;

                return (
                  <button
                    key={seg.id || seg.label || idx}
                    type="button"
                    onMouseEnter={() => setActiveSegmentIdx(idx)}
                    onMouseLeave={() => setActiveSegmentIdx(null)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveSegmentIdx((prev) => (prev === idx ? null : idx));
                      seg.onClick?.();
                    }}
                    title={`${seg.label}: ${seg.displayValue ?? rawVal} (${pct.toFixed(0)}%)`}
                    style={{
                      width: `${Math.max(pct, 4)}%`,
                      backgroundColor: color,
                      opacity: isDimmed ? 0.35 : 1,
                    }}
                    className="h-full rounded-full transition-all duration-200 focus:outline-none"
                  />
                );
              })}
            </div>

            {expanded && (
              <div className="mt-3 space-y-1.5 sw-animate-fade">
                {segments.map((seg, idx) => {
                  const rawVal = Math.max(0, Number(seg.value || 0));
                  const pct = totalSegmentValue > 0 ? Math.round((rawVal / totalSegmentValue) * 100) : 0;
                  const color = seg.color || DEFAULT_SEGMENT_COLORS[idx % DEFAULT_SEGMENT_COLORS.length];
                  const isHighlighted = activeSegmentIdx === idx;
                  const displayVal =
                    seg.displayValue !== undefined
                      ? seg.displayValue
                      : formatCurrency
                        ? `₹${rawVal.toLocaleString('en-IN')}`
                        : rawVal.toLocaleString('en-IN');

                  return (
                    <button
                      key={seg.id || seg.label || idx}
                      type="button"
                      onMouseEnter={() => setActiveSegmentIdx(idx)}
                      onMouseLeave={() => setActiveSegmentIdx(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveSegmentIdx((prev) => (prev === idx ? null : idx));
                        seg.onClick?.();
                      }}
                      className={`w-full flex items-center justify-between text-xs px-2 py-1 rounded-lg transition-colors ${
                        isHighlighted ? 'bg-[#f0f5f1]' : 'hover:bg-[#f6f8f6]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[#52645a] font-medium truncate">{seg.label}</span>
                      </span>
                      <span className="flex items-center gap-2 shrink-0 ml-2">
                        <span className="font-semibold text-[#112018]">{displayVal}</span>
                        <span className="text-[11px] text-[#52645a] w-8 text-right">{pct}%</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
