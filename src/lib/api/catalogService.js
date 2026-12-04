/**
 * catalogService.js
 *
 * Single entry point for storefront catalog reads (`getProducts`,
 * `getProductBySlug`, `getRelatedProducts`).
 *
 * Priority order:
 *   1. When `USE_NEW_BACKEND` is true -> Phase 2 Express backend (`/api/products`),
 *      falling back to live Supabase, then `src/data/products.js` mock/legacy path.
 *   2. When `USE_NEW_BACKEND` is false -> Live Supabase catalog (`products`,
 *      `product_variants`, `product_images`, `product_ingredients`,
 *      `product_faqs`, `product_trust_badges`, `product_process_steps`,
 *      `pdp_config`), falling back to `src/data/products.js` only on error.
 *   3. `pdpContentMap[slug]` is used STRICTLY as a fallback for missing keys so
 *      admin edits in `pdp_config` or normalized tables always take priority.
 */

import {
    fetchProducts as mockFetchProducts,
    getProductBySlug as mockGetProductBySlug,
    getRelatedProducts as mockGetRelatedProducts,
} from '../../data/products';
import { pdpContentMap } from '../../data/pdpContentMap';
import { supabase } from '../../supabaseClient';
import { USE_NEW_BACKEND } from './config';
import * as backendClient from './backendClient';

/* ═══════════════════════════ Helpers ═══════════════════════════════ */

function safeWebpConvert(url) {
    if (!url) return url;
    if (url.startsWith('http') || url.includes('supabase.co')) return url;
    return url.replace(/\.(png|jpg|jpeg)$/i, '.webp');
}

function sortByDisplayOrder(images = []) {
    return [...images].sort((a, b) => (a.display_order || 0) - (b.display_order || 0));
}

function hasNonEmptyArray(arr) {
    return Array.isArray(arr) && arr.length > 0;
}

/**
 * Merge `pdpContentMap[slug]` strictly as fallback defaults beneath admin-edited
 * `pdp_config` and normalized tables so admin edits ALWAYS win.
 */
function withPdpContent(product, slug) {
    if (!product) return product;
    const overrides = pdpContentMap[slug];
    if (!overrides) return product;

    const cfg = product.pdp_config && typeof product.pdp_config === 'object' ? product.pdp_config : {};
    const overrideTabs = overrides.tabs && typeof overrides.tabs === 'object' ? overrides.tabs : {};
    const cfgTabs = cfg.tabs && typeof cfg.tabs === 'object' ? cfg.tabs : {};

    const mergedTabs = { ...overrideTabs };
    Object.entries(cfgTabs).forEach(([k, v]) => {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
            mergedTabs[k] = v;
        }
    });

    const overrideTaste = overrides.taste_profile || {};
    const cfgTaste = cfg.taste_profile || {};
    const mergedTaste = {
        metrics: hasNonEmptyArray(cfgTaste.metrics) ? cfgTaste.metrics : overrideTaste.metrics || [],
        pairings: hasNonEmptyArray(cfgTaste.pairings) ? cfgTaste.pairings : overrideTaste.pairings || [],
    };

    const mergedIngredientsTable = hasNonEmptyArray(product.product_ingredients)
        ? product.product_ingredients
        : hasNonEmptyArray(cfg.ingredients_table)
        ? cfg.ingredients_table
        : overrideTabs.ingredients_table || overrides.ingredients_table || [];

    const mergedFaq = hasNonEmptyArray(product.product_faqs)
        ? product.product_faqs
        : hasNonEmptyArray(cfg.faq)
        ? cfg.faq
        : overrides.faq || [];

    const mergedTrustBadges = hasNonEmptyArray(product.product_trust_badges)
        ? product.product_trust_badges
        : hasNonEmptyArray(cfg.trust_badges)
        ? cfg.trust_badges
        : overrides.trust_badges || [];

    const mergedProcessSteps = hasNonEmptyArray(product.product_process_steps)
        ? product.product_process_steps
        : hasNonEmptyArray(cfg.process_steps)
        ? cfg.process_steps
        : overrides.process_steps || [];

    return {
        ...product,
        short_description: product.short_description || overrides.short_description || '',
        product_ingredients: mergedIngredientsTable,
        product_faqs: mergedFaq,
        product_trust_badges: mergedTrustBadges,
        product_process_steps: mergedProcessSteps,
        pdp_config: {
            ...overrides,
            ...cfg,
            tabs: mergedTabs,
            taste_profile: mergedTaste,
            ingredients_table: mergedIngredientsTable,
            faq: mergedFaq,
            trust_badges: mergedTrustBadges,
            process_steps: mergedProcessSteps,
            hero_ingredients_v2: hasNonEmptyArray(cfg.hero_ingredients_v2)
                ? cfg.hero_ingredients_v2
                : overrides.hero_ingredients_v2,
        },
    };
}

