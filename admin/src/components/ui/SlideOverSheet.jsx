import { useEffect, useState } from 'react';
import { Maximize2, Minimize2, X } from 'lucide-react';

/**
 * SlideOverSheet — Accessible right slide-over drawer for Order, Contact,
 * and Invoice inspection with Esc-close, expand/collapse width toggle,
 * sticky header, and sticky footer.
 */
export default function SlideOverSheet({
  open,
  onClose,
  title,
  subtitle,
  badge,
  headerActions,
  footer,
  widthClass = 'max-w-xl',
  expandedWidthClass = 'max-w-4xl',
  expandable = true,
  children,
}) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : 'Details drawer'}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#112018]/40 backdrop-blur-[2px] sw-animate-fade"
        onClick={() => onClose?.()}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <div
        className={`relative z-10 w-full ${
          expanded ? expandedWidthClass : widthClass
        } h-full bg-white border-l border-[#e1ebe4] shadow-2xl flex flex-col transition-[max-width] duration-200 sw-animate-drawer`}
      >
        {/* Sticky Header */}
        <header className="shrink-0 px-5 py-4 border-b border-[#e1ebe4] bg-white flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-lg font-bold text-[#112018] tracking-tight truncate">
                {title}
              </h2>
              {badge}
            </div>
            {subtitle && (
              <p className="text-xs text-[#52645a] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerActions}
            {expandable && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="p-2 rounded-lg text-[#52645a] hover:bg-[#f0f5f1] hover:text-[#112018] transition-colors"
                aria-label={expanded ? 'Collapse drawer width' : 'Expand drawer width'}
                title={expanded ? 'Collapse width' : 'Expand width'}
              >
                {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => onClose?.()}
              className="p-2 rounded-lg text-[#52645a] hover:bg-red-50 hover:text-[#dc2626] transition-colors"
              aria-label="Close drawer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 bg-[#f6f8f6]/50">
          {children}
        </div>

        {/* Sticky Footer */}
        {footer && (
          <footer className="shrink-0 px-5 py-3.5 border-t border-[#e1ebe4] bg-white flex items-center justify-end gap-2.5">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
