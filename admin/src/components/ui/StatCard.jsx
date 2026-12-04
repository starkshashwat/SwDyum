const TONE_ACCENT = {
  brand: 'text-[#0a5a32] bg-[#eaf3ee] border-[#cbe0d3]',
  amber: 'text-amber-700 bg-amber-50 border-amber-200',
  danger: 'text-red-700 bg-red-50 border-red-200',
  info: 'text-sky-700 bg-sky-50 border-sky-200',
  neutral: 'text-[#52645a] bg-[#f0f5f1] border-[#e1ebe4]',
};

export default function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'brand',
  active = false,
  onClick,
}) {
  const Tag = onClick ? 'button' : 'div';
  const iconTone = TONE_ACCENT[tone] || TONE_ACCENT.brand;

  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full bg-white p-4 rounded-xl border transition-all ${
        active
          ? 'border-[#0a5a32] ring-2 ring-[#0a5a32]/15 shadow-sm'
          : 'border-[#e1ebe4] hover:border-[#b9d1c2]'
      } ${onClick ? 'cursor-pointer' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#52645a] truncate">
            {label}
          </p>
          <p className="text-2xl font-bold text-[#112018] mt-1.5 tracking-tight">
            {value}
          </p>
          {subtext && (
            <p className="text-xs font-medium text-[#52645a] mt-1 truncate">
              {subtext}
            </p>
          )}
        </div>
        {Icon && (
          <div className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${iconTone}`}>
            <Icon className="w-4 h-4" />
          </div>
        )}
      </div>
    </Tag>
  );
}