function transformProductToCard(product, reviewStats = { rating: 0, reviewsCount: 0 }) {
    const images = sortByDisplayOrder(product.product_images);
    const primaryUrl = images.find((img) => img.is_primary)?.url || images[0]?.url || '/prod_mango.webp';
    const primaryImage = safeWebpConvert(primaryUrl);

    const variants = (product.product_variants || []).filter((v) => v.is_active !== false);
    const pricesMap = {};
    const stockMap = {};

    variants.forEach((v) => {
        const available = Math.max(0, (v.stock_quantity || 0) - (v.reserved_quantity || 0));
        pricesMap[v.weight_label] = v.price;
        v.available_stock = available;
        stockMap[v.weight_label] = available;
    });

    return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.short_description || product.description,
        full_description: product.description,
        image: primaryImage,
        category: product.categories?.name || product.category?.name || 'Uncategorized',
        base_price: variants[0]?.price ?? product.base_price ?? 0,
        prices: pricesMap,
        stockMap,
        isBestseller: Boolean(product.is_bestseller),
        rating: reviewStats.rating ?? 0,
        reviewsCount: reviewStats.reviewsCount ?? 0,
    };
}

function transformProductDetail(product, reviewStats = { rating: 0, reviewsCount: 0 }) {
    const images = sortByDisplayOrder(product.product_images);
    const primaryUrl = images.find((img) => img.is_primary)?.url || images[0]?.url || '/prod_mango.webp';
    const primaryImage = safeWebpConvert(primaryUrl);

    const variants = (product.product_variants || []).filter((v) => v.is_active !== false);
    const pricesMap = {};
    let totalStock = 0;
    variants.forEach((v) => {
        const available = Math.max(0, (v.stock_quantity || 0) - (v.reserved_quantity || 0));
        pricesMap[v.weight_label] = v.price;
        v.available_stock = available;
        totalStock += available;
    });

    const cfg = product.pdp_config && typeof product.pdp_config === 'object' ? product.pdp_config : {};
    const cfgIngs = Array.isArray(cfg.ingredients_table) ? cfg.ingredients_table : [];

    // Merge normalized product_ingredients with pdp_config.ingredients_table (reason field)
    const rawIngredients = hasNonEmptyArray(product.product_ingredients)
        ? [...product.product_ingredients]
            .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
            .map((pi, idx) => {
                const name = pi.ingredient || pi.name || '';
                const cfgMatch = cfgIngs.find((ci) => (ci.ingredient || ci.name || '').toLowerCase() === name.toLowerCase()) || cfgIngs[idx];
                return {
                    id: pi.id,
                    ingredient: name,
                    name,
                    percentage: pi.percentage ?? cfgMatch?.percentage ?? null,
                    reason: pi.reason ?? cfgMatch?.reason ?? '',
                    sort_order: pi.sort_order ?? idx,
                };
            })
        : [...cfgIngs].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));

    const rawBadges = hasNonEmptyArray(product.product_trust_badges)
        ? product.product_trust_badges
            .filter((b) => b.is_active !== false)
            .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
            .map((b) => ({
                id: b.id,
                icon: b.emoji || b.icon || '🌿',
                emoji: b.emoji || b.icon || '🌿',
                label: b.label || b.badge_key || '',
                description: b.description || '',
            }))
        : (cfg.trust_badges || []).filter((b) => b.is_active !== false);

    const rawFaqs = hasNonEmptyArray(product.product_faqs)
        ? product.product_faqs
            .filter((f) => f.is_active !== false)
            .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0))
            .map((f) => ({
                id: f.id,
                q: f.question || f.q,
                question: f.question || f.q,
                a: f.answer || f.a,
                answer: f.answer || f.a,
            }))
        : (cfg.faq || []).filter((f) => f.is_active !== false);

    const rawSteps = hasNonEmptyArray(product.product_process_steps)
        ? product.product_process_steps
            .filter((s) => s.is_active !== false)
            .sort((a, b) => (a.step_number || 0) - (b.step_number || 0))
        : (cfg.process_steps || []).filter((s) => s.is_active !== false);

    return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        short_description: product.short_description || '',
        image: primaryImage,
        images: images.map((i) => safeWebpConvert(i.url)),
        category: product.categories?.name || product.category?.name || 'Uncategorized',
        prices: pricesMap,
        base_price: variants[0]?.price ?? product.base_price ?? 0,
        isBestseller: Boolean(product.is_bestseller),
        rating: reviewStats.rating ?? 0,
        reviewsCount: reviewStats.reviewsCount ?? 0,
        stock: totalStock,
        variants,
        product_ingredients: rawIngredients,
        product_trust_badges: rawBadges,
        product_faqs: rawFaqs,
        product_process_steps: rawSteps,
        pure_ingredients: rawIngredients.map((pi) => ({
            name: pi.ingredient || pi.name,
            percentage: pi.percentage,
            why: pi.reason || '',
        })),
        pdp_config: cfg,
    };
}

