// ============================================================================
// controllers/coupons.controller.js
// ----------------------------------------------------------------------------
// CRUD controller for `coupons`. `used_count` is never accepted from the
// client (see validators/coupon.schema.js) — it's system-managed by
// checkout logic elsewhere and simply passed through untouched on updates.
// ============================================================================

import { supabaseAdmin } from '../config/supabaseClient.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { resilientQuery } from '../utils/resilientQuery.js';

function normalizeCouponOut(row) {
    if (!row) return row;
    return {
        ...row,
        min_cart_value: row.min_cart_value ?? row.min_order_value ?? 0,
        usage_limit: row.usage_limit ?? row.max_uses ?? null,
        times_used: row.times_used ?? row.used_count ?? 0,
    };
}

function buildCouponWritePayload(body, isCreate = false) {
    const payload = { ...body };
    delete payload.times_used;
    delete payload.used_count;

    if (payload.min_cart_value !== undefined) {
        payload.min_order_value = payload.min_cart_value;
    } else if (payload.min_order_value !== undefined) {
        payload.min_cart_value = payload.min_order_value;
    } else if (isCreate) {
        payload.min_cart_value = 0;
        payload.min_order_value = 0;
    }

    if (payload.usage_limit !== undefined) {
        payload.max_uses = payload.usage_limit;
    } else if (payload.max_uses !== undefined) {
        payload.usage_limit = payload.max_uses;
    }

    return payload;
}

/** GET /coupons — paginated, searchable (by code), filterable (is_active) list. */
export const listCoupons = asyncHandler(async (req, res) => {
    const { page, limit, search, is_active } = req.query;
    const from = (page - 1) * limit;
    const to = from + limit - 1;

    const { data, error, count } = await resilientQuery(supabaseAdmin, {
        table: 'coupons',
        select: '*',
        order: 'created_at',
        ascending: false,
        range: [from, to],
        count: true,
        filters: (q) => {
            if (search) q = q.ilike('code', `%${search}%`);
            if (is_active !== undefined) q = q.eq('is_active', is_active);
            return q;
        },
    });
    if (error) throw error;
    res.json({ data: (data || []).map(normalizeCouponOut), pagination: { page, limit, total: count || 0 } });
});

/** GET /coupons/:id — single coupon. */
export const getCoupon = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { data, error } = await resilientQuery(supabaseAdmin, {
        table: 'coupons',
        select: '*',
        single: true,
        filters: (q) => q.eq('id', id),
    });
    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Coupon not found.' });
        throw error;
    }
    res.json({ data: normalizeCouponOut(data) });
});

/** POST /coupons — create a coupon. Admin only. */
export const createCoupon = asyncHandler(async (req, res) => {
    const payload = buildCouponWritePayload(req.body, true);
    const { data, error } = await supabaseAdmin.from('coupons').insert(payload).select().single();
    if (error) throw error;
    res.status(201).json({ data: normalizeCouponOut(data) });
});

/** PUT/PATCH /coupons/:id — update a coupon. Admin only. times_used/used_count never touched here. */
export const updateCoupon = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const payload = buildCouponWritePayload(req.body, false);
    const { data, error } = await supabaseAdmin
        .from('coupons')
        .update({ ...payload, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();

    if (error) {
        if (error.code === 'PGRST116') return res.status(404).json({ error: 'Coupon not found.' });
        throw error;
    }
    res.json({ data: normalizeCouponOut(data) });
});

/** DELETE /coupons/:id — delete a coupon. Admin only. */
export const deleteCoupon = asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { error } = await supabaseAdmin.from('coupons').delete().eq('id', id);
    if (error) throw error;
    res.status(204).send();
});
