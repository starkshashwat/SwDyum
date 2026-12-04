import { useState, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  CheckCircle2,
  MessageCircle,
  Package,
  Edit,
  RefreshCw,
  AlertCircle,
  Truck,
  CreditCard,
  MapPin,
  Clock,
  Ban,
  Printer,
  FileText,
  Zap,
  Tag,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase } from '../../lib/supabase';
import { apiClient } from '../../lib/apiClient';
import {
  getOrderStatusColor,
  getPaymentStatusColor,
  getCustomerInfo,
  getItemCount,
  formatINR,
  copyToClipboard,
  shortId,
  formatPhone,
  formatDateSafe,
} from '../../lib/orderUtils';
import {
  generateGstInvoicePdf,
  printDispatchPackPdf,
  buildInvoiceFromOrder,
} from '../../lib/invoicePdf';
import SlideOverSheet from '../../components/ui/SlideOverSheet';
import TagPicker from '../../components/ui/TagPicker';
import ShipmentPanel from './ShipmentPanel';
import OrderEditModal from './OrderEditModal';

const FULFILLMENT_STEPS = [
  { id: 'paid', label: 'Paid', sublabel: 'Payment Confirmed' },
  { id: 'awb', label: 'AWB Ready', sublabel: 'Label & Manifest' },
  { id: 'shipped', label: 'Shipped', sublabel: 'In Transit' },
  { id: 'delivered', label: 'Delivered', sublabel: 'Completed' },
];

function CopyChip({ value, label }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = async (e) => {
    e.stopPropagation();
    if (!value) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(true);
      toast.success(label ? `${label} copied` : 'Copied');
      setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#52645a] hover:text-[#112018] bg-white border border-[#e1ebe4] hover:border-[#b9d1c2] px-2.5 py-1.5 rounded-lg transition-colors"
    >
      {copied ? <CheckCircle2 className="w-3.5 h-3.5 text-[#0a5a32]" /> : <Copy className="w-3.5 h-3.5" />}
      {label && <span>{copied ? 'Copied' : label}</span>}
    </button>
  );
}

