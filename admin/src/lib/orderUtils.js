// ════════════════════════════════════════════════════════════════════════════
// orderUtils.js — shared helpers for the admin Orders UI
// Used by OrdersManager.jsx and orders/* components to avoid duplicating
// status colors, customer-info extraction, item counts, and CSV export logic.
//
// Status enums here mirror the backend zod enums in
// backend/src/validators/order.schema.js (which in turn mirror the CHECK
// constraints on the `orders` table in
// migrations/v2_normalized_schema/003_commerce.sql):
//   order status:   Pending, Paid, Processing, Shipped, Delivered, Cancelled,
//                   Failed, Refunded
//   payment status: Pending, Paid, Failed, Refunded
// ════════════════════════════════════════════════════════════════════════════

import { format } from 'date-fns';

// Canonical status lists — must match backend/src/validators/order.schema.js.
export const ORDER_STATUSES = [
    'Pending', 'Paid', 'Processing', 'Shipped', 'Delivered',
    'Cancelled', 'Failed', 'Refunded',
];

export const PAYMENT_STATUSES = [
    'Pending', 'Paid', 'Failed', 'Refunded',
];

export const QUEUE_TABS = [
    { id: 'all', label: 'All Orders', statuses: null, dotClass: 'bg-[#52645a]' },
    { id: 'needs_action', label: 'Ready to Pack', statuses: ['Paid'], dotClass: 'bg-red-500' },
    { id: 'unpaid', label: 'Unpaid / Pending', statuses: ['Pending'], dotClass: 'bg-amber-500' },
    { id: 'processing', label: 'Processing', statuses: ['Processing'], dotClass: 'bg-sky-500' },
    { id: 'shipped', label: 'Shipped', statuses: ['Shipped'], dotClass: 'bg-violet-500' },
    { id: 'delivered', label: 'Delivered', statuses: ['Delivered'], dotClass: 'bg-[#0a5a32]' },
    { id: 'closed', label: 'Failed / Cancelled', statuses: ['Cancelled', 'Failed', 'Refunded'], dotClass: 'bg-slate-400' },
];

export const FUNNEL_STAGES = [
    {
        id: 'needs_action',
        label: 'Ready to Pack',
        sublabel: 'Paid',
        statuses: ['Paid'],
        dotClass: 'bg-red-500',
        activeClass: 'border-red-500 bg-red-50/70 ring-2 ring-red-500/15',
        pillClass: 'bg-red-100 text-red-700',
        urgent: true,
    },
    {
        id: 'processing',
        label: 'AWB Ready',
        sublabel: 'Processing',
        statuses: ['Processing'],
        dotClass: 'bg-sky-500',
        activeClass: 'border-sky-500 bg-sky-50/70 ring-2 ring-sky-500/15',
        pillClass: 'bg-sky-100 text-sky-800',
        urgent: false,
    },
    {
        id: 'shipped',
        label: 'In Transit',
        sublabel: 'Shipped',
        statuses: ['Shipped'],
        dotClass: 'bg-violet-500',
        activeClass: 'border-violet-500 bg-violet-50/70 ring-2 ring-violet-500/15',
        pillClass: 'bg-violet-100 text-violet-800',
        urgent: false,
    },
    {
        id: 'delivered',
        label: 'Delivered',
        sublabel: 'Completed',
        statuses: ['Delivered'],
        dotClass: 'bg-[#0a5a32]',
        activeClass: 'border-[#0a5a32] bg-[#eaf3ee] ring-2 ring-[#0a5a32]/15',
        pillClass: 'bg-[#eaf3ee] text-[#0a5a32]',
        urgent: false,
    },
    {
        id: 'unpaid',
        label: 'Unpaid / Failed / RTO',
        sublabel: 'Pending · Closed',
        statuses: ['Pending', 'Cancelled', 'Failed', 'Refunded'],
        dotClass: 'bg-amber-500',
        activeClass: 'border-amber-500 bg-amber-50/70 ring-2 ring-amber-500/15',
        pillClass: 'bg-amber-100 text-amber-800',
        urgent: false,
    },
];

export const KANBAN_COLUMNS = [
    {
        id: 'Paid',
        title: 'Ready to Pack',
        subtitle: 'Paid orders',
        statuses: ['Paid'],
        dotClass: 'bg-red-500',
        headerBg: 'bg-red-50/70 border-red-200',
        countClass: 'bg-red-100 text-red-700',
    },
    {
        id: 'Processing',
        title: 'Processing / AWB Ready',
        subtitle: 'Packed & manifested',
        statuses: ['Processing'],
        dotClass: 'bg-sky-500',
        headerBg: 'bg-sky-50/70 border-sky-200',
        countClass: 'bg-sky-100 text-sky-800',
    },
    {
        id: 'Shipped',
        title: 'In Transit',
        subtitle: 'With courier partner',
        statuses: ['Shipped'],
        dotClass: 'bg-violet-500',
        headerBg: 'bg-violet-50/70 border-violet-200',
        countClass: 'bg-violet-100 text-violet-800',
    },
    {
        id: 'Delivered',
        title: 'Delivered',
        subtitle: 'Fulfilled',
        statuses: ['Delivered'],
        dotClass: 'bg-[#0a5a32]',
        headerBg: 'bg-[#eaf3ee] border-[#cbe0d3]',
        countClass: 'bg-[#d5eadf] text-[#0a5a32]',
    },
    {
        id: 'Cancelled',
        title: 'Cancelled / Failed',
        subtitle: 'Pending · Closed',
        statuses: ['Pending', 'Cancelled', 'Failed', 'Refunded'],
        dotClass: 'bg-amber-500',
        headerBg: 'bg-amber-50/70 border-amber-200',
        countClass: 'bg-amber-100 text-amber-800',
    },
];

