import { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import {
  Loader2,
  Megaphone,
  Plus,
  Send,
  RefreshCw,
  ExternalLink,
  Search,
  Image as ImageIcon,
  FileText,
  Video,
  MousePointerClick,
  Sliders,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import StatusBadge from '../components/ui/StatusBadge';
import EmptyState from '../components/ui/EmptyState';

const VARIABLE_PRESETS = [
  { label: 'Customer Name', value: 'Aarav Kumar' },
  { label: 'Order #', value: 'SWD-1042' },
  { label: 'Tracking URL', value: 'https://swadyum.store/track?awb=VEL12345' },
  { label: 'Coupon Code', value: 'SWADYUM15' },
  { label: 'Amount', value: '₹899' },
];

function extractVariables(text) {
  const matches = String(text || '').match(/\{\{\d+\}\}/g) || [];
  return [...new Set(matches)].map((m) => m.replace(/[{}]/g, ''));
}

export default function WhatsAppTemplates({ embedded = false }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [testPhone, setTestPhone] = useState('');
  const [sending, setSending] = useState(false);
  const [activeTemplate, setActiveTemplate] = useState(null);
  const [varMapByTemplate, setVarMapByTemplate] = useState({});
  const [expandedVarHelperId, setExpandedVarHelperId] = useState(null);

  const loadTemplates = useCallback(async (isManualSync = false) => {
    try {
      setError(null);
      if (isManualSync) setSyncing(true);
      const { data, error: fetchError } = await supabase.functions.invoke('whatsapp-templates', {
        method: 'GET',
      });

      if (fetchError) throw fetchError;
      if (data?.status === 'error') {
        if (data.code === 'MISSING_CREDENTIALS') {
          throw new Error('MISSING_CREDENTIALS');
        }
        throw new Error(data.error);
      }

      const list = data?.data || [];
      setTemplates(list);
      if (isManualSync) {
        toast.success(`Synced ${list.length} template(s) from Meta`);
      }
    } catch (err) {
      console.error('Error fetching templates:', err);
      setError(
        err.message === 'MISSING_CREDENTIALS'
          ? 'MISSING_CREDENTIALS'
          : err.message || 'Failed to load templates from Meta API'
      );
      if (isManualSync) {
        toast.error(err.message || 'Meta template sync failed');
      }
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  const fetchTemplates = () => {
    setLoading(true);
    loadTemplates(true);
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadTemplates(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [loadTemplates]);

  const setTemplateVar = (templateKey, varNum, val) => {
    setVarMapByTemplate((prev) => ({
      ...prev,
      [templateKey]: {
        ...(prev[templateKey] || {}),
        [varNum]: val,
      },
    }));
  };

  const handleSendTest = async (template) => {
    if (!testPhone.trim()) {
      toast.error('Please enter a test phone number first.');
      return;
    }

    const templateKey = template.id || template.name;
    const customVars = varMapByTemplate[templateKey] || {};
    const bodyText = template.components?.find((c) => c.type === 'BODY')?.text || '';
    const vars = extractVariables(bodyText);

    const components = [];
    if (vars.length > 0) {
      components.push({
        type: 'body',
        parameters: vars.map((v) => ({
          type: 'text',
          text: String(customVars[v] || `Sample_${v}`),
        })),
      });
    }

    const templatePayload = {
      name: template.name,
      language: { code: template.language },
      components: components.length > 0 ? components : undefined,
    };

    try {
      setSending(true);
      setActiveTemplate(templateKey);
      const { data, error: sendError } = await supabase.functions.invoke('send-whatsapp-message', {
        body: {
          phone: testPhone.trim(),
          type: 'template',
          template: templatePayload,
        },
      });

      if (sendError) throw sendError;
      if (data?.status === 'error' || data?.error) {
        throw new Error(data.error || 'Failed to send template message');
      }

      toast.success(`Test sent using "${template.name}"!`);
      setActiveTemplate(null);
    } catch (err) {
      toast.error('Failed to send template: ' + (err.message || 'Unknown error'));
    } finally {
      setSending(false);
    }
  };

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
      if (q) {
        const body = t.components?.find((c) => c.type === 'BODY')?.text || '';
        return (
          (t.name || '').toLowerCase().includes(q) ||
          (t.category || '').toLowerCase().includes(q) ||
          body.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [templates, searchQuery, statusFilter]);

  const getStatusTone = (status) => {
    if (status === 'APPROVED') return 'success';
    if (status === 'REJECTED') return 'danger';
    return 'warning';
  };

  const headerActions = (
    <div className="flex flex-wrap items-center gap-2.5">
      <button
        type="button"
        onClick={fetchTemplates}
        disabled={syncing}
        className="sw-btn-secondary"
      >
        <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${syncing || loading ? 'animate-spin' : ''}`} />
        Sync Meta
      </button>
      <a
        href="https://business.facebook.com/wa/manage/message-templates/"
        target="_blank"
        rel="noreferrer"
        className="sw-btn-primary"
      >
        <Plus className="w-4 h-4" />
        Create in Meta
        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
      </a>
    </div>
  );

  return (
    <div className={embedded ? 'space-y-5' : 'max-w-6xl mx-auto space-y-6 pb-12'}>
      {!embedded && (
        <PageHeader
          icon={Megaphone}
          title="WhatsApp Templates"
          subtitle="Manage your Meta-approved message templates with Header, Body, Footer, Button preview & variable mapping."
          actions={headerActions}
        />
      )}

      {/* Filter & Test Bar */}
      <div className="sw-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row gap-3 lg:items-end justify-between">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label className="block text-xs font-semibold text-[#112018] mb-1">
                Search Templates
              </label>
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name, category, or message text..."
                  className="sw-input w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#112018] mb-1">
                Test Phone Number
              </label>
              <input
                type="text"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="e.g. +91 9876543210"
                className="sw-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 justify-between">
            <div className="inline-flex items-center gap-1 bg-[#f6f8f6] p-1 rounded-lg border border-[#e1ebe4]">
              {['ALL', 'APPROVED', 'PENDING', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                    statusFilter === st
                      ? 'bg-white text-[#0a5a32] shadow-xs border border-[#e1ebe4]'
                      : 'text-[#52645a] hover:text-[#112018]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {embedded && headerActions}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="sw-card p-12 flex flex-col items-center justify-center text-[#52645a]">
          <Loader2 className="w-8 h-8 animate-spin text-[#0a5a32] mb-3" />
          <p className="text-sm font-medium">Syncing templates from Meta Cloud API...</p>
        </div>
      ) : error === 'MISSING_CREDENTIALS' ? (
        <div className="bg-[#fef6e7] text-[#7a4f0c] p-6 rounded-2xl border border-[#f2d49b]">
          <h3 className="font-semibold text-base mb-1.5">WhatsApp Credentials Missing</h3>
          <p className="text-sm mb-2">
            We could not load your templates because the WhatsApp Business Account ID or Access Token is missing.
          </p>
          <p className="text-xs">
            Configure WhatsApp in <strong>Settings &rarr; Integration Vault</strong> or Supabase secrets and click Sync Meta.
          </p>
          <button type="button" onClick={fetchTemplates} className="sw-btn-secondary mt-4 text-xs">
            Check Again
          </button>
        </div>
      ) : error ? (
        <div className="bg-red-50 text-red-700 p-6 rounded-2xl border border-red-200">
          <h3 className="font-semibold text-base mb-1.5">Failed to load templates</h3>
          <p className="text-sm">{error}</p>
          <button type="button" onClick={fetchTemplates} className="sw-btn-secondary mt-4 text-xs">
            Try Again
          </button>
        </div>
      ) : filteredTemplates.length === 0 ? (
        <EmptyState
          icon={Megaphone}
          title="No templates found"
          description="Adjust your search/status filter or create a new template in Meta Business Manager."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredTemplates.map((template) => {
            const templateKey = template.id || template.name;
            const headerComp = template.components?.find((c) => c.type === 'HEADER');
            const bodyComp = template.components?.find((c) => c.type === 'BODY');
            const footerComp = template.components?.find((c) => c.type === 'FOOTER');
            const buttonsComp = template.components?.find((c) => c.type === 'BUTTONS');

            const rawBody = bodyComp?.text || '';
            const vars = extractVariables(rawBody);
            const customVars = varMapByTemplate[templateKey] || {};
            const previewBody = vars.reduce((acc, v) => {
              const val = customVars[v];
              return val ? acc.replaceAll(`{{${v}}}`, val) : acc;
            }, rawBody);

            const isHelperOpen = expandedVarHelperId === templateKey;

            return (
              <div key={templateKey} className="sw-card overflow-hidden flex flex-col">
                {/* Header Metadata */}
                <div className="p-4 border-b border-[#e1ebe4] flex justify-between items-start gap-2 bg-white">
                  <div className="min-w-0">
                    <h3 className="font-bold text-[#112018] truncate" title={template.name}>
                      {template.name}
                    </h3>
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      <span className="text-[10px] font-semibold tracking-wider text-[#52645a] uppercase bg-[#f0f5f1] border border-[#e1ebe4] px-2 py-0.5 rounded-full">
                        {template.category || 'UTILITY'}
                      </span>
                      <span className="text-[10px] font-semibold tracking-wider text-[#52645a] uppercase bg-[#f0f5f1] border border-[#e1ebe4] px-2 py-0.5 rounded-full">
                        {template.language || 'en'}
                      </span>
                    </div>
                  </div>
                  <StatusBadge tone={getStatusTone(template.status)} label={template.status} dot />
                </div>

                {/* Realistic WhatsApp Bubble Preview (Header / Body / Footer / Buttons) */}
                <div className="p-4 flex-1 bg-[#f0f5f1] space-y-2">
                  <div className="bg-white border border-[#cbe0d3] rounded-2xl rounded-tl-sm p-3 shadow-xs space-y-2">
                    {headerComp && (
                      <div className="pb-1.5 border-b border-[#e1ebe4]">
                        {headerComp.format === 'TEXT' || !headerComp.format ? (
                          <p className="text-xs font-bold text-[#112018]">
                            {headerComp.text || '[Header]'}
                          </p>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#eaf3ee] text-[#0a5a32] text-[11px] font-semibold">
                            {headerComp.format === 'IMAGE' && <ImageIcon className="w-3.5 h-3.5" />}
                            {headerComp.format === 'VIDEO' && <Video className="w-3.5 h-3.5" />}
                            {headerComp.format === 'DOCUMENT' && <FileText className="w-3.5 h-3.5" />}
                            {headerComp.format} HEADER
                          </span>
                        )}
                      </div>
                    )}

                    <p className="text-xs text-[#112018] whitespace-pre-wrap leading-relaxed">
                      {previewBody || 'No body content'}
                    </p>

                    {footerComp?.text && (
                      <p className="text-[11px] text-[#52645a] pt-1 border-t border-[#e1ebe4]/70">
                        {footerComp.text}
                      </p>
                    )}

                    {buttonsComp?.buttons?.length > 0 && (
                      <div className="pt-1.5 space-y-1">
                        {buttonsComp.buttons.map((btn, idx) => (
                          <div
                            key={idx}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-[#f6f8f6] border border-[#e1ebe4] text-center text-[11px] font-semibold text-[#0a5a32] flex items-center justify-center gap-1"
                          >
                            <MousePointerClick className="w-3 h-3" />
                            <span>{btn.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quick Variable Mapping Helper */}
                  {vars.length > 0 && (
                    <div className="bg-white border border-[#e1ebe4] rounded-xl p-2.5 space-y-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedVarHelperId(isHelperOpen ? null : templateKey)
                        }
                        className="w-full flex items-center justify-between text-[11px] font-bold text-[#0a5a32]"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5" />
                          Variable Mapping Helper ({vars.length})
                        </span>
                        <span>{isHelperOpen ? 'Hide' : 'Map'}</span>
                      </button>

                      {isHelperOpen && (
                        <div className="space-y-2 pt-1.5 border-t border-[#e1ebe4]">
                          {vars.map((v) => (
                            <div key={v} className="space-y-1">
                              <label className="block text-[10px] font-mono font-bold text-[#52645a]">
                                Variable {`{{${v}}}`}
                              </label>
                              <input
                                type="text"
                                value={customVars[v] || ''}
                                onChange={(e) => setTemplateVar(templateKey, v, e.target.value)}
                                placeholder={`Sample for {{${v}}}`}
                                className="sw-input w-full px-2 py-1 text-xs"
                              />
                              <div className="flex flex-wrap gap-1">
                                {VARIABLE_PRESETS.map((preset) => (
                                  <button
                                    key={preset.label}
                                    type="button"
                                    onClick={() =>
                                      setTemplateVar(templateKey, v, preset.value)
                                    }
                                    className="px-1.5 py-0.5 rounded bg-[#f6f8f6] hover:bg-[#eaf3ee] border border-[#e1ebe4] text-[10px] font-medium text-[#112018]"
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Action */}
                <div className="p-3.5 border-t border-[#e1ebe4] bg-white">
                  <button
                    type="button"
                    onClick={() => handleSendTest(template)}
                    disabled={sending || template.status !== 'APPROVED'}
                    className="sw-btn-secondary w-full disabled:opacity-50 disabled:cursor-not-allowed text-xs"
                  >
                    {sending && activeTemplate === templateKey ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#0a5a32]" />
                    ) : (
                      <Send className="w-4 h-4 text-[#0a5a32]" />
                    )}
                    Send Test Message
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
