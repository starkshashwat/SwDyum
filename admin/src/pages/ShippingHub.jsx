import { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Truck,
  Settings2,
  BarChart3,
  Package,
  AlertTriangle,
  RefreshCw,
  Printer,
  ExternalLink,
  Search,
  Zap,
  CheckCircle2,
  Copy,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { apiClient } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import {
  shortId,
  formatDateSafe,
  formatINR,
  getCustomerInfo,
  copyToClipboard,
} from '../lib/orderUtils';
import { printDispatchPackPdf } from '../lib/invoicePdf';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import UrgentActionStrip from '../components/ui/UrgentActionStrip';
import StatusBadge from '../components/ui/StatusBadge';
import ShippingSettings from './ShippingSettings';
import ShippingReports from './ShippingReports';

const TABS = [
  { id: 'shipments', label: 'Active Shipments', icon: Truck },
  { id: 'settings', label: 'Warehouse & Settings', icon: Settings2 },
  { id: 'reports', label: 'Courier SLA Reports', icon: BarChart3 },
];

function classifyShipment(s) {
  const txt = `${s?.internal_status || ''} ${s?.velocity_status || ''}`.toLowerCase();
  if (txt.includes('rto')) return 'rto';
  if (txt.includes('ndr') || txt.includes('exception') || txt.includes('fail')) return 'ndr';
  if (txt.includes('deliver')) return 'delivered';
  if (txt.includes('cancel')) return 'cancelled';
  return 'in_transit';
}

function getShipmentTone(category) {
  switch (category) {
    case 'delivered':
      return 'success';
    case 'ndr':
    case 'rto':
      return 'danger';
    case 'cancelled':
      return 'neutral';
    default:
      return 'info';
  }
}

export default function ShippingHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawTab = searchParams.get('tab');
  const activeTab =
    rawTab === 'settings' ? 'settings' : rawTab === 'reports' ? 'reports' : 'shipments';

  const [shipments, setShipments] = useState([]);
  const [readyOrders, setReadyOrders] = useState([]);
  const [ordersMap, setOrdersMap] = useState({});
  const [storeSettings, setStoreSettings] = useState({});
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedOrderIds, setSelectedOrderIds] = useState([]);
  const [busyId, setBusyId] = useState(null);
  const [bulkShipping, setBulkShipping] = useState(false);

  const loadShipmentsData = useCallback(async () => {
    setLoading(true);
    try {
      const [shipmentsRes, ordersRes, settingsRes] = await Promise.all([
        apiClient.get('/shipments'),
        apiClient.get('/orders', { limit: 100 }),
        supabase.from('store_settings').select('*').eq('id', 'default').maybeSingle(),
      ]);

      const shipmentRows = Array.isArray(shipmentsRes?.data) ? shipmentsRes.data : [];
      const orderRows = Array.isArray(ordersRes?.data) ? ordersRes.data : [];

      const byId = {};
      for (const o of orderRows) {
        byId[o.id] = o;
      }
      setOrdersMap(byId);

      const shippedOrderIds = new Set(shipmentRows.map((s) => s.order_id));
      const paidUnshipped = orderRows.filter(
        (o) => o.status === 'Paid' && !shippedOrderIds.has(o.id)
      );

      setShipments(
        [...shipmentRows].sort(
          (a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)
        )
      );
      setReadyOrders(paidUnshipped);
      if (!settingsRes.error && settingsRes.data) {
        setStoreSettings(settingsRes.data);
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load shipments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab !== 'shipments') return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadShipmentsData();
    });
    return () => {
      cancelled = true;
    };
  }, [activeTab, loadShipmentsData]);

  const handleTabChange = (tabId) => {
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const handleSyncTracking = async (shipment) => {
    try {
      setBusyId(shipment.id);
      await apiClient.post(`/shipments/${shipment.id}/sync`, {});
      toast.success(`Synced tracking for AWB ${shipment.awb_code || shortId(shipment.order_id)}`);
      loadShipmentsData();
    } catch (err) {
      toast.error(err.message || 'Failed to sync tracking');
    } finally {
      setBusyId(null);
    }
  };

  const handleOneClickShipOrder = async (order) => {
    try {
      setBusyId(order.id);
      let shipment = null;
      let invoice = null;

      try {
        const res = await apiClient.post(`/orders/${order.id}/one-click-ship`, {});
        shipment = res?.data?.shipment || res?.shipment || res?.data || null;
        invoice = res?.data?.invoice || res?.invoice || null;
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const res2 = await apiClient.post(`/orders/${order.id}/create-shipment`, {
            creation_type: 'orchestration',
          });
          shipment = res2?.data || null;
        } else {
          throw err;
        }
      }

      printDispatchPackPdf(order, shipment, invoice, storeSettings);
      toast.success(`Shipped #${shortId(order.id)} & printed label`);
      loadShipmentsData();
    } catch (err) {
      toast.error(err.message || '1-Click Ship failed');
    } finally {
      setBusyId(null);
    }
  };

  const handleBulkShipSelected = async () => {
    if (selectedOrderIds.length === 0) return;
    try {
      setBulkShipping(true);
      let succeeded = 0;
      let failed = 0;

      for (const orderId of selectedOrderIds) {
        try {
          let shipment = null;
          try {
            const res = await apiClient.post(`/orders/${orderId}/one-click-ship`, {});
            shipment = res?.data?.shipment || res?.shipment || res?.data || null;
          } catch (err) {
            if (err.status === 404 || err.status === 0) {
              const res2 = await apiClient.post(`/orders/${orderId}/create-shipment`, {
                creation_type: 'orchestration',
              });
              shipment = res2?.data || null;
            } else {
              throw err;
            }
          }
          const order = ordersMap[orderId];
          if (order) {
            printDispatchPackPdf(order, shipment, null, storeSettings);
          }
          succeeded += 1;
        } catch {
          failed += 1;
        }
      }

      if (succeeded > 0) {
        toast.success(`Bulk shipped ${succeeded} order${succeeded === 1 ? '' : 's'}`);
      }
      if (failed > 0) {
        toast.error(`${failed} order${failed === 1 ? '' : 's'} failed to ship`);
      }
      setSelectedOrderIds([]);
      loadShipmentsData();
    } finally {
      setBulkShipping(false);
    }
  };

  const handlePrintLabel = (shipment) => {
    if (shipment.label_url) {
      window.open(shipment.label_url, '_blank', 'noopener,noreferrer');
      return;
    }
    const order = ordersMap[shipment.order_id];
    if (order) {
      printDispatchPackPdf(order, shipment, null, storeSettings);
      toast.success('Dispatch pack & invoice downloaded');
    } else {
      toast.error('No courier label URL available yet — try Sync Tracking');
    }
  };

  const metrics = useMemo(() => {
    let inTransit = 0;
    let ndr = 0;
    let rto = 0;
    for (const s of shipments) {
      const cat = classifyShipment(s);
      if (cat === 'in_transit') inTransit += 1;
      else if (cat === 'ndr') ndr += 1;
      else if (cat === 'rto') rto += 1;
    }
    return {
      readyToPack: readyOrders.length,
      inTransit,
      ndr,
      rto,
    };
  }, [shipments, readyOrders]);

  const filteredShipments = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return shipments.filter((s) => {
      const cat = classifyShipment(s);
      if (statusFilter === 'in_transit' && cat !== 'in_transit') return false;
      if (statusFilter === 'delivered' && cat !== 'delivered') return false;
      if (statusFilter === 'exceptions' && cat !== 'ndr' && cat !== 'rto') return false;

      if (!q) return true;
      const order = ordersMap[s.order_id];
      const cust = getCustomerInfo(order);
      return (
        String(s.order_id || '').toLowerCase().includes(q) ||
        String(s.awb_code || '').toLowerCase().includes(q) ||
        String(s.courier_name || '').toLowerCase().includes(q) ||
        cust.name.toLowerCase().includes(q)
      );
    });
  }, [shipments, statusFilter, searchTerm, ordersMap]);

  const slaExceptionItems = [
    {
      id: 'ready-pack',
      label: 'Ready-to-Pack Orders',
      description: 'Paid orders awaiting AWB generation',
      count: metrics.readyToPack,
      urgency: 'urgent',
      icon: Package,
      onClick: () => {
        handleTabChange('shipments');
        setStatusFilter('ready');
      },
    },
    {
      id: 'ndr',
      label: 'NDR / Delivery Exceptions',
      description: 'Failed delivery attempts needing action',
      count: metrics.ndr,
      urgency: 'urgent',
      icon: AlertTriangle,
      onClick: () => {
        handleTabChange('shipments');
        setStatusFilter('exceptions');
      },
    },
    {
      id: 'rto',
      label: 'RTO Returning',
      description: 'Shipments returning to origin warehouse',
      count: metrics.rto,
      urgency: 'pending',
      icon: RotateCcw,
      onClick: () => {
        handleTabChange('shipments');
        setStatusFilter('exceptions');
      },
    },
    {
      id: 'transit',
      label: 'Active In-Transit',
      description: 'Live Velocity dispatches on the road',
      count: metrics.inTransit,
      urgency: 'transit',
      icon: Truck,
      onClick: () => {
        handleTabChange('shipments');
        setStatusFilter('in_transit');
      },
    },
  ];

  const allReadySelected =
    readyOrders.length > 0 && readyOrders.every((o) => selectedOrderIds.includes(o.id));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shipping & Logistics"
        subtitle="1-Click Velocity dispatch, live AWB tracking, warehouses, and courier SLA metrics."
        icon={Truck}
        actions={
          activeTab === 'shipments' && (
            <button
              type="button"
              onClick={loadShipmentsData}
              className="sw-btn-secondary"
              title="Refresh shipments"
            >
              <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          )
        }
      />

      {/* Tier 1: SLA / RTO / NDR Exception Strip */}
      <UrgentActionStrip title="Tier 1 · Fulfillment & Courier Exceptions" items={slaExceptionItems} />

      <TabsBar tabs={TABS} activeTab={activeTab} onChange={handleTabChange} />

      {activeTab === 'shipments' && (
        <div className="space-y-6">
          {/* Ready-to-Pack Bulk 1-Click Ship Queue */}
          {(statusFilter === 'all' || statusFilter === 'ready') && readyOrders.length > 0 && (
            <div className="sw-card overflow-hidden border-[#fde68a]">
              <div className="px-5 py-3.5 bg-[#fef6e7]/80 border-b border-[#fde68a] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Package className="w-4 h-4 text-[#d97706]" />
                  <h3 className="text-sm font-bold text-[#112018]">
                    Ready-to-Pack Paid Orders ({readyOrders.length})
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBulkShipSelected}
                    disabled={selectedOrderIds.length === 0 || bulkShipping}
                    className="inline-flex items-center gap-1.5 bg-[#0a5a32] hover:bg-[#084727] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40 transition-colors"
                  >
                    <Zap className="w-3.5 h-3.5 text-[#e8a83a]" />
                    {bulkShipping
                      ? 'Shipping Selected…'
                      : `Bulk 1-Click Ship (${selectedOrderIds.length})`}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                    <tr>
                      <th className="pl-5 pr-2 py-3 w-10">
                        <input
                          type="checkbox"
                          checked={allReadySelected}
                          onChange={() =>
                            setSelectedOrderIds(allReadySelected ? [] : readyOrders.map((o) => o.id))
                          }
                          aria-label="Select all ready-to-pack orders"
                          className="w-4 h-4 rounded accent-[#0a5a32]"
                        />
                      </th>
                      <th className="px-4 py-3">Order</th>
                      <th className="px-4 py-3">Customer</th>
                      <th className="px-4 py-3">Destination</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-5 py-3 text-right">1-Click Dispatch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e1ebe4]">
                    {readyOrders.map((order) => {
                      const cust = getCustomerInfo(order);
                      const addr = order.shipping_address || order.shipping_details || {};
                      const checked = selectedOrderIds.includes(order.id);
                      return (
                        <tr key={order.id} className="hover:bg-[#f6f8f6]/80">
                          <td className="pl-5 pr-2 py-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setSelectedOrderIds((prev) =>
                                  prev.includes(order.id)
                                    ? prev.filter((id) => id !== order.id)
                                    : [...prev, order.id]
                                )
                              }
                              aria-label={`Select order ${shortId(order.id)}`}
                              className="w-4 h-4 rounded accent-[#0a5a32]"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => navigate(`/orders?order=${order.id}`)}
                              className="font-mono font-bold text-[#0a5a32] hover:underline"
                            >
                              #{shortId(order.id)}
                            </button>
                            <p className="text-xs text-[#52645a]">
                              {formatDateSafe(order.created_at, 'dd MMM, hh:mm a')}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#112018]">{cust.name}</p>
                            <p className="text-xs text-[#52645a]">{cust.phone || '—'}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-[#52645a]">
                            {[addr.city, addr.state, addr.zip || addr.pin_code].filter(Boolean).join(', ') || '—'}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-[#112018]">
                            {formatINR(order.total)}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleOneClickShipOrder(order)}
                              disabled={busyId === order.id}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0a5a32] hover:bg-[#084727] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              {busyId === order.id ? 'Shipping…' : 'Ship & Print'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Active Shipments Table */}
          {statusFilter !== 'ready' && (
            <div className="sw-card overflow-hidden">
              <div className="p-4 border-b border-[#e1ebe4] bg-[#f6f8f6] flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search AWB, order ID, courier, or customer…"
                    className="sw-input w-full pl-9 pr-3 py-2"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'in_transit', label: 'In Transit' },
                    { id: 'delivered', label: 'Delivered' },
                    { id: 'exceptions', label: 'NDR / RTO' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setStatusFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        statusFilter === f.id
                          ? 'bg-[#0a5a32] text-white border-[#0a5a32]'
                          : 'bg-white text-[#52645a] border-[#e1ebe4] hover:bg-[#eaf3ee] hover:text-[#0a5a32]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                    <tr>
                      <th className="px-5 py-3.5">Order</th>
                      <th className="px-4 py-3.5">AWB Code</th>
                      <th className="px-4 py-3.5">Courier</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5">Last Synced</th>
                      <th className="px-5 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e1ebe4]">
                    {loading ? (
                      <tr>
                        <td colSpan="6" className="p-10 text-center text-[#52645a]">
                          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0a5a32]" />
                          Loading shipments…
                        </td>
                      </tr>
                    ) : filteredShipments.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="p-10 text-center text-[#52645a]">
                          <CheckCircle2 className="w-7 h-7 mx-auto mb-2 text-[#0a5a32]/50" />
                          No shipments match this view.
                        </td>
                      </tr>
                    ) : (
                      filteredShipments.map((s) => {
                        const order = ordersMap[s.order_id];
                        const cust = getCustomerInfo(order);
                        const cat = classifyShipment(s);
                        return (
                          <tr key={s.id} className="hover:bg-[#f6f8f6]/70">
                            <td className="px-5 py-3.5">
                              <button
                                type="button"
                                onClick={() => navigate(`/orders?order=${s.order_id}`)}
                                className="font-mono font-bold text-[#0a5a32] hover:underline"
                              >
                                #{shortId(s.order_id)}
                              </button>
                              <p className="text-xs text-[#52645a] truncate max-w-[160px]">
                                {cust.name}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              {s.awb_code ? (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (await copyToClipboard(s.awb_code)) {
                                      toast.success('AWB copied');
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#f6f8f6] border border-[#e1ebe4] hover:border-[#0a5a32] font-mono text-xs font-semibold text-[#112018]"
                                >
                                  <span>{s.awb_code}</span>
                                  <Copy className="w-3 h-3 text-[#52645a]" />
                                </button>
                              ) : (
                                <span className="text-xs text-[#52645a]">Pending AWB</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5 text-sm font-medium text-[#112018]">
                              {s.courier_name || 'Velocity'}
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusBadge
                                tone={getShipmentTone(cat)}
                                label={s.velocity_status || s.internal_status || 'Created'}
                                dot
                              />
                            </td>
                            <td className="px-4 py-3.5 text-xs text-[#52645a]">
                              {formatDateSafe(s.last_synced_at || s.updated_at || s.created_at, 'dd MMM, hh:mm a')}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSyncTracking(s)}
                                  disabled={busyId === s.id}
                                  className="sw-btn-secondary text-xs py-1.5 px-2.5"
                                  title="Sync Tracking"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 text-[#0a5a32] ${busyId === s.id ? 'animate-spin' : ''}`} />
                                  Sync
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handlePrintLabel(s)}
                                  className="sw-btn-secondary text-xs py-1.5 px-2.5"
                                  title="Print Label / Pack"
                                >
                                  {s.label_url ? (
                                    <ExternalLink className="w-3.5 h-3.5 text-[#0a5a32]" />
                                  ) : (
                                    <Printer className="w-3.5 h-3.5 text-[#0a5a32]" />
                                  )}
                                  Label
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
          )}
        </div>
      )}

      {activeTab === 'settings' && <ShippingSettings embedded />}
      {activeTab === 'reports' && <ShippingReports embedded />}
    </div>
  );
}
