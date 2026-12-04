import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Loader2,
  Plus,
  Trash2,
  Check,
  Sparkles,
  Image as ImageIcon,
  Package,
  Flame,
  ShieldCheck,
  HelpCircle,
  ChefHat,
  Eye,
  Wand2,
  ChevronUp,
  ChevronDown,
  Truck,
} from 'lucide-react';
import DOMPurify from 'dompurify';
import toast from 'react-hot-toast';
import { apiClient, ApiError } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import ImageUpload from '../components/shared/ImageUpload';
import EmojiPicker from '../components/shared/EmojiPicker';
import RichTextEditor from '../components/shared/RichTextEditor';

const STEPS = [
  { id: 1, key: 'basics', title: 'Basics & Media', subtitle: 'Name, story & gallery' },
  { id: 2, key: 'variants', title: 'Jar Sizes, Pricing & Stock', subtitle: '250g, 500g, 1kg & batches' },
  { id: 3, key: 'story', title: 'Ingredients, Taste & FAQs', subtitle: 'Sliders, badges & tabs' },
];

const DEFAULT_TASTE_SLIDERS = [
  { key: 'tangy', label: 'Tangy', value: 8 },
  { key: 'spicy', label: 'Spicy', value: 7 },
  { key: 'oil', label: 'Oil Richness', value: 6 },
  { key: 'crunch', label: 'Crunch', value: 7 },
];

const PRESET_PAIRINGS = [
  { name: 'Litti-Chokha', icon: '🫓' },
  { name: 'Sattu Paratha', icon: '🥙' },
  { name: 'Dal-Bhaat', icon: '🍛' },
  { name: 'Khichdi', icon: '🍲' },
  { name: 'Poori-Sabzi', icon: '🍽️' },
  { name: 'Thepla', icon: '🌮' },
  { name: 'Curd Rice', icon: '🥣' },
];

const PRESET_BADGES = [
  { emoji: '🌿', label: '100% Natural', description: 'Zero artificial colours or preservatives' },
  { emoji: '☀️', label: 'Sun Cured', description: 'Slow-matured under Purvanchal sun' },
  { emoji: '🧪', label: 'Lab Tested', description: 'FSSAI compliant micro-batch quality' },
  { emoji: '🏺', label: 'Small Batch', description: 'Handcrafted in Ara, Bihar' },
];

const shouldFallback = (err) =>
  !err || (err instanceof ApiError && (err.status === 0 || err.status >= 500 || err.status === 404));

const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

function toSlug(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
}

function buildSku(slug, weightLabel) {
  const slugPart = (slug || 'PICKLE').replace(/[^a-zA-Z0-9]/g, '').slice(0, 5).toUpperCase() || 'SWD';
  const weightPart = (weightLabel || 'JAR').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `SWD-${slugPart}-${weightPart}`;
}

function normalizeTasteSliders(metrics = []) {
  const base = DEFAULT_TASTE_SLIDERS.map((d) => ({ ...d }));
  if (!Array.isArray(metrics) || metrics.length === 0) return base;

  metrics.forEach((m) => {
    const label = String(m.label || m.name || '').trim();
    const lower = label.toLowerCase();
    const rawNum = Number(m.score ?? m.value ?? (m.level !== undefined ? Number(m.level) / 10 : 7));
    const clamped = Number.isNaN(rawNum) ? 7 : Math.min(10, Math.max(1, Math.round(rawNum)));

    const match = base.find(
      (b) =>
        b.label.toLowerCase() === lower ||
        (b.key === 'oil' && lower.includes('oil')) ||
        (b.key === 'tangy' && lower.includes('tang')) ||
        (b.key === 'spicy' && lower.includes('spic')) ||
        (b.key === 'crunch' && lower.includes('crunch'))
    );
    if (match) {
      match.value = clamped;
    }
  });
  return base;
}

