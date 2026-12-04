import { supabaseAdmin } from '../config/supabaseClient.js';

/**
 * Generates a deterministic-prefix invoice number: INV-YYYYMMDD-XXXX.
 */
function buildInvoiceNumber() {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const suffix = String(Math.floor(1000 + Math.random() * 9000));
    return `INV-${dateStr}-${suffix}`;
}

/**
 * Rounds currency amounts cleanly to 2 decimal places.
 */
function round2(value) {
    return Number((Number(value) || 0).toFixed(2));
}

/**
 * Generates or updates a GST-compliant invoice (CGST+SGST, IGST, or Bill of Supply)
 * for the given order ID using store_settings ('default').
 *
 * @param {string} orderId
 * @returns {Promise<object>} Upserted invoice record
 */
export async function generateOrUpdateInvoiceForOrder(orderId) {
    if (!orderId) {
        throw new Error('orderId is required to generate an invoice.');
    }

    const [{ data: order, error: orderErr }, { data: settings }] = await Promise.all([
        supabaseAdmin
            .from('orders')
            .select('*, order_items(*)')
            .eq('id', orderId)
            .single(),
        supabaseAdmin
            .from('store_settings')
            .select('*')
            .eq('id', 'default')
            .maybeSingle(),
    ]);

    if (orderErr || !order) {
        const err = new Error('Order not found.');
        err.status = 404;
        throw err;
    }

    const shippingAddress = order.shipping_address || order.shipping_details || {};
    const billingAddress = order.billing_details || order.billing_address || shippingAddress;

    const rawItems = Array.isArray(order.order_items) && order.order_items.length > 0
        ? order.order_items
        : (Array.isArray(order.items) ? order.items : []);

    const productDetails = rawItems.map((item) => {
        const qty = Number(item.quantity || 1);
        const unitPrice = Number(item.unit_price ?? item.price ?? 0);
        const discount = Number(item.discount || 0);
        const finalPrice = Number(item.final_price ?? item.total_price ?? (unitPrice * qty - discount));
        return {
            name: item.product_name || item.name || 'Item',
            sku: item.sku || '',
            variant: item.weight_label || item.variant || '',
            quantity: qty,
            unit_price: unitPrice,
            discount,
            final_price: finalPrice,
        };
    });

    const subtotal = round2(order.subtotal ?? productDetails.reduce((acc, i) => acc + i.final_price, 0));
    const discount = round2(order.discount_amount ?? order.discount ?? 0);
    const shippingCharges = round2(order.shipping_fee ?? order.shipping_cost ?? order.shipping ?? 0);
    const grandTotal = round2(order.total ?? Math.max(0, subtotal - discount + shippingCharges));

    const gstin = String(settings?.gstin || '').trim();
    const fssaiNumber = String(settings?.fssai_number || '').trim() || null;
    const hsnCode = String(settings?.default_hsn || '20019000').trim();
    const businessState = String(settings?.business_state || 'Bihar').trim().toLowerCase();
    const shippingState = String(shippingAddress.state || billingAddress.state || '').trim().toLowerCase();
    const gstRate = Number(settings?.gst_rate_percent ?? 12);

    let taxMode = 'bill_of_supply';
    let tax = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (gstin) {
        const totalTaxable = Math.max(0, grandTotal);
        tax = gstRate > 0 ? round2((totalTaxable * gstRate) / (100 + gstRate)) : 0;

        if (shippingState && businessState && shippingState === businessState) {
            taxMode = 'cgst_sgst';
            cgstAmount = round2(tax / 2);
            sgstAmount = round2(tax - cgstAmount);
        } else {
            taxMode = 'igst';
            igstAmount = tax;
        }
    }

    const { data: existingInvoice } = await supabaseAdmin
        .from('invoices')
        .select('id, invoice_number')
        .eq('order_id', orderId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

    const invoicePayload = {
        order_id: orderId,
        customer_id: order.customer_id || null,
        invoice_date: new Date().toISOString(),
        customer_name: shippingAddress.name || order.customer_name || '',
        customer_email: shippingAddress.email || order.customer_email || '',
        customer_phone: shippingAddress.phone || order.customer_phone || '',
        billing_address: billingAddress,
        shipping_address: shippingAddress,
        product_details: productDetails,
        subtotal,
        discount,
        shipping_charges: shippingCharges,
        tax,
        gst_number: gstin || null,
        fssai_number: fssaiNumber,
        hsn_code: hsnCode,
        tax_mode: taxMode,
        cgst_amount: cgstAmount,
        sgst_amount: sgstAmount,
        igst_amount: igstAmount,
        grand_total: grandTotal,
        status: 'Generated',
    };

    if (existingInvoice?.id) {
        const { data: updated, error: updateErr } = await supabaseAdmin
            .from('invoices')
            .update({
                ...invoicePayload,
                invoice_number: existingInvoice.invoice_number,
            })
            .eq('id', existingInvoice.id)
            .select()
            .single();

        if (updateErr) throw updateErr;
        return updated;
    }

    // Retry once if random 4-digit suffix collides on invoice_number unique constraint
    for (let attempt = 0; attempt < 3; attempt++) {
        const invoiceNumber = buildInvoiceNumber();
        const { data: inserted, error: insertErr } = await supabaseAdmin
            .from('invoices')
            .insert([{
                ...invoicePayload,
                invoice_number: invoiceNumber,
            }])
            .select()
            .single();

        if (!insertErr) return inserted;
        if (insertErr.code !== '23505') throw insertErr;
    }

    throw new Error('Failed to generate unique invoice number.');
}
