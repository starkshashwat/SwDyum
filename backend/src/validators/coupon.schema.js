// ============================================================================
// validators/coupon.schema.js
// ----------------------------------------------------------------------------
// Zod schemas for `coupons`. `times_used` / `used_count` are deliberately
// excluded from create/update schemas — they are system-managed (incremented
// by order/checkout logic elsewhere), not admin input.
// Column source: migrations/v2_normalized_schema/003_commerce.sql + 027_swadyum_os_complete.sql
// ============================================================================

import { z } from 'zod';
import { paginationQuerySchema, optionalLongText, positiveInt } from './common.schema.js';

const codeSchema = z
    .string()
    .min(1)
    .max(50)
    .regex(/^[A-Za-z0-9_-]+$/, 'Coupon code may only contain letters, numbers, hyphens, and underscores.')
    .transform((v) => v.toUpperCase());

export const createCouponSchema = z.object({
    code: codeSchema,
    description: optionalLongText(),
    discount_type: z.enum(['percentage', 'fixed']),
    discount_value: z.coerce.number().positive('Must be greater than zero.'),
    min_cart_value: z.coerce.number().min(0).optional(),
    min_order_value: z.coerce.number().min(0).optional(),
    usage_limit: positiveInt().nullable().optional(),
    max_uses: positiveInt().nullable().optional(),
    max_discount: z.coerce.number().min(0).nullable().optional(),
    first_order_only: z.boolean().default(false),
    per_user_limit: positiveInt().nullable().optional(),
    free_shipping: z.boolean().default(false),
    show_on_checkout: z.boolean().default(false),
    expiry_date: z
        .string()
        .refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Must be a valid ISO 8601 datetime.' })
        .nullable()
        .optional(),
    is_active: z.boolean().default(true),
});

export const updateCouponSchema = createCouponSchema.partial();

export const listCouponsQuerySchema = paginationQuerySchema.extend({
    is_active: z
        .enum(['true', 'false'])
        .optional()
        .transform((v) => (v === undefined ? undefined : v === 'true')),
});
