import { useState, useCallback, useEffect } from 'react';
import { supabase } from '../../../supabaseClient';

/**
 * Validate and apply coupon codes against the Supabase coupons table.
 *
 * The discount shown here is a PREVIEW only — the razorpay edge function
 * re-validates the coupon server-side at create_order (active, expiry,
 * min_cart_value, usage_limit, max_discount, first_order_only, free_shipping)
 * and recomputes the final discount.
 */
export default function useCouponValidation() {
    const [appliedCoupon, setAppliedCoupon] = useState(null);
    const [availableCoupons, setAvailableCoupons] = useState([]);
    const [isApplying, setIsApplying] = useState(false);
    const [error, setError] = useState('');

    const fetchAvailableCoupons = useCallback(async () => {
        try {
            const { data, error: dbErr } = await supabase
                .from('coupons')
                .select('*')
                .eq('is_active', true)
                .eq('show_on_checkout', true)
                .order('created_at', { ascending: false })
                .limit(10);

            if (dbErr || !Array.isArray(data)) return;

            const now = new Date();
            const valid = data.filter((c) => {
                if (c.expiry_date && new Date(c.expiry_date) < now) return false;
                const limit = c.usage_limit ?? c.max_uses;
                const used = c.times_used ?? c.used_count ?? 0;
                if (limit && used >= limit) return false;
                return true;
            });
            setAvailableCoupons(valid);
        } catch {
            // Non-fatal preview tray fetch
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        Promise.resolve().then(() => {
            if (!cancelled) fetchAvailableCoupons();
        });
        return () => {
            cancelled = true;
        };
    }, [fetchAvailableCoupons]);

    const applyCoupon = useCallback(async (code, subtotal) => {
        if (!code || !code.trim()) return false;
        setIsApplying(true);
        setError('');

        try {
            const normalized = code.trim().toUpperCase();
            const { data, error: dbError } = await supabase
                .from('coupons')
                .select('*')
                .eq('code', normalized)
                .eq('is_active', true)
                .maybeSingle();

            if (dbError) {
                throw new Error(dbError.message || 'Could not validate this coupon right now.');
            }
            if (!data) {
                throw new Error('Invalid or inactive coupon code');
            }
            if (data.expiry_date && new Date(data.expiry_date) < new Date()) {
                throw new Error('This coupon has expired');
            }

            const minCart = Number(data.min_cart_value ?? data.min_order_value ?? 0);
            if (minCart > 0 && (subtotal ?? 0) < minCart) {
                throw new Error(`This coupon requires a minimum order of ₹${minCart}`);
            }

            const usageLimit = data.usage_limit ?? data.max_uses;
            const timesUsed = data.times_used ?? data.used_count ?? 0;
            if (usageLimit && timesUsed >= usageLimit) {
                throw new Error('This coupon has reached its usage limit');
            }

            // Preview checks for first_order_only and per_user_limit when logged in
            if (data.first_order_only || data.per_user_limit) {
                const { data: userData } = await supabase.auth.getUser().catch(() => ({ data: {} }));
                const userId = userData?.user?.id;

                if (userId && data.first_order_only) {
                    const { count } = await supabase
                        .from('orders')
                        .select('id', { count: 'exact', head: true })
                        .eq('customer_id', userId)
                        .in('status', ['Paid', 'Confirmed', 'Processing', 'Shipped', 'Delivered']);
                    if ((count || 0) > 0) {
                        throw new Error('This coupon is valid on your first order only');
                    }
                }

                if (userId && data.per_user_limit) {
                    const { count } = await supabase
                        .from('coupon_usage')
                        .select('id', { count: 'exact', head: true })
                        .eq('coupon_id', data.id)
                        .eq('customer_id', userId);
                    if ((count || 0) >= data.per_user_limit) {
                        throw new Error(`You have reached the per-user limit (${data.per_user_limit}) for this coupon`);
                    }
                }
            }

            setAppliedCoupon(data);
            return true;
        } catch (e) {
            setError(e.message || 'Could not apply this coupon.');
            setAppliedCoupon(null);
            return false;
        } finally {
            setIsApplying(false);
        }
    }, []);

    const removeCoupon = useCallback(() => {
        setAppliedCoupon(null);
        setError('');
    }, []);

    const calculateDiscount = useCallback((subtotalAmount) => {
        if (!appliedCoupon) return 0;
        const safeSubtotal = Math.max(0, Number(subtotalAmount) || 0);
        let discount = 0;

        if (appliedCoupon.discount_type === 'percentage') {
            discount = (safeSubtotal * Number(appliedCoupon.discount_value || 0)) / 100;
            const maxCap = Number(appliedCoupon.max_discount || 0);
            if (maxCap > 0 && discount > maxCap) {
                discount = maxCap;
            }
        } else if (appliedCoupon.discount_type === 'fixed') {
            discount = Number(appliedCoupon.discount_value || 0);
        }

        return Math.min(safeSubtotal, Math.max(0, Math.floor(discount)));
    }, [appliedCoupon]);

    return {
        appliedCoupon,
        availableCoupons,
        isFreeShipping: Boolean(appliedCoupon?.free_shipping),
        isApplying,
        error,
        applyCoupon,
        removeCoupon,
        calculateDiscount,
        refreshAvailableCoupons: fetchAvailableCoupons,
    };
}
