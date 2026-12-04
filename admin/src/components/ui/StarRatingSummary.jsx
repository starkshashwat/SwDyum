import { Star } from 'lucide-react';

/**
 * StarRatingSummary — 5-star to 1-star horizontal progress bar breakdown
 * with overall average score and optional click-to-filter star selector.
 */
export default function StarRatingSummary({
  title = 'Customer Rating Summary',
  average,
  totalCount,
  breakdown = {},
  activeStarFilter = null,
  onSelectStar,
  className = '',
}) {
  const countsByStar = [5, 4, 3, 2, 1].map((stars) => {
    if (Array.isArray(breakdown)) {
      const found = breakdown.find((entry) => Number(entry.stars) === stars);
      return { stars, count: Number(found?.count || 0) };
    }
    return { stars, count: Number(breakdown[stars] || 0) };
  });

  const computedTotal =
    totalCount !== undefined
      ? Number(totalCount)
      : countsByStar.reduce((sum, item) => sum + item.count, 0);

  const computedAverage =
    average !== undefined
      ? Number(average)
      : computedTotal > 0
        ? countsByStar.reduce((sum, item) => sum + item.stars * item.count, 0) / computedTotal
        : 0;

  const roundedStars = Math.round(computedAverage);

  return (
    <div className={`sw-card p-5 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-4">
        <h3 className="text-sm font-bold text-[#112018]">{title}</h3>
        {activeStarFilter && onSelectStar && (
          <button
            type="button"
            onClick={() => onSelectStar(null)}
            className="text-xs font-semibold text-[#0a5a32] hover:underline"
          >
            Clear filter
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center gap-5">
        {/* Overall Score */}
        <div className="flex sm:flex-col items-center sm:items-start gap-3 sm:gap-1.5 sm:min-w-[110px]">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl font-bold text-[#112018] tracking-tight tabular-nums">
              {computedAverage.toFixed(1)}
            </span>
            <span className="text-xs font-medium text-[#52645a]">/ 5</span>
          </div>

          <div className="flex items-center gap-0.5" aria-label={`${computedAverage.toFixed(1)} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((star) => (
              <Star
                key={star}
                className={`w-4 h-4 ${
                  star <= roundedStars
                    ? 'fill-[#e8a83a] text-[#e8a83a]'
                    : 'fill-[#f0f5f1] text-[#c8d8cd]'
                }`}
              />
            ))}
          </div>

          <p className="text-xs text-[#52645a]">
            {computedTotal.toLocaleString('en-IN')} review{computedTotal === 1 ? '' : 's'}
          </p>
        </div>

        {/* 5 -> 1 Star Distribution Bars */}
        <div className="flex-1 space-y-2">
          {countsByStar.map(({ stars, count }) => {
            const pct = computedTotal > 0 ? Math.round((count / computedTotal) * 100) : 0;
            const isSelected = activeStarFilter === stars;
            const Wrapper = onSelectStar ? 'button' : 'div';

            return (
              <Wrapper
                key={stars}
                type={onSelectStar ? 'button' : undefined}
                onClick={onSelectStar ? () => onSelectStar(isSelected ? null : stars) : undefined}
                className={`w-full flex items-center gap-2.5 text-xs rounded-lg px-1.5 py-0.5 transition-colors ${
                  onSelectStar ? 'cursor-pointer hover:bg-[#f6f8f6]' : ''
                } ${isSelected ? 'bg-[#eaf3ee]' : ''}`}
              >
                <span className="flex items-center gap-1 w-9 shrink-0 font-semibold text-[#112018]">
                  <span>{stars}</span>
                  <Star className="w-3 h-3 fill-[#e8a83a] text-[#e8a83a]" />
                </span>

                <div className="flex-1 h-2 rounded-full bg-[#f0f5f1] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: stars >= 4 ? '#0a5a32' : stars === 3 ? '#e8a83a' : '#dc2626',
                    }}
                  />
                </div>

                <span className="w-10 text-right font-semibold text-[#112018] tabular-nums shrink-0">
                  {pct}%
                </span>
                <span className="w-8 text-right text-[#52645a] tabular-nums shrink-0">
                  ({count})
                </span>
              </Wrapper>
            );
          })}
        </div>
      </div>
    </div>
  );
}
