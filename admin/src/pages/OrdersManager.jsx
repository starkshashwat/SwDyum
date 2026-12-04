import { useState, useEffect, useCallback, useRef } from 'react';
import {
    Package, Search, ChevronLeft, ChevronRight, Download, X, RefreshCw,
    AlertCircle, SlidersHorizontal, CheckCircle2, Eye, Printer, Copy,
    LayoutGrid, Table2, Zap, Tag as TagIcon
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import {
    ORDER_STATUSES,
    PAYMENT_STATUSES,
    QUEUE_TABS,
    FUNNEL_STAGES,
    getOrderStatusColor,
    getPaymentStatusColor,
    getCustomerInfo,
    getItemCount,
    timeAgo,
    formatINR,
    exportOrdersCSV,
    shortId,
    formatDateSafe,
    copyToClipboard,
} from '../lib/orderUtils';
import { printDispatchPackPdf } from '../lib/invoicePdf';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import EmptyState from '../components/ui/EmptyState';
import OrderDrawer from './orders/OrderDrawer';
import OrdersKanbanBoard from './orders/OrdersKanbanBoard';

const PAGE_SIZE = 25;
const KANBAN_LIMIT = 150;

function AwbBadge({ awb }) {
    const [copied, setCopied] = useState(false);
    if (!awb) return <span className="text-xs text-[#52645a]/60">—</span>;

    const handleCopy = async (e) => {
        e.stopPropagation();
        const ok = await copyToClipboard(awb);
        if (ok) {
            setCopied(true);
            toast.success('AWB copied');
            setTimeout(() => setCopied(false), 1400);
        }
    };

    return (
        <button
            type="button"
            onClick={handleCopy}
            title="Copy AWB"
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[#f6f8f6] border border-[#e1ebe4] hover:border-[#0a5a32] text-xs font-mono font-semibold text-[#112018] transition-colors"
        >
            <span className="truncate max-w-[115px]">{awb}</span>
            {copied ? (
                <CheckCircle2 className="w-3 h-3 text-[#0a5a32] shrink-0" />
            ) : (
                <Copy className="w-3 h-3 text-[#52645a] shrink-0" />
            )}
        </button>
    );
}

export default function OrdersManager() {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [error, setError] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearch, setDebouncedSearch] = useState('');
    const fetchSeqRef = useRef(0);

    const [viewMode, setViewMode] = useState('table'); // 'table' | 'kanban'
    const [activeQueueTab, setActiveQueueTab] = useState('all');
    const [orderStatusFilter, setOrderStatusFilter] = useState('All');
    const [paymentStatusFilter, setPaymentStatusFilter] = useState('All');
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [page, setPage] = useState(0);
    const [totalCount, setTotalCount] = useState(0);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [queueCounts, setQueueCounts] = useState({});
    const [funnelCounts, setFunnelCounts] = useState({});
    const [selectedIds, setSelectedIds] = useState([]);
    const [bulkBusy, setBulkBusy] = useState(false);
    const [rowBusyId, setRowBusyId] = useState(null);

    const [storeSettings, setStoreSettings] = useState({});
    const [orderTagsMap, setOrderTagsMap] = useState({});

    const [searchParams, setSearchParams] = useSearchParams();
    const selectedOrderId = searchParams.get('order') || null;

    const selectOrder = useCallback(
        (id) => {
            setSearchParams(id ? { order: id } : {}, { replace: true });
        },
        [setSearchParams]
    );

    const clearSelection = useCallback(() => {
        setSearchParams({}, { replace: true });
    }, [setSearchParams]);

    const applyFiltersToQuery = useCallback(
        (query) => {
            const currentTab = QUEUE_TABS.find((t) => t.id === activeQueueTab);
            if (orderStatusFilter !== 'All') {
                query = query.eq('status', orderStatusFilter);
            } else if (viewMode === 'table' && currentTab?.statuses && currentTab.statuses.length > 0) {
                query = query.in('status', currentTab.statuses);
            }

            if (paymentStatusFilter !== 'All') {
                query = query.eq('payment_status', paymentStatusFilter);
            }
            if (dateFrom) {
                query = query.gte('created_at', new Date(dateFrom).toISOString());
            }
            if (dateTo) {
                const end = new Date(dateTo);
                end.setHours(23, 59, 59, 999);
                query = query.lte('created_at', end.toISOString());
            }

            const sanitized = debouncedSearch.trim().replace(/[,()%]/g, '');
            if (sanitized) {
                query = query.or(
                    `id.ilike.%${sanitized}%,customer_name.ilike.%${sanitized}%,customer_email.ilike.%${sanitized}%,customer_phone.ilike.%${sanitized}%,tracking_number.ilike.%${sanitized}%`
                );
            }
            return query;
        },
        [activeQueueTab, orderStatusFilter, paymentStatusFilter, dateFrom, dateTo, debouncedSearch, viewMode]
    );

    const [reloadKey, setReloadKey] = useState(0);

    const refreshAll = useCallback(() => {
        setReloadKey((k) => k + 1);
    }, []);

    // Load store_settings once for GST/FSSAI invoice/dispatch pack PDFs
    useEffect(() => {
        let cancelled = false;
        async function loadStoreSettings() {
            try {
                const { data } = await supabase
                    .from('store_settings')
                    .select('*')
                    .eq('id', 'default')
                    .maybeSingle();
                if (!cancelled && data) setStoreSettings(data);
            } catch {
                // non-fatal
            }
        }
        loadStoreSettings();
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const seq = ++fetchSeqRef.current;
        async function loadOrders() {
            await Promise.resolve();
            if (cancelled) return;
            setLoading(true);
            setError('');
            try {
                let query = supabase
                    .from('orders')
                    .select('*, order_items(*)', { count: 'exact' });
                query = applyFiltersToQuery(query);
                query = query.order('created_at', { ascending: false });

                if (viewMode === 'kanban') {
                    query = query.range(0, KANBAN_LIMIT - 1);
                } else {
                    query = query.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
                }

                const { data, count, error: fetchError } = await query;
                if (cancelled || seq !== fetchSeqRef.current) return;
                if (fetchError) throw fetchError;
                const rows = data || [];
                setOrders(rows);
                setTotalCount(count || 0);

                // Load order tags for visible orders (gracefully if migration not run)
                if (rows.length > 0) {
                    const ids = rows.map((r) => r.id);
                    supabase
                        .from('entity_tag_assignments')
                        .select('entity_id, customer_tags(id, name, color)')
                        .eq('entity_type', 'order')
                        .in('entity_id', ids)
                        .then(({ data: tagRows, error: tagErr }) => {
                            if (cancelled || tagErr || !tagRows) return;
                            const map = {};
                            for (const row of tagRows) {
                                if (!row.customer_tags) continue;
                                if (!map[row.entity_id]) map[row.entity_id] = [];
                                map[row.entity_id].push(row.customer_tags);
                            }
                            setOrderTagsMap(map);
                        })
                        .catch(() => {});
                } else {
                    setOrderTagsMap({});
                }
            } catch (err) {
                if (!cancelled && seq === fetchSeqRef.current) {
                    setError(err.message || 'Failed to load orders.');
                }
            } finally {
                if (!cancelled && seq === fetchSeqRef.current) {
                    setLoading(false);
                }
            }
        }
        loadOrders();
        return () => {
            cancelled = true;
        };
    }, [applyFiltersToQuery, page, reloadKey, viewMode]);

    useEffect(() => {
        let cancelled = false;
        async function loadQueueCounts() {
            try {
                const { data, error: countError } = await supabase
                    .from('orders')
                    .select('status');
                if (cancelled || countError) return;
                const byStatus = {};
                for (const row of data || []) {
                    const s = row.status || 'Pending';
                    byStatus[s] = (byStatus[s] || 0) + 1;
                }
                const nextCounts = {};
                for (const tab of QUEUE_TABS) {
                    if (!tab.statuses) {
                        nextCounts[tab.id] = (data || []).length;
                    } else {
                        nextCounts[tab.id] = tab.statuses.reduce(
                            (sum, s) => sum + (byStatus[s] || 0),
                            0
                        );
                    }
                }
                setQueueCounts(nextCounts);

                const nextFunnel = {};
                for (const stage of FUNNEL_STAGES) {
                    nextFunnel[stage.id] = stage.statuses.reduce(
                        (sum, s) => sum + (byStatus[s] || 0),
                        0
                    );
                }
                setFunnelCounts(nextFunnel);
            } catch {
                // Non-fatal
            }
        }
        loadQueueCounts();
        return () => {
            cancelled = true;
        };
    }, [reloadKey]);

    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(searchTerm);
            setPage(0);
        }, 350);
        return () => clearTimeout(t);
    }, [searchTerm]);

    const visibleSelectedIds = selectedIds.filter((id) => orders.some((o) => o.id === id));

    const updateOrderStatusViaApi = async (orderId, status, note) => {
        try {
            await apiClient.patch(`/orders/${orderId}`, {
                status,
                tracking_entry: { status, note },
            });
        } catch (err) {
            // Fallback to Supabase edge function if backend API unreachable
            if (err.status === 0 || err.status === 404) {
                const { error: invokeError } = await supabase.functions.invoke('admin-orders', {
                    body: {
                        action: 'update_status',
                        order_id: orderId,
                        status,
                        note,
                    },
                });
                if (invokeError) throw invokeError;
                return;
            }
            throw err;
        }
    };

    const handleOneClickShip = async (order, e) => {
        if (e) e.stopPropagation();
        try {
            setRowBusyId(order.id);
            let shipment = null;
            let invoice = null;

            try {
                const res = await apiClient.post(`/orders/${order.id}/one-click-ship`, {});
                shipment = res?.data?.shipment || res?.shipment || res?.data || null;
                invoice = res?.data?.invoice || res?.invoice || null;
            } catch (err) {
                // Fallback to shipping edge function / create-shipment
                if (err.status === 404 || err.status === 0) {
                    try {
                        const res2 = await apiClient.post(`/orders/${order.id}/create-shipment`, {
                            creation_type: 'orchestration',
                        });
                        shipment = res2?.data || null;
                    } catch {
                        const { data: fnData, error: fnErr } = await supabase.functions.invoke('shipping', {
                            body: {
                                action: 'create_shipment',
                                order_id: order.id,
                                creation_type: 'orchestration',
                            },
                        });
                        if (fnErr) throw fnErr;
                        if (fnData?.error) throw new Error(fnData.error);
                        shipment = fnData?.data || fnData || null;
                    }
                } else {
                    throw err;
                }
            }

            // Look up existing invoice if not returned
            if (!invoice) {
                const { data: invRow } = await supabase
                    .from('invoices')
                    .select('*')
                    .eq('order_id', order.id)
                    .maybeSingle();
                if (invRow) invoice = invRow;
            }

            printDispatchPackPdf(order, shipment, invoice, storeSettings);
            toast.success(`Shipped #${shortId(order.id)} & generated label + invoice`);
            refreshAll();
        } catch (err) {
            toast.error(err.message || '1-Click Ship failed');
        } finally {
            setRowBusyId(null);
        }
    };

    const handleMoveStatus = async (order, targetStatus) => {
        try {
            setRowBusyId(order.id);
            await updateOrderStatusViaApi(
                order.id,
                targetStatus,
                `Moved to ${targetStatus} from Orders board`
            );
            toast.success(`Order #${shortId(order.id)} moved to ${targetStatus}`);
            refreshAll();
        } catch (err) {
            toast.error(err.message || 'Failed to update order status');
        } finally {
            setRowBusyId(null);
        }
    };

    const handleExportCSV = async () => {
        try {
            setExporting(true);
            let query = supabase
                .from('orders')
                .select('*, order_items(id, quantity)');
            query = applyFiltersToQuery(query);
            query = query.order('created_at', { ascending: false }).limit(5000);
            const { data, error: exportError } = await query;
            if (exportError) throw exportError;
            const rows = data || [];
            if (rows.length === 0) {
                toast.error('No orders match current filters');
                return;
            }
            exportOrdersCSV(rows);
            toast.success(`Exported ${rows.length} order${rows.length === 1 ? '' : 's'}`);
        } catch (err) {
            toast.error(err.message || 'Failed to export orders');
        } finally {
            setExporting(false);
        }
    };

    const handleQuickMarkProcessing = async (e, order) => {
        e.stopPropagation();
        try {
            setRowBusyId(order.id);
            await updateOrderStatusViaApi(order.id, 'Processing', 'Marked as Processing by admin');
            toast.success(`Order #${shortId(order.id)} marked Processing`);
            refreshAll();
        } catch (err) {
            toast.error(err.message || 'Failed to update order');
        } finally {
            setRowBusyId(null);
        }
    };

    const handleBulkShip = async () => {
        if (visibleSelectedIds.length === 0) return;
        try {
            setBulkBusy(true);
            try {
                const res = await apiClient.post('/shipping/orders/bulk-ship', {
                    orderIds: visibleSelectedIds,
                });
                const shippedCount = res?.data?.succeeded?.length ?? res?.succeeded ?? visibleSelectedIds.length;
                toast.success(`Bulk shipped ${shippedCount} order${shippedCount === 1 ? '' : 's'}`);
            } catch (err) {
                if (err.status === 404 || err.status === 0) {
                    const results = await Promise.allSettled(
                        visibleSelectedIds.map(async (id) => {
                            const { data, error: fnErr } = await supabase.functions.invoke('shipping', {
                                body: {
                                    action: 'create_shipment',
                                    order_id: id,
                                    creation_type: 'orchestration',
                                },
                            });
                            if (fnErr || data?.error) throw new Error(fnErr?.message || data?.error);
                            return id;
                        })
                    );
                    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
                    const failed = results.length - succeeded;
                    if (succeeded > 0) toast.success(`Shipped ${succeeded} order${succeeded === 1 ? '' : 's'}`);
                    if (failed > 0) toast.error(`${failed} order${failed === 1 ? '' : 's'} failed to ship`);
                } else {
                    throw err;
                }
            }
            setSelectedIds([]);
            refreshAll();
        } catch (err) {
            toast.error(err.message || 'Bulk ship failed');
        } finally {
            setBulkBusy(false);
        }
    };

    const handleBulkMarkProcessing = async () => {
        if (visibleSelectedIds.length === 0) return;
        try {
            setBulkBusy(true);
            const results = await Promise.allSettled(
                visibleSelectedIds.map((id) =>
                    updateOrderStatusViaApi(id, 'Processing', 'Bulk marked as Processing by admin')
                )
            );
            const succeeded = results.filter((r) => r.status === 'fulfilled').length;
            const failed = results.length - succeeded;
            if (succeeded > 0) {
                toast.success(`Marked ${succeeded} order${succeeded === 1 ? '' : 's'} as Processing`);
            }
            if (failed > 0) {
                toast.error(`${failed} order${failed === 1 ? '' : 's'} failed to update`);
            }
            setSelectedIds([]);
            refreshAll();
        } finally {
            setBulkBusy(false);
        }
    };

    const handleBulkExport = () => {
        const selectedOrders = orders.filter((o) => visibleSelectedIds.includes(o.id));
        if (selectedOrders.length === 0) return;
        exportOrdersCSV(selectedOrders);
        toast.success(`Exported ${selectedOrders.length} selected order${selectedOrders.length === 1 ? '' : 's'}`);
    };

    const toggleSelectAll = () => {
        if (orders.length === 0) return;
        const allSelected = orders.every((o) => visibleSelectedIds.includes(o.id));
        setSelectedIds(allSelected ? [] : orders.map((o) => o.id));
    };

    const toggleSelectRow = (e, id) => {
        e.stopPropagation();
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
        );
    };

    const clearFilters = () => {
        setActiveQueueTab('all');
        setOrderStatusFilter('All');
        setPaymentStatusFilter('All');
        setDateFrom('');
        setDateTo('');
        setSearchTerm('');
        setPage(0);
    };

    const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
    const hasActiveFilters =
        activeQueueTab !== 'all' ||
        orderStatusFilter !== 'All' ||
        paymentStatusFilter !== 'All' ||
        Boolean(dateFrom) ||
        Boolean(dateTo) ||
        Boolean(searchTerm);

    const tabsForBar = QUEUE_TABS.map((t) => ({
        id: t.id,
        label: (
            <span className="inline-flex items-center gap-2">
                {t.dotClass && <span className={`w-2 h-2 rounded-full ${t.dotClass}`} />}
                <span>{t.label}</span>
            </span>
        ),
        badge: queueCounts[t.id] ?? 0,
    }));

    const allVisibleSelected =
        orders.length > 0 && orders.every((o) => visibleSelectedIds.includes(o.id));

    return (
        <div className="space-y-5 pb-20">
            <PageHeader
                title="Orders"
                subtitle="Fulfillment funnel, 1-click Velocity shipping & GST invoices."
                icon={Package}
                actions={
                    <>
                        <div className="inline-flex rounded-lg border border-[#e1ebe4] bg-white p-0.5 shadow-sm">
                            <button
                                type="button"
                                onClick={() => setViewMode('table')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                                    viewMode === 'table'
                                        ? 'bg-[#0a5a32] text-white'
                                        : 'text-[#52645a] hover:text-[#112018]'
                                }`}
                            >
                                <Table2 className="w-3.5 h-3.5" />
                                Table
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode('kanban')}
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                                    viewMode === 'kanban'
                                        ? 'bg-[#0a5a32] text-white'
                                        : 'text-[#52645a] hover:text-[#112018]'
                                }`}
                            >
                                <LayoutGrid className="w-3.5 h-3.5" />
                                Kanban
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={handleExportCSV}
                            disabled={exporting}
                            className="bg-white border border-[#e1ebe4] text-[#112018] px-4 py-2 rounded-lg hover:bg-[#f0f5f1] disabled:opacity-50 inline-flex items-center gap-2 text-sm font-semibold shadow-sm transition-colors"
                        >
                            <Download className="w-4 h-4 text-[#0a5a32]" />
                            {exporting ? 'Exporting...' : 'Export CSV'}
                        </button>
                        <button
                            type="button"
                            onClick={refreshAll}
                            className="bg-white border border-[#e1ebe4] text-[#112018] p-2 rounded-lg hover:bg-[#f0f5f1] shadow-sm transition-colors"
                            title="Refresh orders"
                        >
                            <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
                        </button>
                    </>
                }
            />

            {error && (
                <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200 flex items-center gap-2">
                    <AlertCircle className="w-5 h-5 shrink-0" />
                    <span>{error}</span>
                </div>
            )}

            {/* Tier 1: 5-Stage Visual Funnel Pipeline Bar */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                {FUNNEL_STAGES.map((stage, idx) => {
                    const count = funnelCounts[stage.id] ?? 0;
                    const isActive = activeQueueTab === stage.id && orderStatusFilter === 'All';

                    return (
                        <button
                            key={stage.id}
                            type="button"
                            onClick={() => {
                                if (viewMode === 'kanban') setViewMode('table');
                                setOrderStatusFilter('All');
                                setActiveQueueTab(isActive ? 'all' : stage.id);
                                setPage(0);
                            }}
                            className={`text-left rounded-xl p-3.5 border transition-all bg-white hover:shadow-sm ${
                                isActive
                                    ? stage.activeClass
                                    : 'border-[#e1ebe4] hover:border-[#c8d8cd]'
                            }`}
                        >
                            <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#52645a]">
                                    <span className={`w-2 h-2 rounded-full ${stage.dotClass}`} />
                                    {idx + 1}. {stage.sublabel}
                                </span>
                                {stage.urgent && count > 0 && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-600 text-white animate-pulse">
                                        URGENT
                                    </span>
                                )}
                            </div>
                            <div className="mt-2 flex items-baseline justify-between gap-2">
                                <span className="text-2xl font-bold text-[#112018]">{count}</span>
                                <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${stage.pillClass}`}>
                                    {stage.label}
                                </span>
                            </div>
                        </button>
                    );
                })}
            </div>

            {viewMode === 'table' && (
                <TabsBar
                    tabs={tabsForBar}
                    activeTab={activeQueueTab}
                    onChange={(tabId) => {
                        setActiveQueueTab(tabId);
                        setOrderStatusFilter('All');
                        setPage(0);
                    }}
                />
            )}

            {/* Main Card / Toolbar */}
            <div className="bg-white rounded-2xl shadow-sm border border-[#e1ebe4] overflow-hidden">
                <div className="p-4 border-b border-[#e1ebe4] bg-[#f7faf8] flex flex-col sm:flex-row gap-3">
                    <div className="flex-1 relative">
                        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#52645a]" />
                        <input
                            type="text"
                            placeholder="Search by order ID, AWB, customer name, email, or phone..."
                            value={searchTerm}
                            onChange={(e) => {
                                setSearchTerm(e.target.value);
                                setPage(0);
                            }}
                            className="w-full pl-10 pr-4 py-2 bg-white border border-[#e1ebe4] rounded-lg text-sm text-[#112018] placeholder:text-[#7c8f83] focus:outline-none focus:ring-2 focus:ring-[#0a5a32]/20 focus:border-[#0a5a32] transition-shadow"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => setShowAdvanced((v) => !v)}
                        className={`inline-flex items-center gap-2 px-4 py-2 border rounded-lg text-sm font-semibold transition-colors ${
                            showAdvanced || orderStatusFilter !== 'All' || paymentStatusFilter !== 'All' || dateFrom || dateTo
                                ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                                : 'bg-white text-[#112018] border-[#e1ebe4] hover:bg-[#f0f5f1]'
                        }`}
                    >
                        <SlidersHorizontal className="w-4 h-4" />
                        Filters
                    </button>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="inline-flex items-center gap-1 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        >
                            <X className="w-4 h-4" />
                            Clear
                        </button>
                    )}
                </div>

                {showAdvanced && (
                    <div className="p-4 bg-[#f7faf8]/60 border-b border-[#e1ebe4] grid grid-cols-1 sm:grid-cols-4 gap-4">
                        <div>
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1.5 uppercase tracking-wider">
                                Order Status
                            </label>
                            <select
                                value={orderStatusFilter}
                                onChange={(e) => {
                                    setOrderStatusFilter(e.target.value);
                                    setPage(0);
                                }}
                                className="w-full bg-white border border-[#e1ebe4] rounded-lg px-3 py-2 text-sm text-[#112018] focus:outline-none focus:border-[#0a5a32]"
                            >
                                <option value="All">All Statuses</option>
                                {ORDER_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1.5 uppercase tracking-wider">
                                Payment Status
                            </label>
                            <select
                                value={paymentStatusFilter}
                                onChange={(e) => {
                                    setPaymentStatusFilter(e.target.value);
                                    setPage(0);
                                }}
                                className="w-full bg-white border border-[#e1ebe4] rounded-lg px-3 py-2 text-sm text-[#112018] focus:outline-none focus:border-[#0a5a32]"
                            >
                                <option value="All">All Payment Statuses</option>
                                {PAYMENT_STATUSES.map((s) => (
                                    <option key={s} value={s}>
                                        {s}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1.5 uppercase tracking-wider">
                                From Date
                            </label>
                            <input
                                type="date"
                                value={dateFrom}
                                onChange={(e) => {
                                    setDateFrom(e.target.value);
                                    setPage(0);
                                }}
                                className="w-full bg-white border border-[#e1ebe4] rounded-lg px-3 py-2 text-sm text-[#112018] focus:outline-none focus:border-[#0a5a32]"
                            />
                        </div>
                        <div>
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1.5 uppercase tracking-wider">
                                To Date
                            </label>
                            <input
                                type="date"
                                value={dateTo}
                                onChange={(e) => {
                                    setDateTo(e.target.value);
                                    setPage(0);
                                }}
                                className="w-full bg-white border border-[#e1ebe4] rounded-lg px-3 py-2 text-sm text-[#112018] focus:outline-none focus:border-[#0a5a32]"
                            />
                        </div>
                    </div>
                )}

                {viewMode === 'kanban' ? (
                    <div className="p-4">
                        {loading ? (
                            <div className="flex flex-col items-center justify-center h-[360px] text-[#52645a]">
                                <RefreshCw className="w-6 h-6 animate-spin mb-3 text-[#0a5a32]" />
                                <p className="font-medium text-sm">Loading fulfillment board...</p>
                            </div>
                        ) : (
                            <OrdersKanbanBoard
                                orders={orders}
                                orderTagsMap={orderTagsMap}
                                busyOrderId={rowBusyId}
                                onSelectOrder={selectOrder}
                                onMoveStatus={handleMoveStatus}
                                onOneClickShip={handleOneClickShip}
                            />
                        )}
                    </div>
                ) : (
                    <>
                        {/* Table */}
                        <div className="overflow-x-auto min-h-[360px]">
                            {loading ? (
                                <div className="flex flex-col items-center justify-center h-[360px] text-[#52645a]">
                                    <RefreshCw className="w-6 h-6 animate-spin mb-3 text-[#0a5a32]" />
                                    <p className="font-medium text-sm">Loading orders...</p>
                                </div>
                            ) : orders.length === 0 ? (
                                <div className="p-8">
                                    <EmptyState
                                        icon={Package}
                                        title="No orders found"
                                        description="Try switching queue tabs or clearing your search and date filters."
                                        action={
                                            hasActiveFilters && (
                                                <button
                                                    type="button"
                                                    onClick={clearFilters}
                                                    className="px-4 py-2 bg-[#0a5a32] text-white rounded-lg text-sm font-semibold hover:bg-[#084727] transition-colors"
                                                >
                                                    Reset Filters
                                                </button>
                                            )
                                        }
                                    />
                                </div>
                            ) : (
                                <table className="w-full text-left text-sm text-[#52645a] whitespace-nowrap">
                                    <thead className="bg-[#f7faf8] border-b border-[#e1ebe4] text-[11px] font-semibold text-[#52645a] uppercase tracking-wider">
                                        <tr>
                                            <th className="pl-5 pr-2 py-3.5 w-10">
                                                <input
                                                    type="checkbox"
                                                    checked={allVisibleSelected}
                                                    onChange={toggleSelectAll}
                                                    aria-label="Select all visible orders"
                                                    className="w-4 h-4 rounded border-[#cbe0d3] accent-[#0a5a32] cursor-pointer"
                                                />
                                            </th>
                                            <th className="px-4 py-3.5">Order</th>
                                            <th className="px-4 py-3.5">Date</th>
                                            <th className="px-4 py-3.5">Customer & Tags</th>
                                            <th className="px-4 py-3.5 text-center">Payment</th>
                                            <th className="px-4 py-3.5 text-center">Fulfillment</th>
                                            <th className="px-4 py-3.5">AWB</th>
                                            <th className="px-4 py-3.5 text-right">Items</th>
                                            <th className="px-4 py-3.5 text-right">Total</th>
                                            <th className="pl-4 pr-5 py-3.5 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[#e1ebe4]">
                                        {orders.map((order) => {
                                            const customer = getCustomerInfo(order);
                                            const isSelected = visibleSelectedIds.includes(order.id);
                                            const tags = orderTagsMap[order.id] || [];
                                            const isPaidReady = order.status === 'Paid';
                                            const methodLower = (order.payment_method || '').toLowerCase();
                                            const canQuickProcess =
                                                order.status === 'Pending' &&
                                                (methodLower === 'cod' || methodLower === 'cash on delivery');

                                            return (
                                                <tr
                                                    key={order.id}
                                                    onClick={() => selectOrder(order.id)}
                                                    className={`cursor-pointer transition-colors group ${
                                                        isSelected
                                                            ? 'bg-[#eaf3ee]/60 hover:bg-[#eaf3ee]'
                                                            : 'hover:bg-[#f7faf8]'
                                                    }`}
                                                >
                                                    <td
                                                        className="pl-5 pr-2 py-3.5"
                                                        onClick={(e) => toggleSelectRow(e, order.id)}
                                                    >
                                                        <input
                                                            type="checkbox"
                                                            checked={isSelected}
                                                            onChange={() => {}}
                                                            aria-label={`Select order ${shortId(order.id)}`}
                                                            className="w-4 h-4 rounded border-[#cbe0d3] accent-[#0a5a32] cursor-pointer"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3.5 font-mono font-bold text-[#112018] group-hover:text-[#0a5a32] transition-colors">
                                                        #{shortId(order.id)}
                                                    </td>
                                                    <td className="px-4 py-3.5">
                                                        <div className="text-[#112018] font-medium">
                                                            {formatDateSafe(order.created_at, 'dd MMM yyyy')}
                                                        </div>
                                                        <div className="text-xs text-[#52645a] mt-0.5">
                                                            {timeAgo(order.created_at)}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3.5">
                                                        <div className="font-semibold text-[#112018]">{customer.name}</div>
                                                        {(customer.phone || customer.email) && (
                                                            <div className="text-xs text-[#52645a] mt-0.5">
                                                                {customer.phone || customer.email}
                                                            </div>
                                                        )}
                                                        {tags.length > 0 && (
                                                            <div className="flex flex-wrap gap-1 mt-1">
                                                                {tags.slice(0, 3).map((tag) => (
                                                                    <span
                                                                        key={tag.id || tag.name}
                                                                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border"
                                                                        style={{
                                                                            backgroundColor: tag.color ? `${tag.color}18` : '#eaf3ee',
                                                                            borderColor: tag.color ? `${tag.color}55` : '#cbe0d3',
                                                                            color: tag.color || '#0a5a32',
                                                                        }}
                                                                    >
                                                                        <TagIcon className="w-2.5 h-2.5" />
                                                                        {tag.name}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3.5 text-center">
                                                        <span
                                                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${getPaymentStatusColor(
                                                                order.payment_status || 'Pending'
                                                            )}`}
                                                        >
                                                            {order.payment_status || 'Pending'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3.5 text-center">
                                                        <span
                                                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${getOrderStatusColor(
                                                                order.status || 'Pending'
                                                            )}`}
                                                        >
                                                            {order.status || 'Pending'}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-3.5">
                                                        <AwbBadge awb={order.tracking_number} />
                                                    </td>
                                                    <td className="px-4 py-3.5 text-right font-semibold text-[#112018]">
                                                        {getItemCount(order)}
                                                    </td>
                                                    <td className="px-4 py-3.5 text-right font-bold text-[#112018]">
                                                        {formatINR(order.total)}
                                                    </td>
                                                    <td className="pl-4 pr-5 py-3.5 text-right">
                                                        {isPaidReady ? (
                                                            <button
                                                                type="button"
                                                                disabled={rowBusyId === order.id}
                                                                onClick={(e) => handleOneClickShip(order, e)}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0a5a32] text-white hover:bg-[#084727] disabled:opacity-50 transition-colors shadow-xs"
                                                            >
                                                                <Printer className="w-3.5 h-3.5" />
                                                                {rowBusyId === order.id ? 'Shipping...' : 'Ship & Print'}
                                                            </button>
                                                        ) : canQuickProcess ? (
                                                            <button
                                                                type="button"
                                                                disabled={rowBusyId === order.id}
                                                                onClick={(e) => handleQuickMarkProcessing(e, order)}
                                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] hover:bg-[#0a5a32] hover:text-white disabled:opacity-50 transition-colors"
                                                            >
                                                                <CheckCircle2 className="w-3.5 h-3.5" />
                                                                {rowBusyId === order.id ? 'Updating...' : 'Mark Processing'}
                                                            </button>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    selectOrder(order.id);
                                                                }}
                                                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] transition-colors"
                                                            >
                                                                <Eye className="w-3.5 h-3.5" />
                                                                View
                                                                <ChevronRight className="w-3.5 h-3.5" />
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {/* Pagination */}
                        {!loading && totalPages > 1 && (
                            <div className="flex items-center justify-between px-6 py-3.5 border-t border-[#e1ebe4] bg-[#f7faf8]">
                                <span className="text-xs text-[#52645a] font-medium">
                                    Showing {page * PAGE_SIZE + 1} to {Math.min((page + 1) * PAGE_SIZE, totalCount)} of{' '}
                                    {totalCount} orders
                                </span>
                                <div className="flex gap-2">
                                    <button
                                        type="button"
                                        onClick={() => setPage((p) => Math.max(0, p - 1))}
                                        disabled={page === 0}
                                        className="p-2 bg-white border border-[#e1ebe4] rounded-lg text-[#112018] disabled:opacity-40 hover:bg-[#eaf3ee] transition-colors shadow-sm"
                                    >
                                        <ChevronLeft className="w-4 h-4" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                                        disabled={page >= totalPages - 1}
                                        className="p-2 bg-white border border-[#e1ebe4] rounded-lg text-[#112018] disabled:opacity-40 hover:bg-[#eaf3ee] transition-colors shadow-sm"
                                    >
                                        <ChevronRight className="w-4 h-4" />
                                    </button>
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Floating Bulk Action Bar */}
            {visibleSelectedIds.length > 0 && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-[#112018] text-white px-5 py-3 rounded-2xl shadow-2xl border border-[#243c2e] flex flex-wrap items-center gap-3">
                    <span className="text-sm font-semibold pr-2 border-r border-white/15">
                        {visibleSelectedIds.length} selected
                    </span>
                    <button
                        type="button"
                        onClick={handleBulkShip}
                        disabled={bulkBusy}
                        className="inline-flex items-center gap-1.5 bg-[#e8a83a] hover:bg-[#d99726] text-[#112018] px-3.5 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50 transition-colors"
                    >
                        <Zap className="w-3.5 h-3.5" />
                        {bulkBusy ? 'Shipping...' : '1-Click Ship Selected'}
                    </button>
                    <button
                        type="button"
                        onClick={handleBulkMarkProcessing}
                        disabled={bulkBusy}
                        className="inline-flex items-center gap-1.5 bg-[#0a5a32] hover:bg-[#0c6c3c] text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 transition-colors"
                    >
                        <Package className="w-3.5 h-3.5" />
                        {bulkBusy ? 'Updating...' : 'Mark Processing'}
                    </button>
                    <button
                        type="button"
                        onClick={handleBulkExport}
                        className="inline-flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                    >
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                    </button>
                    <button
                        type="button"
                        onClick={() => setSelectedIds([])}
                        className="inline-flex items-center gap-1 text-white/75 hover:text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors"
                    >
                        <X className="w-3.5 h-3.5" />
                        Clear
                    </button>
                </div>
            )}

            {/* Right Slide-Over Order Drawer */}
            {selectedOrderId && (
                <OrderDrawer
                    orderId={selectedOrderId}
                    onClose={clearSelection}
                    onOrderUpdated={refreshAll}
                />
            )}
        </div>
    );
}
