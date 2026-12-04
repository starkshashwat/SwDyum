// ============================================================================
// controllers/orders.controller.js
// ----------------------------------------------------------------------------
// Read + status/tracking-update controller for `orders`. Per the task's
// explicit rule: NO POST /orders (orders originate from checkout/webhooks
// elsewhere, not from this admin API) and NO DELETE /orders (orders are a
// permanent business record). Only GET (list, single-with-nested-items) and
// PATCH (status/tracking/payment_status) are implemented.
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { resilientQuery } from '../utils/resilientQuery.js';
import { generateOrUpdateInvoiceForOrder } from '../services/invoice.service.js';
import { CommunicationService } from '../services/communication.service.js';
import { logger } from '../utils/logger.js';

/**
 * GET /orders
 * Paginated list, filterable by status, payment_status, customer_email,
 * and a created_at date range (date_from/date_to).
 */
export const listOrders = asyncHandler(async (req, res) => {
    const { page, limit, status, payment_status, customer_email, date_from, date_to } = req.query;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, error, count } = await resilientQuery(supabaseAdmin, {
        table: 'orders',
        select: '*',
        order: 'created_at',
        ascending: false,
        range: [from, to],
        count: true,
        filters: (q) => {
            if (status) q = q.eq('status', status);
            if (payment_status) q = q.eq('payment_status', payment_status);
            if (customer_email) q = q.ilike('customer_email', `%${customer_email}%`);
            if (date_from) q = q.gte('created_at', date_from);
            if (date_to) q = q.lte('created_at', date_to);
            return q;
        },
    });

    if (error) throw error;
    res.json({ data: data || [], pagination: { page, limit, total: count || 0 } });
});

/**
 * GET /orders/:id
 * Single order with nested order_items (read-only join — order_items have
 * no independent CRUD routes per the task's instructions; they are always
 * read as part of their parent order).
 */
export const getOrder = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data, error } = await resilientQuery(supabaseAdmin, {
        table: 'orders',
        select: '*, order_items(*)',
        single: true,
        filters: (q) => q.eq('id', id),
    });

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Order not found.' });
        throw error;
    }
    res.json({ data });
});

/**
 * GET /orders/stats
 * Grouped counts + paid revenue per order status, for the admin summary
 * cards. Replaces the client's old "fetch 1000 orders and count" approach.
 */
export const getOrderStats = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('orders')
        .select('status, payment_status, total');
    if (error) throw error;

    const stats = {};
    for (const row of data || []) {
        const status = row.status || 'Pending';
        if (!stats[status]) stats[status] = { count: 0, revenue: 0 };
        stats[status].count += 1;
        if (row.payment_status === 'Paid') stats[status].revenue += Number(row.total || 0);
    }
    res.json({ data: stats });
});

/**
 * GET /orders/pipeline-counts
 * Returns counts grouped by admin pipeline buckets.
 */
export const getPipelineCounts = asyncHandler(async (req, res) => {
    const { data, error } = await supabaseAdmin
        .from('orders')
        .select('status');
    if (error) throw error;

    const counts = {
        all: 0,
        needs_action: 0,
        unpaid: 0,
        processing: 0,
        shipped: 0,
        delivered: 0,
        closed: 0,
    };

    for (const row of data || []) {
        counts.all += 1;
        switch (row.status || 'Pending') {
            case 'Paid':
                counts.needs_action += 1;
                break;
            case 'Pending':
                counts.unpaid += 1;
                break;
            case 'Processing':
                counts.processing += 1;
                break;
            case 'Shipped':
                counts.shipped += 1;
                break;
            case 'Delivered':
                counts.delivered += 1;
                break;
            case 'Cancelled':
            case 'Failed':
            case 'Refunded':
                counts.closed += 1;
                break;
            default:
                break;
        }
    }

    res.json({ data: counts });
});

/**
 * POST /orders/:id/generate-invoice
 * Generates or updates the GST invoice for an order.
 */
export const generateOrderInvoice = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const invoice = await generateOrUpdateInvoiceForOrder(id);
    res.json({ data: invoice });
});

const STATUS_TO_AUTOMATION_EVENT = {
    Paid: 'order_confirmed',
    Processing: 'order_processing',
    Shipped: 'order_shipped',
    Delivered: 'order_delivered',
    Cancelled: 'order_cancelled',
    Refunded: 'refund_completed',
};

const STATUS_TO_MANDATORY_ALERT = {
    Paid: 'order_confirmed',
    Shipped: 'order_shipped',
    Delivered: 'order_delivered',
    Cancelled: 'order_cancelled',
};

