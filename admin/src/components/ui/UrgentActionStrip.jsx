import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Flame } from 'lucide-react';

const URGENCY_STYLES = {
  urgent: {
    card: 'bg-red-50/75 border-red-200 hover:border-red-300 hover:bg-red-50',
    icon: 'bg-red-100 text-[#dc2626] border-red-200',
    count: 'bg-[#dc2626] text-white',
    dot: 'bg-[#dc2626]',
    badge: 'sw-badge-urgent',
  },
  pending: {
    card: 'bg-[#fef6e7]/80 border-[#fde68a] hover:border-[#e8a83a] hover:bg-[#fef6e7]',
    icon: 'bg-amber-100 text-[#d97706] border-amber-200',
    count: 'bg-[#d97706] text-white',
    dot: 'bg-[#d97706]',
    badge: 'sw-badge-pending',
  },
  transit: {
    card: 'bg-sky-50/80 border-sky-200 hover:border-sky-300 hover:bg-sky-50',
    icon: 'bg-sky-100 text-sky-700 border-sky-200',
    count: 'bg-sky-600 text-white',
    dot: 'bg-sky-600',
    badge: 'sw-badge-transit',
  },
  done: {
    card: 'bg-white border-[#e1ebe4] hover:border-[#c8d8cd] hover:bg-[#f6f8f6]',
    icon: 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]',
    count: 'bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]',
    dot: 'bg-[#0a5a32]',
    badge: 'sw-badge-done',
  },
};

/**
 * UrgentActionStrip — Tier 1 Command Center priority bar highlighting
 * immediate operational bottlenecks (Ready-to-Pack orders, unread chats,
 * low/out stock, pending reviews) as high-contrast clickable action cards.
 */
export default function UrgentActionStrip({
  title = 'Immediate Action Queue',
  items = [],
  className = '',
}) {
  const navigate = useNavigate();

  if (!items.length) return null;

  const activeBottlenecks = items.filter((item) => Number(item.count || 0) > 0).length;

  return (
    <section
      aria-label={title}
      className={`sw-card p-4 border-[#c8d8cd] bg-white ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          {activeBottlenecks > 0 ? (
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-red-50 text-[#dc2626] border border-red-200">
              <Flame className="w-3.5 h-3.5" />
            </span>
          ) : (
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </span>
          )}
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#112018]">
            {title}
          </h2>
        </div>

        <span className="text-xs font-medium text-[#52645a]">
          {activeBottlenecks > 0
            ? `${activeBottlenecks} queue${activeBottlenecks > 1 ? 's' : ''} require attention`
            : 'All queues clear'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {items.map((item) => {
          const count = Number(item.count || 0);
          const effectiveUrgency = count > 0 ? item.urgency || 'pending' : 'done';
          const styles = URGENCY_STYLES[effectiveUrgency] || URGENCY_STYLES.pending;
          const Icon = item.icon;

          const handleClick = () => {
            if (item.onClick) {
              item.onClick();
            } else if (item.to) {
              navigate(item.to);
            }
          };

          return (
            <button
              key={item.id || item.label}
              type="button"
              onClick={handleClick}
              className={`group text-left w-full p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${styles.card}`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {Icon && (
                  <div
                    className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${styles.icon}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {count > 0 && effectiveUrgency === 'urgent' && (
                      <span className="relative flex h-2 w-2 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[#dc2626]" />
                      </span>
                    )}
                    <p className="text-sm font-semibold text-[#112018] truncate">{item.label}</p>
                  </div>
                  <p className="text-xs text-[#52645a] truncate mt-0.5">
                    {count > 0 ? item.description || 'Action needed' : 'Caught up'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${styles.count}`}
                >
                  {count}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-[#52645a] group-hover:translate-x-0.5 transition-transform" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
