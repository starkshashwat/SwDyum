import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../../../supabaseClient';
import './CouponSection.css';

const glowVariants = {
    inactive: { boxShadow: '0 0 0px rgba(10, 90, 50, 0)' },
    active: {
        boxShadow: [
            '0 0 0px rgba(10, 90, 50, 0)',
            '0 0 20px rgba(10, 90, 50, 0.25)',
            '0 0 12px rgba(10, 90, 50, 0.15)',
        ],
        transition: { duration: 0.8, ease: 'easeOut' },
    },
};

const checkmarkDraw = {
    hidden: { pathLength: 0, opacity: 0 },
    visible: {
        pathLength: 1,
        opacity: 1,
        transition: { duration: 0.5, ease: 'easeOut', delay: 0.2 },
    },
};

function formatOfferLabel(c) {
    const base =
        c.discount_type === 'percentage'
            ? `${Number(c.discount_value)}% OFF`
            : `₹${Number(c.discount_value)} OFF`;
    const parts = [base];
    if (c.discount_type === 'percentage' && Number(c.max_discount) > 0) {
        parts.push(`Up to ₹${Number(c.max_discount)}`);
    }
    if (c.free_shipping) {
        parts.push('+ Free Shipping');
    }
    return parts.join(' · ');
}

export default function CouponSection({
    appliedCoupon,
    isApplying,
    error,
    onApply,
    onRemove,
    discount,
    availableCoupons: propAvailableCoupons,
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [code, setCode] = useState('');
    const [fetchedCoupons, setFetchedCoupons] = useState([]);

    useEffect(() => {
        if (Array.isArray(propAvailableCoupons)) return;
        let cancelled = false;

        (async () => {
            try {
                const { data, error: dbErr } = await supabase
                    .from('coupons')
                    .select('*')
                    .eq('is_active', true)
                    .eq('show_on_checkout', true)
                    .order('created_at', { ascending: false })
                    .limit(6);

                if (cancelled || dbErr || !Array.isArray(data)) return;
                const now = new Date();
                const valid = data.filter((c) => {
                    if (c.expiry_date && new Date(c.expiry_date) < now) return false;
                    const limit = c.usage_limit ?? c.max_uses;
                    const used = c.times_used ?? c.used_count ?? 0;
                    if (limit && used >= limit) return false;
                    return true;
                });
                setFetchedCoupons(valid);
            } catch {
                // ignore non-fatal tray error
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [propAvailableCoupons]);

    const offers = Array.isArray(propAvailableCoupons) ? propAvailableCoupons : fetchedCoupons;

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!code.trim() || isApplying) return;
        onApply(code);
    };

    const handleQuickApply = (offerCode) => {
        if (!offerCode || isApplying) return;
        setCode(offerCode);
        onApply(offerCode);
    };

    const handleRemove = () => {
        onRemove();
        setCode('');
    };

    return (
        <div className="coupon-section">
            <button
                className="coupon-toggle"
                onClick={() => setIsOpen(!isOpen)}
                type="button"
            >
                <span>
                    {appliedCoupon
                        ? '🏷️ Coupon Applied'
                        : offers.length > 0
                        ? `🏷️ Have a Coupon? (${offers.length} Offer${offers.length > 1 ? 's' : ''})`
                        : 'Have a Coupon?'}
                </span>
                <span className={`coupon-chevron ${isOpen ? 'open' : ''}`}>▼</span>
            </button>

            <AnimatePresence>
                {isOpen && (
                    <motion.div
                        className="coupon-content"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                    >
                        {appliedCoupon ? (
                            <motion.div
                                className="coupon-applied"
                                variants={glowVariants}
                                initial="inactive"
                                animate="active"
                            >
                                <div className="coupon-applied-left">
                                    <svg
                                        width="20"
                                        height="20"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="var(--color-primary)"
                                        strokeWidth="2.5"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <motion.path
                                            d="M20 6L9 17l-5-5"
                                            variants={checkmarkDraw}
                                            initial="hidden"
                                            animate="visible"
                                        />
                                    </svg>
                                    <div className="coupon-applied-info">
                                        <span className="coupon-code-name">{appliedCoupon.code}</span>
                                        <span className="coupon-saved">
                                            {discount > 0 ? `You saved ₹${discount}` : 'Offer applied'}
                                            {appliedCoupon.free_shipping ? ' · Free Shipping Unlocked!' : ''}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    className="coupon-remove-btn"
                                    onClick={handleRemove}
                                    type="button"
                                >
                                    Remove
                                </button>
                            </motion.div>
                        ) : (
                            <>
                                <form className="coupon-form" onSubmit={handleSubmit}>
                                    <input
                                        type="text"
                                        placeholder="Enter coupon code"
                                        value={code}
                                        onChange={(e) => setCode(e.target.value.toUpperCase())}
                                        disabled={isApplying}
                                        className={error ? 'coupon-input-error' : ''}
                                        autoComplete="off"
                                    />
                                    <button
                                        type="submit"
                                        disabled={!code.trim() || isApplying}
                                        className="coupon-apply-btn"
                                    >
                                        {isApplying ? '...' : 'Apply'}
                                    </button>
                                </form>

                                {error && (
                                    <motion.p
                                        className="coupon-error"
                                        initial={{ opacity: 0, y: -4 }}
                                        animate={{ opacity: 1, y: 0 }}
                                    >
                                        {error}
                                    </motion.p>
                                )}

                                {/* 1-Click Available Offers Tray */}
                                {offers.length > 0 && (
                                    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                        <div
                                            style={{
                                                fontSize: 11,
                                                fontWeight: 700,
                                                textTransform: 'uppercase',
                                                letterSpacing: '0.06em',
                                                color: 'var(--color-muted)',
                                            }}
                                        >
                                            Available Offers
                                        </div>
                                        {offers.map((offer) => {
                                            const minCart = Number(offer.min_cart_value ?? offer.min_order_value ?? 0);
                                            return (
                                                <div
                                                    key={offer.id || offer.code}
                                                    style={{
                                                        display: 'flex',
                                                        alignItems: 'center',
                                                        justifyContent: 'space-between',
                                                        gap: 10,
                                                        padding: '10px 12px',
                                                        borderRadius: 10,
                                                        border: '1px dashed rgba(10, 90, 50, 0.3)',
                                                        background: 'rgba(10, 90, 50, 0.03)',
                                                    }}
                                                >
                                                    <div style={{ minWidth: 0, flex: 1 }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                            <span
                                                                style={{
                                                                    fontFamily: 'monospace',
                                                                    fontWeight: 800,
                                                                    fontSize: 12,
                                                                    color: 'var(--color-primary)',
                                                                    background: '#fff',
                                                                    padding: '2px 7px',
                                                                    borderRadius: 6,
                                                                    border: '1px solid rgba(10, 90, 50, 0.2)',
                                                                }}
                                                            >
                                                                {offer.code}
                                                            </span>
                                                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--color-ink)' }}>
                                                                {formatOfferLabel(offer)}
                                                            </span>
                                                        </div>
                                                        <div style={{ fontSize: 11, color: 'var(--color-muted)', marginTop: 3 }}>
                                                            {offer.description || (minCart > 0 ? `Min order ₹${minCart}` : 'No minimum order')}
                                                            {offer.first_order_only ? ' · 1st Order Only' : ''}
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        disabled={isApplying}
                                                        onClick={() => handleQuickApply(offer.code)}
                                                        style={{
                                                            background: 'var(--color-primary)',
                                                            color: '#fff',
                                                            border: 'none',
                                                            borderRadius: 8,
                                                            padding: '6px 12px',
                                                            fontSize: 12,
                                                            fontWeight: 700,
                                                            cursor: 'pointer',
                                                            whiteSpace: 'nowrap',
                                                        }}
                                                    >
                                                        Apply
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