async function fetchReviewAggregates(productIds = []) {
    const map = {};
    if (!productIds.length) return map;
    try {
        const { data } = await supabase
            .from('product_reviews')
            .select('product_id, rating')
            .in('product_id', productIds)
            .eq('is_approved', true);
        (data || []).forEach((row) => {
            if (!map[row.product_id]) map[row.product_id] = { sum: 0, count: 0 };
            map[row.product_id].sum += Number(row.rating) || 0;
            map[row.product_id].count += 1;
        });
        Object.keys(map).forEach((pid) => {
            const entry = map[pid];
            map[pid] = {
                reviewsCount: entry.count,
                rating: entry.count > 0 ? Math.round((entry.sum / entry.count) * 10) / 10 : 0,
            };
        });
    } catch {
        // non-fatal
    }
    return map;
}

async function fetchSupabaseProducts() {
    const { data, error } = await supabase
        .from('products')
        .select(`
            *,
            categories (name, slug),
            product_images (url, is_primary, display_order),
            product_variants (id, weight_label, price, mrp, stock_quantity, reserved_quantity, is_active)
        `)
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });

    if (error) throw error;
    if (!Array.isArray(data) || data.length === 0) return [];

    const statsById = await fetchReviewAggregates(data.map((p) => p.id));
    return data.map((p) => transformProductToCard(p, statsById[p.id]));
}

