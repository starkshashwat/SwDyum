import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  AlertTriangle,
  Package,
  X,
  Edit2,
  Download,
  TrendingUp,
  History,
  RefreshCw,
  Filter,
  Plus,
  ClipboardList,
  Clock,
  ShieldAlert,
  ArrowUpRight,
  ArrowDownRight,
  RotateCcw,
} from 'lucide-react';
import { format } from 'date-fns';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';
import { apiClient, ApiError } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';
import StatCard from '../components/ui/StatCard';

const shouldFallback = (err) =>
  !err || (err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 404));

function getExpiryMeta(expiryDate) {
  if (!expiryDate) return { status: 'none', days: null, label: 'No expiry set' };
  const days = Math.ceil((new Date(expiryDate) - new Date()) / (1000 * 60 * 60 * 24));
  if (days <= 0) return { status: 'expired', days, label: 'Expired' };
  if (days <= 30) return { status: 'expiring', days, label: `Expiring in ${days}d` };
  if (days <= 60) return { status: 'warning', days, label: `${days}d left` };
  return { status: 'ok', days, label: format(new Date(expiryDate), 'dd MMM yy') };
}

function getLogBadgeStyle(changeType = '') {
  const t = changeType.toLowerCase();
  if (t.includes('fulfillment')) {
    return { tone: 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]', icon: ArrowUpRight };
  }
  if (t.includes('reservation')) {
    return { tone: 'bg-amber-50 text-amber-800 border-amber-200', icon: Clock };
  }
  if (t.includes('return') || t.includes('release') || t.includes('cancel')) {
    return { tone: 'bg-sky-50 text-sky-800 border-sky-200', icon: RotateCcw };
  }
  return { tone: 'bg-slate-100 text-slate-800 border-slate-200', icon: Edit2 };
}