export default function ProductEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEditing = id !== 'new';

  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(isEditing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [slugLocked, setSlugLocked] = useState(isEditing);
  const [previewSizeIdx, setPreviewSizeIdx] = useState(0);

  const [categories, setCategories] = useState([]);
  const [existingPdpConfig, setExistingPdpConfig] = useState({});

  const [formData, setFormData] = useState({
    name: '',
    slug: '',
    short_description: '',
    description: '',
    category_id: '',
    is_active: true,
    is_bestseller: false,
    sort_order: 0,
  });

  const [variants, setVariants] = useState([]);
  const [images, setImages] = useState([]);
  const [ingredients, setIngredients] = useState([]);
  const [trustBadges, setTrustBadges] = useState([]);
  const [faqs, setFaqs] = useState([]);
  const [processSteps, setProcessSteps] = useState([]);

  // Step 3 structured visual state (zero raw JSON!)
  const [tasteSliders, setTasteSliders] = useState(DEFAULT_TASTE_SLIDERS);
  const [pairings, setPairings] = useState([]);
  const [customPairing, setCustomPairing] = useState({ name: '', icon: '🍽️' });
  const [tabsContent, setTabsContent] = useState({
    storage: '',
    shipping_support: '',
    nutrition: '',
    product_details: '',
  });

  useEffect(() => {
    const loadInitial = async () => {
      try {
        try {
          const catRes = await apiClient.get('/categories', { limit: 100 });
          setCategories(catRes?.data || []);
        } catch (apiErr) {
          if (!shouldFallback(apiErr)) throw apiErr;
          const { data } = await supabase.from('categories').select('id, name, slug').order('sort_order', { ascending: true });
          setCategories(data || []);
        }

        if (!isEditing) {
          // Helpful starting defaults for a new pickle product
          setVariants([
            { weight_label: '250g', price: 299, mrp: 349, stock_quantity: 25, low_stock_threshold: 10, cost_price: '', sku: '', batch_number: '', manufacturing_date: '', expiry_date: '', is_active: true },
            { weight_label: '500g', price: 549, mrp: 649, stock_quantity: 25, low_stock_threshold: 10, cost_price: '', sku: '', batch_number: '', manufacturing_date: '', expiry_date: '', is_active: true },
          ]);
          return;
        }

        setLoading(true);
        let data = null;

        try {
          const prodRes = await apiClient.get(`/products/${id}`);
          data = prodRes?.data;
        } catch (apiErr) {
          if (!shouldFallback(apiErr)) throw apiErr;
          const { data: sbData, error: sbErr } = await supabase
            .from('products')
            .select('*, product_variants(*), product_images(*)')
            .eq('id', id)
            .single();
          if (sbErr) throw sbErr;
          data = sbData;

          // Attempt optional normalized tables gracefully
          const [ingRes, tbRes, faqRes, stepRes] = await Promise.allSettled([
            supabase.from('product_ingredients').select('*').eq('product_id', id).order('sort_order', { ascending: true }),
            supabase.from('product_trust_badges').select('*').eq('product_id', id).order('sort_order', { ascending: true }),
            supabase.from('product_faqs').select('*').eq('product_id', id).order('sort_order', { ascending: true }),
            supabase.from('product_process_steps').select('*').eq('product_id', id).order('step_number', { ascending: true }),
          ]);

          if (ingRes.status === 'fulfilled' && !ingRes.value.error && ingRes.value.data?.length) {
            data.product_ingredients = ingRes.value.data;
          }
          if (tbRes.status === 'fulfilled' && !tbRes.value.error && tbRes.value.data?.length) {
            data.product_trust_badges = tbRes.value.data;
          }
          if (faqRes.status === 'fulfilled' && !faqRes.value.error && faqRes.value.data?.length) {
            data.product_faqs = faqRes.value.data;
          }
          if (stepRes.status === 'fulfilled' && !stepRes.value.error && stepRes.value.data?.length) {
            data.product_process_steps = stepRes.value.data;
          }
        }

        if (!data) throw new Error('Product not found.');

        setFormData({
          name: data.name || '',
          slug: data.slug || '',
          short_description: data.short_description || '',
          description: data.description || '',
          category_id: data.category_id || '',
          is_active: data.is_active ?? true,
          is_bestseller: data.is_bestseller ?? false,
          sort_order: data.sort_order ?? 0,
        });

        setVariants(
          (data.product_variants || []).map((v) => ({
            ...v,
            low_stock_threshold: v.low_stock_threshold ?? 10,
            cost_price: v.cost_price ?? '',
            batch_number: v.batch_number ?? '',
            manufacturing_date: v.manufacturing_date ?? '',
            expiry_date: v.expiry_date ?? '',
          }))
        );

        setImages(
          [...(data.product_images || [])].sort((a, b) => (a.display_order || 0) - (b.display_order || 0))
        );

        const cfg = data.pdp_config && typeof data.pdp_config === 'object' ? data.pdp_config : {};
        setExistingPdpConfig(cfg);

        // Merge normalized ingredients with pdp_config.ingredients_table (reason lives in pdp_config)
        const cfgIngs = Array.isArray(cfg.ingredients_table) ? cfg.ingredients_table : [];
        if (Array.isArray(data.product_ingredients) && data.product_ingredients.length > 0) {
          setIngredients(
            data.product_ingredients.map((row, idx) => {
              const name = row.ingredient || row.name || '';
              const cfgMatch =
                cfgIngs.find((ci) => (ci.ingredient || ci.name || '').toLowerCase() === name.toLowerCase()) ||
                cfgIngs[idx];
              return {
                id: isUuid(row.id) ? row.id : undefined,
                ingredient: name,
                percentage: row.percentage ?? cfgMatch?.percentage ?? '',
                reason: row.reason ?? cfgMatch?.reason ?? '',
                sort_order: row.sort_order ?? idx,
              };
            })
          );
        } else {
          setIngredients(
            cfgIngs.map((ci, idx) => ({
              ingredient: ci.ingredient || ci.name || '',
              percentage: ci.percentage ?? '',
              reason: ci.reason ?? '',
              sort_order: ci.sort_order ?? idx,
            }))
          );
        }

        const rawBadges =
          Array.isArray(data.product_trust_badges) && data.product_trust_badges.length > 0
            ? data.product_trust_badges
            : Array.isArray(cfg.trust_badges)
            ? cfg.trust_badges
            : [];
        setTrustBadges(
          rawBadges.map((b, idx) => ({
            id: isUuid(b.id) ? b.id : undefined,
            emoji: b.emoji || b.icon || '🌿',
            label: b.label || b.badge_key || '',
            description: b.description || '',
            sort_order: b.sort_order ?? idx,
            is_active: b.is_active ?? true,
          }))
        );

        const rawFaqs =
          Array.isArray(data.product_faqs) && data.product_faqs.length > 0
            ? data.product_faqs
            : Array.isArray(cfg.faq)
            ? cfg.faq
            : [];
        setFaqs(
          rawFaqs.map((f, idx) => ({
            id: isUuid(f.id) ? f.id : undefined,
            question: f.question || f.q || '',
            answer: f.answer || f.a || '',
            sort_order: f.sort_order ?? idx,
            is_active: f.is_active ?? true,
          }))
        );

        const rawSteps =
          Array.isArray(data.product_process_steps) && data.product_process_steps.length > 0
            ? data.product_process_steps
            : Array.isArray(cfg.process_steps)
            ? cfg.process_steps
            : [];
        setProcessSteps(
          rawSteps.map((s, idx) => ({
            id: isUuid(s.id) ? s.id : undefined,
            step_number: s.step_number ?? idx + 1,
            title: s.title || '',
            description: s.description || s.desc || '',
            icon: s.icon || '',
            is_active: s.is_active ?? true,
          }))
        );

        setTasteSliders(normalizeTasteSliders(cfg.taste_profile?.metrics));
        setPairings(
          (cfg.taste_profile?.pairings || []).map((p) => ({
            name: p.name || p.label || '',
            icon: p.icon || '🍽️',
          }))
        );

        setTabsContent({
          storage: cfg.tabs?.storage || '',
          shipping_support: cfg.tabs?.shipping_support || '',
          nutrition: cfg.tabs?.nutrition || '',
          product_details: cfg.tabs?.product_details || '',
        });
      } catch (err) {
        setError(err?.message || 'Failed to load product.');
        toast.error(err?.message || 'Failed to load product.');
      } finally {
        setLoading(false);
      }
    };

    loadInitial();
  }, [id, isEditing]);

  // ------------------------------------------------------------------
  // Field Mutators
  // ------------------------------------------------------------------
  const handleBasicChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => {
      const next = { ...prev, [name]: type === 'checkbox' ? checked : value };
      if (name === 'name' && !slugLocked) {
        next.slug = toSlug(value);
      }
      return next;
    });
  };

  const updateItem = (setter) => (index, field, value) => {
    setter((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  const addItem = (setter, blank) => () => setter((prev) => [...prev, blank]);

  const removeItem = (setter) => (index) => {
    setter((prev) => {
      const target = prev[index];
      if (target?.id) {
        return prev.map((item, i) => (i === index ? { ...item, _deleted: true } : item));
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const addPresetVariant = (weightLabel) => {
    const defaults = {
      '250g': { price: 299, mrp: 349 },
      '500g': { price: 549, mrp: 649 },
      '1kg': { price: 899, mrp: 1099 },
    };
    const preset = defaults[weightLabel] || { price: 399, mrp: 499 };
    setVariants((prev) => [
      ...prev,
      {
        weight_label: weightLabel,
        price: preset.price,
        mrp: preset.mrp,
        stock_quantity: 20,
        low_stock_threshold: 10,
        cost_price: '',
        sku: buildSku(formData.slug, weightLabel),
        batch_number: '',
        manufacturing_date: '',
        expiry_date: '',
        is_active: true,
      },
    ]);
  };

  const moveImageOrder = (index, direction) => {
    setImages((prev) => {
      const activeIndices = prev
        .map((img, i) => (!img._deleted ? i : -1))
        .filter((i) => i !== -1);
      const pos = activeIndices.indexOf(index);
      const swapPos = pos + direction;
      if (swapPos < 0 || swapPos >= activeIndices.length) return prev;
      const targetIdx = activeIndices[swapPos];
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIdx];
      next[targetIdx] = temp;
      let order = 0;
      return next.map((item) => {
        if (item._deleted) return item;
        return { ...item, display_order: order++ };
      });
    });
  };

  const togglePairingChip = (preset) => {
    setPairings((prev) => {
      const exists = prev.some((p) => p.name.toLowerCase() === preset.name.toLowerCase());
      if (exists) return prev.filter((p) => p.name.toLowerCase() !== preset.name.toLowerCase());
      return [...prev, preset];
    });
  };

  const addCustomPairing = () => {
    if (!customPairing.name.trim()) return;
    setPairings((prev) => [
      ...prev,
      { name: customPairing.name.trim(), icon: customPairing.icon || '🍽️' },
    ]);
    setCustomPairing({ name: '', icon: '🍽️' });
  };

  const togglePresetBadge = (preset) => {
    const exists = trustBadges.some(
      (b) => !b._deleted && b.label.toLowerCase() === preset.label.toLowerCase()
    );
    if (exists) return;
    setTrustBadges((prev) => [
      ...prev,
      { ...preset, sort_order: prev.filter((x) => !x._deleted).length, is_active: true },
    ]);
  };

  // ------------------------------------------------------------------
  // Save All Steps
  // ------------------------------------------------------------------
  const handleSave = async (e) => {
    e?.preventDefault();
    if (!formData.name.trim() || !formData.slug.trim()) {
      setStep(1);
      toast.error('Please provide a Product Name and URL Slug in Step 1.');
      return;
    }

    const activeVariants = variants.filter((v) => !v._deleted && v.weight_label?.trim());
    if (activeVariants.some((v) => v.mrp !== '' && v.mrp !== null && Number(v.mrp) < Number(v.price))) {
      setStep(2);
      toast.error('MRP must be greater than or equal to Selling Price.');
      return;
    }

    setSaving(true);
    setError(null);

    const activeIngredients = ingredients
      .filter((i) => !i._deleted && i.ingredient?.trim())
      .map((i, idx) => ({
        ingredient: i.ingredient.trim(),
        name: i.ingredient.trim(),
        reason: i.reason?.trim() || '',
        percentage: i.percentage === '' || i.percentage === null ? null : Number(i.percentage),
        sort_order: Number(i.sort_order) || idx,
      }));

    const activeBadges = trustBadges
      .filter((b) => !b._deleted && b.label?.trim())
      .map((b, idx) => ({
        emoji: b.emoji || '🌿',
        icon: b.emoji || '🌿',
        label: b.label.trim(),
        description: b.description?.trim() || '',
        sort_order: Number(b.sort_order) || idx,
        is_active: b.is_active ?? true,
      }));

    const activeFaqs = faqs
      .filter((f) => !f._deleted && f.question?.trim() && f.answer?.trim())
      .map((f, idx) => ({
        question: f.question.trim(),
        q: f.question.trim(),
        answer: f.answer.trim(),
        a: f.answer.trim(),
        sort_order: Number(f.sort_order) || idx,
        is_active: f.is_active ?? true,
      }));

    const activeSteps = processSteps
      .filter((s) => !s._deleted && s.title?.trim())
      .map((s, idx) => ({
        step_number: Number(s.step_number) || idx + 1,
        title: s.title.trim(),
        description: s.description?.trim() || '',
        desc: s.description?.trim() || '',
        icon: s.icon?.trim() || '',
        is_active: s.is_active ?? true,
      }));

    const nextPdpConfig = {
      ...existingPdpConfig,
      taste_profile: {
        metrics: tasteSliders.map((s) => ({
          label: s.label,
          score: s.value,
          level: s.value * 10,
        })),
        pairings: pairings.map((p) => ({
          name: p.name,
          label: p.name,
          icon: p.icon || '🍽️',
        })),
      },
      tabs: {
        ...(existingPdpConfig.tabs || {}),
        storage: tabsContent.storage,
        shipping_support: tabsContent.shipping_support,
        nutrition: tabsContent.nutrition,
        product_details: tabsContent.product_details,
      },
      ingredients_table: activeIngredients,
      trust_badges: activeBadges,
      faq: activeFaqs,
      process_steps: activeSteps,
    };

    const productPayload = {
      name: formData.name.trim(),
      slug: toSlug(formData.slug),
      short_description: formData.short_description?.trim() || null,
      description: formData.description || null,
      category_id: formData.category_id || null,
      pdp_config: nextPdpConfig,
      is_active: Boolean(formData.is_active),
      is_bestseller: Boolean(formData.is_bestseller),
      sort_order: Number(formData.sort_order) || 0,
    };

    try {
      let productId = id;
      try {
        if (isEditing) {
          await apiClient.put(`/products/${id}`, productPayload);
        } else {
          const created = await apiClient.post('/products', productPayload);
          productId = created?.data?.id;
        }
      } catch (apiErr) {
        if (!shouldFallback(apiErr)) throw apiErr;
        if (isEditing) {
          const { error: sbErr } = await supabase.from('products').update(productPayload).eq('id', id);
          if (sbErr) throw sbErr;
        } else {
          const { data: sbCreated, error: sbErr } = await supabase
            .from('products')
            .insert(productPayload)
            .select()
            .single();
          if (sbErr) throw sbErr;
          productId = sbCreated.id;
        }
      }

      if (!productId) throw new Error('Product ID could not be resolved after save.');

      // Persist Variants (core via apiClient, extended inventory fields synced safely)
      await Promise.all(
        variants.map(async (v) => {
          if (v._deleted && v.id) {
            try {
              await apiClient.delete(`/products/${productId}/variants/${v.id}`);
            } catch (err) {
              if (!shouldFallback(err)) throw err;
              await supabase.from('product_variants').delete().eq('id', v.id);
            }
            return;
          }
          if (!v.weight_label?.trim()) return;

          const baseVariantPayload = {
            weight_label: v.weight_label.trim(),
            price: Number(v.price) || 0,
            mrp: v.mrp === '' || v.mrp === null ? null : Number(v.mrp),
            stock_quantity: Math.max(0, parseInt(v.stock_quantity, 10) || 0),
            sku: v.sku?.trim() || buildSku(productPayload.slug, v.weight_label),
            is_active: v.is_active ?? true,
          };

          const extendedVariantFields = {
            cost_price: v.cost_price === '' || v.cost_price === null ? null : Number(v.cost_price),
            low_stock_threshold: Math.max(0, parseInt(v.low_stock_threshold, 10) || 10),
            batch_number: v.batch_number?.trim() || null,
            manufacturing_date: v.manufacturing_date || null,
            expiry_date: v.expiry_date || null,
          };

          let savedVariantId = v.id;
          try {
            if (v.id) {
              await apiClient.put(`/products/${productId}/variants/${v.id}`, baseVariantPayload);
            } else {
              const res = await apiClient.post(`/products/${productId}/variants`, baseVariantPayload);
              savedVariantId = res?.data?.id;
            }
            // Sync extended fields (cost_price, batch_number, expiry_date, low_stock_threshold)
            if (savedVariantId) {
              await supabase
                .from('product_variants')
                .update(extendedVariantFields)
                .eq('id', savedVariantId);
            }
          } catch (apiErr) {
            if (!shouldFallback(apiErr)) throw apiErr;
            const fullPayload = { ...baseVariantPayload, ...extendedVariantFields, product_id: productId };
            if (v.id) {
              const { error: sbErr } = await supabase.from('product_variants').update(fullPayload).eq('id', v.id);
              if (sbErr) throw sbErr;
            } else {
              const { error: sbErr } = await supabase.from('product_variants').insert(fullPayload);
              if (sbErr) throw sbErr;
            }
          }
        })
      );

      // Persist Images
      const activeImgs = images.filter((img) => !img._deleted && img.url);
      const minOrder = activeImgs.length > 0 ? Math.min(...activeImgs.map((i) => Number(i.display_order) || 0)) : 0;

      await Promise.all(
        images.map(async (img, idx) => {
          if (img._deleted && img.id) {
            try {
              await apiClient.delete(`/product-images/${img.id}`);
            } catch (err) {
              if (!shouldFallback(err)) throw err;
              await supabase.from('product_images').delete().eq('id', img.id);
            }
            return;
          }
          if (!img.url) return;

          const payload = {
            product_id: productId,
            url: img.url,
            alt_text: img.alt_text?.trim() || formData.name.trim(),
            display_order:
              img.display_order !== undefined && img.display_order !== '' ? Number(img.display_order) : idx,
          };

          try {
            let savedId = img.id;
            if (img.id) {
              await apiClient.put(`/product-images/${img.id}`, payload);
            } else {
              const res = await apiClient.post('/product-images', payload);
              savedId = res?.data?.id;
            }
            if (savedId) {
              await supabase
                .from('product_images')
                .update({ is_primary: payload.display_order === minOrder })
                .eq('id', savedId);
            }
          } catch (err) {
            if (!shouldFallback(err)) throw err;
            const fullImg = { ...payload, is_primary: payload.display_order === minOrder };
            if (img.id) {
              await supabase.from('product_images').update(fullImg).eq('id', img.id);
            } else {
              await supabase.from('product_images').insert(fullImg);
            }
          }
        })
      );

      // Sync normalized content entities (non-blocking if tables don't exist in older DBs)
      const syncFlat = async (items, endpoint, mapPayload) => {
        await Promise.all(
          items.map(async (item, idx) => {
            if (item._deleted && item.id && isUuid(item.id)) {
              await apiClient.delete(`${endpoint}/${item.id}`).catch(() => {});
              return;
            }
            if (item._deleted) return;
            const body = mapPayload(item, idx);
            if (!body) return;
            if (item.id && isUuid(item.id)) {
              await apiClient.put(`${endpoint}/${item.id}`, body).catch(() => {});
            } else {
              await apiClient.post(endpoint, { ...body, product_id: productId }).catch(() => {});
            }
          })
        );
      };

      await Promise.allSettled([
        syncFlat(ingredients, '/product-ingredients', (ing, idx) =>
          ing.ingredient?.trim()
            ? {
                ingredient: ing.ingredient.trim(),
                percentage: ing.percentage === '' || ing.percentage === null ? null : Number(ing.percentage),
                sort_order: Number(ing.sort_order) || idx,
              }
            : null
        ),
        syncFlat(trustBadges, '/trust-badges', (b, idx) =>
          b.label?.trim()
            ? {
                emoji: b.emoji || '🌿',
                label: b.label.trim(),
                description: b.description?.trim() || null,
                sort_order: Number(b.sort_order) || idx,
                is_active: b.is_active ?? true,
              }
            : null
        ),
        syncFlat(faqs, '/faqs', (f, idx) =>
          f.question?.trim() && f.answer?.trim()
            ? {
                question: f.question.trim(),
                answer: f.answer.trim(),
                sort_order: Number(f.sort_order) || idx,
                is_active: f.is_active ?? true,
              }
            : null
        ),
        syncFlat(processSteps, '/process-steps', (s, idx) =>
          s.title?.trim()
            ? {
                step_number: Number(s.step_number) || idx + 1,
                title: s.title.trim(),
                description: s.description?.trim() || null,
                icon: s.icon?.trim() || null,
                is_active: s.is_active ?? true,
              }
            : null
        ),
      ]);

      toast.success(isEditing ? 'Product saved & synced to storefront!' : 'Product created!');
      navigate('/products');
    } catch (err) {
      const msg = err?.message || 'Failed to save product.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------------------------------------------
  // Preview Derived State
  // ------------------------------------------------------------------
  const visibleVariants = useMemo(() => variants.filter((v) => !v._deleted), [variants]);
  const visibleImages = useMemo(
    () => images.filter((img) => !img._deleted).sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0)),
    [images]
  );
  const visibleIngredients = useMemo(() => ingredients.filter((i) => !i._deleted), [ingredients]);
  const visibleBadges = useMemo(() => trustBadges.filter((b) => !b._deleted && (b.is_active ?? true)), [trustBadges]);
  const visibleFaqs = useMemo(() => faqs.filter((f) => !f._deleted), [faqs]);
  const visibleSteps = useMemo(() => processSteps.filter((s) => !s._deleted), [processSteps]);

  const activePreviewVariant = visibleVariants[previewSizeIdx] || visibleVariants[0] || null;
  const previewPrice = Number(activePreviewVariant?.price || 0);
  const previewMrp = Number(activePreviewVariant?.mrp || 0);
  const previewDiscountPct =
    previewMrp > previewPrice && previewPrice > 0
      ? Math.round(((previewMrp - previewPrice) / previewMrp) * 100)
      : 0;
  const previewCategoryName =
    categories.find((c) => c.id === formData.category_id)?.name || 'Artisanal Pickles';

  if (loading) {
    return (
      <div className="p-16 text-center text-[#52645a]">
        <Loader2 className="w-7 h-7 animate-spin mx-auto mb-3 text-[#0a5a32]" />
        Loading Product Builder...
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/products"
            className="p-2 bg-white border border-[#e1ebe4] rounded-xl hover:bg-[#eaf3ee] text-[#52645a] hover:text-[#0a5a32] transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-[#112018] tracking-tight">
              {isEditing ? formData.name || 'Edit Product' : 'New Pickle Product'}
            </h1>
            <p className="text-sm text-[#52645a]">
              Guided 3-Step Builder · Changes sync directly to storefront PDP
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link to="/products" className="sw-btn-secondary">
            Cancel
          </Link>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="sw-btn-primary"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {isEditing ? 'Save & Sync' : 'Publish Product'}
          </button>
        </div>
      </div>

      {/* 3-Step Progress Stepper */}
      <div className="sw-card p-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {STEPS.map((s) => {
            const isActive = step === s.id;
            const isCompleted = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setStep(s.id)}
                className={`flex items-center gap-3 p-3 rounded-xl border text-left transition-all ${
                  isActive
                    ? 'bg-[#eaf3ee] border-[#0a5a32] shadow-xs'
                    : isCompleted
                    ? 'bg-[#f6f8f6] border-[#c8d8cd] hover:bg-[#eaf3ee]/50'
                    : 'bg-white border-transparent hover:bg-[#f6f8f6]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold shrink-0 ${
                    isActive
                      ? 'bg-[#0a5a32] text-white'
                      : isCompleted
                      ? 'bg-[#0a5a32]/15 text-[#0a5a32]'
                      : 'bg-[#f0f5f1] text-[#52645a]'
                  }`}
                >
                  {isCompleted ? <Check className="w-4 h-4" /> : s.id}
                </div>
                <div className="min-w-0">
                  <p className={`text-sm font-bold truncate ${isActive ? 'text-[#0a5a32]' : 'text-[#112018]'}`}>
                    {s.title}
                  </p>
                  <p className="text-xs text-[#52645a] truncate">{s.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-xl text-sm border border-red-200">{error}</div>
      )}

      {/* Main 2-Column Layout: Builder (7 cols) + Sticky Live Preview (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSave} className="lg:col-span-7 space-y-6">
          {/* ============================================================== */}
          {/* STEP 1: BASICS & MEDIA                                         */}
          {/* ============================================================== */}
          {step === 1 && (
            <div className="space-y-6">
              <div className="sw-card p-6 space-y-5">
                <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
                  <h2 className="text-lg font-bold text-[#112018]">Step 1 · Product Basics</h2>
                  <span className="text-xs font-semibold text-[#0a5a32] bg-[#eaf3ee] px-2.5 py-1 rounded-full">
                    Storefront Core
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-semibold text-[#112018]">Product Name *</label>
                    <input
                      type="text"
                      name="name"
                      required
                      value={formData.name}
                      onChange={handleBasicChange}
                      placeholder="e.g. Langda Mango Pickle"
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-sm font-semibold text-[#112018]">URL Slug *</label>
                      <button
                        type="button"
                        onClick={() => {
                          setSlugLocked(false);
                          setFormData((prev) => ({ ...prev, slug: toSlug(prev.name) }));
                        }}
                        className="text-[11px] font-semibold text-[#0a5a32] hover:underline flex items-center gap-1"
                      >
                        <Wand2 className="w-3 h-3" /> Auto-generate
                      </button>
                    </div>
                    <input
                      type="text"
                      name="slug"
                      required
                      value={formData.slug}
                      onChange={(e) => {
                        setSlugLocked(true);
                        setFormData((prev) => ({ ...prev, slug: toSlug(e.target.value) }));
                      }}
                      placeholder="langda-mango-pickle"
                      className="sw-input w-full px-3 py-2 font-mono text-sm bg-[#f6f8f6]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-semibold text-[#112018]">Category</label>
                    <select
                      name="category_id"
                      value={formData.category_id}
                      onChange={handleBasicChange}
                      className="sw-input w-full px-3 py-2"
                    >
                      <option value="">— Select Category —</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-semibold text-[#112018]">Sort Order</label>
                    <input
                      type="number"
                      name="sort_order"
                      min="0"
                      value={formData.sort_order}
                      onChange={handleBasicChange}
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Short Tagline</label>
                  <input
                    type="text"
                    name="short_description"
                    value={formData.short_description}
                    onChange={handleBasicChange}
                    placeholder="e.g. Sun-cured Purvanchal Langda mango in Kachi Ghani mustard oil."
                    className="sw-input w-full px-3 py-2"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-semibold text-[#112018]">Full Product Story</label>
                  <RichTextEditor
                    value={formData.description}
                    onChange={(html) => setFormData((prev) => ({ ...prev, description: html }))}
                    placeholder="Tell customers about the craft, heirloom recipe, and sourcing..."
                  />
                </div>

                <div className="flex flex-wrap gap-6 pt-2">
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="is_active"
                      checked={formData.is_active}
                      onChange={handleBasicChange}
                      className="h-4 w-4 rounded accent-[#0a5a32]"
                    />
                    <span className="text-sm font-semibold text-[#112018]">Active (Live on Storefront)</span>
                  </label>
                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      name="is_bestseller"
                      checked={formData.is_bestseller}
                      onChange={handleBasicChange}
                      className="h-4 w-4 rounded accent-[#e8a83a]"
                    />
                    <span className="text-sm font-semibold text-[#112018]">Mark as Bestseller ⭐</span>
                  </label>
                </div>
              </div>

              {/* Product Gallery */}
              <div className="sw-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                      <ImageIcon className="w-5 h-5 text-[#0a5a32]" /> Product Gallery
                    </h2>
                    <p className="text-xs text-[#52645a]">Drag & drop jar photos. Image #1 is used as the primary storefront card thumbnail.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addItem(setImages, { url: '', alt_text: formData.name || '', display_order: visibleImages.length })}
                    className="sw-btn-secondary text-xs"
                  >
                    <Plus className="w-4 h-4" /> Add Image Slot
                  </button>
                </div>

                {visibleImages.length === 0 ? (
                  <div className="border-2 border-dashed border-[#c8d8cd] rounded-xl p-8 text-center bg-[#f6f8f6]/50">
                    <ImageIcon className="w-8 h-8 mx-auto mb-2 text-[#52645a]/50" />
                    <p className="text-sm font-medium text-[#52645a] mb-3">No product photos yet</p>
                    <button
                      type="button"
                      onClick={addItem(setImages, { url: '', alt_text: formData.name || '', display_order: 0 })}
                      className="sw-btn-primary text-xs"
                    >
                      <Plus className="w-4 h-4" /> Upload First Photo
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {images.map((img, index) =>
                      img._deleted ? null : (
                        <div
                          key={img.id || `img-${index}`}
                          className="flex flex-col sm:flex-row gap-4 p-4 border border-[#e1ebe4] rounded-xl bg-[#f6f8f6]/40 items-start"
                        >
                          <ImageUpload
                            value={img.url}
                            onUploaded={(url) => updateItem(setImages)(index, 'url', url || '')}
                          />
                          <div className="flex-1 w-full space-y-3">
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                                  visibleImages[0] === img
                                    ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                                    : 'bg-white text-[#52645a] border-[#e1ebe4]'
                                }`}
                              >
                                {visibleImages[0] === img ? '★ Primary Thumbnail' : `Gallery #${(Number(img.display_order) || 0) + 1}`}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => moveImageOrder(index, -1)}
                                  className="p-1.5 rounded-lg border border-[#e1ebe4] bg-white hover:bg-[#eaf3ee] text-[#52645a]"
                                  title="Move up"
                                >
                                  <ChevronUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveImageOrder(index, 1)}
                                  className="p-1.5 rounded-lg border border-[#e1ebe4] bg-white hover:bg-[#eaf3ee] text-[#52645a]"
                                  title="Move down"
                                >
                                  <ChevronDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeItem(setImages)(index)}
                                  className="p-1.5 rounded-lg text-[#52645a] hover:text-red-600 hover:bg-red-50"
                                  title="Remove image"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="sm:col-span-2">
                                <label className="block text-xs font-semibold text-[#52645a] mb-1">Alt Text</label>
                                <input
                                  type="text"
                                  value={img.alt_text ?? ''}
                                  onChange={(e) => updateItem(setImages)(index, 'alt_text', e.target.value)}
                                  placeholder="e.g. Langda Mango Pickle 500g glass jar"
                                  className="sw-input w-full px-3 py-1.5 text-sm"
                                />
                              </div>
                              <div>
                                <label className="block text-xs font-semibold text-[#52645a] mb-1">Order</label>
                                <input
                                  type="number"
                                  min="0"
                                  value={img.display_order ?? 0}
                                  onChange={(e) => updateItem(setImages)(index, 'display_order', Number(e.target.value) || 0)}
                                  className="sw-input w-full px-3 py-1.5 text-sm"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 2: JAR SIZES, PRICING & INITIAL STOCK                     */}
          {/* ============================================================== */}
          {step === 2 && (
            <div className="sw-card p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#e1ebe4] pb-3">
                <div>
                  <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                    <Package className="w-5 h-5 text-[#0a5a32]" /> Step 2 · Jar Sizes, Pricing & Batch Stock
                  </h2>
                  <p className="text-xs text-[#52645a]">
                    Configure pack sizes, MRP, selling price, COGS margin %, SKU, and initial batch/expiry.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {['250g', '500g', '1kg'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => addPresetVariant(preset)}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-[#c8d8cd] bg-[#eaf3ee] text-[#0a5a32] hover:bg-[#dcece3]"
                    >
                      + {preset} Jar
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => addPresetVariant('')}
                    className="sw-btn-secondary py-1.5 px-2.5 text-xs"
                  >
                    + Custom
                  </button>
                </div>
              </div>

              {visibleVariants.length === 0 ? (
                <div className="border-2 border-dashed border-[#c8d8cd] rounded-xl p-8 text-center bg-[#f6f8f6]/50">
                  <p className="text-sm text-[#52645a] mb-3">Add at least one jar size (e.g. 250g, 500g, 1kg) to enable checkout.</p>
                  <button type="button" onClick={() => addPresetVariant('500g')} className="sw-btn-primary text-xs">
                    <Plus className="w-4 h-4" /> Add 500g Jar
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {variants.map((v, index) => {
                    if (v._deleted) return null;
                    const sell = Number(v.price) || 0;
                    const cost = Number(v.cost_price) || 0;
                    const mrp = Number(v.mrp) || 0;
                    const marginPct = sell > 0 && cost > 0 ? Math.round(((sell - cost) / sell) * 100) : null;
                    const discountPct = mrp > sell && sell > 0 ? Math.round(((mrp - sell) / mrp) * 100) : 0;

                    return (
                      <div
                        key={v.id || `var-${index}`}
                        className="p-4 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/40 space-y-4"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="px-2.5 py-0.5 rounded-md bg-[#0a5a32] text-white text-xs font-bold">
                              {v.weight_label || 'New Jar Size'}
                            </span>
                            {discountPct > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-[#fef6e7] text-amber-800 border border-amber-200 text-[11px] font-bold">
                                {discountPct}% OFF MRP
                              </span>
                            )}
                            {marginPct !== null && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                                  marginPct >= 40
                                    ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                                    : marginPct >= 20
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-red-50 text-red-700 border-red-200'
                                }`}
                              >
                                Margin: {marginPct}%
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3">
                            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#112018]">
                              <input
                                type="checkbox"
                                checked={v.is_active ?? true}
                                onChange={(e) => updateItem(setVariants)(index, 'is_active', e.target.checked)}
                                className="h-3.5 w-3.5 accent-[#0a5a32]"
                              />
                              Active
                            </label>
                            <button
                              type="button"
                              onClick={() => removeItem(setVariants)(index)}
                              className="p-1.5 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50"
                              title="Remove variant"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Jar Weight *</label>
                            <input
                              type="text"
                              value={v.weight_label}
                              onChange={(e) => updateItem(setVariants)(index, 'weight_label', e.target.value)}
                              placeholder="500g"
                              className="sw-input w-full px-2.5 py-1.5 text-sm font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Selling Price (₹) *</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={v.price}
                              onChange={(e) => updateItem(setVariants)(index, 'price', e.target.value)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">MRP (₹)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={v.mrp ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'mrp', e.target.value)}
                              placeholder="Optional"
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Cost Price (₹)</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={v.cost_price ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'cost_price', e.target.value)}
                              placeholder="COGS"
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="block text-xs font-semibold text-[#52645a]">SKU</label>
                              <button
                                type="button"
                                onClick={() =>
                                  updateItem(setVariants)(index, 'sku', buildSku(formData.slug, v.weight_label))
                                }
                                className="text-[10px] font-semibold text-[#0a5a32] hover:underline"
                              >
                                Auto
                              </button>
                            </div>
                            <input
                              type="text"
                              value={v.sku ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'sku', e.target.value)}
                              placeholder={buildSku(formData.slug, v.weight_label)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Initial Stock</label>
                            <input
                              type="number"
                              min="0"
                              value={v.stock_quantity ?? 0}
                              onChange={(e) => updateItem(setVariants)(index, 'stock_quantity', e.target.value)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm font-semibold"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Low Stock Alert</label>
                            <input
                              type="number"
                              min="0"
                              value={v.low_stock_threshold ?? 10}
                              onChange={(e) => updateItem(setVariants)(index, 'low_stock_threshold', e.target.value)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#e1ebe4]">
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Batch #</label>
                            <input
                              type="text"
                              value={v.batch_number ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'batch_number', e.target.value)}
                              placeholder="e.g. ARA-2026-04"
                              className="sw-input w-full px-2.5 py-1.5 text-sm font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Mfg Date</label>
                            <input
                              type="date"
                              value={v.manufacturing_date ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'manufacturing_date', e.target.value)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-[#52645a] mb-1">Expiry Date</label>
                            <input
                              type="date"
                              value={v.expiry_date ?? ''}
                              onChange={(e) => updateItem(setVariants)(index, 'expiry_date', e.target.value)}
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ============================================================== */}
          {/* STEP 3: STORY, INGREDIENTS, TASTE SLIDERS, BADGES & FAQS       */}
          {/* ============================================================== */}
          {step === 3 && (
            <div className="space-y-6">
              {/* Visual Taste Profile Sliders + Pairing Chips */}
              <div className="sw-card p-6 space-y-5">
                <div className="border-b border-[#e1ebe4] pb-3">
                  <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                    <Flame className="w-5 h-5 text-[#e8a83a]" /> Taste Profile & Best Pairings
                  </h2>
                  <p className="text-xs text-[#52645a]">Drag visual sliders (1–10) and pick pairing chips shown on the storefront PDP.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {tasteSliders.map((slider, idx) => (
                    <div key={slider.key} className="p-3.5 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/50 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#112018]">{slider.label}</span>
                        <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                          {slider.value} / 10
                        </span>
                      </div>
                      <input
                        type="range"
                        min="1"
                        max="10"
                        value={slider.value}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setTasteSliders((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, value: val } : item))
                          );
                        }}
                        className="w-full accent-[#0a5a32] cursor-pointer"
                      />
                    </div>
                  ))}
                </div>

                <div className="space-y-2.5 pt-2">
                  <label className="block text-sm font-bold text-[#112018]">Pairs Best With</label>
                  <div className="flex flex-wrap gap-2">
                    {PRESET_PAIRINGS.map((p) => {
                      const active = pairings.some((x) => x.name.toLowerCase() === p.name.toLowerCase());
                      return (
                        <button
                          key={p.name}
                          type="button"
                          onClick={() => togglePairingChip(p)}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                            active
                              ? 'bg-[#0a5a32] text-white border-[#0a5a32] shadow-xs'
                              : 'bg-white text-[#52645a] border-[#e1ebe4] hover:border-[#0a5a32]'
                          }`}
                        >
                          <span>{p.icon}</span>
                          <span>{p.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom pairing pills */}
                  {pairings.filter((p) => !PRESET_PAIRINGS.some((pp) => pp.name.toLowerCase() === p.name.toLowerCase())).length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {pairings
                        .filter((p) => !PRESET_PAIRINGS.some((pp) => pp.name.toLowerCase() === p.name.toLowerCase()))
                        .map((p) => (
                          <span
                            key={p.name}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]"
                          >
                            <span>{p.icon}</span>
                            <span>{p.name}</span>
                            <button
                              type="button"
                              onClick={() => setPairings((prev) => prev.filter((x) => x.name !== p.name))}
                              className="hover:text-red-600"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <EmojiPicker
                      value={customPairing.icon}
                      onSelect={(emoji) => setCustomPairing((prev) => ({ ...prev, icon: emoji }))}
                    />
                    <input
                      type="text"
                      value={customPairing.name}
                      onChange={(e) => setCustomPairing((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="Add custom pairing (e.g. Aloo Paratha)"
                      className="sw-input flex-1 px-3 py-2"
                    />
                    <button type="button" onClick={addCustomPairing} className="sw-btn-secondary">
                      <Plus className="w-4 h-4" /> Add
                    </button>
                  </div>
                </div>
              </div>

              {/* Ingredients Cards */}
              <div className="sw-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                      <Sparkles className="w-5 h-5 text-[#0a5a32]" /> Ingredients Transparency
                    </h2>
                    <p className="text-xs text-[#52645a]">Each ingredient renders as an expandable card on the PDP.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addItem(setIngredients, { ingredient: '', percentage: '', reason: '', sort_order: visibleIngredients.length })}
                    className="sw-btn-secondary text-xs"
                  >
                    <Plus className="w-4 h-4" /> Add Ingredient
                  </button>
                </div>

                {visibleIngredients.length === 0 ? (
                  <p className="text-sm text-[#52645a] italic">No ingredients added yet.</p>
                ) : (
                  <div className="space-y-3">
                    {ingredients.map((ing, index) =>
                      ing._deleted ? null : (
                        <div
                          key={ing.id || `ing-${index}`}
                          className="p-3.5 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/40 grid grid-cols-1 sm:grid-cols-12 gap-3 items-center"
                        >
                          <div className="sm:col-span-4">
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1">Ingredient *</label>
                            <input
                              type="text"
                              value={ing.ingredient}
                              onChange={(e) => updateItem(setIngredients)(index, 'ingredient', e.target.value)}
                              placeholder="Raw Langda Mango"
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1">% Share</label>
                            <input
                              type="number"
                              min="0"
                              max="100"
                              value={ing.percentage ?? ''}
                              onChange={(e) => updateItem(setIngredients)(index, 'percentage', e.target.value)}
                              placeholder="65"
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <label className="block text-[11px] font-semibold text-[#52645a] mb-1">Why we use it</label>
                            <input
                              type="text"
                              value={ing.reason ?? ''}
                              onChange={(e) => updateItem(setIngredients)(index, 'reason', e.target.value)}
                              placeholder="Sharp, tangy Purvanchal base"
                              className="sw-input w-full px-2.5 py-1.5 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-1 flex justify-end pt-4 sm:pt-0">
                            <button
                              type="button"
                              onClick={() => removeItem(setIngredients)(index)}
                              className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Trust Badges */}
              <div className="sw-card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e1ebe4] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-[#0a5a32]" /> Trust Badges
                    </h2>
                    <p className="text-xs text-[#52645a]">Pick quick presets or craft custom emoji badges.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addItem(setTrustBadges, { emoji: '🌿', label: '', description: '', sort_order: visibleBadges.length, is_active: true })}
                    className="sw-btn-secondary text-xs"
                  >
                    <Plus className="w-4 h-4" /> Add Badge
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRESET_BADGES.map((pb) => (
                    <button
                      key={pb.label}
                      type="button"
                      onClick={() => togglePresetBadge(pb)}
                      className="px-2.5 py-1 rounded-full text-xs font-medium bg-[#f0f5f1] text-[#112018] border border-[#e1ebe4] hover:border-[#0a5a32]"
                    >
                      + {pb.emoji} {pb.label}
                    </button>
                  ))}
                </div>

                <div className="space-y-3">
                  {trustBadges.map((b, index) =>
                    b._deleted ? null : (
                      <div key={b.id || `tb-${index}`} className="p-3.5 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/40 flex flex-col sm:flex-row gap-3 items-start">
                        <EmojiPicker
                          value={b.emoji}
                          onSelect={(emoji) => updateItem(setTrustBadges)(index, 'emoji', emoji)}
                        />
                        <div className="flex-1 w-full space-y-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={b.label}
                              onChange={(e) => updateItem(setTrustBadges)(index, 'label', e.target.value)}
                              placeholder="Badge label (e.g. 100% Natural)"
                              className="sw-input flex-1 px-3 py-1.5 text-sm font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() => removeItem(setTrustBadges)(index)}
                              className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={b.description ?? ''}
                            onChange={(e) => updateItem(setTrustBadges)(index, 'description', e.target.value)}
                            placeholder="Optional subtitle"
                            className="sw-input w-full px-3 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* Making Process Steps */}
              <div className="sw-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                      <ChefHat className="w-5 h-5 text-[#0a5a32]" /> Making Process Steps
                    </h2>
                    <p className="text-xs text-[#52645a]">Show customers how this batch is prepared.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addItem(setProcessSteps, { step_number: visibleSteps.length + 1, title: '', description: '', icon: '🌞', is_active: true })}
                    className="sw-btn-secondary text-xs"
                  >
                    <Plus className="w-4 h-4" /> Add Step
                  </button>
                </div>

                {visibleSteps.length === 0 ? (
                  <p className="text-sm text-[#52645a] italic">Using default 6-step heritage timeline unless custom steps are added.</p>
                ) : (
                  <div className="space-y-3">
                    {processSteps.map((s, index) =>
                      s._deleted ? null : (
                        <div key={s.id || `step-${index}`} className="p-3.5 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/40 space-y-2.5">
                          <div className="flex items-center gap-2.5">
                            <input
                              type="number"
                              min="1"
                              value={s.step_number ?? index + 1}
                              onChange={(e) => updateItem(setProcessSteps)(index, 'step_number', e.target.value)}
                              className="sw-input w-16 px-2 py-1.5 text-sm font-bold text-center"
                            />
                            <input
                              type="text"
                              value={s.icon ?? ''}
                              onChange={(e) => updateItem(setProcessSteps)(index, 'icon', e.target.value)}
                              placeholder="🌞"
                              className="sw-input w-16 px-2 py-1.5 text-center text-sm"
                            />
                            <input
                              type="text"
                              value={s.title}
                              onChange={(e) => updateItem(setProcessSteps)(index, 'title', e.target.value)}
                              placeholder="Step Title (e.g. Sun Curing)"
                              className="sw-input flex-1 px-3 py-1.5 text-sm font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() => removeItem(setProcessSteps)(index)}
                              className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={s.description ?? ''}
                            onChange={(e) => updateItem(setProcessSteps)(index, 'description', e.target.value)}
                            placeholder="Short description of this step..."
                            className="sw-input w-full px-3 py-1.5 text-sm"
                          />
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* FAQs */}
              <div className="sw-card p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
                  <div>
                    <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                      <HelpCircle className="w-5 h-5 text-[#0a5a32]" /> Product FAQs
                    </h2>
                    <p className="text-xs text-[#52645a]">Answer common customer questions directly on the product page.</p>
                  </div>
                  <button
                    type="button"
                    onClick={addItem(setFaqs, { question: '', answer: '', sort_order: visibleFaqs.length, is_active: true })}
                    className="sw-btn-secondary text-xs"
                  >
                    <Plus className="w-4 h-4" /> Add FAQ
                  </button>
                </div>

                {visibleFaqs.length === 0 ? (
                  <p className="text-sm text-[#52645a] italic">No product-specific FAQs added yet.</p>
                ) : (
                  <div className="space-y-3">
                    {faqs.map((f, index) =>
                      f._deleted ? null : (
                        <div key={f.id || `faq-${index}`} className="p-3.5 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6]/40 space-y-2.5">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={f.question}
                              onChange={(e) => updateItem(setFaqs)(index, 'question', e.target.value)}
                              placeholder="Question (e.g. Does it need refrigeration?)"
                              className="sw-input flex-1 px-3 py-1.5 text-sm font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() => removeItem(setFaqs)(index)}
                              className="p-2 text-[#52645a] hover:text-red-600 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <textarea
                            rows={2}
                            value={f.answer ?? ''}
                            onChange={(e) => updateItem(setFaqs)(index, 'answer', e.target.value)}
                            placeholder="Answer..."
                            className="sw-input w-full px-3 py-1.5 text-sm"
                          />
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Storage & Shipping Tab Text */}
              <div className="sw-card p-6 space-y-4">
                <div className="border-b border-[#e1ebe4] pb-3">
                  <h2 className="text-lg font-bold text-[#112018] flex items-center gap-2">
                    <Truck className="w-5 h-5 text-[#0a5a32]" /> Storage, Shipping & Details Tabs
                  </h2>
                  <p className="text-xs text-[#52645a]">Accordion & tab copy displayed under the Buy Box on the PDP.</p>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-[#52645a] mb-1">Storage Instructions</label>
                    <textarea
                      rows={2}
                      value={tabsContent.storage}
                      onChange={(e) => setTabsContent((prev) => ({ ...prev, storage: e.target.value }))}
                      placeholder="Store in a cool, dry place. Always use a dry spoon..."
                      className="sw-input w-full px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#52645a] mb-1">Shipping & Support</label>
                    <textarea
                      rows={2}
                      value={tabsContent.shipping_support}
                      onChange={(e) => setTabsContent((prev) => ({ ...prev, shipping_support: e.target.value }))}
                      placeholder="Dispatches within 24 hours. 3-5 day pan-India delivery..."
                      className="sw-input w-full px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#52645a] mb-1">Nutritional Info</label>
                      <textarea
                        rows={2}
                        value={tabsContent.nutrition}
                        onChange={(e) => setTabsContent((prev) => ({ ...prev, nutrition: e.target.value }))}
                        placeholder="Energy, Fat, Sodium per 15g serving..."
                        className="sw-input w-full px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#52645a] mb-1">Product Details</label>
                      <textarea
                        rows={2}
                        value={tabsContent.product_details}
                        onChange={(e) => setTabsContent((prev) => ({ ...prev, product_details: e.target.value }))}
                        placeholder="Shelf life: 24 months. Made in Ara, Bihar."
                        className="sw-input w-full px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step Footer Navigation */}
          <div className="sw-card p-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1}
              className="sw-btn-secondary disabled:opacity-40"
            >
              <ArrowLeft className="w-4 h-4" /> Previous
            </button>

            <div className="text-xs font-semibold text-[#52645a]">
              Step {step} of {STEPS.length}
            </div>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(3, s + 1))}
                className="sw-btn-primary"
              >
                Next Step <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button type="submit" disabled={saving} className="sw-btn-primary">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                {isEditing ? 'Save & Sync' : 'Publish Product'}
              </button>
            )}
          </div>
        </form>

        {/* ================================================================ */}
        {/* RIGHT COLUMN: STICKY LIVE STOREFRONT PDP PREVIEW                 */}
        {/* ================================================================ */}
        <aside className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
          <div className="sw-card overflow-hidden">
            <div className="px-4 py-3 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#0a5a32]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[#112018]">
                  Live Storefront PDP Preview
                </span>
              </div>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                  formData.is_active
                    ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {formData.is_active ? 'LIVE' : 'DRAFT'}
              </span>
            </div>

            <div className="p-5 space-y-4">
              {/* Primary Image */}
              <div className="relative rounded-2xl overflow-hidden bg-[#f5f0e8] border border-[#e1ebe4] aspect-[4/3] flex items-center justify-center">
                {visibleImages[0]?.url ? (
                  <img
                    src={visibleImages[0].url}
                    alt={visibleImages[0].alt_text || formData.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="text-center text-[#52645a]/50 p-6">
                    <ImageIcon className="w-10 h-10 mx-auto mb-2" />
                    <p className="text-xs font-medium">Upload product photo in Step 1</p>
                  </div>
                )}

                {previewDiscountPct > 0 && (
                  <span className="absolute top-3 right-3 bg-[#0a5a32] text-white text-[11px] font-bold px-2.5 py-1 rounded-full shadow-xs">
                    {previewDiscountPct}% OFF
                  </span>
                )}
                {formData.is_bestseller && (
                  <span className="absolute top-3 left-3 bg-[#fef6e7] text-[#112018] border border-amber-200 text-[11px] font-bold px-2.5 py-1 rounded-full">
                    ⭐ Bestseller
                  </span>
                )}
              </div>

              {/* Thumbnails strip */}
              {visibleImages.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {visibleImages.map((img, i) => (
                    <img
                      key={i}
                      src={img.url}
                      alt=""
                      className={`w-12 h-12 rounded-lg object-cover border-2 shrink-0 ${
                        i === 0 ? 'border-[#0a5a32]' : 'border-[#e1ebe4]'
                      }`}
                    />
                  ))}
                </div>
              )}

              {/* Title + Category */}
              <div>
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#0a5a32]">
                  {previewCategoryName}
                </p>
                <h3 className="text-xl font-bold text-[#112018] leading-snug mt-0.5">
                  {formData.name || 'Your Pickle Name'}
                </h3>
                <p className="text-xs text-[#52645a] mt-1 leading-relaxed">
                  {formData.short_description || 'Your short tagline will appear here under the product title.'}
                </p>
              </div>

              {/* Price Box */}
              <div className="p-3 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] flex items-baseline gap-2.5">
                <span className="text-2xl font-extrabold text-[#112018]">
                  ₹{previewPrice > 0 ? previewPrice.toLocaleString('en-IN') : '—'}
                </span>
                {previewMrp > previewPrice && (
                  <span className="text-sm text-[#52645a] line-through">
                    ₹{previewMrp.toLocaleString('en-IN')}
                  </span>
                )}
                {activePreviewVariant && (
                  <span className="ml-auto text-[11px] font-semibold text-[#52645a]">
                    Stock: {activePreviewVariant.stock_quantity ?? 0}
                  </span>
                )}
              </div>

              {/* Size Selector */}
              {visibleVariants.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] mb-2">
                    Choose Size
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {visibleVariants.map((v, i) => (
                      <button
                        key={v.id || i}
                        type="button"
                        onClick={() => setPreviewSizeIdx(i)}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all ${
                          i === (previewSizeIdx < visibleVariants.length ? previewSizeIdx : 0)
                            ? 'border-[#0a5a32] bg-[#eaf3ee] text-[#0a5a32]'
                            : 'border-[#e1ebe4] bg-white text-[#52645a]'
                        }`}
                      >
                        {v.weight_label || 'Size'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Trust Badges */}
              {visibleBadges.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-[#e1ebe4]">
                  {visibleBadges.map((b, i) => (
                    <span
                      key={i}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#52645a] bg-[#f6f8f6] px-2.5 py-1 rounded-full border border-[#e1ebe4]"
                    >
                      <span>{b.emoji}</span>
                      <span>{b.label}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Taste Profile Mini Preview */}
              <div className="p-3.5 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#112018]">
                  Taste Profile
                </p>
                <div className="space-y-1.5">
                  {tasteSliders.map((s) => (
                    <div key={s.key} className="flex items-center gap-2 text-xs">
                      <span className="w-20 text-[#52645a] font-medium truncate">{s.label}</span>
                      <div className="flex-1 h-2 bg-white rounded-full overflow-hidden border border-[#e1ebe4]">
                        <div
                          className="h-full bg-[#0a5a32] rounded-full transition-all"
                          style={{ width: `${s.value * 10}%` }}
                        />
                      </div>
                      <span className="w-6 text-right font-bold text-[#112018]">{s.value}</span>
                    </div>
                  ))}
                </div>
                {pairings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1.5">
                    {pairings.map((p) => (
                      <span
                        key={p.name}
                        className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-[#e1ebe4] text-[#112018]"
                      >
                        {p.icon} {p.name}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Sanitized Story Snippet */}
              {formData.description && (
                <div className="pt-2 border-t border-[#e1ebe4]">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] mb-1">
                    Story Preview
                  </p>
                  <div
                    className="text-xs text-[#52645a] line-clamp-4 prose prose-sm max-w-none"
                    dangerouslySetInnerHTML={{
                      __html: DOMPurify.sanitize(formData.description),
                    }}
                  />
                </div>
              )}

              {/* Content Summary Footer */}
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#e1ebe4] text-center">
                <div className="p-2 rounded-lg bg-[#f6f8f6]">
                  <p className="text-sm font-bold text-[#112018]">{visibleIngredients.length}</p>
                  <p className="text-[10px] text-[#52645a]">Ingredients</p>
                </div>
                <div className="p-2 rounded-lg bg-[#f6f8f6]">
                  <p className="text-sm font-bold text-[#112018]">{visibleSteps.length || 6}</p>
                  <p className="text-[10px] text-[#52645a]">Process Steps</p>
                </div>
                <div className="p-2 rounded-lg bg-[#f6f8f6]">
                  <p className="text-sm font-bold text-[#112018]">{visibleFaqs.length}</p>
                  <p className="text-[10px] text-[#52645a]">FAQs</p>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