export const STATUS_CARDS = [
    { key: 'Pending', label: 'Pending Payment', orderStatuses: ['Pending'], dotClass: 'bg-amber-500' },
    { key: 'Paid', label: 'Paid / New', orderStatuses: ['Paid'], dotClass: 'bg-sky-500' },
    { key: 'Processing', label: 'Processing', orderStatuses: ['Processing'], dotClass: 'bg-[#0a5a32]' },
    { key: 'Shipped', label: 'Shipped', orderStatuses: ['Shipped'], dotClass: 'bg-violet-500' },
    { key: 'Delivered', label: 'Delivered', orderStatuses: ['Delivered'], dotClass: 'bg-emerald-600' },
    { key: 'Cancelled', label: 'Cancelled / Failed', orderStatuses: ['Cancelled', 'Failed'], dotClass: 'bg-red-500' },
];

// Tailwind classes for order status pills.
export function getOrderStatusColor(status) {
    const colors = {
        'Pending': 'bg-amber-50 text-amber-800 border border-amber-200',
        'Paid': 'bg-sky-50 text-sky-800 border border-sky-200',
        'Processing': 'bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]',
        'Shipped': 'bg-violet-50 text-violet-800 border border-violet-200',
        'Delivered': 'bg-emerald-50 text-emerald-800 border border-emerald-200',
        'Cancelled': 'bg-red-50 text-red-700 border border-red-200',
        'Failed': 'bg-red-50 text-red-700 border border-red-200',
        'Refunded': 'bg-slate-100 text-slate-700 border border-slate-200',
    };
    return colors[status] || 'bg-slate-100 text-slate-700 border border-slate-200';
}

// Tailwind classes for payment status pills + a dot color for compact list rows.
export function getPaymentStatusColor(status) {
    const colors = {
        'Paid': 'bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]',
        'Pending': 'bg-amber-50 text-amber-800 border border-amber-200',
        'Failed': 'bg-red-50 text-red-700 border border-red-200',
        'Refunded': 'bg-slate-100 text-slate-700 border border-slate-200',
    };
    return colors[status] || 'bg-slate-100 text-slate-700 border border-slate-200';
}

export function getPaymentDotColor(status) {
    const dots = {
        'Paid': 'bg-[#0a5a32]',
        'Pending': 'bg-amber-500',
        'Failed': 'bg-red-500',
        'Refunded': 'bg-slate-400',
    };
    return dots[status] || 'bg-slate-400';
}

// Extract a normalized customer info object from an order row.
export function getCustomerInfo(order) {
    const shipping = order?.shipping_address || order?.shipping_details || {};
    return {
        name: order?.customer_name || shipping.name || 'Guest',
        email: order?.customer_email || shipping.email || '',
        phone: order?.customer_phone || shipping.phone || '',
    };
}

// Avatar initial for the customer (first letter of the name).
export function getCustomerInitial(order) {
    const name = getCustomerInfo(order).name || '?';
    return name.charAt(0).toUpperCase();
}

// Total quantity of items in an order across order_items or fallback items JSON.
export function getItemCount(order) {
    if (!order) return 0;
    const orderItemsCount = (order.order_items || []).reduce(
        (s, i) => s + Number(i.quantity || 1),
        0,
    );
    if (orderItemsCount > 0) return orderItemsCount;
    return Array.isArray(order.items)
        ? order.items.reduce((s, i) => s + Number(i.quantity || 1), 0)
        : 0;
}

// Short display ID for an order.
export function shortId(id) {
    if (!id) return '';
    return String(id).substring(0, 8).toUpperCase();
}

// Normalize phone number for WhatsApp wa.me links (Indian +91 default).
export function formatPhone(phone) {
    if (!phone) return '';
    let digits = String(phone).replace(/\D/g, '');
    if (digits.length === 10) digits = `91${digits}`;
    if (digits.length === 11 && digits.startsWith('0')) digits = `91${digits.slice(1)}`;
    return digits;
}

// Guarded date-fns formatter so invalid or missing dates never throw.
export function formatDateSafe(dateStr, pattern = "dd MMM yyyy 'at' hh:mm a") {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    try {
        return format(d, pattern);
    } catch {
        return '—';
    }
}

// Relative-time formatter ("2m ago", "3h ago", "2d ago").
export function timeAgo(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return '—';
    const diff = Date.now() - d.getTime();
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return 'just now';
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 7) return `${day}d ago`;
    try {
        return format(d, 'dd MMM yyyy');
    } catch {
        return '—';
    }
}

// Format an INR amount with grouping.
export function formatINR(amount) {
    return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

// Escape CSV cells to prevent formula/DDE injection in Excel/Sheets (=, +, -, @, \t, \r).
export function escapeCsvCell(value) {
    let str = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
        str = `'${str}`;
    }
    return `"${str.replace(/"/g, '""')}"`;
}

// Export an array of orders to a CSV file (browser download).
export function exportOrdersCSV(orders) {
    if (!orders || orders.length === 0) return;
    const headers = ['Order ID', 'Date', 'Customer', 'Email', 'Phone', 'Items', 'Total', 'Payment Status', 'Order Status', 'AWB', 'Coupon'];
    const rows = orders.map((o) => {
        const c = getCustomerInfo(o);
        return [
            o.id,
            o.created_at ? formatDateSafe(o.created_at, 'dd-MMM-yyyy') : '',
            c.name, c.email, c.phone,
            getItemCount(o),
            o.total, o.payment_status || 'Pending', o.status || 'Pending',
            o.tracking_number || '',
            o.coupon_code || '',
        ];
    });
    const csv = [headers, ...rows]
        .map((r) => r.map(escapeCsvCell).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
}

// Copy text to the clipboard (returns true on success).
export async function copyToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}
