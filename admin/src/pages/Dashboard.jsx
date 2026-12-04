import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp,
  Users,
  ShoppingBag,
  Package,
  Truck,
  Star,
  AlertTriangle,
  MessageSquare,
  LayoutDashboard,
  ArrowRight,
  Clock,
  RefreshCw,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { format, subDays, startOfDay } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { formatINR, shortId, timeAgo, getCustomerInfo, getOrderStatusColor } from '../lib/orderUtils';
import PageHeader from '../components/ui/PageHeader';
import UrgentActionStrip from '../components/ui/UrgentActionStrip';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';

const RANGE_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: 'all', label: 'All' },
];

export default function Dashboard() {
  const { profile } = useAuth();
  const [dateRange, setDateRange] = useState('30d');
  const [urgentCounts, setUrgentCounts] = useState({
    readyToPack: 0,
    unreadChats: 0,
    lowStock: 0,
    outOfStock: 0,
    pendingReviews: 0,
  });
  const [kpis, setKpis] = useState({
    totalRevenue: 0,
    prepaidRevenue: 0,
    codRevenue: 0,
    paidOrdersCount: 0,
    totalOrders: 0,
    pipeline: { paid: 0, processing: 0, shipped: 0, delivered: 0, pending: 0, cancelled: 0 },
    slaRate: 100,
    shipmentsSummary: { delivered: 0, inTransit: 0, awaitingAwb: 0, rto: 0 },
    avgOrderValue: 0,
    repeatBuyers: 0,
    firstTimeBuyers: 0,
    repeatRate: 0,
  });
  const [revenueTrend, setRevenueTrend] = useState([]);
  const [topProducts, setTopProducts] = useState([]);
  const [urgentOrders, setUrgentOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  const getStartDateIso = useCallback(() => {
    const now = new Date();
    switch (dateRange) {
      case 'today':
        return startOfDay(now).toISOString();
      case '7d':
        return startOfDay(subDays(now, 6)).toISOString();
      case '30d':
        return startOfDay(subDays(now, 29)).toISOString();
      default:
        return null;
    }
  }, [dateRange]);

  const fetchDashboardData = useCallback(async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const startIso = getStartDateIso();

      let ordersQuery = supabase
        .from('orders')
        .select(
          'id, created_at, status, payment_status, payment_method, total, customer_id, customer_name, customer_email, customer_phone, shipping_address, shipping_details'
        )
        .order('created_at', { ascending: false });
      if (startIso) ordersQuery = ordersQuery.gte('created_at', startIso);

      const [
        ordersRes,
        itemsRes,
        variantsRes,
        chatsRes,
        reviewsRes,
        shipmentsRes,
        urgentQueueRes,
        allCustomerOrdersRes,
      ] = await Promise.all([
        ordersQuery,
        supabase.from('order_items').select('product_name, quantity, total_price, order_id'),
        supabase.from('product_variants').select('id, stock_quantity, low_stock_threshold'),
        supabase.from('whatsapp_chats').select('unread_count').gt('unread_count', 0),
        supabase.from('product_reviews').select('id', { count: 'exact', head: true }).eq('is_approved', false),
        supabase.from('shipments').select('id, order_id, internal_status, velocity_status, created_at'),
        supabase
          .from('orders')
          .select('id, created_at, status, payment_status, payment_method, total, customer_name, customer_phone, shipping_address, shipping_details')
          .in('status', ['Paid', 'Pending'])
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('orders')
          .select('customer_id, customer_phone, customer_email, status, payment_status')
          .in('status', ['Paid', 'Processing', 'Shipped', 'Delivered']),
      ]);

      const rangeOrders = ordersRes.data || [];
      const allItems = itemsRes.data || [];
      const variants = variantsRes.data || [];
      const chats = chatsRes.data || [];
      const shipments = shipmentsRes.data || [];
      const allFulfilledOrders = allCustomerOrdersRes.data || [];

      // Tier 1 Urgent Queues (always global / live across store)
      const globalReadyToPack = (urgentQueueRes.data || []).filter((o) => o.status === 'Paid').length;
      const { count: exactReadyCount } = await supabase
        .from('orders')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'Paid');

      const unreadChats = chats.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
      let lowStock = 0;
      let outOfStock = 0;
      for (const v of variants) {
        const qty = Number(v.stock_quantity ?? 0);
        const threshold = Number(v.low_stock_threshold ?? 10);
        if (qty <= 0) outOfStock += 1;
        else if (qty <= threshold) lowStock += 1;
      }

      setUrgentCounts({
        readyToPack: typeof exactReadyCount === 'number' ? exactReadyCount : globalReadyToPack,
        unreadChats,
        lowStock: lowStock + outOfStock,
        outOfStock,
        pendingReviews: reviewsRes.count || 0,
      });

      setUrgentOrders(urgentQueueRes.data || []);

      // Tier 2 KPIs for selected range
      const revenueEligible = rangeOrders.filter(
        (o) =>
          o.payment_status === 'Paid' ||
          ['Paid', 'Processing', 'Shipped', 'Delivered'].includes(o.status)
      );

      let totalRevenue = 0;
      let prepaidRevenue = 0;
      let codRevenue = 0;
      for (const o of revenueEligible) {
        const amt = Number(o.total || 0);
        const m = (o.payment_method || '').toLowerCase();
        totalRevenue += amt;
        if (m === 'cod' || m === 'cash on delivery') {
          codRevenue += amt;
        } else {
          prepaidRevenue += amt;
        }
      }

      const pipeline = {
        paid: rangeOrders.filter((o) => o.status === 'Paid').length,
        processing: rangeOrders.filter((o) => o.status === 'Processing').length,
        shipped: rangeOrders.filter((o) => o.status === 'Shipped').length,
        delivered: rangeOrders.filter((o) => o.status === 'Delivered').length,
        pending: rangeOrders.filter((o) => o.status === 'Pending').length,
        cancelled: rangeOrders.filter((o) => ['Cancelled', 'Failed', 'Refunded'].includes(o.status)).length,
      };

      // Shipping & Fulfillment SLA
      const rangeOrderIds = new Set(rangeOrders.map((o) => o.id));
      const rangeShipments = startIso
        ? shipments.filter((s) => rangeOrderIds.has(s.order_id) || (s.created_at && s.created_at >= startIso))
        : shipments;

      const rtoCount = rangeShipments.filter((s) => {
        const st = `${s.internal_status || ''} ${s.velocity_status || ''}`.toLowerCase();
        return st.includes('rto') || st.includes('cancel') || st.includes('fail');
      }).length;
      const inTransitCount = pipeline.processing + pipeline.shipped;
      const slaNumerator = pipeline.delivered + inTransitCount;
      const slaDenominator = slaNumerator + pipeline.paid + rtoCount;
      const slaRate = slaDenominator > 0 ? Math.round((slaNumerator / slaDenominator) * 100) : 100;

      // Repeat Buyers & AOV
      const customerOrderFreq = {};
      for (const o of allFulfilledOrders) {
        const key = o.customer_id || o.customer_phone || o.customer_email;
        if (!key) continue;
        customerOrderFreq[key] = (customerOrderFreq[key] || 0) + 1;
      }

      const rangeBuyerKeys = new Set();
      let repeatBuyers = 0;
      let firstTimeBuyers = 0;
      for (const o of revenueEligible) {
        const key = o.customer_id || o.customer_phone || o.customer_email;
        if (!key || rangeBuyerKeys.has(key)) continue;
        rangeBuyerKeys.add(key);
        if ((customerOrderFreq[key] || 1) > 1) repeatBuyers += 1;
        else firstTimeBuyers += 1;
      }

      const avgOrderValue = revenueEligible.length > 0 ? totalRevenue / revenueEligible.length : 0;
      const totalBuyers = repeatBuyers + firstTimeBuyers;
      const repeatRate = totalBuyers > 0 ? Math.round((repeatBuyers / totalBuyers) * 100) : 0;

      setKpis({
        totalRevenue,
        prepaidRevenue,
        codRevenue,
        paidOrdersCount: revenueEligible.length,
        totalOrders: rangeOrders.length,
        pipeline,
        slaRate,
        shipmentsSummary: {
          delivered: pipeline.delivered,
          inTransit: inTransitCount,
          awaitingAwb: pipeline.paid,
          rto: rtoCount || pipeline.cancelled,
        },
        avgOrderValue,
        repeatBuyers,
        firstTimeBuyers,
        repeatRate,
      });

      // Tier 3 Top Selling Products
      const paidIds = new Set(revenueEligible.map((o) => o.id));
      const productMap = {};
      for (const item of allItems) {
        if (!paidIds.has(item.order_id)) continue;
        const name = item.product_name || 'Unknown Product';
        if (!productMap[name]) productMap[name] = { name, sales: 0, revenue: 0 };
        productMap[name].sales += Number(item.quantity || 0);
        productMap[name].revenue += Number(item.total_price || 0);
      }
      setTopProducts(
        Object.values(productMap)
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 5)
      );

      // Tier 3 Revenue Trend AreaChart
      const bucketFormat = dateRange === 'all' ? 'MMM yy' : dateRange === 'today' ? 'HH:00' : 'dd MMM';
      const buckets = {};

      if (dateRange === 'today') {
        for (let h = 0; h <= new Date().getHours(); h += 2) {
          const label = `${String(h).padStart(2, '0')}:00`;
          buckets[label] = { name: label, revenue: 0, orders: 0 };
        }
        for (const o of revenueEligible) {
          const hr = Math.floor(new Date(o.created_at).getHours() / 2) * 2;
          const label = `${String(hr).padStart(2, '0')}:00`;
          if (!buckets[label]) buckets[label] = { name: label, revenue: 0, orders: 0 };
          buckets[label].revenue += Number(o.total || 0);
          buckets[label].orders += 1;
        }
      } else if (dateRange === '7d' || dateRange === '30d') {
        const days = dateRange === '7d' ? 7 : 30;
        for (let i = days - 1; i >= 0; i--) {
          const key = format(subDays(new Date(), i), bucketFormat);
          buckets[key] = { name: key, revenue: 0, orders: 0 };
        }
        for (const o of revenueEligible) {
          const key = format(new Date(o.created_at), bucketFormat);
          if (buckets[key]) {
            buckets[key].revenue += Number(o.total || 0);
            buckets[key].orders += 1;
          }
        }
      } else {
        const sorted = [...revenueEligible].sort(
          (a, b) => new Date(a.created_at) - new Date(b.created_at)
        );
        for (const o of sorted) {
          const key = format(new Date(o.created_at), 'MMM yy');
          if (!buckets[key]) buckets[key] = { name: key, revenue: 0, orders: 0 };
          buckets[key].revenue += Number(o.total || 0);
          buckets[key].orders += 1;
        }
      }
      setRevenueTrend(Object.values(buckets));
    } catch (err) {
      console.error('Dashboard error:', err);
    } finally {
      setLoading(false);
    }
  }, [dateRange, getStartDateIso]);

  useEffect(() => {
    if (!profile) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchDashboardData(false);
    });
    return () => {
      cancelled = true;
    };
  }, [profile, fetchDashboardData]);

  useEffect(() => {
    if (!profile) return;
    let timer;
    const channel = supabase
      .channel('dashboard-orders-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => fetchDashboardData(false), 800);
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [profile, fetchDashboardData]);

  if (!profile) {
    return <div className="p-8 text-center text-[#52645a]">Loading dashboard…</div>;
  }

  const urgentItems = [
    {
      id: 'ready-to-pack',
      label: 'Ready-to-Pack Orders',
      description: 'Paid orders awaiting AWB & dispatch',
      count: urgentCounts.readyToPack,
      urgency: 'urgent',
      icon: Package,
      to: '/orders?queue=needs_action',
    },
    {
      id: 'unread-chats',
      label: 'Unread WhatsApp Chats',
      description: 'Customer messages waiting for reply',
      count: urgentCounts.unreadChats,
      urgency: 'pending',
      icon: MessageSquare,
      to: '/inbox',
    },
    {
      id: 'low-stock',
      label: 'Low / Out-of-Stock SKUs',
      description:
        urgentCounts.outOfStock > 0
          ? `${urgentCounts.outOfStock} out of stock`
          : 'Variants below threshold',
      count: urgentCounts.lowStock,
      urgency: urgentCounts.outOfStock > 0 ? 'urgent' : 'pending',
      icon: AlertTriangle,
      to: '/inventory',
    },
    {
      id: 'pending-reviews',
      label: 'Pending Reviews',
      description: 'Customer reviews awaiting approval',
      count: urgentCounts.pendingReviews,
      urgency: 'transit',
      icon: Star,
      to: '/reviews',
    },
  ];

  const funnelStages = [
    { label: 'Paid (Ready to Pack)', count: kpis.pipeline.paid, color: '#dc2626', queue: 'needs_action' },
    { label: 'Processing (AWB Ready)', count: kpis.pipeline.processing, color: '#0284c7', queue: 'processing' },
    { label: 'Shipped (In Transit)', count: kpis.pipeline.shipped, color: '#e8a83a', queue: 'shipped' },
    { label: 'Delivered', count: kpis.pipeline.delivered, color: '#0a5a32', queue: 'delivered' },
  ];
  const funnelMax = Math.max(1, ...funnelStages.map((s) => s.count));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Command Center · ${profile.name || 'Admin'}`}
        subtitle="Prioritized action queue, live revenue splits, and fulfillment velocity."
        icon={LayoutDashboard}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-white border border-[#e1ebe4] p-1 shadow-xs">
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDateRange(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    dateRange === opt.id
                      ? 'bg-[#0a5a32] text-white shadow-xs'
                      : 'text-[#52645a] hover:text-[#112018] hover:bg-[#f6f8f6]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => fetchDashboardData(true)}
              className="sw-btn-secondary px-3"
              title="Refresh dashboard"
            >
              <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        }
      />

      {/* TIER 1: Immediate Action Queue */}
      <UrgentActionStrip title="Tier 1 · Immediate Action Queue" items={urgentItems} />

      {loading ? (
        <div className="sw-card py-16 text-center text-[#52645a] text-sm">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0a5a32]" />
          Loading store metrics…
        </div>
      ) : (
        <>
          {/* TIER 2: 4 BreakdownStatCards */}
          <section aria-label="Key performance breakdowns" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <BreakdownStatCard
              title="Revenue (Paid)"
              value={Math.round(kpis.totalRevenue)}
              formatCurrency
              subtitle={`${kpis.paidOrdersCount} paid order${kpis.paidOrdersCount === 1 ? '' : 's'}`}
              delta={{ value: dateRange.toUpperCase(), tone: 'positive' }}
              icon={TrendingUp}
              segments={[
                { id: 'prepaid', label: 'Prepaid (Razorpay)', value: kpis.prepaidRevenue, color: '#0a5a32' },
                { id: 'cod', label: 'Cash on Delivery', value: kpis.codRevenue, color: '#e8a83a' },
              ]}
            />

            <BreakdownStatCard
              title="Order Pipeline Funnel"
              value={kpis.totalOrders}
              subtitle={`${kpis.pipeline.pending} pending · ${kpis.pipeline.cancelled} closed`}
              delta={
                kpis.pipeline.paid > 0
                  ? { value: `${kpis.pipeline.paid} to pack`, tone: 'negative' }
                  : { value: 'Caught up', tone: 'positive' }
              }
              icon={ShoppingBag}
              onClick={() => navigate('/orders')}
              segments={[
                { id: 'paid', label: 'Paid (Ready)', value: kpis.pipeline.paid, color: '#dc2626', onClick: () => navigate('/orders?queue=needs_action') },
                { id: 'proc', label: 'Processing', value: kpis.pipeline.processing, color: '#0284c7', onClick: () => navigate('/orders') },
                { id: 'ship', label: 'Shipped', value: kpis.pipeline.shipped, color: '#e8a83a', onClick: () => navigate('/orders') },
                { id: 'deliv', label: 'Delivered', value: kpis.pipeline.delivered, color: '#0a5a32', onClick: () => navigate('/orders') },
              ]}
            />

            <BreakdownStatCard
              title="Shipping & Fulfillment SLA"
              value={`${kpis.slaRate}%`}
              subtitle="Dispatched or delivered on track"
              delta={
                kpis.shipmentsSummary.rto > 0
                  ? { value: `${kpis.shipmentsSummary.rto} RTO/Cancel`, tone: 'warning' }
                  : { value: 'Healthy SLA', tone: 'positive' }
              }
              icon={Truck}
              onClick={() => navigate('/shipping')}
              segments={[
                { id: 'deliv', label: 'Delivered', value: kpis.shipmentsSummary.delivered, color: '#0a5a32' },
                { id: 'transit', label: 'In Transit / AWB', value: kpis.shipmentsSummary.inTransit, color: '#0284c7' },
                { id: 'awaiting', label: 'Awaiting AWB', value: kpis.shipmentsSummary.awaitingAwb, color: '#e8a83a' },
                { id: 'rto', label: 'RTO / Cancelled', value: kpis.shipmentsSummary.rto, color: '#dc2626' },
              ]}
            />

            <BreakdownStatCard
              title="Repeat Customers & AOV"
              value={Math.round(kpis.avgOrderValue)}
              formatCurrency
              subtitle="Average order value (paid)"
              delta={{ value: `${kpis.repeatRate}% repeat`, tone: kpis.repeatRate >= 20 ? 'positive' : 'neutral' }}
              icon={Users}
              onClick={() => navigate('/customers')}
              segments={[
                { id: 'repeat', label: 'Repeat Buyers', value: kpis.repeatBuyers, color: '#0a5a32' },
                { id: 'first', label: 'First-Time Buyers', value: kpis.firstTimeBuyers, color: '#e8a83a' },
              ]}
            />
          </section>

          {/* TIER 3: Revenue Trend AreaChart + Order Status Funnel */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 sw-card p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-base font-bold text-[#112018]">Revenue Trend</h3>
                  <p className="text-xs text-[#52645a]">Paid & fulfilled revenue over selected period</p>
                </div>
                <span className="text-xs font-semibold text-[#0a5a32] bg-[#eaf3ee] border border-[#cbe0d3] px-2.5 py-1 rounded-full">
                  {formatINR(kpis.totalRevenue)}
                </span>
              </div>

              {revenueTrend.length > 0 ? (
                <ResponsiveContainer width="100%" height={270}>
                  <AreaChart data={revenueTrend} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="swadyumRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#0a5a32" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#0a5a32" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e1ebe4" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#52645a' }}
                      axisLine={{ stroke: '#e1ebe4' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#52645a' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `₹${v >= 1000 ? `${(v / 1000).toFixed(0)}k` : v}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#e1ebe4',
                        borderRadius: '0.75rem',
                        color: '#112018',
                        fontSize: '0.75rem',
                      }}
                      formatter={(val, name) =>
                        name === 'revenue'
                          ? [`₹${Number(val).toLocaleString('en-IN')}`, 'Revenue']
                          : [val, 'Orders']
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      stroke="#0a5a32"
                      strokeWidth={2.5}
                      fill="url(#swadyumRevenueGrad)"
                      activeDot={{ r: 5, fill: '#e8a83a', stroke: '#0a5a32', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="h-64 flex items-center justify-center text-[#52645a] text-sm">
                  No paid revenue data in this range
                </div>
              )}
            </div>

            {/* Order Status Funnel */}
            <div className="sw-card p-6 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-base font-bold text-[#112018]">Order Status Funnel</h3>
                    <p className="text-xs text-[#52645a]">Fulfillment progression</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/orders')}
                    className="text-xs font-semibold text-[#0a5a32] hover:underline flex items-center gap-1"
                  >
                    Board <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                <div className="space-y-3.5">
                  {funnelStages.map((stage) => {
                    const pct = Math.round((stage.count / funnelMax) * 100);
                    return (
                      <button
                        key={stage.label}
                        type="button"
                        onClick={() => navigate(`/orders?queue=${stage.queue}`)}
                        className="w-full text-left group"
                      >
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-semibold text-[#112018] group-hover:text-[#0a5a32] transition-colors">
                            {stage.label}
                          </span>
                          <span className="font-bold text-[#112018] tabular-nums">{stage.count}</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-[#f0f5f1] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${stage.count > 0 ? Math.max(pct, 6) : 0}%`,
                              backgroundColor: stage.color,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-[#e1ebe4] flex items-center justify-between text-xs text-[#52645a]">
                <span>Pending Payment: <strong className="text-[#112018]">{kpis.pipeline.pending}</strong></span>
                <span>Closed / Cancel: <strong className="text-[#112018]">{kpis.pipeline.cancelled}</strong></span>
              </div>
            </div>
          </div>

          {/* TIER 3 Bottom Row: Top Selling Products + Recent Urgent Orders */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Top Selling Products */}
            <div className="sw-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-[#112018]">Top Selling Products</h3>
                  <p className="text-xs text-[#52645a]">Best-performing pickle SKUs by revenue</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/products')}
                  className="text-xs font-semibold text-[#0a5a32] hover:underline flex items-center gap-1"
                >
                  Catalog <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-2">
                {topProducts.length === 0 ? (
                  <div className="text-center text-[#52645a] text-sm py-10">No product sales in selected range</div>
                ) : (
                  topProducts.map((product, i) => (
                    <div
                      key={product.name}
                      className="flex justify-between items-center p-3 hover:bg-[#f6f8f6] rounded-xl border border-[#e1ebe4]/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 border ${
                            i === 0
                              ? 'bg-[#fef6e7] text-[#92400e] border-[#fde68a]'
                              : 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                          }`}
                        >
                          #{i + 1}
                        </div>
                        <span className="font-semibold text-[#112018] text-sm truncate">{product.name}</span>
                      </div>
                      <div className="text-right shrink-0 ml-3">
                        <p className="font-bold text-[#112018] text-sm">{formatINR(product.revenue)}</p>
                        <p className="text-xs text-[#52645a]">{product.sales} units</p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Recent Urgent Orders */}
            <div className="sw-card p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-[#112018]">Recent Urgent Orders</h3>
                  <p className="text-xs text-[#52645a]">Paid ready-to-pack & pending orders needing attention</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/orders?queue=needs_action')}
                  className="text-xs font-semibold text-[#0a5a32] hover:underline flex items-center gap-1"
                >
                  Process Queue <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              <div className="space-y-2">
                {urgentOrders.length === 0 ? (
                  <div className="text-center text-[#52645a] text-sm py-10">
                    All urgent orders have been dispatched!
                  </div>
                ) : (
                  urgentOrders.map((order) => {
                    const cust = getCustomerInfo(order);
                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => navigate(`/orders?order=${order.id}`)}
                        className="w-full text-left flex items-center justify-between gap-3 p-3 rounded-xl border border-[#e1ebe4] hover:border-[#0a5a32]/50 hover:bg-[#f6f8f6] transition-all group"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="px-2.5 py-1 rounded-lg bg-[#f6f8f6] border border-[#e1ebe4] font-mono text-xs font-bold text-[#112018] group-hover:text-[#0a5a32] shrink-0">
                            #{shortId(order.id)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#112018] truncate">{cust.name}</p>
                            <p className="text-xs text-[#52645a] flex items-center gap-1.5 mt-0.5">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{timeAgo(order.created_at)}</span>
                              {cust.phone && <span>· {cust.phone}</span>}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${getOrderStatusColor(order.status)}`}>
                            {order.status}
                          </span>
                          <span className="font-bold text-sm text-[#112018] tabular-nums">
                            {formatINR(order.total)}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#52645a] group-hover:translate-x-0.5 transition-transform" />
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
