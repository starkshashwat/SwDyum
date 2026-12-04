import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  Edit2,
  Trash2,
  Search,
  Package,
  RefreshCw,
  LayoutGrid,
  List as ListIcon,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { apiClient, ApiError } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';
import StatCard from '../components/ui/StatCard';

const shouldFallback = (err) => !err || err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 404);

export default function ProductsList() {
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [viewMode, setViewMode] = useState('table');
  const [togglingId, setTogglingId] = useState(null);

  const loadCatalog = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      let cats = [];
      let prods = [];

      try {
        const [catRes, prodRes] = await Promise.all([
          apiClient.get('/categories', { limit: 100 }),
          apiClient.get('/products', { limit: 100 }),
        ]);
        cats = catRes?.data || [];
        prods = prodRes?.data || [];
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const [{ data: catData, error: catErr }, { data: prodData, error: prodErr }] = await Promise.all([
          supabase.from('categories').select('id, name, slug').order('sort_order', { ascending: true }),
          supabase
            .from('products')
            .select('*, product_variants(*), product_images(*)')
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false })
            .limit(100),
        ]);
        if (catErr) throw catErr;
        if (prodErr) throw prodErr;
        cats = catData || [];
        prods = prodData || [];
      }

      setCategories(cats);
      setProducts(prods);
    } catch (err) {
      const msg = err?.message || 'Failed to load products.';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadCatalog(false);
    });
    return () => {
      cancelled = true;
    };
  }, [loadCatalog]);

  const categoriesById = useMemo(() => {
    const map = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete "${name}"? All variants, images, and PDP content will be permanently removed.`)) {
      return;
    }
    try {
      try {
        await apiClient.delete(`/products/${id}`);
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { error: sbErr } = await supabase.from('products').delete().eq('id', id);
        if (sbErr) throw sbErr;
      }
      setProducts((prev) => prev.filter((p) => p.id !== id));
      toast.success(`Deleted "${name}"`);
    } catch (err) {
      toast.error(`Error deleting product: ${err.message || 'Unknown error'}`);
    }
  };

  const toggleStatus = async (id, currentStatus) => {
    setTogglingId(id);
    const nextStatus = !currentStatus;
    try {
      try {
        await apiClient.patch(`/products/${id}`, { is_active: nextStatus });
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { error: sbErr } = await supabase
          .from('products')
          .update({ is_active: nextStatus })
          .eq('id', id);
        if (sbErr) throw sbErr;
      }
      setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, is_active: nextStatus } : p)));
      toast.success(nextStatus ? 'Product activated' : 'Product hidden from storefront');
    } catch (err) {
      toast.error(`Error updating status: ${err.message || 'Unknown error'}`);
    } finally {
      setTogglingId(null);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    return products.filter((p) => {
      const matchesSearch =
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.slug || '').toLowerCase().includes(q) ||
        (categoriesById[p.category_id] || '').toLowerCase().includes(q);
      const matchesCat = categoryFilter === 'all' || p.category_id === categoryFilter;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'active' && p.is_active) ||
        (statusFilter === 'inactive' && !p.is_active);
      return matchesSearch && matchesCat && matchesStatus;
    });
  }, [products, search, categoryFilter, statusFilter, categoriesById]);

  const getPrimaryImage = (product) => {
    const imgs = [...(product.product_images || [])].sort(
      (a, b) => (a.display_order || 0) - (b.display_order || 0)
    );
    return imgs.find((i) => i.is_primary)?.url || imgs[0]?.url || '';
  };

  const priceRangeFor = (product) => {
    const prices = (product.product_variants || [])
      .map((v) => Number(v.price))
      .filter((n) => !Number.isNaN(n) && n >= 0);
    if (prices.length === 0) return '—';
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    return min === max
      ? `₹${min.toLocaleString('en-IN')}`
      : `₹${min.toLocaleString('en-IN')} – ₹${max.toLocaleString('en-IN')}`;
  };

  const getStockSummary = (product) => {
    const variants = product.product_variants || [];
    if (variants.length === 0) {
      return {
        label: 'No Jars Added',
        tone: 'bg-slate-100 text-slate-600 border-slate-200',
        totalAvailable: 0,
        variantCount: 0,
      };
    }
    let totalAvailable = 0;
    let outCount = 0;
    let lowCount = 0;
    variants.forEach((v) => {
      const avail = Math.max(0, (v.stock_quantity || 0) - (v.reserved_quantity || 0));
      totalAvailable += avail;
      const threshold = v.low_stock_threshold ?? 10;
      if (avail <= 0) outCount += 1;
      else if (avail <= threshold) lowCount += 1;
    });

    if (outCount === variants.length) {
      return {
        label: `0 left · ${variants.length} size${variants.length > 1 ? 's' : ''} OOS`,
        tone: 'bg-red-50 text-red-700 border-red-200',
        totalAvailable,
        variantCount: variants.length,
      };
    }
    if (outCount > 0 || lowCount > 0) {
      return {
        label: `${totalAvailable} left · ${outCount + lowCount} low/OOS`,
        tone: 'bg-amber-50 text-amber-800 border-amber-200',
        totalAvailable,
        variantCount: variants.length,
      };
    }
    return {
      label: `${totalAvailable} in stock · ${variants.length} size${variants.length > 1 ? 's' : ''}`,
      tone: 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]',
      totalAvailable,
      variantCount: variants.length,
    };
  };

  const activeCount = products.filter((p) => p.is_active).length;
  const lowStockProductsCount = products.filter((p) => {
    const vs = p.product_variants || [];
    if (vs.length === 0) return false;
    return vs.some((v) => Math.max(0, (v.stock_quantity || 0) - (v.reserved_quantity || 0)) <= (v.low_stock_threshold ?? 10));
  }).length;
  const totalVariantsCount = products.reduce((sum, p) => sum + (p.product_variants?.length || 0), 0);

  return (
    <div className="space-y-6 pb-8">
      <PageHeader
        title="Products Catalog"
        subtitle="Manage pickle varieties, jar sizes, pricing, and live storefront status."
        icon={Package}
        actions={
          <>
            <button
              type="button"
              onClick={() => loadCatalog(true)}
              className="sw-btn-secondary px-3"
              title="Refresh catalog"
            >
              <RefreshCw className={`w-4 h-4 text-[#52645a] ${loading ? 'animate-spin' : ''}`} />
            </button>
            <Link to="/products/new" className="sw-btn-primary">
              <Plus className="w-4 h-4" />
              Add Product
            </Link>
          </>
        }
      />

      {/* Analytics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Active Products"
          value={`${activeCount} / ${products.length}`}
          subtext="Live on storefront"
          icon={CheckCircle2}
          tone="brand"
        />
        <StatCard
          label="Jar Variants"
          value={totalVariantsCount}
          subtext="Across all pack sizes"
          icon={Package}
          tone="info"
        />
        <StatCard
          label="Stock Alerts"
          value={lowStockProductsCount}
          subtext="Products with low or zero stock"
          icon={AlertTriangle}
          tone={lowStockProductsCount > 0 ? 'amber' : 'neutral'}
        />
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200">{error}</div>
      )}

      <div className="sw-card overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-[#e1ebe4] flex flex-col lg:flex-row gap-3 items-stretch lg:items-center bg-[#f6f8f6]/60">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-[#52645a] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Search products by name, slug, or category..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sw-input w-full pl-10 pr-3 py-2"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="sw-input px-3 py-2 min-w-[160px]"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="sw-input px-3 py-2 min-w-[130px]"
            >
              <option value="all">All Status</option>
              <option value="active">Active Only</option>
              <option value="inactive">Inactive Only</option>
            </select>

            <div className="inline-flex rounded-lg border border-[#e1ebe4] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'table' ? 'bg-[#eaf3ee] text-[#0a5a32]' : 'text-[#52645a] hover:text-[#112018]'
                }`}
                title="Table view"
              >
                <ListIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-md transition-colors ${
                  viewMode === 'grid' ? 'bg-[#eaf3ee] text-[#0a5a32]' : 'text-[#52645a] hover:text-[#112018]'
                }`}
                title="Grid view"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Body */}
        {loading ? (
          <div className="p-12 text-center text-[#52645a] text-sm">
            <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#0a5a32]" />
            Loading catalog...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="p-12 text-center text-[#52645a] text-sm">
            <Package className="w-8 h-8 mx-auto mb-2 text-[#52645a]/40" />
            No products match your filters. Click &ldquo;Add Product&rdquo; to create one.
          </div>
        ) : viewMode === 'grid' ? (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 bg-[#f6f8f6]/30">
            {filteredProducts.map((product) => {
              const imgUrl = getPrimaryImage(product);
              const stockInfo = getStockSummary(product);
              return (
                <div
                  key={product.id}
                  className="bg-white rounded-xl border border-[#e1ebe4] overflow-hidden flex flex-col hover:border-[#c8d8cd] transition-all shadow-xs"
                >
                  <div className="relative h-44 bg-[#f0f5f1] border-b border-[#e1ebe4]">
                    {imgUrl ? (
                      <img src={imgUrl} alt={product.name} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[#52645a]/50">
                        <Package className="w-10 h-10" />
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={togglingId === product.id}
                      onClick={() => toggleStatus(product.id, product.is_active)}
                      className={`absolute top-3 right-3 px-2.5 py-1 text-xs font-semibold rounded-full border shadow-xs ${
                        product.is_active
                          ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {product.is_active ? 'Active' : 'Inactive'}
                    </button>
                  </div>

                  <div className="p-4 flex-1 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                          {categoriesById[product.category_id] || 'Uncategorized'}
                        </p>
                        <h3 className="font-bold text-[#112018] text-base leading-snug">{product.name}</h3>
                        <p className="text-xs text-[#52645a] font-mono">/{product.slug}</p>
                      </div>
                      <span className="font-bold text-sm text-[#112018] whitespace-nowrap">
                        {priceRangeFor(product)}
                      </span>
                    </div>

                    <div className="mt-1">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${stockInfo.tone}`}>
                        {stockInfo.label}
                      </span>
                    </div>

                    <div className="mt-auto pt-3 border-t border-[#e1ebe4] flex items-center justify-between gap-2">
                      <Link
                        to={`/products/${product.id}`}
                        className="sw-btn-secondary py-1.5 px-3 text-xs flex-1"
                      >
                        <Edit2 className="w-3.5 h-3.5" /> Edit Builder
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDelete(product.id, product.name)}
                        className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left text-[#52645a]">
              <thead className="text-xs text-[#52645a] uppercase bg-[#f6f8f6] border-b border-[#e1ebe4]">
                <tr>
                  <th className="px-6 py-3 font-semibold">Product</th>
                  <th className="px-6 py-3 font-semibold">Category</th>
                  <th className="px-6 py-3 font-semibold">Price Range</th>
                  <th className="px-6 py-3 font-semibold">Variant Stock Summary</th>
                  <th className="px-6 py-3 font-semibold text-center">Order</th>
                  <th className="px-6 py-3 font-semibold text-center">Status</th>
                  <th className="px-6 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1ebe4]">
                {filteredProducts.map((product) => {
                  const imgUrl = getPrimaryImage(product);
                  const stockInfo = getStockSummary(product);
                  return (
                    <tr key={product.id} className="bg-white hover:bg-[#f6f8f6]/70 transition-colors">
                      <td className="px-6 py-4">
                        <div className="flex items-center gap-3">
                          {imgUrl ? (
                            <img
                              src={imgUrl}
                              alt={product.name}
                              className="w-11 h-11 rounded-lg object-cover border border-[#e1ebe4] bg-[#f6f8f6] shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-lg bg-[#f6f8f6] border border-[#e1ebe4] flex items-center justify-center shrink-0">
                              <Package className="w-5 h-5 text-[#52645a]/50" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <Link
                              to={`/products/${product.id}`}
                              className="font-semibold text-[#112018] hover:text-[#0a5a32] transition-colors block truncate"
                            >
                              {product.name}
                            </Link>
                            <span className="text-xs text-[#52645a] font-mono">/{product.slug}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 text-[#52645a]">
                        {categoriesById[product.category_id] || (
                          <span className="text-[#52645a]/60 italic">Uncategorized</span>
                        )}
                      </td>
                      <td className="px-6 py-4 font-semibold text-[#112018]">{priceRangeFor(product)}</td>
                      <td className="px-6 py-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${stockInfo.tone}`}
                        >
                          {stockInfo.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-center text-[#52645a] font-mono text-xs">
                        {product.sort_order ?? 0}
                      </td>
                      <td className="px-6 py-4 text-center">
                        <button
                          type="button"
                          disabled={togglingId === product.id}
                          onClick={() => toggleStatus(product.id, product.is_active)}
                          className={`px-3 py-1 inline-flex items-center gap-1.5 text-xs font-semibold rounded-full border transition-colors ${
                            product.is_active
                              ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3] hover:bg-[#dcece3]'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              product.is_active ? 'bg-[#0a5a32]' : 'bg-slate-400'
                            }`}
                          />
                          {product.is_active ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/products/${product.id}`}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                            title="Open 3-Step Product Builder"
                          >
                            <Edit2 className="w-4 h-4" />
                          </Link>
                          <Link
                            to="/inventory"
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                            title="Manage Inventory"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDelete(product.id, product.name)}
                            className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                            title="Delete Product"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
