import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  FileText,
  Search,
  Download,
  Printer,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  MessageCircle,
  Sparkles,
  IndianRupee,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import {
  formatINR,
  shortId,
  formatDateSafe,
  formatPhone,
} from '../lib/orderUtils';
import {
  generateGstInvoicePdf,
  printDispatchPackPdf,
  buildInvoiceFromOrder,
} from '../lib/invoicePdf';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import StatusBadge from '../components/ui/StatusBadge';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';

const PAGE_SIZE = 20;

const TAX_TABS = [
  { id: 'all', label: 'All Invoices' },
  { id: 'cgst_sgst', label: 'CGST + SGST' },
  { id: 'igst', label: 'IGST' },
  { id: 'bill_of_supply', label: 'Bill of Supply' },
];

function getTaxModeMeta(inv, businessState = 'Bihar') {
  const explicit = (inv.tax_mode || '').toLowerCase();
  const cgst = Number(inv.cgst_amount || 0);
  const sgst = Number(inv.sgst_amount || 0);
  const igst = Number(inv.igst_amount || 0);

  if (explicit === 'igst' || igst > 0) {
    return { mode: 'igst', label: 'IGST', tone: 'info' };
  }
  if (explicit === 'cgst_sgst' || cgst > 0 || sgst > 0) {
    return { mode: 'cgst_sgst', label: 'CGST + SGST', tone: 'brand' };
  }
  if (inv.gst_number && Number(inv.tax || 0) > 0) {
    const shipState = (inv.shipping_address?.state || '').trim().toLowerCase();
    const orig = String(businessState || 'Bihar').trim().toLowerCase();
    if (shipState && orig && shipState !== orig) {
      return { mode: 'igst', label: 'IGST', tone: 'info' };
    }
    return { mode: 'cgst_sgst', label: 'CGST + SGST', tone: 'brand' };
  }
  return { mode: 'bill_of_supply', label: 'Bill of Supply', tone: 'neutral' };
}

