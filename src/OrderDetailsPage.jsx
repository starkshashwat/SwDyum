import { useState, useEffect } from 'react';
import './OrderDetailsPage.css';
import { supabase } from './supabaseClient';
import { getOrderTracking } from './lib/api/backendClient';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

function formatInr(amount) {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function OrderDetailsPage({ onNavigate, orderId, currentUser }) {
  const [order, setOrder] = useState(null);
  const [orderItems, setOrderItems] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [velocityTracking, setVelocityTracking] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const cleanOrderId = orderId.replace('order-details-', '');

  useEffect(() => {
    const fetchOrderDetails = async () => {
      setIsLoading(true);
      try {
        const { data: orderData, error: orderError } = await supabase
          .from('orders')
          .select('*')
          .eq('id', cleanOrderId)
          .single();

        if (orderError) throw orderError;

        if (currentUser && orderData.customer_id && orderData.customer_id !== currentUser.id) {
          throw new Error('Unauthorized');
        }

        setOrder(orderData);

        const { data: items } = await supabase
          .from('order_items')
          .select('*')
          .eq('order_id', cleanOrderId);

        setOrderItems(items || []);

        const { data: timelineData } = await supabase
          .from('order_timeline')
          .select('*')
          .eq('order_id', cleanOrderId)
          .order('created_at', { ascending: false });

        let mergedTimeline = [];
        if (timelineData && timelineData.length > 0) {
          mergedTimeline = timelineData.map((t) => ({
            status: t.status,
            description: t.description,
            timestamp: t.created_at,
          }));
        }

        if (orderData.tracking_history && orderData.tracking_history.length > 0) {
          const historyList = orderData.tracking_history.map((t) => ({
            status: t.status,
            description: t.note,
            timestamp: t.timestamp,
          }));
          mergedTimeline = [...mergedTimeline, ...historyList];
        }

        try {
          const vtRes = await getOrderTracking(cleanOrderId);
          if (vtRes?.data) {
            setVelocityTracking(vtRes.data);
            if (vtRes.data.timeline && vtRes.data.timeline.length > 0) {
              const vtTimeline = vtRes.data.timeline.map((t) => ({
                status: t.status,
                description: t.location,
                timestamp: t.timestamp,
                isVelocity: true,
              }));
              mergedTimeline = [...mergedTimeline, ...vtTimeline];
            }
          }
        } catch (vtErr) {
          console.error('Failed to fetch Velocity tracking', vtErr);
        }

        mergedTimeline.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        setTimeline(mergedTimeline);

        const { data: invoiceData } = await supabase
          .from('invoices')
          .select('*')
          .eq('order_id', cleanOrderId)
          .maybeSingle();

        setInvoice(invoiceData || null);
      } catch (e) {
        console.error('Error fetching order details:', e);
      } finally {
        setIsLoading(false);
      }
    };

    fetchOrderDetails();
  }, [cleanOrderId, currentUser]);

  const handleDownloadInvoice = () => {
    if (!order) return;
    const inv = invoice || {};
    const ship = inv.shipping_address || order.shipping_address || order.shipping_details || {};
    const bill = inv.billing_address || order.billing_details || ship || {};

    const lineItems =
      Array.isArray(inv.product_details) && inv.product_details.length > 0
        ? inv.product_details
        : orderItems.map((it) => ({
            name: it.product_name,
            variant: it.weight_label,
            sku: it.sku || '',
            quantity: it.quantity,
            unit_price: it.unit_price ?? it.price,
            discount: 0,
            final_price: it.final_price ?? it.total_price,
          }));

    const invNumber = inv.invoice_number || `INV-${cleanOrderId.slice(0, 8).toUpperCase()}`;
    const invDate = inv.invoice_date || order.created_at;
    const formattedDate = invDate
      ? new Date(invDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      : '—';
    const docTitle = inv.tax_mode === 'gst_tax_invoice' ? 'GST TAX INVOICE' : 'TAX INVOICE / BILL OF SUPPLY';
    const hsnCode = inv.hsn_code || '20019000';

    const subtotal = Number(inv.subtotal ?? order.subtotal ?? order.total ?? 0);
    const discount = Number(inv.discount ?? order.discount ?? 0);
    const shippingFee = Number(inv.shipping_charges ?? order.shipping_cost ?? 0);
    const cgst = Number(inv.cgst_amount ?? 0);
    const sgst = Number(inv.sgst_amount ?? 0);
    const igst = Number(inv.igst_amount ?? 0);
    const totalTax = Number(inv.tax ?? order.tax ?? cgst + sgst + igst);
    const grandTotal = Number(inv.grand_total ?? inv.total_amount ?? order.total ?? 0);

    const billAddressLine = [
      bill.address || [bill.house_number, bill.street, bill.address_line1, bill.address_line2].filter(Boolean).join(', '),
      bill.city,
      bill.state,
      bill.zip || bill.pin_code,
    ]
      .filter(Boolean)
      .join(', ');

    const shipAddressLine = [
      ship.address || [ship.house_number, ship.street, ship.address_line1, ship.address_line2].filter(Boolean).join(', '),
      ship.city,
      ship.state,
      ship.zip || ship.pin_code,
    ]
      .filter(Boolean)
      .join(', ');

    const itemsRowsHtml = lineItems
      .map(
        (item, index) => `
        <tr>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;color:#52645a;">${index + 1}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;">
            <strong style="color:#112018;">${escapeHtml(item.name || 'Product')}</strong>
            ${item.variant ? `<div style="font-size:11px;color:#52645a;">Pack: ${escapeHtml(item.variant)}</div>` : ''}
            ${item.sku ? `<div style="font-size:11px;color:#52645a;font-family:monospace;">SKU: ${escapeHtml(item.sku)}</div>` : ''}
          </td>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;font-family:monospace;font-size:12px;">${escapeHtml(hsnCode)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;text-align:center;">${escapeHtml(item.quantity)}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;text-align:right;">${escapeHtml(formatInr(item.unit_price))}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #e1ebe4;text-align:right;font-weight:600;color:#112018;">${escapeHtml(formatInr(item.final_price))}</td>
        </tr>`
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(docTitle)} - ${escapeHtml(invNumber)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #112018; background: #f6f8f6; margin: 0; padding: 28px; }
    .sheet { max-width: 820px; margin: 0 auto; background: #ffffff; border: 1px solid #e1ebe4; border-radius: 12px; padding: 36px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0a5a32; padding-bottom: 20px; margin-bottom: 24px; }
    .brand { font-size: 26px; font-weight: 800; color: #0a5a32; letter-spacing: -0.02em; margin: 0; }
    .tagline { font-size: 12px; color: #52645a; margin-top: 4px; }
    .meta { text-align: right; font-size: 13px; line-height: 1.6; }
    .doc-title { font-size: 16px; font-weight: 800; color: #112018; margin: 0 0 6px 0; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 24px; }
    .box { background: #f6f8f6; border: 1px solid #e1ebe4; border-radius: 8px; padding: 14px 16px; font-size: 13px; line-height: 1.55; }
    .box-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #0a5a32; margin-bottom: 6px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px; }
    th { background: #eaf3ee; color: #0a5a32; text-align: left; padding: 10px 12px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid #c8d8cd; }
    .totals { margin-left: auto; width: 320px; font-size: 13px; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 0; color: #52645a; }
    .totals-grand { border-top: 2px solid #112018; margin-top: 8px; padding-top: 10px; font-size: 16px; font-weight: 800; color: #112018; }
    .footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #e1ebe4; display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #52645a; }
    .print-btn { background: #0a5a32; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 13px; }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: none; border-radius: 0; padding: 12px; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div style="text-align:right;margin-bottom:14px;" class="no-print">
      <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
    </div>
    <div class="header">
      <div>
        <h1 class="brand">SWADYUM</h1>
        <div class="tagline">Authentic Bihari Pickles · Bahiro, Arrah, Bhojpur, Bihar</div>
        ${inv.gst_number ? `<div class="tagline"><strong>GSTIN:</strong> ${escapeHtml(inv.gst_number)}</div>` : ''}
        ${inv.fssai_number ? `<div class="tagline"><strong>FSSAI Lic:</strong> ${escapeHtml(inv.fssai_number)}</div>` : ''}
      </div>
      <div class="meta">
        <div class="doc-title">${escapeHtml(docTitle)}</div>
        <div><strong>Invoice #:</strong> ${escapeHtml(invNumber)}</div>
        <div><strong>Invoice Date:</strong> ${escapeHtml(formattedDate)}</div>
        <div><strong>Order #:</strong> ${escapeHtml(order.id)}</div>
        <div><strong>Payment:</strong> ${escapeHtml(order.payment_status || 'Paid')}</div>
      </div>
    </div>

    <div class="grid">
      <div class="box">
        <div class="box-label">Bill To</div>
        <div><strong>${escapeHtml(inv.customer_name || bill.name || order.customer_name || 'Customer')}</strong></div>
        <div>${escapeHtml(billAddressLine || '—')}</div>
        <div>${escapeHtml(inv.customer_phone || bill.phone || order.customer_phone || '')}</div>
        <div>${escapeHtml(inv.customer_email || bill.email || order.customer_email || '')}</div>
      </div>
      <div class="box">
        <div class="box-label">Ship To</div>
        <div><strong>${escapeHtml(ship.name || inv.customer_name || order.customer_name || 'Customer')}</strong></div>
        <div>${escapeHtml(shipAddressLine || billAddressLine || '—')}</div>
        <div>${escapeHtml(ship.phone || order.customer_phone || '')}</div>
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:40px;">#</th>
          <th>Item Description</th>
          <th style="width:90px;">HSN</th>
          <th style="width:60px;text-align:center;">Qty</th>
          <th style="width:100px;text-align:right;">Rate</th>
          <th style="width:110px;text-align:right;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemsRowsHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="totals-row"><span>Subtotal</span><span>${escapeHtml(formatInr(subtotal))}</span></div>
      ${discount > 0 ? `<div class="totals-row" style="color:#0a5a32;"><span>Discount</span><span>-${escapeHtml(formatInr(discount))}</span></div>` : ''}
      <div class="totals-row"><span>Shipping</span><span>${shippingFee === 0 ? 'FREE' : escapeHtml(formatInr(shippingFee))}</span></div>
      ${cgst > 0 ? `<div class="totals-row"><span>CGST</span><span>${escapeHtml(formatInr(cgst))}</span></div>` : ''}
      ${sgst > 0 ? `<div class="totals-row"><span>SGST</span><span>${escapeHtml(formatInr(sgst))}</span></div>` : ''}
      ${igst > 0 ? `<div class="totals-row"><span>IGST</span><span>${escapeHtml(formatInr(igst))}</span></div>` : ''}
      ${totalTax > 0 && cgst === 0 && sgst === 0 && igst === 0 ? `<div class="totals-row"><span>GST / Tax</span><span>${escapeHtml(formatInr(totalTax))}</span></div>` : ''}
      <div class="totals-row totals-grand"><span>Grand Total</span><span>${escapeHtml(formatInr(grandTotal))}</span></div>
    </div>

    <div class="footer">
      <span>This is a computer-generated invoice.</span>
      <span>Thank you for choosing Swadyum!</span>
    </div>
  </div>
  <script>window.onload = function(){ setTimeout(function(){ window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) return;
    win.opener = null;
    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  if (isLoading) {
    return (
      <div className="order-details-page-wrapper">
        <div style={{ textAlign: 'center', padding: '4rem' }}>
          <div className="spinner" style={{ margin: '0 auto 1.5rem auto', borderTopColor: 'var(--color-primary)' }}></div>
          <p style={{ color: 'var(--color-muted)', fontWeight: '600' }}>Loading Order Details...</p>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="order-details-page-wrapper">
        <div className="order-not-found-card">
          <h2>Order Not Found</h2>
          <p>
            We couldn&apos;t retrieve details for order reference: <strong>#{cleanOrderId}</strong>.
          </p>
          <button className="back-btn" onClick={() => onNavigate('account')}>
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const formatDate = (isoString) => {
    if (!isoString) return '—';
    const d = new Date(isoString);
    return d.toLocaleString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const shipping = order.shipping_address || order.shipping_details || {};
  const canDownloadInvoice = Boolean(invoice || order.payment_status === 'Paid');

  return (
    <div className="order-details-page-wrapper">
      <div className="details-container">
        {/* Breadcrumb */}
        <div className="details-breadcrumb">
          <span className="breadcrumb-link" onClick={() => onNavigate('account')}>
            Dashboard
          </span>
          <span className="breadcrumb-separator">/</span>
          <span className="breadcrumb-current">Order #{cleanOrderId.split('-').slice(-2).join('-')}</span>
        </div>

        {/* Title & Actions */}
        <div className="order-title-actions-row">
          <div>
            <h1 className="order-main-title">Order Details</h1>
            <span className="order-timestamp">Placed on {formatDate(order.created_at)}</span>
          </div>
          <div className="action-buttons-group">
            {canDownloadInvoice && (
              <button
                type="button"
                className="btn-secondary"
                onClick={handleDownloadInvoice}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                Download GST Tax Invoice
              </button>
            )}
            <button className="btn-primary" onClick={() => onNavigate('account')}>
              ← Dashboard
            </button>
          </div>
        </div>

        {/* Status Highlights */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-100">
            <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Order Status</p>
            <p className="font-bold text-lg">{order.order_status || order.status}</p>
          </div>
          <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-100">
            <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Payment Status</p>
            <p className={`font-bold text-lg ${order.payment_status === 'Paid' ? 'text-green-600' : 'text-orange-500'}`}>
              {order.payment_status}
            </p>
          </div>
          <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-100">
            <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Order Total</p>
            <p className="font-bold text-lg">₹{Number(order.total || 0).toLocaleString('en-IN')}</p>
          </div>
          {invoice?.invoice_number && (
            <div className="bg-white p-4 rounded-lg shadow-sm border border-gray-100">
              <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">Invoice #</p>
              <p className="font-bold text-sm font-mono">{invoice.invoice_number}</p>
            </div>
          )}
        </div>

        {/* Order Items */}
        {orderItems.length > 0 && (
          <section className="details-card">
            <h3 className="card-sec-title">Items Ordered ({orderItems.length})</h3>
            <div className="divide-y divide-gray-100">
              {orderItems.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-gray-900">{item.product_name}</p>
                    <p className="text-xs text-gray-500">
                      {item.weight_label ? `${item.weight_label} · ` : ''}Qty: {item.quantity}
                    </p>
                  </div>
                  <div className="font-bold text-gray-900">
                    ₹{Number(item.total_price ?? item.final_price ?? 0).toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Order Tracking Timeline */}
        <section className="details-card timeline-card">
          <div className="flex justify-between items-center mb-4">
            <h3 className="card-sec-title mb-0">Tracking History</h3>
            {velocityTracking && velocityTracking.awb_code && (
              <div className="text-sm bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-full border border-indigo-100 flex items-center gap-2">
                <span className="font-medium">Courier: {velocityTracking.courier_name || 'Velocity'}</span>
                <span className="border-l border-indigo-200 h-4 mx-1"></span>
                <span className="font-mono text-xs">AWB: {velocityTracking.awb_code}</span>
              </div>
            )}
          </div>
          {timeline.length === 0 ? (
            <p className="text-gray-500 italic p-4">No tracking updates available yet.</p>
          ) : (
            <div className="vertical-timeline-list px-4 py-2">
              {timeline.map((item, idx) => (
                <div key={idx} className={`vt-row ${idx === 0 ? 'vt-latest' : ''}`}>
                  <div className="vt-connector">
                    <div className={`vt-dot ${item.isVelocity ? 'bg-indigo-500 border-indigo-200' : ''}`}></div>
                    {idx < timeline.length - 1 && <div className="vt-line"></div>}
                  </div>
                  <div className="vt-content">
                    <strong className="vt-location text-gray-900">{item.status}</strong>
                    {item.description && <span className="vt-status text-gray-600">{item.description}</span>}
                    <span className="vt-time text-xs text-gray-400">{formatDate(item.timestamp)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Shipping details */}
        <section className="details-card">
          <h3 className="card-sec-title">Shipping Address</h3>
          <div className="p-4 bg-gray-50 rounded-lg">
            <p className="font-bold text-gray-900">{shipping.name || order.customer_name}</p>
            <p className="text-gray-700">
              {shipping.address || [shipping.house_number, shipping.street, shipping.address_line1, shipping.address_line2].filter(Boolean).join(', ')}
            </p>
            <p className="text-gray-700">
              {[shipping.city, shipping.state, shipping.zip || shipping.pin_code].filter(Boolean).join(', ')}
            </p>
            <p className="text-gray-700 mt-2">📞 {shipping.phone || order.customer_phone}</p>
            <p className="text-gray-700">✉️ {shipping.email || order.customer_email}</p>
          </div>
        </section>
      </div>
    </div>
  );
}

export default OrderDetailsPage;
