import { useState, useEffect, useRef } from 'react';
import { Check, Plus, Search, Tag, X } from 'lucide-react';

const PRESET_COLORS = [
  '#0a5a32',
  '#e8a83a',
  '#dc2626',
  '#0284c7',
  '#7c3aed',
  '#059669',
  '#d97706',
  '#475569',
];

function getTagColor(color) {
  return color && /^#[0-9a-f]{3,8}$/i.test(color) ? color : '#0a5a32';
}

/**
 * TagPicker — Universal Colored Tag System component.
 * Displays removable colored chips and a searchable multi-select dropdown
 * with inline "+ Create new tag" support.
 */
export default function TagPicker({
  availableTags = [],
  selectedTagIds = [],
  onChange,
  onCreateTag,
  placeholder = 'Add tag…',
  disabled = false,
  compact = false,
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [newColor, setNewColor] = useState(PRESET_COLORS[0]);
  const [creating, setCreating] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const selectedSet = new Set(selectedTagIds.map(String));
  const selectedTags = availableTags.filter((tag) => selectedSet.has(String(tag.id)));

  const trimmedQuery = query.trim();
  const filteredTags = availableTags.filter((tag) =>
    tag.name.toLowerCase().includes(trimmedQuery.toLowerCase())
  );
  const exactMatch = availableTags.some(
    (tag) => tag.name.toLowerCase() === trimmedQuery.toLowerCase()
  );

  const toggleTag = (tagId) => {
    if (disabled || !onChange) return;
    const idStr = String(tagId);
    if (selectedSet.has(idStr)) {
      onChange(selectedTagIds.filter((id) => String(id) !== idStr));
    } else {
      onChange([...selectedTagIds, tagId]);
    }
  };

  const handleCreate = async () => {
    if (!onCreateTag || !trimmedQuery || creating) return;
    setCreating(true);
    try {
      const created = await onCreateTag(trimmedQuery, newColor);
      if (created?.id && onChange && !selectedSet.has(String(created.id))) {
        onChange([...selectedTagIds, created.id]);
      }
      setQuery('');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        {selectedTags.map((tag) => {
          const color = getTagColor(tag.color);
          return (
            <span
              key={tag.id}
              style={{
                borderColor: `${color}40`,
                backgroundColor: `${color}14`,
                color: '#112018',
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border font-semibold ${
                compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: color }}
              />
              <span className="truncate max-w-[140px]">{tag.name}</span>
              {!disabled && (
                <button
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  aria-label={`Remove ${tag.name} tag`}
                  className="rounded-full p-0.5 text-[#52645a] hover:text-[#dc2626] hover:bg-black/5 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          );
        })}

        {!disabled && (
          <button
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-full border border-dashed border-[#c8d8cd] bg-[#f6f8f6] text-[#0a5a32] hover:bg-[#eaf3ee] hover:border-[#0a5a32]/40 font-semibold transition-colors ${
              compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
            }`}
          >
            <Plus className="w-3 h-3" />
            <span>{selectedTags.length === 0 ? placeholder : 'Tag'}</span>
          </button>
        )}
      </div>

      {isOpen && !disabled && (
        <div className="absolute left-0 z-40 mt-2 w-64 rounded-xl bg-white border border-[#e1ebe4] shadow-lg p-2 sw-animate-roll">
          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 text-[#52645a] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search or create tag…"
              className="sw-input w-full pl-8 pr-2.5 py-1.5 text-xs"
            />
          </div>

          <div className="max-h-48 overflow-y-auto space-y-0.5">
            {filteredTags.length === 0 && !trimmedQuery && (
              <p className="text-xs text-[#52645a] px-2 py-3 text-center">No tags found</p>
            )}

            {filteredTags.map((tag) => {
              const isSelected = selectedSet.has(String(tag.id));
              const color = getTagColor(tag.color);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    isSelected
                      ? 'bg-[#eaf3ee] text-[#0a5a32]'
                      : 'text-[#112018] hover:bg-[#f6f8f6]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate">{tag.name}</span>
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#0a5a32] shrink-0" />}
                </button>
              );
            })}
          </div>

          {onCreateTag && trimmedQuery && !exactMatch && (
            <div className="mt-2 pt-2 border-t border-[#e1ebe4] space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-medium text-[#52645a]">Tag color</span>
                <div className="flex items-center gap-1">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setNewColor(c)}
                      aria-label={`Select color ${c}`}
                      style={{ backgroundColor: c }}
                      className={`w-3.5 h-3.5 rounded-full transition-transform ${
                        newColor === c ? 'scale-125 ring-2 ring-offset-1 ring-[#112018]' : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={creating}
                onClick={handleCreate}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0a5a32] text-white text-xs font-semibold hover:bg-[#084727] transition-colors disabled:opacity-50"
              >
                <Tag className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {creating ? 'Creating…' : `Create "${trimmedQuery}"`}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