export default function InvoicesList() {
  const [invoices, setInvoices] = useState([]);
  const [allInvoicesMeta, setAllInvoicesMeta] = useState([]);
  const [missingOrders, setMissingOrders] = useState([]);
  const [ordersById, setOrdersById] = useState({});
  const [storeSettings, setStoreSettings] = useState({});

  const [loading, setLoading] = useState(true);
  const [generatingMissing, setGeneratingMissing] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(0);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const fetchInvoicesAndGaps = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [invRes, paidOrdersRes, settingsRes] = await Promise.all([
        supabase.from('invoices').select('*').order('created_at', { ascending: false }),
        supabase
          .from('orders')
          .select('*, order_items(*)')
          .in('status', ['Paid', 'Processing', 'Shipped', 'Delivered'])
          .order('created_at', { ascending: false })
          .limit(200),
        supabase.from('store_settings').select('*').eq('id', 'default').maybeSingle(),
      ]);

      if (invRes.error) throw invRes.error;
      const allInv = invRes.data || [];
      const paidOrders = paidOrdersRes.data || [];
      const settings = !settingsRes.error && settingsRes.data ? settingsRes.data : {};

      setStoreSettings(settings);
      setAllInvoicesMeta(allInv);

      const orderLookup = {};
      for (const o of paidOrders) {
        orderLookup[o.id] = o;
      }
      setOrdersById(orderLookup);

      const invoicedOrderIds = new Set(allInv.map((i) => i.order_id));
      const gaps = paidOrders.filter((o) => !invoicedOrderIds.has(o.id));
      setMissingOrders(gaps);
      setInvoices(allInv);
    } catch (err) {
      console.error('Error fetching invoices:', err);
      toast.error(err.message || 'Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchInvoicesAndGaps(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchInvoicesAndGaps]);

  const handleGenerateMissing = async () => {
    if (missingOrders.length === 0) return;
    try {
      setGeneratingMissing(true);
      let createdCount = 0;
      let failedCount = 0;

      for (const order of missingOrders) {
        try {
          await apiClient.post(`/orders/${order.id}/generate-invoice`, {});
          createdCount += 1;
        } catch (err) {
          if (err.status === 404 || err.status === 0) {
            const draftInv = buildInvoiceFromOrder(order, storeSettings);
            const { error: insErr } = await supabase
              .from('invoices')
              .insert([{ ...draftInv, status: 'Issued' }]);
            if (insErr) failedCount += 1;
            else createdCount += 1;
          } else {
            failedCount += 1;
          }
        }
      }

      if (createdCount > 0) {
        toast.success(`Generated ${createdCount} missing GST invoice${createdCount === 1 ? '' : 's'}`);
      }
      if (failedCount > 0) {
        toast.error(`${failedCount} order${failedCount === 1 ? '' : 's'} could not generate an invoice`);
      }
      fetchInvoicesAndGaps(true);
    } finally {
      setGeneratingMissing(false);
    }
  };

  const gstSummary = useMemo(() => {
    let totalAmount = 0;
    let cgstSgstTotal = 0;
    let igstTotal = 0;
    let billOfSupplyTotal = 0;
    const tabCounts = { all: allInvoicesMeta.length, cgst_sgst: 0, igst: 0, bill_of_supply: 0 };

    for (const inv of allInvoicesMeta) {
      const amt = Number(inv.grand_total || 0);
      totalAmount += amt;
      const meta = getTaxModeMeta(inv, storeSettings?.business_state);
      tabCounts[meta.mode] += 1;

      if (meta.mode === 'cgst_sgst') {
        const taxVal = Number(inv.cgst_amount || 0) + Number(inv.sgst_amount || 0) || Number(inv.tax || 0);
        cgstSgstTotal += taxVal;
      } else if (meta.mode === 'igst') {
        const taxVal = Number(inv.igst_amount || 0) || Number(inv.tax || 0);
        igstTotal += taxVal;
      } else {
        billOfSupplyTotal += amt;
      }
    }

    return { totalAmount, cgstSgstTotal, igstTotal, billOfSupplyTotal, tabCounts };
  }, [allInvoicesMeta, storeSettings]);

  const filteredInvoices = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return invoices.filter((inv) => {
      const meta = getTaxModeMeta(inv, storeSettings?.business_state);
      if (activeTab !== 'all' && meta.mode !== activeTab) return false;

      if (dateFrom) {
        const invDate = new Date(inv.invoice_date || inv.created_at);
        if (invDate < new Date(dateFrom)) return false;
      }
      if (dateTo) {
        const end = new Date(dateTo);
        end.setHours(23, 59, 59, 999);
        const invDate = new Date(inv.invoice_date || inv.created_at);
        if (invDate > end) return false;
      }

      if (!q) return true;
      return (
        String(inv.invoice_number || '').toLowerCase().includes(q) ||
        String(inv.order_id || '').toLowerCase().includes(q) ||
        String(inv.customer_name || '').toLowerCase().includes(q) ||
        String(inv.customer_phone || '').toLowerCase().includes(q)
      );
    });
  }, [invoices, activeTab, searchTerm, dateFrom, dateTo, storeSettings]);

  const totalPages = Math.max(1, Math.ceil(filteredInvoices.length / PAGE_SIZE));
  const pagedInvoices = filteredInvoices.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const handleDownloadPdf = (inv) => {
    generateGstInvoicePdf(inv, storeSettings);
    toast.success(`Downloaded ${inv.invoice_number || 'invoice'}.pdf`);
  };

  const handlePrintDispatchPack = async (inv) => {
    let order = ordersById[inv.order_id];
    if (!order && inv.order_id) {
      const { data } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('id', inv.order_id)
        .maybeSingle();
      if (data) order = data;
    }
    printDispatchPackPdf(order || inv, null, inv, storeSettings);
    toast.success(`Dispatch pack ready for #${shortId(inv.order_id)}`);
  };

  const handleWhatsAppShare = (inv) => {
    const phone = formatPhone(inv.customer_phone);
    if (!phone) {
      toast.error('Customer phone number missing on invoice');
      return;
    }
    const text = `Hi ${inv.customer_name || 'Customer'}, here is your Swadyum invoice ${inv.invoice_number} for Order #${shortId(inv.order_id)} totalling ${formatINR(inv.grand_total)}. Thank you for ordering authentic Bihari pickles!`;
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const tabsWithCounts = TAX_TABS.map((t) => ({
    ...t,
    badge: gstSummary.tabCounts[t.id] ?? 0,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="GST Invoices & Billing"
        subtitle={`${allInvoicesMeta.length} invoice${allInvoicesMeta.length !== 1 ? 's' : ''} issued · Origin State: ${storeSettings?.business_state || 'Bihar'}`}
        icon={FileText}
        actions={
          <div className="flex items-center gap-2">
            {missingOrders.length > 0 && (
              <button
                type="button"
                onClick={handleGenerateMissing}
                disabled={generatingMissing}
                className="inline-flex items-center gap-2 bg-[#e8a83a] hover:bg-[#d99726] text-[#112018] px-4 py-2 rounded-lg text-sm font-bold shadow-xs disabled:opacity-50 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                {generatingMissing
                  ? 'Generating…'
                  : `Generate Missing (${missingOrders.length})`}
              </button>
            )}
            <button
              type="button"
              onClick={() => fetchInvoicesAndGaps(true)}
              className="sw-btn-secondary px-3"
              title="Refresh invoices"
            >
              <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {/* Tier 1 GST Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <BreakdownStatCard
          title="Total Invoiced"
          value={Math.round(gstSummary.totalAmount)}
          formatCurrency
          subtitle={`${allInvoicesMeta.length} GST / Bill of Supply docs`}
          icon={IndianRupee}
          defaultExpanded={false}
          segments={[
            { label: 'CGST+SGST Docs', value: gstSummary.tabCounts.cgst_sgst, color: '#0a5a32' },
            { label: 'IGST Docs', value: gstSummary.tabCounts.igst, color: '#0284c7' },
            { label: 'Bill of Supply', value: gstSummary.tabCounts.bill_of_supply, color: '#e8a83a' },
          ]}
        />

        <BreakdownStatCard
          title="CGST + SGST (Intra-State)"
          value={Math.round(gstSummary.cgstSgstTotal)}
          formatCurrency
          subtitle={`${gstSummary.tabCounts.cgst_sgst} orders in ${storeSettings?.business_state || 'Bihar'}`}
          delta={{ value: 'Intra-State', tone: 'positive' }}
          icon={FileText}
        />

        <BreakdownStatCard
          title="IGST (Inter-State)"
          value={Math.round(gstSummary.igstTotal)}
          formatCurrency
          subtitle={`${gstSummary.tabCounts.igst} out-of-state orders`}
          delta={{ value: 'Inter-State', tone: 'neutral' }}
          icon={FileText}
        />

        <div
          className={`sw-card p-4 flex flex-col justify-between border ${
            missingOrders.length > 0 ? 'border-red-200 bg-red-50/60' : 'border-[#cbe0d3] bg-[#eaf3ee]/50'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                Missing Paid Order Invoices
              </p>
              <p className="text-2xl font-bold text-[#112018] mt-1.5">{missingOrders.length}</p>
              <p className="text-xs text-[#52645a] mt-1">
                {missingOrders.length > 0
                  ? 'Paid orders without GST invoice record'
                  : 'All paid orders have invoices'}
              </p>
            </div>
            <div
              className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                missingOrders.length > 0
                  ? 'bg-red-100 text-[#dc2626] border-red-200'
                  : 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
              }`}
            >
              {missingOrders.length > 0 ? (
                <AlertCircle className="w-4 h-4" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
            </div>
          </div>

          {missingOrders.length > 0 && (
            <button
              type="button"
              onClick={handleGenerateMissing}
              disabled={generatingMissing}
              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 bg-[#0a5a32] hover:bg-[#084727] text-white px-3 py-2 rounded-lg text-xs font-bold disabled:opacity-50 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#e8a83a]" />
              {generatingMissing ? 'Generating Missing…' : '1-Click Generate Missing'}
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <TabsBar
        tabs={tabsWithCounts}
        activeTab={activeTab}
        onChange={(tabId) => {
          setActiveTab(tabId);
          setPage(0);
        }}
      />

      {/* Search & Date Filters */}
      <div className="flex flex-col sm:flex-row gap-3 sw-card p-4">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a]" />
          <input
            type="text"
            placeholder="Search by invoice #, order #, customer name, or phone…"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(0);
            }}
            className="sw-input w-full pl-9 pr-4 py-2"
          />
        </div>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(0);
          }}
          className="sw-input px-3 py-2"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(0);
          }}
          className="sw-input px-3 py-2"
        />
      </div>

      {/* Invoices Table */}
      <div className="sw-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                <th className="p-4">Invoice #</th>
                <th className="p-4">Order #</th>
                <th className="p-4">Date</th>
                <th className="p-4">Customer</th>
                <th className="p-4">Tax Type</th>
                <th className="p-4 text-right">Tax</th>
                <th className="p-4 text-right">Grand Total</th>
                <th className="p-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4] text-sm">
              {loading ? (
                <tr>
                  <td colSpan="8" className="p-10 text-center text-[#52645a]">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0a5a32]" />
                    Loading invoices…
                  </td>
                </tr>
              ) : pagedInvoices.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-10 text-center text-[#52645a]">
                    <FileText className="w-8 h-8 mx-auto mb-2 text-[#52645a]/40" />
                    No invoices match current filters.
                  </td>
                </tr>
              ) : (
                pagedInvoices.map((inv) => {
                  const meta = getTaxModeMeta(inv, storeSettings?.business_state);
                  const taxAmt =
                    Number(inv.cgst_amount || 0) +
                      Number(inv.sgst_amount || 0) +
                      Number(inv.igst_amount || 0) || Number(inv.tax || 0);

                  return (
                    <tr key={inv.id} className="hover:bg-[#f6f8f6]/70">
                      <td className="p-4 font-mono font-semibold text-[#112018]">
                        {inv.invoice_number}
                      </td>
                      <td className="p-4">
                        <span className="text-xs bg-[#f6f8f6] border border-[#e1ebe4] text-[#52645a] px-2 py-1 rounded font-mono">
                          #{shortId(inv.order_id)}
                        </span>
                      </td>
                      <td className="p-4 text-[#52645a]">
                        {formatDateSafe(inv.invoice_date || inv.created_at, 'dd MMM yyyy')}
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-[#112018]">{inv.customer_name || 'Guest'}</div>
                        <div className="text-xs text-[#52645a]">
                          {inv.customer_phone || inv.customer_email || '—'}
                        </div>
                      </td>
                      <td className="p-4">
                        <StatusBadge tone={meta.tone} label={meta.label} dot />
                      </td>
                      <td className="p-4 text-right text-[#52645a] tabular-nums">
                        {formatINR(taxAmt)}
                      </td>
                      <td className="p-4 text-right font-bold text-[#112018] tabular-nums">
                        {formatINR(inv.grand_total)}
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(inv)}
                            title="Download GST Invoice PDF"
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                          >
                            <Download className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePrintDispatchPack(inv)}
                            title="Print Dispatch Pack + Invoice"
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleWhatsAppShare(inv)}
                            title="Share via WhatsApp"
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] rounded-lg hover:bg-[#eaf3ee] transition-colors"
                          >
                            <MessageCircle className="w-4 h-4" />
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

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-[#e1ebe4] bg-[#f6f8f6]">
            <p className="text-sm text-[#52645a]">
              Page {page + 1} of {totalPages} ({filteredInvoices.length} total)
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                className="sw-btn-secondary px-3 py-1.5 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page >= totalPages - 1}
                className="sw-btn-secondary px-3 py-1.5 disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
