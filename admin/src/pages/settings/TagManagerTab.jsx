import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import {
  Tag,
  Plus,
  Search,
  Edit2,
  Trash2,
  Save,
  X,
  Loader2,
  RefreshCw,
  Check,
  Filter,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import EmptyState from '../../components/ui/EmptyState';

const SWATCH_COLORS = [
  { hex: '#0A5A32', name: 'Swadyum Forest' },
  { hex: '#E8A83A', name: 'Swadyum Amber' },
  { hex: '#DC2626', name: 'Crimson' },
  { hex: '#0284C7', name: 'Sky Blue' },
  { hex: '#7C3AED', name: 'Royal Violet' },
  { hex: '#059669', name: 'Emerald' },
  { hex: '#D97706', name: 'Marigold' },
  { hex: '#DB2777', name: 'Rose' },
  { hex: '#0F766E', name: 'Teal' },
  { hex: '#475569', name: 'Slate' },
];

const CATEGORIES = [
  { value: 'general', label: 'General' },
  { value: 'contact', label: 'Contact / CRM' },
  { value: 'order', label: 'Order' },
  { value: 'vip', label: 'VIP' },
  { value: 'support', label: 'Support' },
];

const DEFAULT_FORM = {
  id: null,
  name: '',
  color: '#0A5A32',
  category: 'general',
  description: '',
};

function getContrastText(hex) {
  const clean = String(hex || '#0A5A32').replace('#', '');
  if (clean.length !== 6) return '#ffffff';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#112018' : '#ffffff';
}

export default function TagManagerTab() {
  const [tags, setTags] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const loadTags = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/settings/tags');
      setTags(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      toast.error(err?.message || 'Failed to load tags.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadTags();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTags]);

  const openCreateModal = () => {
    setForm(DEFAULT_FORM);
    setModalOpen(true);
  };

  const openEditModal = (tag) => {
    setForm({
      id: tag.id,
      name: tag.name || '',
      color: (tag.color || '#0A5A32').toUpperCase(),
      category: tag.category || 'general',
      description: tag.description || '',
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setForm(DEFAULT_FORM);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const cleanName = form.name.trim();
    const cleanColor = form.color.trim().toUpperCase();
    if (!cleanName) {
      toast.error('Tag name is required.');
      return;
    }
    if (!/^#[0-9A-F]{6}$/.test(cleanColor)) {
      toast.error('Color must be a 6-digit hex code like #0A5A32.');
      return;
    }

    setSaving(true);
    const payload = {
      name: cleanName,
      color: cleanColor,
      category: form.category || 'general',
      description: form.description.trim() || null,
    };

    try {
      if (form.id) {
        const res = await apiClient.put(`/settings/tags/${form.id}`, payload);
        const updated = res?.data;
        setTags((prev) => prev.map((t) => (t.id === form.id ? { ...t, ...updated } : t)));
        toast.success(`Tag "${cleanName}" updated.`);
      } else {
        const res = await apiClient.post('/settings/tags', payload);
        const created = res?.data;
        if (created) {
          setTags((prev) => [...prev, { ...created, usage_count: 0 }].sort((a, b) => a.name.localeCompare(b.name)));
        }
        toast.success(`Tag "${cleanName}" created.`);
      }
      closeModal();
    } catch (err) {
      toast.error(err?.message || 'Failed to save tag.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (tag) => {
    if (
      !window.confirm(
        `Delete tag "${tag.name}"? This removes it from ${tag.usage_count || 0} tagged contacts, orders, or chats.`
      )
    ) {
      return;
    }
    setDeletingId(tag.id);
    try {
      await apiClient.delete(`/settings/tags/${tag.id}`);
      setTags((prev) => prev.filter((t) => t.id !== tag.id));
      toast.success(`Deleted tag "${tag.name}".`);
    } catch (err) {
      toast.error(err?.message || 'Failed to delete tag.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredTags = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tags.filter((t) => {
      const catMatch = categoryFilter === 'all' || (t.category || 'general') === categoryFilter;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        t.name?.toLowerCase().includes(q) ||
        t.description?.toLowerCase().includes(q) ||
        t.category?.toLowerCase().includes(q)
      );
    });
  }, [tags, search, categoryFilter]);

  if (loading) {
    return (
      <div className="sw-card p-12 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32]" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="sw-card p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center shrink-0">
            <Tag className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#112018]">Universal Colored Tag Manager</h2>
            <p className="text-xs text-[#52645a] mt-0.5">
              Create shared color-coded labels used across CRM contacts, orders, WhatsApp inbox threads, and broadcasts.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button type="button" onClick={loadTags} className="sw-btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5 text-[#0a5a32]" />
            Refresh
          </button>
          <button type="button" onClick={openCreateModal} className="sw-btn-primary text-xs">
            <Plus className="w-4 h-4" />
            New Tag
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="sw-card p-3.5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tags by name, category, or description..."
            className="sw-input w-full pl-9 pr-3 py-2 text-xs"
          />
        </div>
        <div className="sm:w-52 relative">
          <Filter className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="sw-input w-full pl-9 pr-8 py-2 text-xs bg-white"
          >
            <option value="all">All Categories ({tags.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Tag Grid */}
      {filteredTags.length === 0 ? (
        <EmptyState
          icon={Tag}
          title={tags.length === 0 ? 'No tags created yet' : 'No matching tags'}
          description={
            tags.length === 0
              ? 'Create your first colored tag (e.g. VIP Buyer, COD Risk, Wholesale Lead) to organize contacts and orders.'
              : 'Try adjusting your search query or category filter.'
          }
          action={
            tags.length === 0 && (
              <button type="button" onClick={openCreateModal} className="sw-btn-primary text-xs">
                <Plus className="w-4 h-4" />
                Create First Tag
              </button>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredTags.map((tag) => {
            const hex = tag.color || '#0A5A32';
            const fg = getContrastText(hex);
            return (
              <div
                key={tag.id}
                className="sw-card p-4 flex flex-col justify-between gap-3 hover:border-[#0a5a32]/50 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shadow-xs"
                      style={{ backgroundColor: hex, color: fg }}
                    >
                      <Tag className="w-3 h-3" />
                      {tag.name}
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#f0f5f1] text-[#52645a] border border-[#e1ebe4]">
                      {tag.category || 'general'}
                    </span>
                  </div>
                  <p className="text-xs text-[#52645a] min-h-[2rem]">
                    {tag.description || 'No description provided.'}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-[#e1ebe4] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[11px] text-[#52645a]">
                    <span
                      className="w-3 h-3 rounded-full border border-black/10 shrink-0"
                      style={{ backgroundColor: hex }}
                    />
                    <span className="font-mono">{hex}</span>
                    <span>•</span>
                    <span className="font-semibold text-[#112018]">{tag.usage_count ?? 0}</span> uses
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(tag)}
                      title="Edit tag"
                      className="p-1.5 rounded-lg text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === tag.id}
                      onClick={() => handleDelete(tag)}
                      title="Delete tag"
                      className="p-1.5 rounded-lg text-[#52645a] hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                    >
                      {deletingId === tag.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl border border-[#e1ebe4] shadow-xl w-full max-w-lg overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-[#0a5a32]" />
                <h3 className="text-sm font-bold text-[#112018]">
                  {form.id ? 'Edit Tag' : 'Create Colored Tag'}
                </h3>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-lg text-[#52645a] hover:bg-[#eaf3ee]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Live Pill Preview */}
              <div className="p-3.5 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] flex items-center justify-between">
                <span className="text-xs font-medium text-[#52645a]">Live Badge Preview</span>
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold shadow-xs"
                  style={{
                    backgroundColor: /^#[0-9A-Fa-f]{6}$/.test(form.color) ? form.color : '#0A5A32',
                    color: getContrastText(form.color),
                  }}
                >
                  <Tag className="w-3 h-3" />
                  {form.name.trim() || 'Sample Tag'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#112018] mb-1.5">Tag Name</label>
                  <input
                    type="text"
                    required
                    maxLength={60}
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="e.g. VIP Repeat Buyer"
                    className="sw-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#112018] mb-1.5">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                    className="sw-input w-full px-3 py-2 text-xs bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Color Swatch Picker */}
              <div>
                <label className="block text-xs font-semibold text-[#112018] mb-2">Color Swatch</label>
                <div className="flex flex-wrap items-center gap-2">
                  {SWATCH_COLORS.map((swatch) => {
                    const selected = form.color.toUpperCase() === swatch.hex.toUpperCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        title={`${swatch.name} (${swatch.hex})`}
                        onClick={() => setForm((p) => ({ ...p, color: swatch.hex }))}
                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-transform ${
                          selected ? 'ring-2 ring-offset-2 ring-[#0a5a32] scale-110' : 'hover:scale-105'
                        }`}
                        style={{ backgroundColor: swatch.hex }}
                      >
                        {selected && <Check className="w-3.5 h-3.5" style={{ color: getContrastText(swatch.hex) }} />}
                      </button>
                    );
                  })}
                  <div className="flex items-center gap-1.5 ml-auto">
                    <input
                      type="color"
                      aria-label="Custom tag color"
                      value={/^#[0-9A-Fa-f]{6}$/.test(form.color) ? form.color : '#0A5A32'}
                      onChange={(e) => setForm((p) => ({ ...p, color: e.target.value.toUpperCase() }))}
                      className="w-8 h-8 rounded cursor-pointer border border-[#e1ebe4] p-0.5 bg-white"
                    />
                    <input
                      type="text"
                      value={form.color}
                      onChange={(e) => setForm((p) => ({ ...p, color: e.target.value.toUpperCase() }))}
                      maxLength={7}
                      placeholder="#0A5A32"
                      className="sw-input w-24 px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                  Description <span className="font-normal text-[#52645a]">(optional)</span>
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={form.description}
                  onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                  placeholder="When should team members or workflows apply this tag?"
                  className="sw-input w-full px-3 py-2 text-xs resize-none"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#f6f8f6] border-t border-[#e1ebe4] flex justify-end gap-2.5">
              <button type="button" onClick={closeModal} className="sw-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="sw-btn-primary text-xs">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {form.id ? 'Save Changes' : 'Create Tag'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
