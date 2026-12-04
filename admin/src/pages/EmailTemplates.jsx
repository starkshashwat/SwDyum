import { useState, useEffect, useCallback, useMemo } from 'react';
import { apiClient } from '../lib/apiClient';
import { supabase } from '../lib/supabase';
import { sanitizeHtml } from '../lib/sanitize';
import { toast } from 'react-hot-toast';
import {
  Mail,
  Plus,
  Edit2,
  X,
  Save,
  RefreshCw,
  WifiOff,
  Loader2,
  ArrowUp,
  ArrowDown,
  Trash2,
  Copy,
  Monitor,
  Smartphone,
  Code2,
  LayoutTemplate,
  Sparkles,
  Image,
  Type,
  AlignLeft,
  ShoppingBag,
  Ticket,
  MousePointerClick,
  ShieldCheck,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import EmptyState from '../components/ui/EmptyState';

const MERGE_TAGS = [
  '{{customer_name}}',
  '{{order_id}}',
  '{{order_total}}',
  '{{coupon_code}}',
  '{{tracking_url}}',
  '{{cart_url}}',
  '{{cart_value}}',
];

const BLOCK_CATALOG = [
  {
    type: 'header_logo',
    label: 'Header Logo',
    description: 'Swadyum brand banner',
    icon: Image,
    defaults: {
      brandName: 'SWADYUM',
      tagline: 'Authentic Sun-Cured Bihari Pickles',
      bgColor: '#0a5a32',
      textColor: '#ffffff',
      padding: 'normal',
    },
  },
  {
    type: 'hero_heading',
    label: 'Hero Heading',
    description: 'Bold headline & subhead',
    icon: Type,
    defaults: {
      title: 'Fresh From Our Bihar Kitchen!',
      subtitle: 'Handcrafted in small batches with cold-pressed mustard oil.',
      accentColor: '#0a5a32',
      align: 'center',
      padding: 'normal',
    },
  },
  {
    type: 'greeting_body',
    label: 'Greeting & Body',
    description: 'Personalized story copy',
    icon: AlignLeft,
    defaults: {
      greeting: 'Namaste {{customer_name}},',
      body: 'Thank you for choosing Swadyum! Every jar is packed fresh and sealed carefully so authentic homestyle taste reaches your dining table.',
      textColor: '#112018',
      padding: 'normal',
    },
  },
  {
    type: 'order_summary',
    label: 'Order Summary Card',
    description: 'Order ID, total & items',
    icon: ShoppingBag,
    defaults: {
      title: 'Order Summary',
      orderRef: '{{order_id}}',
      orderTotal: '₹{{order_total}}',
      itemsSummary: '{{order_items}}',
      note: 'Estimated dispatch within 24 working hours.',
      padding: 'normal',
    },
  },
  {
    type: 'coupon_box',
    label: 'Coupon Code Box',
    description: 'Highlighted discount box',
    icon: Ticket,
    defaults: {
      label: 'YOUR EXCLUSIVE SWADYUM OFFER',
      code: '{{coupon_code}}',
      discountText: 'Enjoy 15% OFF on your next order',
      expiryText: 'Valid for 7 days on orders above ₹499',
      accentColor: '#0a5a32',
      padding: 'normal',
    },
  },
  {
    type: 'cta_button',
    label: 'Primary CTA Button',
    description: 'Action link button',
    icon: MousePointerClick,
    defaults: {
      label: 'Shop Authentic Pickles',
      url: 'https://swadyum.store',
      buttonColor: '#0a5a32',
      textColor: '#ffffff',
      align: 'center',
      padding: 'normal',
    },
  },
  {
    type: 'fssai_footer',
    label: 'FSSAI & GST Footer',
    description: 'Compliance & support',
    icon: ShieldCheck,
    defaults: {
      storeName: 'Swadyum Foods Pvt. Ltd.',
      fssai: 'FSSAI Lic. No. 10424000000000',
      gst: 'Bihar, India • GST Compliant',
      supportEmail: 'support@swadyum.store',
      note: 'You received this email because you shopped or subscribed at swadyum.store.',
      padding: 'normal',
    },
  },
];

let blockSeq = 1;
function makeBlock(type, overrides = {}) {
  const def = BLOCK_CATALOG.find((b) => b.type === type) || BLOCK_CATALOG[2];
  blockSeq += 1;
  return {
    id: `blk_${Date.now()}_${blockSeq}`,
    type: def.type,
    data: { ...def.defaults, ...overrides },
  };
}

const STARTER_RECIPES = [
  {
    id: 'order-confirmed',
    name: 'Order Confirmed',
    subject: 'Order {{order_id}} Confirmed — Freshly Packing Your Swadyum Pickles!',
    preheader: 'Thank you {{customer_name}}! Your Bihari pickle order is confirmed.',
    blocks: () => [
      makeBlock('header_logo'),
      makeBlock('hero_heading', {
        title: 'Order Confirmed!',
        subtitle: 'Namaste {{customer_name}}, we are packing your jars with care.',
      }),
      makeBlock('order_summary', {
        title: 'Your Order Details',
        orderRef: '{{order_id}}',
        orderTotal: '₹{{order_total}}',
        itemsSummary: 'Swadyum Artisanal Pickles',
      }),
      makeBlock('cta_button', {
        label: 'View Order Status',
        url: 'https://swadyum.store/orders/{{order_id}}',
      }),
      makeBlock('fssai_footer'),
    ],
  },
  {
    id: 'order-shipped',
    name: 'Order Shipped + Track',
    subject: 'Dispatched! Track your Swadyum Order {{order_id}}',
    preheader: 'Your pickle jars are on the way! Live tracking link inside.',
    blocks: () => [
      makeBlock('header_logo'),
      makeBlock('hero_heading', {
        title: 'Your Order Is On Its Way!',
        subtitle: 'Freshly dispatched from our Bihar kitchen.',
      }),
      makeBlock('greeting_body', {
        greeting: 'Namaste {{customer_name}},',
        body: 'Great news! Your Swadyum order {{order_id}} has been handed over to our courier partner. Click below to follow live tracking scans.',
      }),
      makeBlock('cta_button', {
        label: 'Track Shipment Live',
        url: '{{tracking_url}}',
      }),
      makeBlock('fssai_footer'),
    ],
  },
  {
    id: 'winback-coupon',
    name: 'Winback Coupon',
    subject: 'We miss you, {{customer_name}}! Here is {{coupon_code}} for 15% OFF',
    preheader: 'Stock up on Mango, Garlic & Green Chilli Achar with an exclusive code.',
    blocks: () => [
      makeBlock('header_logo'),
      makeBlock('hero_heading', {
        title: 'Missing Homestyle Achar?',
        subtitle: 'Treat yourself to a fresh batch of sun-cured Bihari pickles.',
      }),
      makeBlock('coupon_box', {
        code: '{{coupon_code}}',
        discountText: 'Flat 15% OFF your next jar order',
        expiryText: 'Valid for the next 7 days only',
      }),
      makeBlock('cta_button', {
        label: 'Claim 15% OFF Now',
        url: 'https://swadyum.store',
        buttonColor: '#e8a83a',
        textColor: '#112018',
      }),
      makeBlock('fssai_footer'),
    ],
  },
  {
    id: 'cart-recovery',
    name: 'Cart Recovery',
    subject: 'You left something delicious in your Swadyum cart, {{customer_name}}!',
    preheader: 'Complete your order before this small-batch stock sells out.',
    blocks: () => [
      makeBlock('header_logo'),
      makeBlock('hero_heading', {
        title: 'Your Pickle Jars Are Waiting!',
        subtitle: 'Cart Value: ₹{{cart_value}}',
      }),
      makeBlock('greeting_body', {
        greeting: 'Namaste {{customer_name}},',
        body: 'You left handcrafted Swadyum jars in your cart. Complete checkout in one click before today’s fresh batch sells out.',
      }),
      makeBlock('cta_button', {
        label: 'Complete My Order',
        url: '{{cart_url}}',
      }),
      makeBlock('fssai_footer'),
    ],
  },
];

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeHref(url) {
  const raw = String(url || '').trim();
  if (!raw) return 'https://swadyum.store';
  if (/^\{\{[^}]+\}\}$/.test(raw)) return raw;
  if (/^(https?:\/\/|mailto:)/i.test(raw)) return escapeHtml(raw);
  return 'https://swadyum.store';
}

