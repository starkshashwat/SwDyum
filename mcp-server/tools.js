import crypto from 'node:crypto';
import { z } from 'zod';

const ORDER_STATUSES = [
  'Pending',
  'Paid',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Failed',
  'Refunded',
];

const PAYMENT_STATUSES = ['Pending', 'Paid', 'Failed', 'Refunded'];

function round2(value) {
  return Number((Number(value) || 0).toFixed(2));
}

function normalizePhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function getVaultEncryptionKey() {
  const keyStr = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!keyStr || !keyStr.trim()) return null;
  const trimmed = keyStr.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  const utf8Buf = Buffer.from(keyStr, 'utf8');
  if (utf8Buf.length === 32) return utf8Buf;
  return crypto.createHash('sha256').update(keyStr, 'utf8').digest();
}

function decryptVaultJson(ciphertext) {
  const key = getVaultEncryptionKey();
  if (!key || !ciphertext) return null;
  const parts = String(ciphertext).split(':');
  if (parts.length !== 3) return null;
  const [ivHex, authTagHex, cipherHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'), {
    authTagLength: 16,
  });
  decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
  let decrypted = decipher.update(cipherHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return JSON.parse(decrypted);
}

/**
 * Validates `process.env.SWADYUM_API_KEY` against `admin_api_keys` (SHA-256 hash,
 * active status, expiry, and required tool scope).
 * If `SWADYUM_API_KEY` is unset, allows trusted local service-role execution.
 */
async function verifyApiKeyAndScope(supabase, requiredScope) {
  const rawKey = (process.env.SWADYUM_API_KEY || '').trim();
  if (!rawKey) {
    return { mode: 'service_role_local', keyRow: null };
  }

  const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
  const { data: keyRow, error } = await supabase
    .from('admin_api_keys')
    .select('id, name, key_prefix, scopes, is_active, expires_at, created_by')
    .eq('key_hash', keyHash)
    .maybeSingle();

  if (error) {
    throw new Error(`API key verification failed: ${error.message}`);
  }
  if (!keyRow) {
    throw new Error('Unauthorized: SWADYUM_API_KEY is invalid.');
  }
  if (!keyRow.is_active) {
    throw new Error(`Unauthorized: API key "${keyRow.name}" has been revoked.`);
  }
  if (keyRow.expires_at && Date.parse(keyRow.expires_at) <= Date.now()) {
    throw new Error(`Unauthorized: API key "${keyRow.name}" has expired.`);
  }

  const scopes = Array.isArray(keyRow.scopes) ? keyRow.scopes : [];
  if (requiredScope && !scopes.includes(requiredScope) && !scopes.includes('*')) {
    throw new Error(
      `Forbidden: API key "${keyRow.name}" lacks required scope "${requiredScope}".`
    );
  }

  // Non-blocking last_used_at touch
  supabase
    .from('admin_api_keys')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', keyRow.id)
    .then(() => {})
    .catch(() => {});

  return { mode: 'api_key', keyRow };
}

async function logMcpAudit(supabase, { keyRow, toolName, resourceType, resourceId, args, success, error }) {
  try {
    await supabase.from('admin_audit_logs').insert({
      actor_id: keyRow?.created_by || null,
      actor_email: keyRow ? `mcp:${keyRow.name} (${keyRow.key_prefix})` : 'mcp@local',
      actor_type: 'mcp',
      action: `mcp.tool.${toolName}`,
      resource_type: resourceType || 'mcp',
      resource_id: resourceId ? String(resourceId) : null,
      metadata: {
        args: args || {},
        success: Boolean(success),
        error: error || null,
        auth_mode: keyRow ? 'api_key' : 'service_role_local',
        key_prefix: keyRow?.key_prefix || null,
      },
    });
  } catch (err) {
    console.error(`[swadyum-mcp] audit log failed for ${toolName}:`, err.message);
  }
}

function registerWrappedTool(server, supabase, def) {
  server.registerTool(
    def.name,
    {
      title: def.title,
      description: `${def.description} [Required scope: ${def.scope}]`,
      inputSchema: def.inputSchema,
    },
    async (args = {}) => {
      let authCtx = { keyRow: null };
      try {
        authCtx = await verifyApiKeyAndScope(supabase, def.scope);
        const result = await def.handler(supabase, args, authCtx);
        const resourceId = def.getResourceId ? def.getResourceId(args, result) : null;
        await logMcpAudit(supabase, {
          keyRow: authCtx.keyRow,
          toolName: def.name,
          resourceType: def.resourceType,
          resourceId,
          args,
          success: true,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        await logMcpAudit(supabase, {
          keyRow: authCtx.keyRow,
          toolName: def.name,
          resourceType: def.resourceType,
          resourceId: def.getResourceId ? def.getResourceId(args, null) : null,
          args,
          success: false,
          error: err.message,
        });
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message }, null, 2) }],
          isError: true,
        };
      }
    }
  );
}

