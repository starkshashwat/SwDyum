import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Star,
  Check,
  X,
  Trash2,
  Search,
  MessageSquare,
  BadgeCheck,
  Reply,
  MessageCircle,
  RefreshCw,
  CheckSquare,
  Square,
  Image as ImageIcon,
  Send,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient, ApiError } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';

const FILTERS = [
  { key: 'pending', label: 'Pending' },
  { key: 'approved', label: 'Approved' },
  { key: 'featured', label: 'Featured' },
  { key: 'all', label: 'All' },
];

const shouldFallback = (err) =>
  !err || (err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 404));

export default function ReviewsList() {
  const [allReviews, setAllReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [ratingFilter, setRatingFilter] = useState('all');

  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkApproving, setBulkApproving] = useState(false);

  // Inline Admin Reply state
  const [replyingId, setReplyingId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [savingReply, setSavingReply] = useState(false);

  // Lightbox modal state
  const [lightboxMedia, setLightboxMedia] = useState(null);

  const fetchReviews = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      let rows = [];
      try {
        const res = await apiClient.get('/reviews', { limit: 100 });
        rows = res?.data || [];
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { data, error: sbErr } = await supabase
          .from('product_reviews')
          .select('*, products(id, name, slug)')
          .order('created_at', { ascending: false })
          .limit(100);
        if (sbErr) throw sbErr;
        rows = data || [];
      }
      setAllReviews(rows);
    } catch (err) {
      const msg = err?.message || 'Failed to load reviews.';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchReviews(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchReviews]);

  const stats = useMemo(() => {
    const total = allReviews.length;
    const pending = allReviews.filter((r) => !r.is_approved).length;
    const verified = allReviews.filter((r) => r.verified_purchase).length;
    const sumRating = allReviews.reduce((s, r) => s + (Number(r.rating) || 0), 0);
    const avg = total > 0 ? (sumRating / total).toFixed(1) : '0.0';
    const breakdown = [5, 4, 3, 2, 1].map((star) => {
      const count = allReviews.filter((r) => Math.round(r.rating || 0) === star).length;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return { star, count, pct };
    });
    return { total, pending, verified, avg, breakdown };
  }, [allReviews]);

  const filteredReviews = useMemo(() => {
    const term = search.toLowerCase().trim();
    return allReviews.filter((r) => {
      if (filter === 'pending' && r.is_approved) return false;
      if (filter === 'approved' && !r.is_approved) return false;
      if (filter === 'featured' && !r.is_featured) return false;

      if (ratingFilter === 'low' && (r.rating || 0) > 3) return false;
      if (ratingFilter === 'five' && Math.round(r.rating || 0) !== 5) return false;

      if (!term) return true;
      const reviewer = (r.author_name || r.name || '').toLowerCase();
      return (
        (r.comment || '').toLowerCase().includes(term) ||
        (r.products?.name || '').toLowerCase().includes(term) ||
        reviewer.includes(term)
      );
    });
  }, [allReviews, filter, ratingFilter, search]);

  const moderateField = async (id, patch) => {
    try {
      await apiClient.patch(`/reviews/${id}`, patch);
    } catch (apiErr) {
      if (!shouldFallback(apiErr)) throw apiErr;
      const { error: sbErr } = await supabase.from('product_reviews').update(patch).eq('id', id);
      if (sbErr) throw sbErr;
    }
  };

  const toggleApproval = async (id, currentStatus) => {
    const next = !currentStatus;
    try {
      await moderateField(id, { is_approved: next });
      setAllReviews((prev) => prev.map((r) => (r.id === id ? { ...r, is_approved: next } : r)));
      toast.success(next ? 'Review approved for storefront' : 'Review moved to pending');
    } catch (err) {
      toast.error(`Error updating review: ${err.message || 'Unknown error'}`);
    }
  };

  const toggleFeatured = async (id, currentStatus) => {
    const next = !currentStatus;
    try {
      await moderateField(id, { is_featured: next });
      setAllReviews((prev) => prev.map((r) => (r.id === id ? { ...r, is_featured: next } : r)));
      toast.success(next ? 'Review featured' : 'Removed from featured');
    } catch (err) {
      toast.error(`Error updating review: ${err.message || 'Unknown error'}`);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Permanently delete this review? This cannot be undone.')) return;
    try {
      try {
        await apiClient.delete(`/reviews/${id}`);
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { error: sbErr } = await supabase.from('product_reviews').delete().eq('id', id);
        if (sbErr) throw sbErr;
      }
      setAllReviews((prev) => prev.filter((r) => r.id !== id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast.success('Review deleted');
    } catch (err) {
      toast.error(`Error deleting review: ${err.message || 'Unknown error'}`);
    }
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allVisibleSelected =
    filteredReviews.length > 0 && filteredReviews.every((r) => selectedIds.has(r.id));

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredReviews.map((r) => r.id)));
    }
  };

  const handleBulkApprove = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBulkApproving(true);
    try {
      await Promise.all(ids.map((id) => moderateField(id, { is_approved: true })));
      setAllReviews((prev) =>
        prev.map((r) => (selectedIds.has(r.id) ? { ...r, is_approved: true } : r))
      );
      setSelectedIds(new Set());
      toast.success(`Approved ${ids.length} review${ids.length > 1 ? 's' : ''}`);
    } catch (err) {
      toast.error(`Bulk approve failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setBulkApproving(false);
    }
  };

  const openReplyEditor = (review) => {
    setReplyingId(review.id);
    setReplyText(review.admin_reply || '');
  };

  const saveReply = async (reviewId) => {
    setSavingReply(true);
    const trimmed = replyText.trim();
    const repliedAt = trimmed ? new Date().toISOString() : null;
    try {
      const { error: sbErr } = await supabase
        .from('product_reviews')
        .update({
          admin_reply: trimmed || null,
          admin_replied_at: repliedAt,
        })
        .eq('id', reviewId);
      if (sbErr) throw sbErr;

      setAllReviews((prev) =>
        prev.map((r) =>
          r.id === reviewId ? { ...r, admin_reply: trimmed || null, admin_replied_at: repliedAt } : r
        )
      );
      setReplyingId(null);
      toast.success(trimmed ? 'Admin reply published to storefront' : 'Admin reply cleared');
    } catch (err) {
      toast.error(`Failed to save reply: ${err?.message || 'Unknown error'}`);
    } finally {
      setSavingReply(false);
    }
  };

  const handleWhatsAppCustomer = (review) => {
    const reviewer = review.author_name || review.name || 'there';
    const product = review.products?.name || 'your Swadyum order';
    const msg = `Namaste ${reviewer}, this is the Swadyum team. Thank you for sharing your honest feedback on ${product}. We'd love to understand what went wrong and make it right for you!`;
    const digits = (review.customer_phone || '').replace(/\D/g, '');
    if (digits.length >= 10) {
      const fullPhone = digits.length === 10 ? `91${digits}` : digits;
      window.open(`https://wa.me/${fullPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    } else {
      navigator.clipboard?.writeText(msg).catch(() => {});
      toast('No phone number attached to this review — apology template copied to clipboard.', { icon: '💬' });
    }
  };

  const fmtDate = (iso) =>
    iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="UGC Reviews & Ratings"
        subtitle="Moderate photo reviews, publish official team replies, and resolve low ratings."
        icon={Star}
        actions={
          <button
            type="button"
            onClick={() => fetchReviews(true)}
            className="sw-btn-secondary px-3"
            title="Refresh reviews"
          >
            <RefreshCw className={`w-4 h-4 text-[#52645a] ${loading ? 'animate-spin' : ''}`} />
          </button>
        }
      />

      {/* TOP STAR RATING BREAKDOWN SUMMARY */}
      <div className="sw-card p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-4 flex items-center gap-5 border-b lg:border-b-0 lg:border-r border-[#e1ebe4] pb-5 lg:pb-0 lg:pr-6">
          <div className="text-center">
            <div className="text-4xl font-extrabold text-[#112018] tracking-tight">{stats.avg}</div>
            <div className="flex items-center justify-center gap-0.5 mt-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <Star
                  key={n}
                  className={`w-4 h-4 ${
                    n <= Math.round(Number(stats.avg)) ? 'fill-[#e8a83a] text-[#e8a83a]' : 'text-[#e1ebe4]'
                  }`}
                />
              ))}
            </div>
            <p className="text-xs text-[#52645a] mt-1">{stats.total} total reviews</p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full font-bold bg-amber-50 text-amber-800 border border-amber-200">
                {stats.pending} Pending Queue
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full font-bold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                {stats.verified} Verified Buyers
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 space-y-2">
          {stats.breakdown.map((row) => (
            <div key={row.star} className="flex items-center gap-3 text-xs">
              <span className="w-10 font-bold text-[#112018] flex items-center gap-1">
                {row.star} <Star className="w-3 h-3 fill-[#e8a83a] text-[#e8a83a]" />
              </span>
              <div className="flex-1 h-2.5 bg-[#f0f5f1] rounded-full overflow-hidden border border-[#e1ebe4]">
                <div
                  className={`h-full rounded-full transition-all ${
                    row.star >= 4 ? 'bg-[#0a5a32]' : row.star === 3 ? 'bg-[#e8a83a]' : 'bg-red-500'
                  }`}
                  style={{ width: `${row.pct}%` }}
                />
              </div>
              <span className="w-16 text-right font-semibold text-[#52645a]">
                {row.count} ({row.pct}%)
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Filters + Search + Bulk Approve Bar */}
      <div className="sw-card p-4 flex flex-col lg:flex-row lg:items-center gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-lg border transition-colors flex items-center gap-1.5 ${
                filter === f.key
                  ? 'bg-[#0a5a32] text-white border-[#0a5a32] shadow-xs'
                  : 'bg-white text-[#52645a] border-[#e1ebe4] hover:bg-[#eaf3ee] hover:text-[#0a5a32]'
              }`}
            >
              <span>{f.label}</span>
              {f.key === 'pending' && stats.pending > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                    filter === 'pending' ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {stats.pending}
                </span>
              )}
            </button>
          ))}

          <select
            value={ratingFilter}
            onChange={(e) => setRatingFilter(e.target.value)}
            className="sw-input px-3 py-1.5 text-xs font-semibold"
          >
            <option value="all">All Ratings</option>
            <option value="low">≤ 3★ Needs Attention</option>
            <option value="five">5★ Only</option>
          </select>
        </div>

        <div className="relative flex-1 max-w-sm lg:ml-auto">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#52645a]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search comment, buyer, or product..."
            className="sw-input w-full pl-9 pr-3 py-1.5"
          />
        </div>
      </div>

      {/* Bulk Selection Bar */}
      {filteredReviews.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-2">
          <button
            type="button"
            onClick={toggleSelectAll}
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#52645a] hover:text-[#112018]"
          >
            {allVisibleSelected ? (
              <CheckSquare className="w-4 h-4 text-[#0a5a32]" />
            ) : (
              <Square className="w-4 h-4" />
            )}
            {allVisibleSelected ? 'Deselect All Visible' : `Select All (${filteredReviews.length})`}
          </button>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#112018]">{selectedIds.size} selected</span>
              <button
                type="button"
                disabled={bulkApproving}
                onClick={handleBulkApprove}
                className="sw-btn-primary py-1.5 px-3 text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                {bulkApproving ? 'Approving...' : `Approve Selected (${selectedIds.size})`}
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="sw-btn-secondary py-1.5 px-3 text-xs"
              >
                Clear
              </button>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200">{error}</div>
      )}

      {/* Review Cards List */}
      <div className="space-y-3">
        {loading ? (
          <div className="sw-card p-10 text-center text-[#52645a]">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#0a5a32]" />
            Loading reviews...
          </div>
        ) : filteredReviews.length === 0 ? (
          <div className="sw-card p-10 text-center text-[#52645a]">
            <MessageSquare className="w-8 h-8 mx-auto mb-2 text-[#52645a]/40" />
            No reviews match the current filter.
          </div>
        ) : (
          filteredReviews.map((review) => {
            const reviewerName = review.author_name || review.name || 'Customer';
            const isLowRating = (review.rating || 0) <= 3;
            const isSelected = selectedIds.has(review.id);
            const mediaList = Array.isArray(review.media_urls) ? review.media_urls : [];

            return (
              <div
                key={review.id}
                className={`sw-card p-5 transition-all ${
                  isSelected ? 'ring-2 ring-[#0a5a32]/25 border-[#0a5a32]' : ''
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleSelect(review.id)}
                      className="mt-0.5 text-[#52645a] hover:text-[#0a5a32] shrink-0"
                      title="Select review"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#0a5a32]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <Star
                              key={n}
                              className={`w-4 h-4 ${
                                n <= (review.rating || 0)
                                  ? 'fill-[#e8a83a] text-[#e8a83a]'
                                  : 'text-[#e1ebe4]'
                              }`}
                            />
                          ))}
                        </div>

                        <span className="font-bold text-sm text-[#112018]">{reviewerName}</span>

                        {review.verified_purchase && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                            <BadgeCheck className="w-3 h-3" /> Verified Buyer
                          </span>
                        )}

                        {review.products?.id ? (
                          <Link
                            to={`/products/${review.products.id}`}
                            className="text-xs font-semibold text-[#0a5a32] hover:underline bg-[#f6f8f6] px-2 py-0.5 rounded border border-[#e1ebe4]"
                          >
                            {review.products.name}
                          </Link>
                        ) : (
                          <span className="text-xs text-[#52645a]">Unknown product</span>
                        )}

                        <span className="text-xs text-[#52645a]">· {fmtDate(review.created_at)}</span>
                      </div>

                      <p className="text-sm text-[#112018] leading-relaxed whitespace-pre-wrap">
                        {review.comment || (
                          <span className="italic text-[#52645a]/70">No written comment provided.</span>
                        )}
                      </p>

                      {/* Clickable Photo/Video UGC Thumbnails */}
                      {mediaList.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          {mediaList.map((url, idx) => {
                            const isVideo = /\.(mp4|webm|ogg)$/i.test(url);
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => setLightboxMedia({ url, isVideo, reviewerName })}
                                className="relative w-16 h-16 rounded-lg overflow-hidden border border-[#e1ebe4] hover:border-[#0a5a32] transition-all group bg-[#f6f8f6]"
                                title="Click to preview UGC media"
                              >
                                {isVideo ? (
                                  <video src={url} className="w-full h-full object-cover" />
                                ) : (
                                  <img src={url} alt="Customer UGC" className="w-full h-full object-cover" />
                                )}
                                <span className="absolute inset-0 bg-[#112018]/0 group-hover:bg-[#112018]/20 transition-colors flex items-center justify-center">
                                  <ImageIcon className="w-4 h-4 text-white opacity-0 group-hover:opacity-100" />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Existing Admin Reply Display */}
                      {review.admin_reply && replyingId !== review.id && (
                        <div className="p-3 rounded-xl bg-[#eaf3ee]/70 border border-[#cbe0d3] text-xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-[#0a5a32]">Swadyum Team Reply (Live on Storefront)</span>
                            {review.admin_replied_at && (
                              <span className="text-[#52645a]">{fmtDate(review.admin_replied_at)}</span>
                            )}
                          </div>
                          <p className="text-[#112018] leading-relaxed">{review.admin_reply}</p>
                        </div>
                      )}

                      {/* Inline Admin Reply Editor */}
                      {replyingId === review.id && (
                        <div className="p-3 rounded-xl bg-[#f6f8f6] border border-[#c8d8cd] space-y-2.5">
                          <label className="block text-xs font-bold text-[#112018]">
                            Public Admin Reply (shown under review on product page)
                          </label>
                          <textarea
                            rows={2}
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Write a warm, helpful response to the customer..."
                            className="sw-input w-full px-3 py-2 text-sm"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setReplyingId(null)}
                              className="sw-btn-secondary py-1 px-3 text-xs"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingReply}
                              onClick={() => saveReply(review.id)}
                              className="sw-btn-primary py-1 px-3 text-xs"
                            >
                              <Send className="w-3 h-3" />
                              {savingReply ? 'Saving...' : 'Publish Reply'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap md:flex-col items-end gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => toggleApproval(review.id, review.is_approved)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full border transition-colors ${
                          review.is_approved
                            ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                            : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                        }`}
                      >
                        {review.is_approved ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                        {review.is_approved ? 'Approved' : 'Pending'}
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleFeatured(review.id, review.is_featured)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-full border transition-colors ${
                          review.is_featured
                            ? 'bg-[#fef6e7] text-amber-800 border-amber-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${review.is_featured ? 'fill-[#e8a83a] text-[#e8a83a]' : ''}`} />
                        Featured
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openReplyEditor(review)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg border border-[#e1ebe4] bg-white text-[#112018] hover:bg-[#eaf3ee] hover:text-[#0a5a32] transition-colors"
                      >
                        <Reply className="w-3 h-3" />
                        {review.admin_reply ? 'Edit Reply' : 'Reply'}
                      </button>

                      {isLowRating && (
                        <button
                          type="button"
                          onClick={() => handleWhatsAppCustomer(review)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-bold rounded-lg bg-[#0a5a32] text-white hover:bg-[#084727] transition-colors"
                          title="1-Click WhatsApp Customer Recovery"
                        >
                          <MessageCircle className="w-3 h-3" /> WhatsApp
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(review.id)}
                        className="p-1.5 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                        title="Delete review"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* UGC Lightbox Modal */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#112018]/80 backdrop-blur-sm p-4"
          onClick={() => setLightboxMedia(null)}
        >
          <div
            className="relative max-w-3xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-[#e1ebe4]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-3 px-4 border-b border-[#e1ebe4] flex items-center justify-between bg-[#f6f8f6]">
              <span className="text-sm font-bold text-[#112018]">
                Customer UGC · {lightboxMedia.reviewerName}
              </span>
              <button
                type="button"
                onClick={() => setLightboxMedia(null)}
                className="p-1 rounded-full hover:bg-[#e1ebe4]"
              >
                <X className="w-5 h-5 text-[#52645a]" />
              </button>
            </div>
            <div className="p-4 bg-[#112018] flex items-center justify-center max-h-[75vh]">
              {lightboxMedia.isVideo ? (
                <video src={lightboxMedia.url} controls autoPlay className="max-h-[68vh] rounded-lg" />
              ) : (
                <img src={lightboxMedia.url} alt="UGC Preview" className="max-h-[68vh] object-contain rounded-lg" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