function safeColor(color, fallback) {
  return /^#[0-9a-f]{3,8}$/i.test(String(color || '')) ? color : fallback;
}

function padPx(padding) {
  if (padding === 'compact') return '14px 20px';
  if (padding === 'spacious') return '30px 28px';
  return '22px 24px';
}

function compileBlocksToHtml(blocks, subject = '', includeMarker = true) {
  const rowsHtml = (blocks || [])
    .map((block) => {
      const d = block.data || {};
      const pad = padPx(d.padding);

      if (block.type === 'header_logo') {
        const bg = safeColor(d.bgColor, '#0a5a32');
        const tc = safeColor(d.textColor, '#ffffff');
        return `
          <tr>
            <td align="center" style="background-color:${bg};padding:${pad};border-radius:12px 12px 0 0;">
              <div style="font-family:Georgia,serif;font-size:24px;font-weight:bold;letter-spacing:2px;color:${tc};margin:0;">${escapeHtml(d.brandName)}</div>
              <div style="font-family:Arial,sans-serif;font-size:12px;color:${tc};opacity:0.9;margin-top:4px;">${escapeHtml(d.tagline)}</div>
            </td>
          </tr>`;
      }

      if (block.type === 'hero_heading') {
        const ac = safeColor(d.accentColor, '#0a5a32');
        const align = d.align === 'left' ? 'left' : 'center';
        return `
          <tr>
            <td align="${align}" style="padding:${pad};background-color:#ffffff;">
              <h1 style="margin:0 0 8px 0;font-family:Georgia,serif;font-size:24px;line-height:1.25;color:${ac};">${escapeHtml(d.title)}</h1>
              ${d.subtitle ? `<p style="margin:0;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#52645a;">${escapeHtml(d.subtitle)}</p>` : ''}
            </td>
          </tr>`;
      }

      if (block.type === 'greeting_body') {
        const tc = safeColor(d.textColor, '#112018');
        const bodyHtml = escapeHtml(d.body).replace(/\n/g, '<br/>');
        return `
          <tr>
            <td style="padding:${pad};background-color:#ffffff;font-family:Arial,sans-serif;font-size:14px;line-height:1.65;color:${tc};">
              ${d.greeting ? `<p style="margin:0 0 10px 0;font-weight:bold;">${escapeHtml(d.greeting)}</p>` : ''}
              <p style="margin:0;">${bodyHtml}</p>
            </td>
          </tr>`;
      }

      if (block.type === 'order_summary') {
        return `
          <tr>
            <td style="padding:${pad};background-color:#ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f6f8f6;border:1px solid #e1ebe4;border-radius:10px;">
                <tr>
                  <td style="padding:16px 18px;font-family:Arial,sans-serif;">
                    <div style="font-size:12px;font-weight:bold;text-transform:uppercase;letter-spacing:0.5px;color:#0a5a32;margin-bottom:10px;">${escapeHtml(d.title)}</div>
                    <table width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:13px;color:#112018;">
                      <tr>
                        <td style="padding:4px 0;color:#52645a;">Order Reference</td>
                        <td align="right" style="padding:4px 0;font-weight:bold;font-family:monospace;">${escapeHtml(d.orderRef)}</td>
                      </tr>
                      <tr>
                        <td style="padding:4px 0;color:#52645a;">Items</td>
                        <td align="right" style="padding:4px 0;">${escapeHtml(d.itemsSummary)}</td>
                      </tr>
                      <tr>
                        <td style="padding:8px 0 0 0;border-top:1px solid #e1ebe4;font-weight:bold;">Total</td>
                        <td align="right" style="padding:8px 0 0 0;border-top:1px solid #e1ebe4;font-weight:bold;color:#0a5a32;font-size:15px;">${escapeHtml(d.orderTotal)}</td>
                      </tr>
                    </table>
                    ${d.note ? `<div style="margin-top:10px;font-size:11px;color:#52645a;">${escapeHtml(d.note)}</div>` : ''}
                  </td>
                </tr>
              </table>
            </td>
          </tr>`;
      }

      if (block.type === 'coupon_box') {
        const ac = safeColor(d.accentColor, '#0a5a32');
        return `
          <tr>
            <td style="padding:${pad};background-color:#ffffff;">
              <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#eaf3ee;border:2px dashed ${ac};border-radius:10px;">
                <tr>
                  <td align="center" style="padding:18px;font-family:Arial,sans-serif;">
                    <div style="font-size:11px;font-weight:bold;letter-spacing:1px;color:${ac};">${escapeHtml(d.label)}</div>
                    <div style="margin:10px auto;display:inline-block;padding:8px 20px;background-color:#ffffff;border:1px solid #c8d8cd;border-radius:8px;font-family:monospace;font-size:20px;font-weight:bold;letter-spacing:2px;color:#112018;">${escapeHtml(d.code)}</div>
                    <div style="font-size:13px;font-weight:bold;color:#112018;margin-top:6px;">${escapeHtml(d.discountText)}</div>
                    ${d.expiryText ? `<div style="font-size:11px;color:#52645a;margin-top:4px;">${escapeHtml(d.expiryText)}</div>` : ''}
                  </td>
                </tr>
              </table>
            </td>
          </tr>`;
      }

      if (block.type === 'cta_button') {
        const btnBg = safeColor(d.buttonColor, '#0a5a32');
        const btnTc = safeColor(d.textColor, '#ffffff');
        const align = d.align === 'left' ? 'left' : d.align === 'right' ? 'right' : 'center';
        return `
          <tr>
            <td align="${align}" style="padding:${pad};background-color:#ffffff;">
              <a href="${safeHref(d.url)}" target="_blank" style="display:inline-block;padding:12px 26px;background-color:${btnBg};color:${btnTc};font-family:Arial,sans-serif;font-size:14px;font-weight:bold;text-decoration:none;border-radius:8px;">${escapeHtml(d.label)}</a>
            </td>
          </tr>`;
      }

      if (block.type === 'fssai_footer') {
        return `
          <tr>
            <td align="center" style="padding:${pad};background-color:#f0f5f1;border-top:1px solid #e1ebe4;border-radius:0 0 12px 12px;font-family:Arial,sans-serif;font-size:11px;line-height:1.55;color:#52645a;">
              <div style="font-weight:bold;color:#112018;">${escapeHtml(d.storeName)}</div>
              <div>${escapeHtml(d.fssai)} • ${escapeHtml(d.gst)}</div>
              <div>Support: ${escapeHtml(d.supportEmail)}</div>
              ${d.note ? `<div style="margin-top:6px;opacity:0.85;">${escapeHtml(d.note)}</div>` : ''}
            </td>
          </tr>`;
      }

      return '';
    })
    .join('');

  const marker = includeMarker
    ? `\n<!-- SWADYUM_BLOCKS:${encodeURIComponent(JSON.stringify(blocks))} -->`
    : '';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<title>${escapeHtml(subject || 'Swadyum Email')}</title>
</head>
<body style="margin:0;padding:0;background-color:#f6f8f6;">
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f6f8f6;padding:24px 12px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e1ebe4;border-radius:12px;">
          ${rowsHtml}
        </table>
      </td>
    </tr>
  </table>
</body>
</html>${marker}`;
}

function extractBlocksFromHtml(html) {
  if (!html) return null;
  const match = String(html).match(/<!--\s*SWADYUM_BLOCKS:([^-]+)\s*-->/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(match[1]));
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export default function EmailTemplates({ embedded = false }) {
  const [templates, setTemplates] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [backendError, setBackendError] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Builder state
  const [templateMeta, setTemplateMeta] = useState({
    id: null,
    name: '',
    subject: '',
    preheader: '',
    body_html: '',
  });
  const [blocks, setBlocks] = useState([]);
  const [selectedBlockId, setSelectedBlockId] = useState(null);
  const [editorMode, setEditorMode] = useState('visual'); // 'visual' | 'raw'
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [dragBlockType, setDragBlockType] = useState(null);
  const [focusedField, setFocusedField] = useState(null);

  const loadTemplates = useCallback(async () => {
    try {
      setBackendError(null);
      try {
        const res = await apiClient.get('/automations/config/templates', { channel: 'email' });
        setTemplates(res?.data || []);
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          const { data, error } = await supabase
            .from('email_templates')
            .select('*')
            .order('created_at', { ascending: false });
          if (error) throw error;
          setTemplates(data || []);
        } else {
          throw err;
        }
      }
    } catch (error) {
      setBackendError(
        error.message || 'Could not reach the Express backend to load email templates.'
      );
      setTemplates([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const fetchTemplates = () => {
    setIsLoading(true);
    loadTemplates();
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadTemplates();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTemplates]);

  const compiledVisualHtml = useMemo(
    () => compileBlocksToHtml(blocks, templateMeta.subject, true),
    [blocks, templateMeta.subject]
  );

  const previewSrcDoc = useMemo(() => {
    const raw = editorMode === 'visual' ? compiledVisualHtml : templateMeta.body_html;
    return sanitizeHtml(raw, { WHOLE_DOCUMENT: true, ADD_TAGS: ['style'] });
  }, [editorMode, compiledVisualHtml, templateMeta.body_html]);

  const openModalWithBlocks = (meta, initialBlocks, mode = 'visual') => {
    setTemplateMeta(meta);
    setBlocks(initialBlocks);
    setSelectedBlockId(initialBlocks[0]?.id || null);
    setEditorMode(mode);
    setFocusedField(null);
    setIsModalOpen(true);
  };

  const openNewBlank = () => {
    const starter = STARTER_RECIPES[0];
    const initialBlocks = starter.blocks();
    openModalWithBlocks(
      { id: null, name: '', subject: '', preheader: '', body_html: '' },
      initialBlocks,
      'visual'
    );
  };

  const openRecipe = (recipe) => {
    const initialBlocks = recipe.blocks();
    openModalWithBlocks(
      {
        id: null,
        name: recipe.name,
        subject: recipe.subject,
        preheader: recipe.preheader,
        body_html: compileBlocksToHtml(initialBlocks, recipe.subject, true),
      },
      initialBlocks,
      'visual'
    );
  };

  const openEditTemplate = (tmpl) => {
    const extracted = extractBlocksFromHtml(tmpl.body_html);
    if (extracted) {
      openModalWithBlocks(
        {
          id: tmpl.id,
          name: tmpl.name || '',
          subject: tmpl.subject || '',
          preheader: tmpl.preheader || '',
          body_html: tmpl.body_html || '',
        },
        extracted,
        'visual'
      );
    } else {
      openModalWithBlocks(
        {
          id: tmpl.id,
          name: tmpl.name || '',
          subject: tmpl.subject || '',
          preheader: tmpl.preheader || '',
          body_html: tmpl.body_html || '',
        },
        STARTER_RECIPES[0].blocks(),
        'raw'
      );
    }
  };

  const closeModal = () => {
    setIsModalOpen(false);
  };

  const addBlock = (type) => {
    const blk = makeBlock(type);
    setBlocks((prev) => [...prev, blk]);
    setSelectedBlockId(blk.id);
    if (editorMode === 'raw') setEditorMode('visual');
  };

  const moveBlock = (idx, dir) => {
    setBlocks((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const duplicateBlock = (idx) => {
    setBlocks((prev) => {
      const orig = prev[idx];
      if (!orig) return prev;
      const clone = makeBlock(orig.type, { ...orig.data });
      const copy = [...prev];
      copy.splice(idx + 1, 0, clone);
      setSelectedBlockId(clone.id);
      return copy;
    });
  };

  const deleteBlock = (id) => {
    setBlocks((prev) => {
      const next = prev.filter((b) => b.id !== id);
      if (selectedBlockId === id) {
        setSelectedBlockId(next[0]?.id || null);
      }
      return next;
    });
  };

  const updateSelectedBlockField = (field, value) => {
    if (!selectedBlockId) return;
    setBlocks((prev) =>
      prev.map((b) =>
        b.id === selectedBlockId ? { ...b, data: { ...b.data, [field]: value } } : b
      )
    );
  };

  const insertMergeTag = (tag) => {
    if (focusedField === 'subject') {
      setTemplateMeta((p) => ({ ...p, subject: `${p.subject}${tag}` }));
      return;
    }
    if (selectedBlockId && focusedField && focusedField.startsWith('block:')) {
      const key = focusedField.slice(6);
      const currentBlk = blocks.find((b) => b.id === selectedBlockId);
      if (currentBlk) {
        updateSelectedBlockField(key, `${currentBlk.data?.[key] || ''}${tag}`);
        return;
      }
    }
    navigator.clipboard?.writeText(tag).catch(() => {});
    toast.success(`Copied ${tag} — click a text field first to insert directly`);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const finalHtml =
      editorMode === 'visual' ? compiledVisualHtml : templateMeta.body_html;

    if (!templateMeta.name.trim() || !templateMeta.subject.trim() || !finalHtml.trim()) {
      toast.error('Template name, subject, and body are required');
      return;
    }

    const payload = {
      ...(templateMeta.id ? { id: templateMeta.id } : {}),
      name: templateMeta.name.trim(),
      subject: templateMeta.subject.trim(),
      preheader: templateMeta.preheader?.trim() || '',
      body_html: finalHtml,
    };

    setIsSaving(true);
    try {
      try {
        await apiClient.post('/automations/config/templates?channel=email', payload);
      } catch (err) {
        if (err.status === 404 || err.status === 0) {
          if (payload.id) {
            const { error } = await supabase
              .from('email_templates')
              .update({ ...payload, updated_at: new Date().toISOString() })
              .eq('id', payload.id);
            if (error) throw error;
          } else {
            const { error } = await supabase.from('email_templates').insert(payload);
            if (error) throw error;
          }
        } else {
          throw err;
        }
      }
      toast.success('Email template saved');
      fetchTemplates();
      closeModal();
    } catch (error) {
      toast.error(error.message || 'Failed to save template');
    } finally {
      setIsSaving(false);
    }
  };

  const selectedBlock = blocks.find((b) => b.id === selectedBlockId) || null;

  const actions = (
    <div className="flex items-center gap-2.5">
      <button type="button" onClick={fetchTemplates} className="sw-btn-secondary">
        <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${isLoading ? 'animate-spin' : ''}`} />
        Refresh
      </button>
      <button type="button" onClick={openNewBlank} className="sw-btn-primary">
        <Plus className="w-4 h-4" />
        Create Email Template
      </button>
    </div>
  );

  return (
    <div className={embedded ? 'space-y-5' : 'max-w-6xl mx-auto space-y-6 pb-12'}>
      {!embedded ? (
        <PageHeader
          icon={Mail}
          title="Visual Email Template Builder"
          subtitle="Build mobile-responsive Swadyum emails with no-code visual blocks or raw HTML."
          actions={actions}
        />
      ) : (
        <div className="sw-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-[#52645a]">
            No-code visual block builder for transactional alerts, cart recovery, and broadcast campaigns.
          </p>
          {actions}
        </div>
      )}

      {/* Starter Recipes Strip */}
      <div className="sw-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#52645a]">
          <Sparkles className="w-3.5 h-3.5 text-[#e8a83a]" />
          Swadyum Starter Email Recipes (1-Click Launch)
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {STARTER_RECIPES.map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              onClick={() => openRecipe(recipe)}
              className="text-left p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6] hover:bg-[#eaf3ee] hover:border-[#0a5a32]/40 transition-colors"
            >
              <p className="text-sm font-bold text-[#112018]">{recipe.name}</p>
              <p className="text-[11px] text-[#52645a] line-clamp-2 mt-0.5">{recipe.subject}</p>
            </button>
          ))}
        </div>
      </div>

      {backendError && (
        <div className="bg-[#fef6e7] border border-[#f2d49b] text-[#7a4f0c] px-4 py-3.5 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-[#b7740c] shrink-0" />
            <span>{backendError}</span>
          </div>
          <button
            type="button"
            onClick={fetchTemplates}
            className="sw-btn-secondary text-xs py-1.5 px-3 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <div className="sw-card p-12 flex flex-col items-center justify-center text-[#52645a]">
          <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32] mb-3" />
          <p className="text-sm font-medium">Loading email templates...</p>
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          icon={Mail}
          title="No Email Templates Yet"
          description="Pick a Swadyum starter recipe above or launch a blank visual block email."
          action={
            <button type="button" onClick={openNewBlank} className="sw-btn-primary">
              <Plus className="w-4 h-4" />
              Create Email Template
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {templates.map((tmpl) => (
            <div
              key={tmpl.id}
              className="sw-card overflow-hidden hover:border-[#c8d8cd] transition-colors flex flex-col"
            >
              <div className="p-4 border-b border-[#e1ebe4] flex justify-between items-start gap-2 bg-white">
                <div className="min-w-0">
                  <h3 className="font-bold text-[#112018] truncate">{tmpl.name}</h3>
                  <p className="text-xs text-[#52645a] truncate mt-0.5">{tmpl.subject}</p>
                </div>
                <button
                  type="button"
                  onClick={() => openEditTemplate(tmpl)}
                  className="p-1.5 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors shrink-0"
                  title="Edit in Visual Builder"
                >
                  <Edit2 className="w-4 h-4" />
                </button>
              </div>
              <div className="h-44 bg-[#f6f8f6] border-b border-[#e1ebe4] overflow-hidden relative">
                <iframe
                  sandbox=""
                  title={tmpl.name}
                  srcDoc={sanitizeHtml(tmpl.body_html || '', {
                    WHOLE_DOCUMENT: true,
                    ADD_TAGS: ['style'],
                  })}
                  className="w-[200%] h-[200%] origin-top-left scale-50 pointer-events-none bg-white border-0"
                />
              </div>
              <div className="px-4 py-2.5 text-xs text-[#52645a] flex justify-between items-center bg-white">
                <span>
                  Updated: {tmpl.updated_at ? new Date(tmpl.updated_at).toLocaleDateString() : '—'}
                </span>
                <button
                  type="button"
                  onClick={() => openEditTemplate(tmpl)}
                  className="font-semibold text-[#0a5a32] hover:underline"
                >
                  Open Builder &rarr;
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Visual Block Email Builder Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-[#112018]/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
          <form
            onSubmit={handleSave}
            className="bg-white rounded-2xl shadow-2xl border border-[#e1ebe4] w-full max-w-7xl h-[92vh] flex flex-col overflow-hidden"
          >
            {/* Top Bar */}
            <div className="px-5 py-3.5 border-b border-[#e1ebe4] bg-[#f6f8f6] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] border border-[#cbe0d3] text-[#0a5a32] flex items-center justify-center shrink-0">
                  <LayoutTemplate className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[#112018] truncate">
                    {templateMeta.id ? 'Edit Email Template' : 'New Email Template'}
                  </h2>
                  <p className="text-xs text-[#52645a]">
                    Drag or click blocks on the left; live responsive preview on the right.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-[#e1ebe4]">
                  <button
                    type="button"
                    onClick={() => setEditorMode('visual')}
                    className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 ${
                      editorMode === 'visual'
                        ? 'bg-[#0a5a32] text-white'
                        : 'text-[#52645a] hover:text-[#112018]'
                    }`}
                  >
                    <LayoutTemplate className="w-3.5 h-3.5" />
                    Visual Blocks
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (editorMode === 'visual') {
                        setTemplateMeta((p) => ({ ...p, body_html: compiledVisualHtml }));
                      }
                      setEditorMode('raw');
                    }}
                    className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 ${
                      editorMode === 'raw'
                        ? 'bg-[#0a5a32] text-white'
                        : 'text-[#52645a] hover:text-[#112018]'
                    }`}
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    Raw HTML
                  </button>
                </div>

                <button type="button" onClick={closeModal} className="sw-btn-secondary text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={isSaving} className="sw-btn-primary text-xs">
                  {isSaving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  Save Template
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="p-1.5 text-[#52645a] hover:text-[#112018] rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Template Meta & Merge Tag Bar */}
            <div className="px-5 py-3 border-b border-[#e1ebe4] bg-white space-y-2.5 shrink-0">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={templateMeta.name}
                  onChange={(e) => setTemplateMeta((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Template Name (e.g. Cart Recovery 1)"
                  className="sw-input px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  required
                  value={templateMeta.subject}
                  onFocus={() => setFocusedField('subject')}
                  onChange={(e) => setTemplateMeta((p) => ({ ...p, subject: e.target.value }))}
                  placeholder="Email Subject (supports {{customer_name}})"
                  className="sw-input px-3 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={templateMeta.preheader}
                  onChange={(e) => setTemplateMeta((p) => ({ ...p, preheader: e.target.value }))}
                  placeholder="Preheader text (optional)"
                  className="sw-input px-3 py-1.5 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#52645a] mr-1">Insert Merge Tag:</span>
                {MERGE_TAGS.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => insertMergeTag(tag)}
                    className="px-2 py-0.5 rounded-md bg-[#eaf3ee] hover:bg-[#dcecdf] text-[#0a5a32] border border-[#cbe0d3] font-mono text-[11px] font-semibold transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            {/* 3-Column Builder Workspace */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {editorMode === 'visual' ? (
                <>
                  {/* Left: Palette */}
                  <div className="lg:col-span-3 border-r border-[#e1ebe4] bg-[#f6f8f6] p-3.5 overflow-y-auto space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645a] px-1">
                      Visual Blocks (Click or Drag)
                    </p>
                    {BLOCK_CATALOG.map((blk) => {
                      const Icon = blk.icon;
                      return (
                        <button
                          key={blk.type}
                          type="button"
                          draggable
                          onDragStart={() => setDragBlockType(blk.type)}
                          onDragEnd={() => setDragBlockType(null)}
                          onClick={() => addBlock(blk.type)}
                          className="w-full flex items-center gap-2.5 p-2.5 rounded-xl bg-white border border-[#e1ebe4] hover:border-[#0a5a32] hover:bg-[#eaf3ee]/40 text-left transition-colors"
                        >
                          <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] border border-[#cbe0d3] text-[#0a5a32] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#112018] truncate">{blk.label}</p>
                            <p className="text-[10px] text-[#52645a] truncate">{blk.description}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Middle: Block Stack + Properties */}
                  <div
                    className="lg:col-span-4 border-r border-[#e1ebe4] bg-white p-3.5 overflow-y-auto space-y-4"
                    onDragOver={(e) => {
                      if (dragBlockType) e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragBlockType) {
                        addBlock(dragBlockType);
                        setDragBlockType(null);
                      }
                    }}
                  >
                    <div className="space-y-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-[#52645a]">
                        Email Structure ({blocks.length} blocks)
                      </p>
                      {blocks.map((blk, idx) => {
                        const meta = BLOCK_CATALOG.find((c) => c.type === blk.type);
                        const isSelected = blk.id === selectedBlockId;
                        return (
                          <div
                            key={blk.id}
                            onClick={() => setSelectedBlockId(blk.id)}
                            className={`p-2.5 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                              isSelected
                                ? 'bg-[#eaf3ee] border-[#0a5a32]'
                                : 'bg-[#f6f8f6] border-[#e1ebe4] hover:border-[#c8d8cd]'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-[#112018] truncate">
                                {idx + 1}. {meta?.label || blk.type}
                              </p>
                              <p className="text-[10px] text-[#52645a] truncate">
                                {blk.data?.title || blk.data?.label || blk.data?.greeting || blk.data?.brandName || ''}
                              </p>
                            </div>
                            <div
                              className="flex items-center gap-0.5 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveBlock(idx, -1)}
                                className="p-1 text-[#52645a] hover:text-[#112018] disabled:opacity-30"
                                title="Move Up"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === blocks.length - 1}
                                onClick={() => moveBlock(idx, 1)}
                                className="p-1 text-[#52645a] hover:text-[#112018] disabled:opacity-30"
                                title="Move Down"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => duplicateBlock(idx)}
                                className="p-1 text-[#52645a] hover:text-[#0a5a32]"
                                title="Duplicate Block"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteBlock(blk.id)}
                                className="p-1 text-[#52645a] hover:text-red-600"
                                title="Delete Block"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Selected Block Inspector */}
                    {selectedBlock && (
                      <div className="pt-3 border-t border-[#e1ebe4] space-y-3">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#0a5a32]">
                          Edit Selected Block
                        </p>

                        {Object.entries(selectedBlock.data || {}).map(([key, val]) => {
                          if (key === 'padding') {
                            return (
                              <div key={key}>
                                <label className="block text-[11px] font-semibold text-[#52645a] mb-1 capitalize">
                                  Padding
                                </label>
                                <select
                                  value={val}
                                  onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                  className="sw-input w-full px-2.5 py-1.5 text-xs"
                                >
                                  <option value="compact">Compact</option>
                                  <option value="normal">Normal</option>
                                  <option value="spacious">Spacious</option>
                                </select>
                              </div>
                            );
                          }

                          if (key === 'align') {
                            return (
                              <div key={key}>
                                <label className="block text-[11px] font-semibold text-[#52645a] mb-1">
                                  Alignment
                                </label>
                                <select
                                  value={val}
                                  onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                  className="sw-input w-full px-2.5 py-1.5 text-xs"
                                >
                                  <option value="left">Left</option>
                                  <option value="center">Center</option>
                                  <option value="right">Right</option>
                                </select>
                              </div>
                            );
                          }

                          if (key.toLowerCase().includes('color')) {
                            return (
                              <div key={key} className="flex items-center justify-between gap-2">
                                <label className="text-[11px] font-semibold text-[#52645a] capitalize">
                                  {key.replace(/([A-Z])/g, ' $1')}
                                </label>
                                <div className="flex items-center gap-2">
                                  <input
                                    type="color"
                                    value={safeColor(val, '#0a5a32')}
                                    onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                    className="w-7 h-7 rounded border border-[#e1ebe4] cursor-pointer"
                                  />
                                  <input
                                    type="text"
                                    value={val}
                                    onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                    className="sw-input w-24 px-2 py-1 text-xs font-mono"
                                  />
                                </div>
                              </div>
                            );
                          }

                          if (key === 'body' || key === 'note') {
                            return (
                              <div key={key}>
                                <label className="block text-[11px] font-semibold text-[#52645a] mb-1 capitalize">
                                  {key}
                                </label>
                                <textarea
                                  rows={3}
                                  value={val}
                                  onFocus={() => setFocusedField(`block:${key}`)}
                                  onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                  className="sw-input w-full px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            );
                          }

                          return (
                            <div key={key}>
                              <label className="block text-[11px] font-semibold text-[#52645a] mb-1 capitalize">
                                {key.replace(/([A-Z])/g, ' $1')}
                              </label>
                              <input
                                type="text"
                                value={val}
                                onFocus={() => setFocusedField(`block:${key}`)}
                                onChange={(e) => updateSelectedBlockField(key, e.target.value)}
                                className="sw-input w-full px-2.5 py-1.5 text-xs"
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="lg:col-span-7 border-r border-[#e1ebe4] p-4 flex flex-col bg-white">
                  <p className="text-xs font-bold text-[#112018] mb-2">
                    Raw HTML Source (Power Users)
                  </p>
                  <textarea
                    required
                    value={templateMeta.body_html}
                    onChange={(e) =>
                      setTemplateMeta((p) => ({ ...p, body_html: e.target.value }))
                    }
                    className="sw-input flex-1 w-full p-3 font-mono text-xs resize-none"
                    placeholder="<table>...</table>"
                  />
                </div>
              )}

              {/* Right: Live Sandboxed Preview */}
              <div className="lg:col-span-5 bg-[#f0f5f1] p-4 flex flex-col min-h-0">
                <div className="flex items-center justify-between mb-3 shrink-0">
                  <span className="text-xs font-bold text-[#112018]">
                    Live Sandboxed Preview
                  </span>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-white border border-[#e1ebe4]">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 ${
                        previewDevice === 'desktop'
                          ? 'bg-[#eaf3ee] text-[#0a5a32]'
                          : 'text-[#52645a]'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1 ${
                        previewDevice === 'mobile'
                          ? 'bg-[#eaf3ee] text-[#0a5a32]'
                          : 'text-[#52645a]'
                      }`}
                    >
                      <Smartphone className="w-3.5 h-3.5" /> Mobile
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 flex justify-center overflow-auto">
                  <iframe
                    sandbox=""
                    title="Email Template Live Preview"
                    srcDoc={previewSrcDoc}
                    className={`h-full bg-white border border-[#e1ebe4] rounded-xl shadow-xs transition-all duration-200 ${
                      previewDevice === 'mobile' ? 'w-[375px]' : 'w-full'
                    }`}
                  />
                </div>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