/**
 * Registers all 14 Swadyum OS operational tools onto an `McpServer` instance.
 */
export function registerSwadyumTools(server, supabase) {
  const tools = [
    // 1. get_dashboard_pulse
    {
      name: 'get_dashboard_pulse',
      title: 'Get Dashboard Pulse',
      scope: 'analytics:read',
      resourceType: 'analytics',
      description:
        'Returns real-time Swadyum store pulse: orders by status, paid revenue (total & last 30 days), low-stock variants, unread WhatsApp chats, and pending data deletions.',
      inputSchema: {
        days: z.number().int().min(1).max(365).optional().describe('Rolling revenue window in days (default 30).'),
      },
      handler: async (sb, args) => {
        const days = args.days ?? 30;
        const sinceIso = new Date(Date.now() - days * 86400 * 1000).toISOString();

        const [ordersRes, variantsRes, chatsRes, deletionsRes] = await Promise.all([
          sb.from('orders').select('id, status, payment_status, total, created_at'),
          sb.from('product_variants').select('id, sku, weight_label, stock_quantity, reserved_quantity, low_stock_threshold, product_id'),
          sb.from('whatsapp_chats').select('id, unread_count').gt('unread_count', 0),
          sb.from('account_deletion_requests').select('id', { count: 'exact', head: true }).eq('status', 'Pending'),
        ]);

        if (ordersRes.error) throw ordersRes.error;
        if (variantsRes.error) throw variantsRes.error;

        const byStatus = {};
        let totalPaidRevenue = 0;
        let windowPaidRevenue = 0;
        let windowOrderCount = 0;

        for (const o of ordersRes.data || []) {
          const st = o.status || 'Pending';
          byStatus[st] = (byStatus[st] || 0) + 1;
          const amount = Number(o.total || 0);
          if (o.payment_status === 'Paid') {
            totalPaidRevenue += amount;
            if (o.created_at >= sinceIso) windowPaidRevenue += amount;
          }
          if (o.created_at >= sinceIso) windowOrderCount += 1;
        }

        const lowStockVariants = (variantsRes.data || []).filter((v) => {
          const available = Number(v.stock_quantity || 0) - Number(v.reserved_quantity || 0);
          const threshold = Number(v.low_stock_threshold ?? 10);
          return available <= threshold;
        });

        return {
          total_orders: (ordersRes.data || []).length,
          orders_by_status: byStatus,
          total_paid_revenue_inr: round2(totalPaidRevenue),
          window_days: days,
          window_orders: windowOrderCount,
          window_paid_revenue_inr: round2(windowPaidRevenue),
          low_stock_variant_count: lowStockVariants.length,
          low_stock_variants: lowStockVariants.slice(0, 15),
          unread_whatsapp_chats: (chatsRes.data || []).length,
          pending_deletion_requests: deletionsRes.count ?? 0,
        };
      },
    },

    // 2. list_orders
    {
      name: 'list_orders',
      title: 'List Orders',
      scope: 'orders:read',
      resourceType: 'orders',
      description: 'Lists orders with optional filters for status, payment_status, search query (order ID, email, or phone), and pagination.',
      inputSchema: {
        status: z.enum(ORDER_STATUSES).optional(),
        payment_status: z.enum(PAYMENT_STATUSES).optional(),
        search: z.string().max(120).optional().describe('Search by order id, customer_email, or customer_phone.'),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
      handler: async (sb, args) => {
        const limit = args.limit ?? 25;
        const offset = args.offset ?? 0;

        let query = sb
          .from('orders')
          .select(
            'id, customer_id, total, subtotal, discount, shipping_cost, tax, status, payment_method, payment_status, customer_email, customer_phone, tracking_number, created_at, updated_at',
            { count: 'exact' }
          )
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);

        if (args.status) query = query.eq('status', args.status);
        if (args.payment_status) query = query.eq('payment_status', args.payment_status);
        if (args.search?.trim()) {
          const s = args.search.trim();
          query = query.or(`id.ilike.%${s}%,customer_email.ilike.%${s}%,customer_phone.ilike.%${s}%`);
        }

        const { data, error, count } = await query;
        if (error) throw error;
        return { orders: data || [], total: count ?? 0, limit, offset };
      },
    },

    // 3. get_order_details
    {
      name: 'get_order_details',
      title: 'Get Order Details',
      scope: 'orders:read',
      resourceType: 'orders',
      getResourceId: (args) => args.order_id,
      description: 'Fetches full order record including line items, shipments, GST invoice, and attached entity tags.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID'),
      },
      handler: async (sb, args) => {
        const { data: order, error } = await sb
          .from('orders')
          .select('*, order_items(*)')
          .eq('id', args.order_id)
          .single();

        if (error || !order) throw new Error(`Order "${args.order_id}" not found.`);

        const [{ data: shipments }, { data: invoices }, { data: tagRows }] = await Promise.all([
          sb.from('shipments').select('*').eq('order_id', args.order_id).order('created_at', { ascending: false }),
          sb.from('invoices').select('*').eq('order_id', args.order_id).order('created_at', { ascending: false }),
          sb
            .from('entity_tag_assignments')
            .select('id, source, customer_tags(id, name, color, category)')
            .eq('entity_type', 'order')
            .eq('entity_id', args.order_id),
        ]);

        return {
          order,
          shipments: shipments || [],
          invoices: invoices || [],
          tags: (tagRows || []).map((r) => r.customer_tags).filter(Boolean),
        };
      },
    },

    // 4. ship_order_one_click
    {
      name: 'ship_order_one_click',
      title: 'Ship Order One-Click',
      scope: 'shipping:write',
      resourceType: 'shipments',
      getResourceId: (args) => args.order_id,
      description:
        'Dispatches a 1-click Velocity forward shipment via the Express API when reachable/authenticated, or validates eligibility and records a Velocity dispatch workflow.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID to ship'),
        warehouse_id: z.string().uuid().optional().describe('Optional warehouse UUID override'),
        note: z.string().max(500).optional().describe('Optional dispatch note'),
      },
      handler: async (sb, args) => {
        const apiBase = (process.env.SWADYUM_API_BASE_URL || 'http://localhost:4000/api').replace(/\/+$/, '');
        const bearer = (process.env.SWADYUM_API_BEARER_TOKEN || process.env.SWADYUM_ADMIN_TOKEN || '').trim();

        // 1. Try Express API if an admin bearer token is configured
        if (bearer) {
          try {
            const resp = await fetch(`${apiBase}/orders/${encodeURIComponent(args.order_id)}/create-shipment`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${bearer}`,
              },
              body: JSON.stringify(args.warehouse_id ? { warehouse_id: args.warehouse_id } : {}),
            });
            const json = await resp.json().catch(() => ({}));
            if (resp.ok) {
              return { mode: 'express_api', shipment: json.data || json };
            }
            if (resp.status !== 401 && resp.status !== 403 && resp.status !== 404) {
              throw new Error(json?.error || `Shipping API returned HTTP ${resp.status}`);
            }
          } catch (err) {
            if (err.cause?.code !== 'ECONNREFUSED') {
              throw err;
            }
          }
        }

        // 2. Direct DB validation & Velocity dispatch state fallback
        const { data: order, error: orderErr } = await sb
          .from('orders')
          .select('id, status, payment_status, payment_method, tracking_history, shipping_address')
          .eq('id', args.order_id)
          .single();

        if (orderErr || !order) throw new Error(`Order "${args.order_id}" not found.`);

        const pStatus = String(order.payment_status || '').toLowerCase();
        const pMethod = String(order.payment_method || '').toLowerCase();
        if (pStatus !== 'paid' && pMethod !== 'cod' && pMethod !== 'cash on delivery') {
          throw new Error('Order must be Paid or COD before dispatching shipment.');
        }

        const { data: existingShipment } = await sb
          .from('shipments')
          .select('*')
          .eq('order_id', args.order_id)
          .eq('direction', 'forward')
          .neq('internal_status', 'cancelled')
          .maybeSingle();

        if (existingShipment) {
          return {
            mode: 'existing_shipment',
            shipment: existingShipment,
            message: 'Active forward shipment already exists for this order.',
          };
        }

        const history = Array.isArray(order.tracking_history) ? order.tracking_history : [];
        const nextHistory = [
          ...history,
          {
            status: 'Processing',
            timestamp: new Date().toISOString(),
            note: args.note || 'Queued for Velocity 1-click shipment dispatch via MCP.',
          },
        ];

        const nextStatus = order.status === 'Pending' || order.status === 'Paid' ? 'Processing' : order.status;
        const { data: updatedOrder, error: updErr } = await sb
          .from('orders')
          .update({
            status: nextStatus,
            tracking_history: nextHistory,
            updated_at: new Date().toISOString(),
          })
          .eq('id', args.order_id)
          .select('id, status, tracking_number, tracking_history')
          .single();

        if (updErr) throw updErr;

        return {
          mode: 'db_workflow_queued',
          order: updatedOrder,
          message:
            'Order validated and moved to Processing with tracking log. Set SWADYUM_API_BEARER_TOKEN in MCP env to invoke live Velocity AWB generation via Express API.',
        };
      },
    },

    // 5. update_order_status
    {
      name: 'update_order_status',
      title: 'Update Order Status',
      scope: 'orders:write',
      resourceType: 'orders',
      getResourceId: (args) => args.order_id,
      description: 'Updates order status (valid enum only) and appends a timestamped entry to tracking_history.',
      inputSchema: {
        order_id: z.string().min(1),
        status: z.enum(ORDER_STATUSES),
        payment_status: z.enum(PAYMENT_STATUSES).optional(),
        tracking_number: z.string().max(200).optional(),
        note: z.string().max(1000).optional(),
      },
      handler: async (sb, args) => {
        const { data: existing, error: fetchErr } = await sb
          .from('orders')
          .select('id, status, tracking_history')
          .eq('id', args.order_id)
          .single();

        if (fetchErr || !existing) throw new Error(`Order "${args.order_id}" not found.`);

        const history = Array.isArray(existing.tracking_history) ? existing.tracking_history : [];
        const nextHistory = [
          ...history,
          {
            status: args.status,
            timestamp: new Date().toISOString(),
            note: args.note || `Status updated from ${existing.status} to ${args.status} via MCP.`,
          },
        ];

        const updatePayload = {
          status: args.status,
          tracking_history: nextHistory,
          updated_at: new Date().toISOString(),
        };
        if (args.payment_status) updatePayload.payment_status = args.payment_status;
        if (args.tracking_number !== undefined) updatePayload.tracking_number = args.tracking_number;

        const { data, error } = await sb
          .from('orders')
          .update(updatePayload)
          .eq('id', args.order_id)
          .select('*')
          .single();

        if (error) throw error;
        return { order: data };
      },
    },

    // 6. generate_gst_invoice
    {
      name: 'generate_gst_invoice',
      title: 'Generate GST Invoice',
      scope: 'orders:write',
      resourceType: 'invoices',
      getResourceId: (args) => args.order_id,
      description:
        'Computes intra-state (CGST+SGST) vs inter-state (IGST) or Bill of Supply tax split from store_settings and upserts the invoice record.',
      inputSchema: {
        order_id: z.string().min(1).describe('Order ID to generate or refresh GST invoice for'),
      },
      handler: async (sb, args) => {
        const [{ data: order, error: orderErr }, { data: settings }] = await Promise.all([
          sb.from('orders').select('*, order_items(*)').eq('id', args.order_id).single(),
          sb.from('store_settings').select('*').eq('id', 'default').maybeSingle(),
        ]);

        if (orderErr || !order) throw new Error(`Order "${args.order_id}" not found.`);

        const shippingAddress = order.shipping_address || {};
        const billingAddress = order.billing_details || order.billing_address || shippingAddress;
        const rawItems = Array.isArray(order.order_items) ? order.order_items : [];

        const productDetails = rawItems.map((item) => {
          const qty = Number(item.quantity || 1);
          const unitPrice = Number(item.unit_price ?? item.price ?? 0);
          const discount = Number(item.discount || 0);
          const finalPrice = Number(item.final_price ?? item.total_price ?? unitPrice * qty - discount);
          return {
            name: item.product_name || 'Item',
            sku: item.sku || '',
            variant: item.weight_label || '',
            quantity: qty,
            unit_price: unitPrice,
            discount,
            final_price: finalPrice,
          };
        });

        const subtotal = round2(order.subtotal ?? productDetails.reduce((sum, i) => sum + i.final_price, 0));
        const discount = round2(order.discount_amount ?? order.discount ?? 0);
        const shippingCharges = round2(order.shipping_fee ?? order.shipping_cost ?? 0);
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

        const { data: existingInvoice } = await sb
          .from('invoices')
          .select('id, invoice_number')
          .eq('order_id', args.order_id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        const invoicePayload = {
          order_id: args.order_id,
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
          const { data: updated, error: updErr } = await sb
            .from('invoices')
            .update({ ...invoicePayload, invoice_number: existingInvoice.invoice_number })
            .eq('id', existingInvoice.id)
            .select()
            .single();
          if (updErr) throw updErr;
          return { invoice: updated, action: 'updated' };
        }

        const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
        const suffix = String(Math.floor(1000 + Math.random() * 9000));
        const { data: inserted, error: insErr } = await sb
          .from('invoices')
          .insert([{ ...invoicePayload, invoice_number: `INV-${dateStr}-${suffix}` }])
          .select()
          .single();

        if (insErr) throw insErr;
        return { invoice: inserted, action: 'created' };
      },
    },

    // 7. list_products_and_stock
    {
      name: 'list_products_and_stock',
      title: 'List Products and Stock',
      scope: 'catalog:read',
      resourceType: 'products',
      description: 'Lists catalog products along with variant prices, SKU, stock_quantity, reserved_quantity, and available stock.',
      inputSchema: {
        search: z.string().max(120).optional(),
        low_stock_only: z.boolean().optional(),
        include_inactive: z.boolean().optional(),
      },
      handler: async (sb, args) => {
        let query = sb
          .from('products')
          .select('id, name, slug, is_active, category_id, product_variants(id, sku, weight_label, price, original_price, stock_quantity, reserved_quantity, low_stock_threshold, is_active)')
          .order('name', { ascending: true });

        if (!args.include_inactive) query = query.eq('is_active', true);
        if (args.search?.trim()) {
          query = query.ilike('name', `%${args.search.trim()}%`);
        }

        const { data, error } = await query;
        if (error) throw error;

        let products = (data || []).map((p) => {
          const variants = (p.product_variants || []).map((v) => ({
            ...v,
            available_quantity: Number(v.stock_quantity || 0) - Number(v.reserved_quantity || 0),
          }));
          return { ...p, product_variants: variants };
        });

        if (args.low_stock_only) {
          products = products
            .map((p) => ({
              ...p,
              product_variants: p.product_variants.filter(
                (v) => v.available_quantity <= Number(v.low_stock_threshold ?? 10)
              ),
            }))
            .filter((p) => p.product_variants.length > 0);
        }

        return { products, count: products.length };
      },
    },

    // 8. adjust_variant_stock
    {
      name: 'adjust_variant_stock',
      title: 'Adjust Variant Stock',
      scope: 'inventory:write',
      resourceType: 'product_variants',
      getResourceId: (args) => args.variant_id,
      description:
        'Adjusts stock atomically by inserting an inventory_logs entry (Delta Trigger updates product_variants.stock_quantity automatically).',
      inputSchema: {
        variant_id: z.string().uuid(),
        quantity_changed: z.number().int().refine((n) => n !== 0, 'quantity_changed cannot be 0'),
        change_type: z.enum(['Restock', 'Manual Adjustment', 'Damage / Spoilage', 'Return']).optional(),
        note: z.string().min(1).max(300),
      },
      handler: async (sb, args) => {
        const { data: variant, error: vErr } = await sb
          .from('product_variants')
          .select('id, sku, weight_label, stock_quantity, reserved_quantity')
          .eq('id', args.variant_id)
          .single();

        if (vErr || !variant) throw new Error(`Variant "${args.variant_id}" not found.`);

        const nextStock = Number(variant.stock_quantity || 0) + args.quantity_changed;
        if (nextStock < 0) {
          throw new Error(
            `Adjustment would result in negative stock (${nextStock}). Current stock is ${variant.stock_quantity}.`
          );
        }

        const { data: logRow, error: logErr } = await sb
          .from('inventory_logs')
          .insert({
            variant_id: args.variant_id,
            change_type: args.change_type || (args.quantity_changed > 0 ? 'Restock' : 'Manual Adjustment'),
            quantity_changed: args.quantity_changed,
            reserved_changed: 0,
            note: args.note,
            created_by: 'mcp',
          })
          .select('*')
          .single();

        if (logErr) throw logErr;

        const { data: updatedVariant } = await sb
          .from('product_variants')
          .select('id, sku, weight_label, stock_quantity, reserved_quantity, updated_at')
          .eq('id', args.variant_id)
          .single();

        return { log: logRow, variant: updatedVariant };
      },
    },

    // 9. upsert_coupon
    {
      name: 'upsert_coupon',
      title: 'Upsert Coupon',
      scope: 'catalog:write',
      resourceType: 'coupons',
      getResourceId: (args) => args.code?.toUpperCase(),
      description:
        'Creates or updates a smart coupon by uppercase code with min_cart_value, usage_limit, max_discount, first_order_only, per_user_limit, free_shipping, and show_on_checkout.',
      inputSchema: {
        code: z.string().min(1).max(50),
        description: z.string().max(300).optional(),
        discount_type: z.enum(['percentage', 'fixed']),
        discount_value: z.number().positive(),
        min_cart_value: z.number().min(0).optional(),
        usage_limit: z.number().int().positive().nullable().optional(),
        max_discount: z.number().min(0).nullable().optional(),
        first_order_only: z.boolean().optional(),
        per_user_limit: z.number().int().positive().nullable().optional(),
        free_shipping: z.boolean().optional(),
        show_on_checkout: z.boolean().optional(),
        expiry_date: z.string().nullable().optional(),
        is_active: z.boolean().optional(),
      },
      handler: async (sb, args) => {
        const cleanCode = args.code.trim().toUpperCase();
        const { data: existing } = await sb
          .from('coupons')
          .select('id, times_used')
          .eq('code', cleanCode)
          .maybeSingle();

        const payload = {
          code: cleanCode,
          description: args.description ?? null,
          discount_type: args.discount_type,
          discount_value: args.discount_value,
          min_cart_value: args.min_cart_value ?? 0,
          min_order_value: args.min_cart_value ?? 0,
          usage_limit: args.usage_limit ?? null,
          max_discount: args.max_discount ?? null,
          first_order_only: args.first_order_only ?? false,
          per_user_limit: args.per_user_limit ?? null,
          free_shipping: args.free_shipping ?? false,
          show_on_checkout: args.show_on_checkout ?? false,
          expiry_date: args.expiry_date ?? null,
          is_active: args.is_active ?? true,
          updated_at: new Date().toISOString(),
        };

        if (existing?.id) {
          const { data, error } = await sb
            .from('coupons')
            .update(payload)
            .eq('id', existing.id)
            .select('*')
            .single();
          if (error) throw error;
          return { action: 'updated', coupon: data };
        }

        const { data, error } = await sb
          .from('coupons')
          .insert({ ...payload, times_used: 0 })
          .select('*')
          .single();
        if (error) throw error;
        return { action: 'created', coupon: data };
      },
    },

    // 10. search_unified_contacts
    {
      name: 'search_unified_contacts',
      title: 'Search Unified Contacts',
      scope: 'crm:read',
      resourceType: 'contacts',
      description: 'Searches customer profiles and WhatsApp chat threads by name, email, or phone, returning attached colored tags.',
      inputSchema: {
        query: z.string().min(1).max(120),
        limit: z.number().int().min(1).max(50).optional(),
      },
      handler: async (sb, args) => {
        const q = args.query.trim();
        const limit = args.limit ?? 20;

        const [profilesRes, chatsRes] = await Promise.all([
          sb
            .from('profiles')
            .select('id, name, email, phone, role, created_at')
            .or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
            .limit(limit),
          sb
            .from('whatsapp_chats')
            .select('id, customer_id, phone, display_name, email, status, unread_count, last_message, last_message_at, last_inbound_at')
            .or(`display_name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%`)
            .limit(limit),
        ]);

        if (profilesRes.error) throw profilesRes.error;
        if (chatsRes.error) throw chatsRes.error;

        const contactIds = (profilesRes.data || []).map((p) => p.id);
        const chatIds = (chatsRes.data || []).map((c) => c.id);
        const allIds = [...new Set([...contactIds, ...chatIds])];

        const tagsByEntity = new Map();
        if (allIds.length > 0) {
          const { data: entityTags } = await sb
            .from('entity_tag_assignments')
            .select('entity_type, entity_id, customer_tags(id, name, color, category)')
            .in('entity_id', allIds);
          for (const row of entityTags || []) {
            const key = `${row.entity_type}:${row.entity_id}`;
            if (!tagsByEntity.has(key)) tagsByEntity.set(key, []);
            if (row.customer_tags) tagsByEntity.get(key).push(row.customer_tags);
          }
        }

        return {
          profiles: (profilesRes.data || []).map((p) => ({
            ...p,
            tags: tagsByEntity.get(`contact:${p.id}`) || [],
          })),
          whatsapp_chats: (chatsRes.data || []).map((c) => ({
            ...c,
            tags: tagsByEntity.get(`chat:${c.id}`) || [],
          })),
        };
      },
    },

    // 11. tag_entity
    {
      name: 'tag_entity',
      title: 'Tag Entity',
      scope: 'crm:write',
      resourceType: 'entity_tag_assignments',
      getResourceId: (args) => `${args.entity_type}:${args.entity_id}`,
      description: 'Attaches or removes a colored tag from a contact, order, or WhatsApp chat.',
      inputSchema: {
        entity_type: z.enum(['contact', 'order', 'chat']),
        entity_id: z.string().min(1),
        tag_id: z.string().uuid().optional(),
        tag_name: z.string().min(1).max(60).optional(),
        action: z.enum(['add', 'remove']).optional(),
      },
      handler: async (sb, args) => {
        if (!args.tag_id && !args.tag_name) {
          throw new Error('Provide either tag_id or tag_name.');
        }

        let tagQuery = sb.from('customer_tags').select('*');
        if (args.tag_id) tagQuery = tagQuery.eq('id', args.tag_id);
        else tagQuery = tagQuery.ilike('name', args.tag_name.trim());

        const { data: tag, error: tagErr } = await tagQuery.limit(1).maybeSingle();
        if (tagErr) throw tagErr;
        if (!tag) throw new Error(`Tag "${args.tag_id || args.tag_name}" not found.`);

        const mode = args.action || 'add';
        if (mode === 'remove') {
          const { error: delErr } = await sb
            .from('entity_tag_assignments')
            .delete()
            .eq('tag_id', tag.id)
            .eq('entity_type', args.entity_type)
            .eq('entity_id', args.entity_id);
          if (delErr) throw delErr;
          return { action: 'removed', tag, entity_type: args.entity_type, entity_id: args.entity_id };
        }

        const { data: assignment, error: insErr } = await sb
          .from('entity_tag_assignments')
          .upsert(
            {
              tag_id: tag.id,
              entity_type: args.entity_type,
              entity_id: args.entity_id,
              source: 'mcp',
            },
            { onConflict: 'tag_id,entity_type,entity_id' }
          )
          .select('*')
          .single();

        if (insErr) throw insErr;

        // Also mirror to legacy customer_tag_assignments if tagging a UUID contact
        if (args.entity_type === 'contact' && /^[0-9a-f-]{36}$/i.test(args.entity_id)) {
          await sb
            .from('customer_tag_assignments')
            .upsert(
              { customer_id: args.entity_id, tag_id: tag.id },
              { onConflict: 'customer_id,tag_id' }
            )
            .catch(() => {});
        }

        return { action: 'added', tag, assignment };
      },
    },

    // 12. send_whatsapp_template
    {
      name: 'send_whatsapp_template',
      title: 'Send WhatsApp Template',
      scope: 'whatsapp:send',
      resourceType: 'whatsapp_messages',
      getResourceId: (args) => args.phone,
      description: 'Sends an approved Meta WhatsApp template message using Vault/Env credentials or the Supabase Edge Function fallback.',
      inputSchema: {
        phone: z.string().min(8).max(25).describe('Recipient phone number (10 digits or E.164)'),
        template_name: z.string().min(1).max(255),
        language_code: z.string().max(30).optional(),
        body_parameters: z.array(z.string()).optional().describe('Ordered {{1}}, {{2}}, ... text values for body'),
        customer_id: z.string().uuid().optional(),
      },
      handler: async (sb, args) => {
        const cleanPhone = normalizePhone(args.phone);
        const languageCode = args.language_code || 'en_US';
        const components =
          Array.isArray(args.body_parameters) && args.body_parameters.length > 0
            ? [
                {
                  type: 'body',
                  parameters: args.body_parameters.map((txt) => ({
                    type: 'text',
                    text: String(txt).slice(0, 1024),
                  })),
                },
              ]
            : undefined;

        const templatePayload = {
          name: args.template_name,
          language: { code: languageCode },
          ...(components ? { components } : {}),
        };

        // Try direct Meta Graph API via vault or env first
        let accessToken = process.env.WHATSAPP_ACCESS_TOKEN || '';
        let phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
        let apiVersion = 'v19.0';

        if (!accessToken || !phoneNumberId) {
          const { data: vault } = await sb
            .from('integration_credentials')
            .select('is_active, config_json, encrypted_secrets')
            .eq('provider', 'whatsapp')
            .maybeSingle();

          if (vault?.is_active) {
            phoneNumberId = phoneNumberId || vault.config_json?.phone_number_id || '';
            apiVersion = vault.config_json?.api_version || apiVersion;
            const decrypted = decryptVaultJson(vault.encrypted_secrets);
            if (decrypted?.access_token) accessToken = decrypted.access_token;
          }
        }

        let dispatchResult = null;
        if (accessToken && phoneNumberId) {
          const resp = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: cleanPhone,
              type: 'template',
              template: templatePayload,
            }),
          });
          const json = await resp.json();
          if (!resp.ok) {
            throw new Error(json?.error?.message || `Meta Graph API returned HTTP ${resp.status}`);
          }
          dispatchResult = {
            provider: 'meta_cloud_api',
            message_id: json?.messages?.[0]?.id || null,
          };
        } else {
          // Edge function fallback
          const { data: fnData, error: fnErr } = await sb.functions.invoke('send-whatsapp-message', {
            body: {
              phone: cleanPhone,
              type: 'template',
              template: templatePayload,
            },
          });
          if (fnErr) throw fnErr;
          if (fnData?.error) throw new Error(fnData.error);
          dispatchResult = {
            provider: 'supabase_edge_function',
            response: fnData,
          };
        }

        await sb.from('communication_logs').insert({
          customer_id: args.customer_id || null,
          channel: 'WhatsApp',
          template_name: args.template_name,
          status: 'Sent',
          provider_message_id: dispatchResult?.message_id || null,
        });

        return { sent: true, phone: cleanPhone, template: args.template_name, ...dispatchResult };
      },
    },

    // 13. trigger_workflow
    {
      name: 'trigger_workflow',
      title: 'Trigger Workflow',
      scope: 'workflows:manage',
      resourceType: 'automation_events',
      getResourceId: (args) => args.event_id || args.event_name,
      description: 'Inserts an idempotent automation_events row and enrolls matching Active automations.',
      inputSchema: {
        event_name: z.string().min(1).max(100),
        customer_id: z.string().uuid(),
        event_id: z.string().max(160).optional().describe('Optional idempotency key; auto-generated if omitted'),
        payload: z.record(z.any()).optional(),
      },
      handler: async (sb, args) => {
        const eventId =
          args.event_id?.trim() || `${args.event_name}_${args.customer_id}_${Date.now()}`;

        const { data: existingEvent } = await sb
          .from('automation_events')
          .select('id, event_id')
          .eq('event_id', eventId)
          .maybeSingle();

        if (existingEvent) {
          return { skipped: true, reason: 'Duplicate event_id already processed.', event: existingEvent };
        }

        const { data: eventRow, error: evErr } = await sb
          .from('automation_events')
          .insert({
            event_id: eventId,
            event_name: args.event_name,
            customer_id: args.customer_id,
            payload: args.payload || {},
          })
          .select('*')
          .single();

        if (evErr) throw evErr;

        const { data: automations } = await sb
          .from('automations')
          .select('id, name, version')
          .eq('trigger_event', args.event_name)
          .eq('status', 'Active');

        const enrolledRuns = [];
        for (const auto of automations || []) {
          const { data: run } = await sb
            .from('automation_runs')
            .insert({
              automation_id: auto.id,
              automation_version: auto.version,
              customer_id: args.customer_id,
              trigger_event_id: eventId,
              current_step_order: 1,
              status: 'running',
              next_execution_at: new Date().toISOString(),
              context_data: args.payload || {},
            })
            .select('id, automation_id, status')
            .single();
          if (run) enrolledRuns.push(run);
        }

        return { event: eventRow, enrolled_runs: enrolledRuns };
      },
    },

    // 14. moderate_reviews
    {
      name: 'moderate_reviews',
      title: 'Moderate Reviews',
      scope: 'catalog:write',
      resourceType: 'product_reviews',
      getResourceId: (args) => args.review_id,
      description: 'Approves, features, or posts an official admin reply on a customer product review.',
      inputSchema: {
        review_id: z.string().uuid(),
        is_approved: z.boolean().optional(),
        is_featured: z.boolean().optional(),
        admin_reply: z.string().max(1500).nullable().optional(),
      },
      handler: async (sb, args) => {
        const updates = { updated_at: new Date().toISOString() };
        if (args.is_approved !== undefined) updates.is_approved = args.is_approved;
        if (args.is_featured !== undefined) updates.is_featured = args.is_featured;
        if (args.admin_reply !== undefined) {
          updates.admin_reply = args.admin_reply;
          updates.admin_replied_at = args.admin_reply ? new Date().toISOString() : null;
        }

        const { data, error } = await sb
          .from('product_reviews')
          .update(updates)
          .eq('id', args.review_id)
          .select('*')
          .single();

        if (error) throw error;
        return { review: data };
      },
    },
  ];

  for (const def of tools) {
    registerWrappedTool(server, supabase, def);
  }
}