const INVOICE_TRANSITION_STATUSES = new Set(['Paid', 'Processing', 'Shipped', 'Delivered']);

async function insertAutomationEventSafely(eventName, orderData) {
    const eventId = `${orderData.id}_${eventName}`;
    const baseRow = {
        event_id: eventId,
        event_name: eventName,
        customer_id: orderData.customer_id || null,
        payload: orderData,
        processed: false,
    };

    let { error } = await supabaseAdmin
        .from('automation_events')
        .insert({ ...baseRow, order_id: orderData.id });

    // Fallback when automation_events schema does not have order_id column
    if (error && (error.code === 'PGRST204' || String(error.message || '').includes('order_id'))) {
        ({ error } = await supabaseAdmin.from('automation_events').insert(baseRow));
    }

    if (error && error.code !== '23505') {
        logger.warn('Failed to insert automation_events row', { eventId, error: error.message });
    }
}

async function handleOrderStatusTransition(previousStatus, updatedOrder) {
    const newStatus = updatedOrder?.status;
    if (!newStatus || previousStatus === newStatus) return;

    if (INVOICE_TRANSITION_STATUSES.has(newStatus)) {
        try {
            await generateOrUpdateInvoiceForOrder(updatedOrder.id);
        } catch (invErr) {
            logger.warn('Non-fatal invoice generation failure on status transition', {
                orderId: updatedOrder.id,
                newStatus,
                error: invErr.message,
            });
        }
    }

    const automationEvent = STATUS_TO_AUTOMATION_EVENT[newStatus];
    if (automationEvent) {
        try {
            await insertAutomationEventSafely(automationEvent, updatedOrder);
        } catch (autoErr) {
            logger.warn('Non-fatal automation_events insert failure', {
                orderId: updatedOrder.id,
                automationEvent,
                error: autoErr.message,
            });
        }
    }

    const alertEvent = STATUS_TO_MANDATORY_ALERT[newStatus];
    if (alertEvent && typeof CommunicationService?.dispatchMandatoryAlert === 'function') {
        try {
            await CommunicationService.dispatchMandatoryAlert(alertEvent, updatedOrder);
        } catch (alertErr) {
            logger.warn('Non-fatal CommunicationService alert failure', {
                orderId: updatedOrder.id,
                alertEvent,
                error: alertErr.message,
            });
        }
    }

    if (newStatus === 'Shipped' || newStatus === 'Delivered') {
        triggerNotification(supabaseAdmin, automationEvent, updatedOrder).catch((err) => {
            logger.warn(`Failed to trigger legacy ${automationEvent} notification`, { error: err.message });
        });
    }
}

/**
 * PATCH /orders/:id
 * Updates ONLY status, payment_status, tracking_number, tracking_history
 * (enforced by updateOrderSchema — no other order fields, e.g. total or
 * shipping_address, are writable via this endpoint).
 */