function FulfillmentProgressBar({ order, shipment }) {
  if (!order) return null;
  const status = order.status || 'Pending';
  const isClosed = ['Cancelled', 'Failed', 'Refunded'].includes(status);

  if (isClosed) {
    return (
      <div className="bg-red-50/80 border border-red-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Ban className="w-4 h-4 text-[#dc2626] shrink-0" />
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#dc2626]">
              Order {status}
            </p>
            <p className="text-xs text-red-700">
              Fulfillment halted — stock and payment records adjusted.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const paidDone =
    order.payment_status === 'Paid' ||
    ['Paid', 'Processing', 'Shipped', 'Delivered'].includes(status);
  const awbDone =
    Boolean(shipment?.awb_code || order.tracking_number) ||
    ['Processing', 'Shipped', 'Delivered'].includes(status);
  const shippedDone = ['Shipped', 'Delivered'].includes(status);
  const deliveredDone = status === 'Delivered';

  const completedFlags = [paidDone, awbDone, shippedDone, deliveredDone];
  const currentStepIdx = completedFlags.lastIndexOf(true);

  return (
    <div className="bg-white rounded-xl border border-[#e1ebe4] p-4">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#52645a]">
          Fulfillment Pipeline
        </span>
        {(shipment?.awb_code || order.tracking_number) && (
          <span className="text-xs font-mono font-semibold text-[#0a5a32] bg-[#eaf3ee] border border-[#cbe0d3] px-2 py-0.5 rounded-md">
            AWB: {shipment?.awb_code || order.tracking_number}
          </span>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2">
        {FULFILLMENT_STEPS.map((step, idx) => {
          const done = completedFlags[idx];
          const isCurrent = idx === currentStepIdx + 1 || (idx === 3 && deliveredDone);
          return (
            <div key={step.id} className="relative">
              <div
                className={`h-1.5 rounded-full mb-2 transition-colors ${
                  done
                    ? 'bg-[#0a5a32]'
                    : isCurrent
                      ? 'bg-[#e8a83a]'
                      : 'bg-[#e1ebe4]'
                }`}
              />
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                    done
                      ? 'bg-[#0a5a32] text-white'
                      : isCurrent
                        ? 'bg-[#fef6e7] text-[#92400e] border border-[#e8a83a]'
                        : 'bg-[#f0f5f1] text-[#52645a]'
                  }`}
                >
                  {done ? '✓' : idx + 1}
                </span>
                <span
                  className={`text-xs font-semibold truncate ${
                    done ? 'text-[#112018]' : isCurrent ? 'text-[#92400e]' : 'text-[#52645a]'
                  }`}
                >
                  {step.label}
                </span>
              </div>
              <p className="text-[10px] text-[#52645a] truncate pl-5.5 mt-0.5">{step.sublabel}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function OrderDrawer({ orderId, onClose, onOrderUpdated }) {
  const [order, setOrder] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [storeSettings, setStoreSettings] = useState({});
  const [timelineRows, setTimelineRows] = useState([]);

  const [availableTags, setAvailableTags] = useState([]);
  const [selectedTagIds, setSelectedTagIds] = useState([]);
  const [tagsBusy, setTagsBusy] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [oneClickBusy, setOneClickBusy] = useState(false);
  const [adminNote, setAdminNote] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const refreshDetails = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;

    async function loadDetails() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      setError('');

      try {
        const [orderRes, timelineRes, shipmentRes, invoiceRes, settingsRes, assignedTagsRes] =
          await Promise.all([
            supabase.from('orders').select('*, order_items(*)').eq('id', orderId).single(),
            supabase
              .from('order_timeline')
              .select('*')
              .eq('order_id', orderId)
              .order('created_at', { ascending: false }),
            supabase
              .from('shipments')
              .select('*')
              .eq('order_id', orderId)
              .order('created_at', { ascending: false })
              .limit(1),
            supabase.from('invoices').select('*').eq('order_id', orderId).maybeSingle(),
            supabase.from('store_settings').select('*').eq('id', 'default').maybeSingle(),
            supabase
              .from('entity_tag_assignments')
              .select('tag_id')
              .eq('entity_type', 'order')
              .eq('entity_id', orderId),
          ]);

        if (cancelled) return;
        if (orderRes.error) throw orderRes.error;

        setOrder(orderRes.data || null);
        setTimelineRows(timelineRes.error ? [] : timelineRes.data || []);
        setShipment(!shipmentRes.error && shipmentRes.data?.length ? shipmentRes.data[0] : null);
        setInvoice(!invoiceRes.error && invoiceRes.data ? invoiceRes.data : null);
        setStoreSettings(!settingsRes.error && settingsRes.data ? settingsRes.data : {});
        setSelectedTagIds(
          !assignedTagsRes.error && Array.isArray(assignedTagsRes.data)
            ? assignedTagsRes.data.map((r) => r.tag_id)
            : []
        );

        // Fetch universal tags via backend API with Supabase fallback
        try {
          const tagsRes = await apiClient.get('/settings/tags');
          if (!cancelled) {
            setAvailableTags(Array.isArray(tagsRes?.data) ? tagsRes.data : []);
          }
        } catch {
          const { data: fallbackTags } = await supabase
            .from('customer_tags')
            .select('*')
            .order('name', { ascending: true });
          if (!cancelled && Array.isArray(fallbackTags)) {
            setAvailableTags(fallbackTags);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load order details.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadDetails();
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadKey]);

  const handleStatusUpdate = async (newStatus, customNote = null) => {
    if (!order) return;
    try {
      setSaving(true);
      await apiClient.patch(`/orders/${order.id}`, {
        status: newStatus,
        tracking_entry: {
          status: newStatus,
          note: customNote || `Status changed to ${newStatus} by admin`,
        },
      });
      toast.success(customNote ? 'Note saved to timeline' : `Order marked as ${newStatus}`);
      refreshDetails();
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      toast.error(err.message || 'Failed to update order');
    } finally {
      setSaving(false);
    }
  };

  const handleOneClickShip = async () => {
    if (!order) return;
    try {
      setOneClickBusy(true);
      let nextShipment = shipment;
      let nextInvoice = invoice;
      let usedFallbackMessage = null;

      try {
        const res = await apiClient.post(`/orders/${order.id}/one-click-ship`, {});
        nextShipment = res?.data?.shipment || res?.shipment || res?.data || nextShipment;
        nextInvoice = res?.data?.invoice || res?.invoice || nextInvoice;
        if (res?.message && !nextShipment?.awb_code) {
          usedFallbackMessage = res.message;
        }
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          try {
            const shipRes = await apiClient.post(`/orders/${order.id}/create-shipment`, {
              creation_type: 'orchestration',
            });
            nextShipment = shipRes?.data || nextShipment;
          } catch (shipErr) {
            usedFallbackMessage = shipErr.message || 'Shipment endpoint unavailable — printing pack slip';
          }
        } else {
          usedFallbackMessage = err.message || 'Partial ship response — printing pack slip';
        }
      }

      if (!nextInvoice) {
        nextInvoice = buildInvoiceFromOrder(order, storeSettings);
      }

      printDispatchPackPdf(order, nextShipment, nextInvoice, storeSettings);
      if (usedFallbackMessage) {
        toast(usedFallbackMessage, { icon: '⚠️' });
      } else {
        toast.success(`Shipped #${shortId(order.id)} & printed dispatch pack`);
      }
      refreshDetails();
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      toast.error(err.message || '1-Click Ship failed');
    } finally {
      setOneClickBusy(false);
    }
  };

  const handleDownloadGstInvoice = () => {
    if (!order) return;
    const invObj = invoice || buildInvoiceFromOrder(order, storeSettings);
    generateGstInvoicePdf(invObj, storeSettings);
    toast.success(`Downloaded GST invoice ${invObj.invoice_number}`);
  };

  const handlePrintDispatchSlip = () => {
    if (!order) return;
    const invObj = invoice || buildInvoiceFromOrder(order, storeSettings);
    printDispatchPackPdf(order, shipment, invObj, storeSettings);
    toast.success(`Generated dispatch pack for #${shortId(order.id)}`);
  };

  const handleTagsChange = async (nextTagIds) => {
    if (!order) return;
    const prevSet = new Set(selectedTagIds.map(String));
    const nextSet = new Set(nextTagIds.map(String));
    const added = nextTagIds.filter((id) => !prevSet.has(String(id)));
    const removed = selectedTagIds.filter((id) => !nextSet.has(String(id)));

    setSelectedTagIds(nextTagIds);
    setTagsBusy(true);
    try {
      for (const tagId of added) {
        try {
          await apiClient.post(`/contacts/order/${order.id}/tags`, { tag_id: tagId });
        } catch (err) {
          if (err.status === 404 || err.status === 0) {
            await supabase
              .from('entity_tag_assignments')
              .upsert(
                { tag_id: tagId, entity_type: 'order', entity_id: order.id, source: 'manual' },
                { onConflict: 'tag_id,entity_type,entity_id' }
              );
          } else {
            throw err;
          }
        }
      }

      for (const tagId of removed) {
        try {
          await apiClient.delete(`/contacts/order/${order.id}/tags/${tagId}`);
        } catch (err) {
          if (err.status === 404 || err.status === 0) {
            await supabase
              .from('entity_tag_assignments')
              .delete()
              .eq('entity_type', 'order')
              .eq('entity_id', order.id)
              .eq('tag_id', tagId);
          } else {
            throw err;
          }
        }
      }
      if (onOrderUpdated) onOrderUpdated();
    } catch (err) {
      toast.error(err.message || 'Failed to update order tags');
      setSelectedTagIds(selectedTagIds);
    } finally {
      setTagsBusy(false);
    }
  };

  const handleCreateTag = async (name, color) => {
    try {
      let created = null;
      try {
        const res = await apiClient.post('/settings/tags', { name, color, category: 'order' });
        created = res?.data || res;
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const { data, error: insErr } = await supabase
            .from('customer_tags')
            .insert([{ name, color, category: 'order' }])
            .select()
            .single();
          if (insErr) throw insErr;
          created = data;
        } else {
          throw err;
        }
      }
      if (created?.id) {
        setAvailableTags((prev) => [...prev, created]);
        toast.success(`Tag "${created.name}" created`);
      }
      return created;
    } catch (err) {
      toast.error(err.message || 'Failed to create tag');
      return null;
    }
  };

  const handleCancelOrder = async () => {
    if (!order) return;
    if (!confirm(`Cancel order #${shortId(order.id)}? This will also restore inventory if paid.`)) return;
    await handleStatusUpdate('Cancelled', 'Order cancelled by admin');
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!adminNote.trim() || !order) return;
    await handleStatusUpdate(order.status, `Note: ${adminNote.trim()}`);
    setAdminNote('');
  };

  const mergedTimeline = useMemo(() => {
    const fromTable = (timelineRows || []).map((row) => ({
      id: `tl-${row.id || row.created_at}`,
      title: row.event || 'Update',
      note: row.note || '',
      timestamp: row.created_at || null,
    }));

    const fromHistory = Array.isArray(order?.tracking_history)
      ? order.tracking_history.map((entry, idx) => ({
          id: `hist-${idx}-${entry.date || entry.timestamp || ''}`,
          title: entry.status || 'Status Update',
          note: entry.note || '',
          timestamp: entry.date || entry.timestamp || null,
        }))
      : [];

    return [...fromTable, ...fromHistory].sort((a, b) => {
      const tA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return (Number.isNaN(tB) ? 0 : tB) - (Number.isNaN(tA) ? 0 : tA);
    });
  }, [timelineRows, order]);

  const items = useMemo(() => {
    if (!order) return [];
    if (Array.isArray(order.order_items) && order.order_items.length > 0) {
      return order.order_items;
    }
    return Array.isArray(order.items) ? order.items : [];
  }, [order]);

  const customer = getCustomerInfo(order);
  const shipping = order?.shipping_address || order?.shipping_details || {};
  const addressLine =
    shipping.address ||
    [shipping.address_line1, shipping.address_line2, shipping.house_number, shipping.street]
      .filter(Boolean)
      .join(', ');
  const cityStateZip = [shipping.city, shipping.state, shipping.zip || shipping.pin_code]
    .filter(Boolean)
    .join(', ');
  const fullAddressCopy = [
    shipping.name || customer.name,
    addressLine,
    cityStateZip,
    shipping.country || 'India',
    shipping.phone || customer.phone ? `Phone: ${shipping.phone || customer.phone}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const isCancellable =
    order && !['Delivered', 'Cancelled', 'Failed', 'Refunded'].includes(order.status);

  const subtotalVal = order?.subtotal ?? order?.total_amount ?? order?.sub_total ?? order?.total ?? 0;
  const discountVal = Number(order?.discount ?? order?.discount_amount ?? 0);
  const shippingVal = Number(order?.shipping_cost ?? 0);
  const taxVal = Number(order?.tax ?? 0);

  const headerBadges = order ? (
    <div className="flex items-center gap-1.5">
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${getPaymentStatusColor(order.payment_status || 'Pending')}`}>
        {order.payment_status || 'Pending'}
      </span>
      <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${getOrderStatusColor(order.status || 'Pending')}`}>
        {order.status || 'Pending'}
      </span>
    </div>
  ) : null;

  return (
    <>
      <SlideOverSheet
        open={Boolean(orderId)}
        onClose={onClose}
        title={`Order #${shortId(orderId)}`}
        subtitle={
          order
            ? `${formatDateSafe(order.created_at, "dd MMM yyyy 'at' hh:mm a")} · ${customer.name}`
            : 'Loading order…'
        }
        badge={headerBadges}
        widthClass="max-w-2xl"
        expandedWidthClass="max-w-5xl"
        headerActions={order ? <CopyChip value={order.id} label="ID" /> : null}
        footer={
          order && !loading ? (
            <div className="w-full flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isCancellable && (
                  <button
                    type="button"
                    onClick={handleCancelOrder}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 bg-red-50 border border-red-200 hover:bg-red-100 text-red-700 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50 transition-colors"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Cancel Order
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadGstInvoice}
                  className="sw-btn-secondary text-xs py-1.5 px-3"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0a5a32]" />
                  GST Invoice
                </button>
                <button
                  type="button"
                  onClick={handlePrintDispatchSlip}
                  className="sw-btn-secondary text-xs py-1.5 px-3"
                >
                  <Printer className="w-3.5 h-3.5 text-[#0a5a32]" />
                  Dispatch Slip
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="sw-btn-primary text-xs py-1.5 px-4"
                >
                  Done
                </button>
              </div>
            </div>
          ) : null
        }
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center py-20 text-[#52645a]">
            <RefreshCw className="w-7 h-7 animate-spin mb-3 text-[#0a5a32]" />
            <p className="text-sm font-medium">Loading order details…</p>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 rounded-xl p-6 text-center text-red-700 text-sm font-medium flex flex-col items-center gap-2">
            <AlertCircle className="w-6 h-6" />
            <p>{error}</p>
          </div>
        ) : !order ? (
          <div className="bg-white border border-[#e1ebe4] rounded-xl p-8 text-center text-[#52645a] text-sm">
            Order not found.
          </div>
        ) : (
          <div className="space-y-5">
            {/* 4-Step Visual Fulfillment Bar */}
            <FulfillmentProgressBar order={order} shipment={shipment} />

            {/* Prominent Action Bar */}
            <div className="bg-white rounded-xl border border-[#e1ebe4] p-3.5 flex flex-wrap items-center gap-2">
              {order.status === 'Paid' && (
                <button
                  type="button"
                  onClick={handleOneClickShip}
                  disabled={oneClickBusy}
                  className="inline-flex items-center gap-2 bg-[#0a5a32] hover:bg-[#084727] text-white px-4 py-2 rounded-lg text-xs font-bold shadow-sm disabled:opacity-50 transition-colors"
                >
                  <Zap className="w-4 h-4 text-[#e8a83a]" />
                  {oneClickBusy ? 'Shipping & Printing…' : 'Ship & Print Pack Slip'}
                </button>
              )}

              {order.status === 'Shipped' && (
                <button
                  type="button"
                  onClick={() => handleStatusUpdate('Delivered')}
                  disabled={saving}
                  className="inline-flex items-center gap-2 bg-[#0a5a32] hover:bg-[#084727] text-white px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Mark Delivered
                </button>
              )}

              {order.payment_status === 'Pending' &&
                !['Cancelled', 'Failed', 'Refunded'].includes(order.status) && (
                  <a
                    href={
                      formatPhone(customer.phone)
                        ? `https://wa.me/${formatPhone(customer.phone)}?text=${encodeURIComponent(
                            `Hi ${customer.name}, your payment for Swadyum order #${shortId(order.id)} is pending. Complete it to confirm your order!`
                          )}`
                        : undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                    onClick={(e) => {
                      if (!formatPhone(customer.phone)) {
                        e.preventDefault();
                        toast.error('Customer phone number missing');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 bg-[#e8a83a] hover:bg-[#d99726] text-[#112018] px-3.5 py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Payment Reminder
                  </a>
                )}

              <button
                type="button"
                onClick={handleDownloadGstInvoice}
                className="sw-btn-secondary text-xs py-2 px-3"
              >
                <FileText className="w-3.5 h-3.5 text-[#0a5a32]" />
                Download GST Invoice
              </button>

              <button
                type="button"
                onClick={handlePrintDispatchSlip}
                className="sw-btn-secondary text-xs py-2 px-3"
              >
                <Printer className="w-3.5 h-3.5 text-[#0a5a32]" />
                Print Dispatch Slip
              </button>

              {customer.phone && (
                <Link
                  to={`/inbox?phone=${encodeURIComponent(customer.phone)}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 bg-[#eaf3ee] border border-[#cbe0d3] hover:bg-[#dcece3] text-[#0a5a32] px-3 py-2 rounded-lg text-xs font-semibold transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp Customer
                </Link>
              )}
            </div>

            {(order.payment_status || '').toLowerCase() === 'failed' && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-red-800">Payment Failed</p>
                  <p className="text-xs text-red-700 mt-0.5">
                    The customer did not complete the checkout payment.
                  </p>
                </div>
              </div>
            )}

            {/* Order Tags */}
            <div className="bg-white rounded-xl border border-[#e1ebe4] p-4">
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#52645a] flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#0a5a32]" />
                  Order Tags
                </h3>
                {tagsBusy && <span className="text-[11px] text-[#52645a]">Saving…</span>}
              </div>
              <TagPicker
                availableTags={availableTags}
                selectedTagIds={selectedTagIds}
                onChange={handleTagsChange}
                onCreateTag={handleCreateTag}
                placeholder="Add order tag…"
                disabled={tagsBusy}
              />
            </div>

            {/* Customer & Shipping Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-[#e1ebe4] p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-[#112018] text-sm">Customer</h3>
                  <button
                    type="button"
                    onClick={() => setShowEditModal(true)}
                    className="text-xs text-[#0a5a32] hover:text-[#084727] font-semibold flex items-center gap-1 bg-[#eaf3ee] px-2.5 py-1 rounded-md transition-colors"
                  >
                    <Edit className="w-3 h-3" /> Edit
                  </button>
                </div>
                <div className="space-y-2 text-xs">
                  <div>
                    <p className="font-semibold text-[#112018] text-sm">{customer.name}</p>
                    <p className="text-[#52645a] mt-0.5">{getItemCount(order)} items ordered</p>
                  </div>
                  <div className="pt-2 border-t border-[#e1ebe4] space-y-2">
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-[#52645a] truncate">{customer.email || 'No email'}</span>
                      {customer.email && <CopyChip value={customer.email} />}
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-[#52645a] font-medium">{customer.phone || 'No phone'}</span>
                      {customer.phone && (
                        <div className="flex items-center gap-1.5">
                          <CopyChip value={customer.phone} />
                          <Link
                            to={`/inbox?phone=${encodeURIComponent(customer.phone)}`}
                            onClick={onClose}
                            className="text-[#0a5a32] hover:text-[#084727] bg-[#eaf3ee] p-1.5 rounded-lg border border-[#cbe0d3] transition-colors"
                            title="Open in Inbox"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                          </Link>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#e1ebe4] p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-[#112018] text-sm flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#0a5a32]" />
                    Shipping Address
                  </h3>
                  <CopyChip value={fullAddressCopy} />
                </div>
                <div className="text-xs text-[#52645a] leading-relaxed space-y-1">
                  <p className="font-semibold text-[#112018] text-sm">{shipping.name || customer.name}</p>
                  {addressLine && <p>{addressLine}</p>}
                  {cityStateZip && <p>{cityStateZip}</p>}
                  <p>{shipping.country || 'India'}</p>
                  {(shipping.phone || customer.phone) && (
                    <p className="pt-1 text-[#112018] font-medium">
                      Phone: {shipping.phone || customer.phone}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Order Items & Payment Breakdown */}
            <div className="bg-white rounded-xl border border-[#e1ebe4] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#e1ebe4] bg-[#f7faf8] flex items-center justify-between">
                <h3 className="font-semibold text-[#112018] text-sm flex items-center gap-2">
                  <Package className="w-4 h-4 text-[#0a5a32]" />
                  Order Items ({items.length})
                </h3>
                <span className="text-xs font-medium text-[#52645a]">{getItemCount(order)} total qty</span>
              </div>

              <div className="divide-y divide-[#e1ebe4]">
                {items.length === 0 ? (
                  <div className="p-5 text-sm text-[#52645a] text-center">
                    No line items recorded for this order.
                  </div>
                ) : (
                  items.map((item, i) => {
                    const name = item.product_name || item.name || item.title || 'Item';
                    const variant = item.weight_label || item.weight || item.variant || 'Default';
                    const unitPrice = item.unit_price ?? item.price ?? 0;
                    const qty = item.quantity ?? 1;
                    const totalPrice = item.total_price ?? item.total ?? Number(unitPrice) * Number(qty);
                    const imageUrl = item.product?.image_url || item.image_url || item.image;

                    return (
                      <div key={item.id || i} className="px-5 py-3.5 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 bg-[#eaf3ee] rounded-lg flex items-center justify-center border border-[#e1ebe4] shrink-0 overflow-hidden">
                            {imageUrl ? (
                              <img src={imageUrl} alt={name} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-5 h-5 text-[#0a5a32]" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#112018] text-sm truncate">{name}</p>
                            <p className="text-xs text-[#52645a] mt-0.5">
                              {variant} · {formatINR(unitPrice)} × {qty}
                            </p>
                          </div>
                        </div>
                        <span className="font-semibold text-[#112018] text-sm shrink-0">
                          {formatINR(totalPrice)}
                        </span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="bg-[#f7faf8] px-5 py-4 border-t border-[#e1ebe4] space-y-2 text-sm text-[#52645a]">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <CreditCard className="w-3.5 h-3.5 text-[#0a5a32]" />
                    Payment Method
                  </span>
                  <span className="font-medium text-[#112018]">
                    {order.payment_method || 'Online / Razorpay'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-medium text-[#112018]">{formatINR(subtotalVal)}</span>
                </div>
                {discountVal > 0 && (
                  <div className="flex justify-between text-[#0a5a32] font-medium">
                    <span>Discount {order.coupon_code ? `(${order.coupon_code})` : ''}</span>
                    <span>-{formatINR(discountVal)}</span>
                  </div>
                )}
                {shippingVal > 0 && (
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span className="font-medium text-[#112018]">{formatINR(shippingVal)}</span>
                  </div>
                )}
                {taxVal > 0 && (
                  <div className="flex justify-between">
                    <span>Tax</span>
                    <span className="font-medium text-[#112018]">{formatINR(taxVal)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center font-bold text-[#112018] text-base pt-2.5 border-t border-[#e1ebe4]">
                  <span>Total</span>
                  <span>{formatINR(order.total)}</span>
                </div>
              </div>
            </div>

            {/* Fulfillment / Velocity */}
            <div className="bg-white rounded-xl border border-[#e1ebe4] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#e1ebe4] bg-[#f7faf8] flex items-center gap-2">
                <Truck className="w-4 h-4 text-[#0a5a32]" />
                <h3 className="font-semibold text-[#112018] text-sm">Fulfillment & Shipment</h3>
              </div>
              <div className="p-5">
                <ShipmentPanel
                  order={order}
                  onUpdate={() => {
                    refreshDetails();
                    if (onOrderUpdated) onOrderUpdated();
                  }}
                />
              </div>
            </div>

            {/* Timeline + Admin Note */}
            <div className="bg-white rounded-xl border border-[#e1ebe4] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#e1ebe4] bg-[#f7faf8] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#0a5a32]" />
                <h3 className="font-semibold text-[#112018] text-sm">Order Timeline</h3>
              </div>
              <div className="p-5 space-y-5">
                {mergedTimeline.length > 0 ? (
                  <div className="relative space-y-4 before:absolute before:left-[9px] before:top-2 before:bottom-2 before:w-0.5 before:bg-[#e1ebe4]">
                    {mergedTimeline.map((entry, idx) => (
                      <div key={entry.id || idx} className="relative pl-7">
                        <div
                          className={`absolute left-0 top-1.5 w-[20px] h-[20px] rounded-full border-2 flex items-center justify-center bg-white ${
                            idx === 0 ? 'border-[#0a5a32]' : 'border-[#cbd8d0]'
                          }`}
                        >
                          <div
                            className={`w-2 h-2 rounded-full ${
                              idx === 0 ? 'bg-[#0a5a32]' : 'bg-[#94a89c]'
                            }`}
                          />
                        </div>
                        <div className="bg-[#f7faf8] p-3.5 rounded-xl border border-[#e1ebe4]">
                          <div className="flex justify-between items-start gap-2 mb-1">
                            <p className="text-sm font-semibold text-[#112018]">{entry.title}</p>
                            <span className="text-xs text-[#52645a] shrink-0">
                              {formatDateSafe(entry.timestamp, 'dd MMM, hh:mm a')}
                            </span>
                          </div>
                          {entry.note && (
                            <p className="text-xs text-[#52645a] leading-relaxed">{entry.note}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-[#52645a]">No timeline events recorded yet.</p>
                )}

                <form onSubmit={handleAddNote} className="pt-4 border-t border-[#e1ebe4]">
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      placeholder="Leave an internal admin note…"
                      value={adminNote}
                      onChange={(e) => setAdminNote(e.target.value)}
                      className="sw-input flex-1 px-3.5 py-2"
                    />
                    <button
                      type="submit"
                      disabled={!adminNote.trim() || saving}
                      className="sw-btn-primary whitespace-nowrap"
                    >
                      Post Note
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}
      </SlideOverSheet>

      {showEditModal && order && (
        <OrderEditModal
          order={order}
          onClose={() => setShowEditModal(false)}
          onSave={() => {
            refreshDetails();
            if (onOrderUpdated) onOrderUpdated();
          }}
        />
      )}
    </>
  );
}