async function fetchSupabaseProductBySlug(slug) {
    const { data: product, error } = await supabase
        .from('products')
        .select(`
            *,
            categories (name, slug),
            product_images (url, is_primary, display_order),
            product_variants (id, weight_label, price, mrp, stock_quantity, reserved_quantity, is_active)
        `)
        .eq('slug', slug)
        .eq('is_active', true)
        .maybeSingle();

    if (error) throw error;
    if (!product) return null;

    // Fetch normalized child tables cleanly in parallel (tolerate absent tables)
    const [ingRes, tbRes, faqRes, stepRes, statsMap] = await Promise.all([
        supabase.from('product_ingredients').select('*').eq('product_id', product.id).order('sort_order', { ascending: true }).then((r) => (r.error ? [] : r.data || [])).catch(() => []),
        supabase.from('product_trust_badges').select('*').eq('product_id', product.id).eq('is_active', true).order('sort_order', { ascending: true }).then((r) => (r.error ? [] : r.data || [])).catch(() => []),
        supabase.from('product_faqs').select('*').eq('product_id', product.id).eq('is_active', true).order('sort_order', { ascending: true }).then((r) => (r.error ? [] : r.data || [])).catch(() => []),
        supabase.from('product_process_steps').select('*').eq('product_id', product.id).eq('is_active', true).order('step_number', { ascending: true }).then((r) => (r.error ? [] : r.data || [])).catch(() => []),
        fetchReviewAggregates([product.id]),
    ]);

    product.product_ingredients = ingRes;
    product.product_trust_badges = tbRes;
    product.product_faqs = faqRes;
    product.product_process_steps = stepRes;

    return withPdpContent(transformProductDetail(product, statsMap[product.id]), slug);
}

/* ═══════════════════════════ Public API ═════════════════════════════ */

export async function getProducts() {
    if (USE_NEW_BACKEND) {
        try {
            const { data } = await backendClient.getProducts({ is_active: true });
            if (!Array.isArray(data)) throw new Error('Unexpected /products response shape');
            const statsById = await fetchReviewAggregates(data.map((p) => p.id));
            return data.map((p) => transformProductToCard(p, statsById[p.id]));
        } catch (error) {
            console.warn('[catalogService] backend getProducts failed, trying Supabase:', error);
        }
    }

    try {
        const live = await fetchSupabaseProducts();
        if (live.length > 0) return live;
    } catch (error) {
        console.warn('[catalogService] Supabase getProducts failed, falling back to mock:', error);
    }

    return mockFetchProducts();
}

export async function getProductBySlug(slug) {
    if (USE_NEW_BACKEND) {
        try {
            const { data: full } = await backendClient.getProductById(slug);
            if (!full) throw new Error('Unexpected /products/:id response shape');
            const statsMap = await fetchReviewAggregates([full.id]);
            return withPdpContent(transformProductDetail(full, statsMap[full.id]), slug);
        } catch (error) {
            console.warn('[catalogService] backend getProductBySlug failed, trying Supabase:', error);
        }
    }

    try {
        const live = await fetchSupabaseProductBySlug(slug);
        if (live) return live;
    } catch (error) {
        console.warn('[catalogService] Supabase getProductBySlug failed, falling back to mock:', error);
    }

    const data = await mockGetProductBySlug(slug);
    return withPdpContent(data, slug);
}

export async function getRelatedProducts(currentProductId, limit = 3) {
    if (USE_NEW_BACKEND) {
        try {
            const { data } = await backendClient.getProducts({ is_active: true, limit: limit + 4 });
            if (!Array.isArray(data)) throw new Error('Unexpected /products response shape');
            const filtered = data.filter((p) => p.id !== currentProductId).slice(0, limit);
            const statsById = await fetchReviewAggregates(filtered.map((p) => p.id));
            return filtered.map((p) => transformProductToCard(p, statsById[p.id]));
        } catch (error) {
            console.warn('[catalogService] backend getRelatedProducts failed, trying Supabase:', error);
        }
    }

    try {
        const all = await fetchSupabaseProducts();
        if (all.length > 0) {
            return all.filter((p) => p.id !== currentProductId).slice(0, limit);
        }
    } catch (error) {
        console.warn('[catalogService] Supabase getRelatedProducts failed, falling back to mock:', error);
    }

    return mockGetRelatedProducts(currentProductId, limit);
}