export const updateOrder = asyncHandler(async (req, res) => {
    const { id } = req.params;
    
    // Fetch original order to check for status changes (and to append
    // tracking entries server-side below).
    const { data: originalOrder } = await resilientQuery(supabaseAdmin, {
        table: 'orders',
        select: 'status, customer_email, customer_phone, shipping_details, tracking_history',
        single: true,
        filters: (q) => q.eq('id', id),
    });

    // Server-side timeline append: clients send { status, note } and the
    // controller appends the entry to the existing tracking_history. This
    // replaces the admin UI's old read-modify-write PATCH, which lost
    // concurrent entries (two admins / webhook + admin).
    if (req.body.tracking_entry) {
        const entry = {
            status: req.body.tracking_entry.status || req.body.status || originalOrder?.status || 'Updated',
            note: req.body.tracking_entry.note || '',
            timestamp: new Date().toISOString(),
        };
        const existingHistory = Array.isArray(originalOrder?.tracking_history) ? originalOrder.tracking_history : [];
        req.body.tracking_history = [...existingHistory, entry];
        delete req.body.tracking_entry;
        // A note-only update must not reset the order status
        if (!req.body.status) req.body.status = originalOrder?.status;
    }

    const { data, error } = await supabaseAdmin
        .from('orders')
        .update({ ...req.body, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*, order_items(*)')
        .single();

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Order not found.' });
        throw error;
    }
    // Trigger post-transition side effects if status changed
    if (originalOrder && req.body.status && originalOrder.status !== req.body.status) {
        await handleOrderStatusTransition(originalOrder.status, data);
    }

    res.json({ data });
});

/**
 * PATCH /orders/:id/status
 * Dedicated status transition endpoint: appends tracking_history, generates
 * invoice on Paid/Processing/Shipped/Delivered, records automation_events,
 * and dispatches mandatory CommunicationService alerts.
 */
export const updateOrderStatus = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status, note, tracking_number, courier_name } = req.body;

    const { data: originalOrder, error: fetchError } = await resilientQuery(supabaseAdmin, {
        table: 'orders',
        select: 'status, tracking_history, tracking_number',
        single: true,
        filters: (q) => q.eq('id', id),
    });

    if (fetchError) {
        if (fetchError.code === 'PGRST116') return res.status(404).json({ error: 'Order not found.' });
        throw fetchError;
    }

    const existingHistory = Array.isArray(originalOrder?.tracking_history) ? originalOrder.tracking_history : [];
    const entry = {
        status,
        note: note || `Status updated to ${status}`,
        timestamp: new Date().toISOString(),
    };

    const baseUpdate = {
        status,
        tracking_history: [...existingHistory, entry],
        updated_at: new Date().toISOString(),
    };
    if (tracking_number !== undefined) baseUpdate.tracking_number = tracking_number;

    let updateRes = await supabaseAdmin
        .from('orders')
        .update(courier_name !== undefined ? { ...baseUpdate, courier_name } : baseUpdate)
        .eq('id', id)
        .select('*, order_items(*)')
        .single();

    if (updateRes.error && courier_name !== undefined && (updateRes.error.code === 'PGRST204' || String(updateRes.error.message || '').includes('courier_name'))) {
        updateRes = await supabaseAdmin
            .from('orders')
            .update(baseUpdate)
            .eq('id', id)
            .select('*, order_items(*)')
            .single();
    }

    if (updateRes.error) {
        if (updateRes.error.code === 'PGRST116') return res.status(404).json({ error: 'Order not found.' });
        throw updateRes.error;
    }

    await handleOrderStatusTransition(originalOrder?.status, updateRes.data);

    res.json({ data: updateRes.data });
});

async function triggerNotification(supabaseAdmin, eventType, orderData) {
    const { data: setting } = await supabaseAdmin
        .from('notification_settings')
        .select('*')
        .eq('event_type', eventType)
        .eq('is_enabled', true)
        .single();

    if (!setting || !setting.template_name) return;

    let phone = orderData.shipping_details?.phone || orderData.customer_phone || orderData.shipping_address?.phone;
    if (!phone) return;

    phone = phone.startsWith('+') ? phone : `+91${phone}`;

    // Resolve dynamic variables based on mappings
    const mappings = setting.variable_mappings || {};
    const components = [];

    const resolveVariable = (field) => {
      if (!field) return '';
      const addr = orderData.shipping_details || orderData.shipping_address || {};
      switch (field) {
        case 'customer_name': return addr.name || orderData.customer_name || 'Customer';
        case 'order_number': return orderData.id ? orderData.id.split('-')[0].toUpperCase() : 'Order';
        case 'order_date': return orderData.created_at ? new Date(orderData.created_at).toLocaleDateString() : new Date().toLocaleDateString();
        case 'total_amount': return orderData.total ? `₹${orderData.total}` : '';
        case 'payment_status': return orderData.payment_status || 'Pending';
        case 'payment_method': return orderData.payment_method || 'Online';
        case 'delivery_address': return [addr.address_line1, addr.address_line2, addr.city].filter(Boolean).join(', ') || '';
        case 'tracking_number': return orderData.tracking_number || '';
        case 'tracking_url': return orderData.tracking_url || '';
        case 'courier_name': return orderData.courier_name || '';
        case 'support_phone': return '+91 9999999999'; // Replace with actual support phone
        case 'brand_name': return 'Swadyum';
        default: return '';
      }
    };

    // Format components for Meta API
    for (const [compType, vars] of Object.entries(mappings)) {
      if (Object.keys(vars).length === 0) continue;
      
      const parameters = [];
      const sortedIndexes = Object.keys(vars).sort((a, b) => parseInt(a) - parseInt(b));
      
      for (const index of sortedIndexes) {
        const field = vars[index];
        const value = resolveVariable(field) || ' ';
        parameters.push({ type: 'text', text: String(value).substring(0, 1024) });
      }

      if (parameters.length > 0) {
        components.push({
          type: compType.toLowerCase(),
          parameters
        });
      }
    }

    await supabaseAdmin.functions.invoke('send-whatsapp-message', {
        body: {
            phone: phone,
            type: 'template',
            template: {
                name: setting.template_name,
                language: { code: setting.template_language },
                components: components.length > 0 ? components : undefined
            }
        }
    });
}