export default function InventoryList() {
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('All');
  const [restockingId, setRestockingId] = useState(null);

  // Adjust modal state
  const [editingVariant, setEditingVariant] = useState(null);
  const [editForm, setEditForm] = useState({
    stock_quantity: 0,
    cost_price: 0,
    low_stock_threshold: 10,
    batch_number: '',
    manufacturing_date: '',
    expiry_date: '',
    reason: '',
  });
  const [saving, setSaving] = useState(false);

  // Tier 3 Audit History Drawer state
  const [showHistory, setShowHistory] = useState(false);
  const [historyVariant, setHistoryVariant] = useState(null);
  const [historyLogs, setHistoryLogs] = useState([]);
  const [historyTypeFilter, setHistoryTypeFilter] = useState('All');
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchInventory = useCallback(async (showSpinner = true) => {
    try {
      if (showSpinner) setLoading(true);

      let productsData = [];
      let categoriesById = {};

      // Try apiClient first, fall back to Supabase if unavailable
      try {
        const [prodRes, catRes] = await Promise.all([
          apiClient.get('/products', { limit: 100 }),
          apiClient.get('/categories', { limit: 100 }),
        ]);
        productsData = prodRes?.data || [];
        (catRes?.data || []).forEach((c) => {
          categoriesById[c.id] = c.name;
        });
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        const { data, error } = await supabase
          .from('products')
          .select(`
            id,
            name,
            is_active,
            slug,
            category_id,
            categories ( name ),
            product_variants (
              id,
              weight_label,
              stock_quantity,
              reserved_quantity,
              low_stock_threshold,
              cost_price,
              batch_number,
              manufacturing_date,
              expiry_date,
              sku,
              price
            )
          `)
          .order('created_at', { ascending: false });

        if (error) throw error;
        productsData = data || [];
      }

      const enrichedInventory = [];

      productsData.forEach((product) => {
        const variants = product.product_variants || [];
        const categoryName = product.categories?.name || categoriesById[product.category_id] || '';

        if (variants.length === 0) {
          enrichedInventory.push({
            id: `placeholder-${product.id}`,
            is_placeholder: true,
            product_id: product.id,
            products: {
              name: product.name,
              is_active: product.is_active,
              category: categoryName,
              slug: product.slug,
            },
            available_stock: 0,
            stock_quantity: 0,
            reserved_quantity: 0,
            low_stock_threshold: 10,
            cost_price: 0,
            price: 0,
            margin: 0,
            expiryMeta: getExpiryMeta(null),
          });
        } else {
          variants.forEach((v) => {
            const totalQty = v.stock_quantity || 0;
            const reservedQty = v.reserved_quantity || 0;
            const available = Math.max(0, totalQty - reservedQty);
            const cost = Number(v.cost_price) || 0;
            const sell = Number(v.price) || 0;
            const margin = sell > 0 && cost > 0 ? Math.round(((sell - cost) / sell) * 100) : null;

            enrichedInventory.push({
              ...v,
              product_id: product.id,
              products: {
                name: product.name,
                is_active: product.is_active,
                category: categoryName,
                slug: product.slug,
              },
              low_stock_threshold: v.low_stock_threshold ?? 10,
              available_stock: available,
              margin,
              expiryMeta: getExpiryMeta(v.expiry_date),
            });
          });
        }
      });

      // Sort by urgency: Out of Stock -> Expiring -> Low Stock -> Product Name -> Weight
      enrichedInventory.sort((a, b) => {
        if (a.available_stock !== b.available_stock) return a.available_stock - b.available_stock;
        return (a.products?.name || '').localeCompare(b.products?.name || '');
      });

      setInventory(enrichedInventory);
    } catch (error) {
      console.error('Error fetching inventory:', error);
      toast.error(error?.message || 'Failed to load inventory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchInventory(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchInventory]);

  // 1-Click +10 Restock
  const handleQuickRestock = async (item) => {
    if (item.is_placeholder) return;
    setRestockingId(item.id);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const prevQty = item.stock_quantity || 0;

      const { error: logError } = await supabase.from('inventory_logs').insert([
        {
          variant_id: item.id,
          change_type: 'Manual Adjustment',
          quantity_changed: 10,
          reserved_changed: 0,
          note: 'Quick +10 Restock',
          created_by: user?.email || 'admin',
        },
      ]);
      if (logError) throw logError;

      // Verify trigger applied; if not present, update variant directly
      const { data: checkRow } = await supabase
        .from('product_variants')
        .select('stock_quantity')
        .eq('id', item.id)
        .single();

      if (checkRow && checkRow.stock_quantity === prevQty) {
        await supabase
          .from('product_variants')
          .update({ stock_quantity: prevQty + 10 })
          .eq('id', item.id);
      }

      toast.success(`Added +10 jars to ${item.products?.name} (${item.weight_label})`);
      await fetchInventory(false);
    } catch (err) {
      toast.error(`Restock failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setRestockingId(null);
    }
  };

  const handleEditClick = (item) => {
    setEditingVariant(item);
    setEditForm({
      stock_quantity: item.stock_quantity || 0,
      cost_price: item.cost_price || '',
      low_stock_threshold: item.low_stock_threshold ?? 10,
      batch_number: item.batch_number || '',
      manufacturing_date: item.manufacturing_date || '',
      expiry_date: item.expiry_date || '',
      reason: '',
    });
  };

  const handleUpdateStock = async () => {
    if (!editingVariant) return;

    const newQty = parseInt(editForm.stock_quantity, 10);
    if (Number.isNaN(newQty) || newQty < 0) {
      toast.error('Stock quantity must be zero or a positive number.');
      return;
    }
    if (
      editForm.manufacturing_date &&
      editForm.expiry_date &&
      new Date(editForm.expiry_date) <= new Date(editForm.manufacturing_date)
    ) {
      toast.error('Expiry date must be after the manufacturing date.');
      return;
    }

    setSaving(true);
    try {
      const { data: freshVariant, error: freshError } = await supabase
        .from('product_variants')
        .select('id, stock_quantity')
        .eq('id', editingVariant.id)
        .single();
      if (freshError) throw freshError;

      const diff = newQty - freshVariant.stock_quantity;
      if (diff !== 0 && !editForm.reason.trim()) {
        toast.error('Please provide a reason for the stock adjustment.');
        setSaving(false);
        return;
      }

      if (freshVariant.stock_quantity !== editingVariant.stock_quantity) {
        const proceed = window.confirm(
          `Stock changed while you were editing (was ${editingVariant.stock_quantity}, now ${freshVariant.stock_quantity}).\n` +
            `Saving will set it to ${newQty}. Continue?`
        );
        if (!proceed) {
          setSaving(false);
          return;
        }
      }

      const extendedUpdate = {
        cost_price: editForm.cost_price === '' ? null : parseFloat(editForm.cost_price) || 0,
        low_stock_threshold: parseInt(editForm.low_stock_threshold, 10) || 0,
        batch_number: editForm.batch_number?.trim() || null,
        manufacturing_date: editForm.manufacturing_date || null,
        expiry_date: editForm.expiry_date || null,
      };

      const { error: variantError } = await supabase
        .from('product_variants')
        .update(extendedUpdate)
        .eq('id', editingVariant.id);
      if (variantError) throw variantError;

      if (diff !== 0) {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        const { error: logError } = await supabase.from('inventory_logs').insert([
          {
            variant_id: editingVariant.id,
            change_type: 'Manual Adjustment',
            quantity_changed: diff,
            reserved_changed: 0,
            note: editForm.reason.trim(),
            created_by: user?.email || 'admin',
          },
        ]);
        if (logError) throw logError;

        // Trigger fallback check
        const { data: postCheck } = await supabase
          .from('product_variants')
          .select('stock_quantity')
          .eq('id', editingVariant.id)
          .single();
        if (postCheck && postCheck.stock_quantity === freshVariant.stock_quantity) {
          await supabase
            .from('product_variants')
            .update({ stock_quantity: newQty })
            .eq('id', editingVariant.id);
        }
      }

      toast.success('Inventory updated');
      await fetchInventory(false);
      setEditingVariant(null);
    } catch (error) {
      console.error('Failed to update stock:', error);
      toast.error('Failed to update stock: ' + error.message);
    } finally {
      setSaving(false);
    }
  };

  const viewHistory = async (variant) => {
    setHistoryVariant(variant);
    setHistoryTypeFilter('All');
    setShowHistory(true);
    setHistoryLoading(true);
    try {
      const { data, error } = await supabase
        .from('inventory_logs')
        .select('*')
        .eq('variant_id', variant.id)
        .order('created_at', { ascending: false })
        .limit(60);
      if (error) throw error;
      setHistoryLogs(data || []);
    } catch (err) {
      console.error(err);
      toast.error('Failed to load audit logs.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const urgentCounts = useMemo(() => {
    let low = 0;
    let oos = 0;
    let expiring = 0;
    inventory.forEach((item) => {
      if (item.is_placeholder) return;
      if (item.available_stock <= 0) oos += 1;
      else if (item.available_stock <= item.low_stock_threshold) low += 1;
      if (item.expiryMeta?.status === 'expiring' || item.expiryMeta?.status === 'expired') expiring += 1;
    });
    return { low, oos, expiring };
  }, [inventory]);

  const filteredInventory = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return inventory.filter((item) => {
      const productName = item.products?.name || '';
      const sku = item.sku || '';
      const batch = item.batch_number || '';
      const cat = item.products?.category || '';

      const matchesSearch =
        !q ||
        productName.toLowerCase().includes(q) ||
        sku.toLowerCase().includes(q) ||
        batch.toLowerCase().includes(q) ||
        cat.toLowerCase().includes(q);

      let matchesStatus = true;
      if (filterStatus === 'Low Stock') {
        matchesStatus = !item.is_placeholder && item.available_stock > 0 && item.available_stock <= item.low_stock_threshold;
      } else if (filterStatus === 'Out of Stock') {
        matchesStatus = !item.is_placeholder && item.available_stock <= 0;
      } else if (filterStatus === 'In Stock') {
        matchesStatus = !item.is_placeholder && item.available_stock > item.low_stock_threshold;
      } else if (filterStatus === 'Expiring Soon') {
        matchesStatus =
          !item.is_placeholder &&
          (item.expiryMeta?.status === 'expiring' || item.expiryMeta?.status === 'expired');
      }

      return matchesSearch && matchesStatus;
    });
  }, [inventory, searchTerm, filterStatus]);

  const exportCSV = () => {
    if (filteredInventory.length === 0) return;
    const headers = [
      'Product', 'Variant', 'SKU', 'Category',
      'Total Stock', 'Reserved', 'Available',
      'Cost', 'Price', 'Margin %', 'Value',
      'Batch', 'Mfg Date', 'Exp Date',
    ];
    const rows = filteredInventory.map((i) => [
      i.products?.name,
      i.is_placeholder ? 'Stock not set' : i.weight_label,
      i.sku || '',
      i.products?.category || '',
      i.stock_quantity,
      i.reserved_quantity,
      i.available_stock,
      i.cost_price || 0,
      i.price || 0,
      i.margin ?? '',
      (i.stock_quantity || 0) * (i.price || 0),
      i.batch_number || '',
      i.manufacturing_date || '',
      i.expiry_date || '',
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    const a = document.createElement('a');
    a.href = url;
    a.download = `inventory-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
  };

  const totalReserved = inventory.reduce((sum, item) => sum + (item.reserved_quantity || 0), 0);
  const totalValue = inventory.reduce((sum, item) => sum + (item.stock_quantity || 0) * (item.price || 0), 0);

  const filteredLogs = useMemo(() => {
    if (historyTypeFilter === 'All') return historyLogs;
    return historyLogs.filter((l) => (l.change_type || '').toLowerCase().includes(historyTypeFilter.toLowerCase()));
  }, [historyLogs, historyTypeFilter]);

  const modalMarginPreview = useMemo(() => {
    if (!editingVariant) return null;
    const sell = Number(editingVariant.price) || 0;
    const cost = Number(editForm.cost_price) || 0;
    if (sell <= 0 || cost <= 0) return null;
    return Math.round(((sell - cost) / sell) * 100);
  }, [editingVariant, editForm.cost_price]);

  return (
    <div className="space-y-6 pb-10">
      <PageHeader
        title="Inventory Hierarchy"
        subtitle="Product → Jar Variant → Batch/Expiry tracking with 30m checkout holds & audit logs."
        icon={ClipboardList}
        actions={
          <>
            <button type="button" onClick={exportCSV} className="sw-btn-secondary">
              <Download className="w-4 h-4 text-[#0a5a32]" />
              Export CSV
            </button>
            <button type="button" onClick={() => fetchInventory(true)} className="sw-btn-secondary px-3" title="Refresh">
              <RefreshCw className={`w-4 h-4 text-[#52645a] ${loading ? 'animate-spin' : ''}`} />
            </button>
          </>
        }
      />

      {/* TIER 1: URGENT ALERTS STRIP */}
      {(urgentCounts.oos > 0 || urgentCounts.low > 0 || urgentCounts.expiring > 0) && (
        <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-red-50 border border-red-200 text-red-600 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#112018]">Urgent Inventory Attention Required</p>
              <p className="text-xs text-[#52645a]">Click a badge below to filter the hierarchy table directly.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {urgentCounts.oos > 0 && (
              <button
                type="button"
                onClick={() => setFilterStatus(filterStatus === 'Out of Stock' ? 'All' : 'Out of Stock')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                  filterStatus === 'Out of Stock'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                }`}
              >
                {urgentCounts.oos} Out of Stock
              </button>
            )}
            {urgentCounts.low > 0 && (
              <button
                type="button"
                onClick={() => setFilterStatus(filterStatus === 'Low Stock' ? 'All' : 'Low Stock')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                  filterStatus === 'Low Stock'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              >
                {urgentCounts.low} Low Stock
              </button>
            )}
            {urgentCounts.expiring > 0 && (
              <button
                type="button"
                onClick={() => setFilterStatus(filterStatus === 'Expiring Soon' ? 'All' : 'Expiring Soon')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                  filterStatus === 'Expiring Soon'
                    ? 'bg-red-600 text-white border-red-600'
                    : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                }`}
              >
                {urgentCounts.expiring} Expiring &lt;30d
              </button>
            )}
            {filterStatus !== 'All' && (
              <button
                type="button"
                onClick={() => setFilterStatus('All')}
                className="text-xs font-semibold text-[#52645a] hover:text-[#112018] underline ml-1"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Variants" value={inventory.length} icon={Package} tone="info" />
        <StatCard
          label="Low / Out of Stock"
          value={`${urgentCounts.low} / ${urgentCounts.oos}`}
          icon={AlertTriangle}
          tone={urgentCounts.oos > 0 ? 'danger' : 'amber'}
        />
        <StatCard
          label="Reserved (30m Hold)"
          value={totalReserved}
          subtext="Active checkouts"
          icon={Clock}
          tone="amber"
        />
        <StatCard
          label="Stock Value"
          value={`₹${totalValue.toLocaleString('en-IN')}`}
          icon={TrendingUp}
          tone="brand"
        />
      </div>

      {/* TIER 2: PRODUCT -> JAR VARIANT -> BATCH/EXPIRY TABLE */}
      <div className="sw-card overflow-hidden flex flex-col">
        <div className="p-4 border-b border-[#e1ebe4] flex flex-col sm:flex-row justify-between gap-4 items-center bg-[#f6f8f6]/50">
          <div className="relative w-full sm:w-96">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#52645a]" />
            <input
              type="text"
              placeholder="Search product, SKU, or batch #..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="sw-input w-full pl-10 pr-4 py-2"
            />
          </div>
          <div className="relative w-full sm:w-52">
            <Filter className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#52645a]" />
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="sw-input w-full pl-10 pr-4 py-2 appearance-none font-medium cursor-pointer"
            >
              <option value="All">All Statuses</option>
              <option value="In Stock">In Stock</option>
              <option value="Low Stock">Low Stock</option>
              <option value="Out of Stock">Out of Stock</option>
              <option value="Expiring Soon">Expiring &lt;30 Days</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1060px]">
            <thead>
              <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                <th className="p-4 w-72">Product → Jar Variant</th>
                <th className="p-4 text-center">Status</th>
                <th className="p-4 text-center">Total</th>
                <th className="p-4 text-center">Reserved</th>
                <th className="p-4 text-center">Available</th>
                <th className="p-4 text-center">Batch / Expiry</th>
                <th className="p-4 text-right">Price / Margin</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-sm">
              {loading ? (
                <tr>
                  <td colSpan="8" className="p-16 text-center text-[#52645a]">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-[#0a5a32]" />
                    Loading inventory hierarchy...
                  </td>
                </tr>
              ) : filteredInventory.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-16 text-center text-[#52645a] font-medium">
                    No variants match your current filter.
                  </td>
                </tr>
              ) : (
                filteredInventory.map((item) => {
                  if (item.is_placeholder) {
                    return (
                      <tr key={item.id} className="hover:bg-[#f6f8f6]/70 transition-colors">
                        <td className="p-4">
                          <div className="font-bold text-[#112018]">{item.products?.name || 'Unknown'}</div>
                          <span className="text-xs text-[#52645a] bg-[#f6f8f6] px-2 py-0.5 rounded border border-[#e1ebe4] mt-1 inline-block">
                            No jar variants configured
                          </span>
                        </td>
                        <td className="p-4 text-center text-[#52645a] italic" colSpan="6">
                          Add jar sizes in Product Builder to track stock.
                        </td>
                        <td className="p-4 text-right">
                          <Link to={`/products/${item.product_id}`} className="sw-btn-primary px-3 py-1.5 text-xs">
                            <Plus className="w-3.5 h-3.5" /> Add Sizes
                          </Link>
                        </td>
                      </tr>
                    );
                  }

                  const isOutOfStock = item.available_stock <= 0;
                  const isLowStock = item.available_stock > 0 && item.available_stock <= item.low_stock_threshold;
                  const expStatus = item.expiryMeta?.status;

                  return (
                    <tr key={item.id} className="hover:bg-[#f6f8f6]/70 transition-colors">
                      <td className="p-4">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Link
                            to={`/products/${item.product_id}`}
                            className="font-bold text-[#112018] hover:text-[#0a5a32] transition-colors"
                          >
                            {item.products?.name || 'Unknown'}
                          </Link>
                          {!item.products?.is_active && (
                            <span className="text-[10px] uppercase font-bold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                              Draft
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#52645a] mt-1.5 flex items-center gap-2">
                          <span className="font-bold text-[#0a5a32] bg-[#eaf3ee] px-2 py-0.5 rounded-md border border-[#cbe0d3]">
                            {item.weight_label}
                          </span>
                          <span className="font-mono text-[#52645a]">{item.sku || 'No SKU'}</span>
                        </div>
                      </td>

                      <td className="p-4 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold uppercase border ${
                            isOutOfStock
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : isLowStock
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                          }`}
                        >
                          {isOutOfStock ? 'Out of Stock' : isLowStock ? 'Low Stock' : 'In Stock'}
                        </span>
                      </td>

                      <td className="p-4 text-center font-semibold text-[#52645a]">{item.stock_quantity}</td>

                      <td className="p-4 text-center">
                        {item.reserved_quantity > 0 ? (
                          <span className="text-amber-800 font-bold text-xs px-2 py-1 bg-amber-50 rounded-md border border-amber-200">
                            {item.reserved_quantity}
                          </span>
                        ) : (
                          <span className="text-[#52645a]/40">—</span>
                        )}
                      </td>

                      <td className="p-4 text-center font-extrabold text-base">
                        <span className={isOutOfStock ? 'text-red-600' : isLowStock ? 'text-amber-600' : 'text-[#112018]'}>
                          {item.available_stock}
                        </span>
                      </td>

                      <td className="p-4 text-center">
                        {item.batch_number ? (
                          <div className="text-[11px] font-mono font-semibold text-[#112018] bg-[#f6f8f6] border border-[#e1ebe4] inline-block px-2 py-0.5 rounded">
                            {item.batch_number}
                          </div>
                        ) : (
                          <span className="text-[#52645a]/40 text-xs">No batch</span>
                        )}
                        {item.expiry_date && (
                          <div className="mt-1">
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-full inline-flex items-center gap-1 border ${
                                expStatus === 'expired' || expStatus === 'expiring'
                                  ? 'bg-red-50 text-red-700 border-red-200'
                                  : expStatus === 'warning'
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-[#f6f8f6] text-[#52645a] border-[#e1ebe4]'
                              }`}
                            >
                              {(expStatus === 'expired' || expStatus === 'expiring') && (
                                <AlertTriangle className="w-3 h-3" />
                              )}
                              {item.expiryMeta.label}
                            </span>
                          </div>
                        )}
                      </td>

                      <td className="p-4 text-right">
                        <div className="font-bold text-[#112018]">₹{Number(item.price || 0).toLocaleString('en-IN')}</div>
                        <div className="text-[11px] text-[#52645a] mt-1">
                          Cost: ₹{item.cost_price || 0}
                          {item.margin !== null && (
                            <span
                              className={`font-bold px-1.5 py-0.5 rounded ml-1.5 border ${
                                item.margin >= 40
                                  ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                                  : item.margin >= 20
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              {item.margin}%
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={restockingId === item.id}
                            onClick={() => handleQuickRestock(item)}
                            title="Quick +10 Restock"
                            className="px-2.5 py-1.5 text-xs font-bold rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] hover:bg-[#dcece3] transition-colors disabled:opacity-50"
                          >
                            {restockingId === item.id ? '...' : '+10 Restock'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditClick(item)}
                            title="Adjust Stock & Batch"
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => viewHistory(item)}
                            title="Audit History Drawer"
                            className="p-2 text-[#52645a] hover:text-[#112018] hover:bg-[#f6f8f6] rounded-lg transition-colors"
                          >
                            <History className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjust Stock & Batch Modal */}
      {editingVariant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#112018]/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-5 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6]">
              <div>
                <h3 className="font-bold text-[#112018]">Adjust Stock & Batch</h3>
                <p className="text-sm text-[#52645a]">
                  {editingVariant.products?.name} · {editingVariant.weight_label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingVariant(null)}
                className="p-2 hover:bg-[#e1ebe4] rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-[#52645a]" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto max-h-[72vh] space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold text-[#112018] mb-1">Total Stock</label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.stock_quantity}
                    onChange={(e) => setEditForm({ ...editForm, stock_quantity: e.target.value })}
                    className="sw-input w-full px-3 py-2 font-bold"
                  />
                  <p className="text-xs text-[#52645a] mt-1">
                    Reserved: {editingVariant.reserved_quantity || 0} · Available:{' '}
                    <strong>
                      {Math.max(0, (parseInt(editForm.stock_quantity, 10) || 0) - (editingVariant.reserved_quantity || 0))}
                    </strong>
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#112018] mb-1">Low Stock Threshold</label>
                  <input
                    type="number"
                    min="0"
                    value={editForm.low_stock_threshold}
                    onChange={(e) => setEditForm({ ...editForm, low_stock_threshold: e.target.value })}
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
              </div>

              {parseInt(editForm.stock_quantity, 10) !== editingVariant.stock_quantity && (
                <div>
                  <label className="block text-sm font-semibold text-[#112018] mb-1">
                    Audit Reason <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Fresh batch received from Ara kitchen"
                    value={editForm.reason}
                    onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
                    className="sw-input w-full px-3 py-2"
                  />
                </div>
              )}

              <div className="border-t border-[#e1ebe4] pt-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-[#112018]">Cost & Batch Tracking</h4>
                  {modalMarginPreview !== null && (
                    <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                      Gross Margin: {modalMarginPreview}%
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-[#112018] mb-1">Cost Price (₹)</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editForm.cost_price}
                      onChange={(e) => setEditForm({ ...editForm, cost_price: e.target.value })}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[#112018] mb-1">Batch Number</label>
                    <input
                      type="text"
                      value={editForm.batch_number}
                      onChange={(e) => setEditForm({ ...editForm, batch_number: e.target.value })}
                      placeholder="BATCH-2026-01"
                      className="sw-input w-full px-3 py-2 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-semibold text-[#112018] mb-1">Mfg Date</label>
                    <input
                      type="date"
                      value={editForm.manufacturing_date}
                      onChange={(e) => setEditForm({ ...editForm, manufacturing_date: e.target.value })}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-[#112018] mb-1">Expiry Date</label>
                    <input
                      type="date"
                      value={editForm.expiry_date}
                      onChange={(e) => setEditForm({ ...editForm, expiry_date: e.target.value })}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="p-4 border-t border-[#e1ebe4] bg-[#f6f8f6] flex justify-end gap-3">
              <button type="button" onClick={() => setEditingVariant(null)} className="sw-btn-secondary">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpdateStock}
                disabled={saving || (parseInt(editForm.stock_quantity, 10) !== editingVariant.stock_quantity && !editForm.reason.trim())}
                className="sw-btn-primary"
              >
                {saving && <RefreshCw className="w-4 h-4 animate-spin" />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TIER 3: SLIDE-OVER AUDIT HISTORY DRAWER */}
      {showHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-[#112018]/50 backdrop-blur-sm">
          <div className="bg-white shadow-2xl w-full max-w-lg h-full flex flex-col border-l border-[#e1ebe4]">
            <div className="p-5 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6]">
              <div>
                <h3 className="font-bold text-[#112018]">Inventory Audit Trail</h3>
                <p className="text-sm text-[#52645a]">
                  {historyVariant?.products?.name} · {historyVariant?.weight_label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="p-2 hover:bg-[#e1ebe4] rounded-full transition-colors"
              >
                <X className="w-5 h-5 text-[#52645a]" />
              </button>
            </div>

            {/* Type filter pills */}
            <div className="px-5 py-3 border-b border-[#e1ebe4] flex flex-wrap gap-1.5 bg-white">
              {['All', 'Reservation', 'Fulfillment', 'Cancellation', 'Manual Adjustment'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setHistoryTypeFilter(t)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition-colors ${
                    historyTypeFilter === t
                      ? 'bg-[#0a5a32] text-white border-[#0a5a32]'
                      : 'bg-[#f6f8f6] text-[#52645a] border-[#e1ebe4] hover:border-[#c8d8cd]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            <div className="p-5 overflow-y-auto flex-1 bg-[#f6f8f6] space-y-3">
              {historyLoading ? (
                <div className="text-center py-12 text-[#52645a]">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-[#0a5a32]" />
                  Loading audit logs...
                </div>
              ) : filteredLogs.length === 0 ? (
                <div className="text-center py-12 text-[#52645a] bg-white rounded-xl border border-[#e1ebe4]">
                  No activity logged for this filter.
                </div>
              ) : (
                filteredLogs.map((log) => {
                  const meta = getLogBadgeStyle(log.change_type);
                  const IconComp = meta.icon;
                  return (
                    <div
                      key={log.id}
                      className="bg-white p-4 rounded-xl border border-[#e1ebe4] shadow-xs space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold border ${meta.tone}`}>
                          <IconComp className="w-3 h-3" />
                          {log.change_type}
                        </span>
                        <span className="text-xs text-[#52645a]">
                          {log.created_at ? format(new Date(log.created_at), 'dd MMM, h:mm a') : '—'}
                        </span>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        {log.quantity_changed !== 0 && (
                          <div className="flex items-center gap-1">
                            {log.quantity_changed > 0 ? (
                              <ArrowUpRight className="w-3.5 h-3.5 text-[#0a5a32]" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5 text-red-600" />
                            )}
                            <span className="text-[#52645a]">Physical:</span>
                            <span className={`font-bold ${log.quantity_changed > 0 ? 'text-[#0a5a32]' : 'text-red-600'}`}>
                              {log.quantity_changed > 0 ? '+' : ''}
                              {log.quantity_changed}
                            </span>
                          </div>
                        )}
                        {log.reserved_changed !== 0 && (
                          <div className="flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-amber-600" />
                            <span className="text-[#52645a]">Reserved:</span>
                            <span className={`font-bold ${log.reserved_changed > 0 ? 'text-amber-700' : 'text-[#52645a]'}`}>
                              {log.reserved_changed > 0 ? '+' : ''}
                              {log.reserved_changed}
                            </span>
                          </div>
                        )}
                      </div>

                      {log.note && (
                        <p className="text-xs text-[#112018] bg-[#f6f8f6] px-2.5 py-1.5 rounded-lg border border-[#e1ebe4]">
                          {log.note}
                        </p>
                      )}
                      <p className="text-[10px] text-[#52645a] uppercase tracking-wider text-right">
                        Actor: {log.created_by || 'system'}
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
