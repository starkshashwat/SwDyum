import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import {
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Check,
  Terminal,
  ShieldAlert,
  Loader2,
  RefreshCw,
  X,
  Bot,
  Calendar,
  AlertTriangle,
} from 'lucide-react';
import { apiClient } from '../../lib/apiClient';
import StatusBadge from '../../components/ui/StatusBadge';
import EmptyState from '../../components/ui/EmptyState';

const ALL_SCOPES = [
  { id: 'orders:read', label: 'Orders Read', desc: 'List & inspect orders' },
  { id: 'orders:write', label: 'Orders Write', desc: 'Update statuses & GST invoices' },
  { id: 'shipping:write', label: 'Shipping Write', desc: 'Dispatch 1-click Velocity shipments' },
  { id: 'catalog:read', label: 'Catalog Read', desc: 'Read products, variants & stock' },
  { id: 'catalog:write', label: 'Catalog Write', desc: 'Manage coupons & moderate reviews' },
  { id: 'inventory:write', label: 'Inventory Write', desc: 'Adjust variant stock via logs' },
  { id: 'crm:read', label: 'CRM Read', desc: 'Search unified contacts & chats' },
  { id: 'crm:write', label: 'CRM Write', desc: 'Tag contacts, orders & chats' },
  { id: 'whatsapp:send', label: 'WhatsApp Send', desc: 'Send approved Meta templates' },
  { id: 'workflows:manage', label: 'Workflows Manage', desc: 'Trigger automation events' },
  { id: 'analytics:read', label: 'Analytics Read', desc: 'Read dashboard KPI pulse' },
];

const MCP_TOOLS = [
  { name: 'get_dashboard_pulse', scope: 'analytics:read', desc: 'Live KPI pulse: orders, paid revenue, low-stock & unread chats.' },
  { name: 'list_orders', scope: 'orders:read', desc: 'Filterable list of orders by status, payment status, or search term.' },
  { name: 'get_order_details', scope: 'orders:read', desc: 'Full order breakdown with line items, shipments, invoices & tags.' },
  { name: 'ship_order_one_click', scope: 'shipping:write', desc: 'Triggers Velocity forward shipment creation & AWB assignment.' },
  { name: 'update_order_status', scope: 'orders:write', desc: 'Transitions order status safely and appends tracking_history.' },
  { name: 'generate_gst_invoice', scope: 'orders:write', desc: 'Computes CGST+SGST vs IGST from store_settings and upserts invoice.' },
  { name: 'list_products_and_stock', scope: 'catalog:read', desc: 'Lists active catalog products, variants, prices & available stock.' },
  { name: 'adjust_variant_stock', scope: 'inventory:write', desc: 'Inserts inventory_logs delta so Postgres triggers update stock atomically.' },
  { name: 'upsert_coupon', scope: 'catalog:write', desc: 'Creates/updates smart coupons (min cart, limits, checkout visibility).' },
  { name: 'search_unified_contacts', scope: 'crm:read', desc: 'Searches customers & WhatsApp threads with merged tags.' },
  { name: 'tag_entity', scope: 'crm:write', desc: 'Attaches or removes colored tags on contacts, orders, or chats.' },
  { name: 'send_whatsapp_template', scope: 'whatsapp:send', desc: 'Sends an approved Meta WhatsApp template message & logs delivery.' },
  { name: 'trigger_workflow', scope: 'workflows:manage', desc: 'Emits idempotent automation_events for customer workflows.' },
  { name: 'moderate_reviews', scope: 'catalog:write', desc: 'Approves, features, or posts official admin replies to reviews.' },
];

const MCP_CONFIG_SNIPPET = JSON.stringify(
  {
    mcpServers: {
      swadyum: {
        command: 'node',
        args: ['d:\\codex and antigravity\\Swadyum website\\mcp-server\\index.js'],
        env: {
          SWADYUM_API_KEY: 'swk_live_paste_your_scoped_key_here',
          SUPABASE_URL: 'https://your-project.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'your-service-role-key',
          SWADYUM_API_BASE_URL: 'http://localhost:4000/api',
        },
      },
    },
  },
  null,
  2
);

function formatDate(ts) {
  if (!ts) return 'Never';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function ApiKeysMcpTab() {
  const [keys, setKeys] = useState([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [revokingId, setRevokingId] = useState(null);

  // Create form state
  const [keyName, setKeyName] = useState('');
  const [selectedScopes, setSelectedScopes] = useState(ALL_SCOPES.map((s) => s.id));
  const [expiresAt, setExpiresAt] = useState('');

  // One-time plaintext reveal modal
  const [revealedKey, setRevealedKey] = useState(null); // { rawKey, name, key_prefix }
  const [copiedReveal, setCopiedReveal] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  const loadKeys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get('/settings/api-keys');
      setKeys(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      toast.error(err?.message || 'Failed to load API keys.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      loadKeys();
    }, 0);
    return () => clearTimeout(t);
  }, [loadKeys]);

  const toggleScope = (scopeId) => {
    setSelectedScopes((prev) =>
      prev.includes(scopeId) ? prev.filter((s) => s !== scopeId) : [...prev, scopeId]
    );
  };

  const handleCreateKey = async (e) => {
    e.preventDefault();
    if (!keyName.trim()) {
      toast.error('Enter a descriptive key name (e.g. Claude Desktop Ops).');
      return;
    }
    if (selectedScopes.length === 0) {
      toast.error('Select at least one permission scope.');
      return;
    }

    setCreating(true);
    try {
      const payload = {
        name: keyName.trim(),
        scopes: selectedScopes,
        expires_at: expiresAt ? new Date(`${expiresAt}T23:59:59Z`).toISOString() : null,
      };
      const res = await apiClient.post('/settings/api-keys', payload);
      const created = res?.data;
      const rawKey = res?.rawKey;

      if (created) {
        setKeys((prev) => [created, ...prev]);
      }
      setCreateOpen(false);
      setKeyName('');
      setExpiresAt('');
      setSelectedScopes(ALL_SCOPES.map((s) => s.id));

      if (rawKey) {
        setRevealedKey({
          rawKey,
          name: created?.name || keyName.trim(),
          key_prefix: created?.key_prefix || rawKey.slice(0, 14),
        });
        setCopiedReveal(false);
      }
      toast.success('Scoped API key generated.');
    } catch (err) {
      toast.error(err?.message || 'Failed to create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (keyRow) => {
    if (
      !window.confirm(
        `Revoke API key "${keyRow.name}" (${keyRow.key_prefix}...)? Any MCP agent or automation using it will immediately lose access.`
      )
    ) {
      return;
    }
    setRevokingId(keyRow.id);
    try {
      await apiClient.delete(`/settings/api-keys/${keyRow.id}`);
      setKeys((prev) => prev.map((k) => (k.id === keyRow.id ? { ...k, is_active: false } : k)));
      toast.success(`API key "${keyRow.name}" revoked.`);
    } catch (err) {
      toast.error(err?.message || 'Failed to revoke API key.');
    } finally {
      setRevokingId(null);
    }
  };

  const handleCopyReveal = async () => {
    if (!revealedKey?.rawKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey.rawKey);
      setCopiedReveal(true);
      toast.success('API key copied to clipboard.');
    } catch {
      toast.error('Clipboard copy failed.');
    }
  };

  const handleCopyMcpJson = async () => {
    try {
      await navigator.clipboard.writeText(MCP_CONFIG_SNIPPET);
      setCopiedConfig(true);
      toast.success('MCP JSON configuration copied.');
      setTimeout(() => setCopiedConfig(false), 2000);
    } catch {
      toast.error('Clipboard copy failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Scoped API Keys Card */}
      <div className="sw-card overflow-hidden">
        <div className="p-5 border-b border-[#e1ebe4] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#112018]">Scoped API Keys</h2>
              <p className="text-xs text-[#52645a] mt-0.5">
                Issue SHA-256 hashed <code className="font-mono text-[#0a5a32]">swk_live_...</code> tokens with least-privilege scopes for MCP clients and scripts.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button type="button" onClick={loadKeys} className="sw-btn-secondary text-xs">
              <RefreshCw className={`w-3.5 h-3.5 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="sw-btn-primary text-xs">
              <Plus className="w-4 h-4" />
              Create API Key
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-10 flex justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-[#0a5a32]" />
          </div>
        ) : keys.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={KeyRound}
              title="No API keys generated yet"
              description="Generate a scoped swk_live_ key to authorize the Swadyum MCP server for Claude, Cursor, or Antigravity."
              action={
                <button type="button" onClick={() => setCreateOpen(true)} className="sw-btn-primary text-xs">
                  <Plus className="w-4 h-4" />
                  Generate First API Key
                </button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f6f8f6] border-b border-[#e1ebe4] text-[11px] font-semibold uppercase tracking-wider text-[#52645a]">
                  <th className="py-3 px-4">Key Name</th>
                  <th className="py-3 px-4">Prefix</th>
                  <th className="py-3 px-4">Scopes</th>
                  <th className="py-3 px-4">Last Used</th>
                  <th className="py-3 px-4">Expires</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1ebe4] text-xs">
                {keys.map((k) => {
                  const expired = k.expires_at && new Date(k.expires_at) < new Date();
                  return (
                    <tr key={k.id} className="hover:bg-[#f6f8f6]/70">
                      <td className="py-3.5 px-4 font-semibold text-[#112018]">{k.name}</td>
                      <td className="py-3.5 px-4">
                        <code className="px-2 py-0.5 rounded bg-[#f0f5f1] border border-[#e1ebe4] font-mono text-[11px] text-[#0a5a32]">
                          {k.key_prefix}••••
                        </code>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {(k.scopes || []).slice(0, 4).map((sc) => (
                            <span
                              key={sc}
                              className="px-1.5 py-0.5 rounded bg-[#eaf3ee] text-[#0a5a32] font-mono text-[10px] font-semibold"
                            >
                              {sc}
                            </span>
                          ))}
                          {(k.scopes || []).length > 4 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                              +{k.scopes.length - 4} more
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-[#52645a]">{formatDate(k.last_used_at)}</td>
                      <td className="py-3.5 px-4 text-[#52645a]">
                        {k.expires_at ? formatDate(k.expires_at) : 'No expiry'}
                      </td>
                      <td className="py-3.5 px-4">
                        {!k.is_active ? (
                          <StatusBadge tone="danger" label="Revoked" dot />
                        ) : expired ? (
                          <StatusBadge tone="warning" label="Expired" dot />
                        ) : (
                          <StatusBadge tone="success" label="Active" dot />
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {k.is_active && (
                          <button
                            type="button"
                            disabled={revokingId === k.id}
                            onClick={() => handleRevoke(k)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 text-xs font-semibold disabled:opacity-50"
                          >
                            {revokingId === k.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Trash2 className="w-3 h-3" />
                            )}
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 2. MCP Server JSON Config & 14 Operational Tools */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* JSON Snippet (5 cols) */}
        <div className="lg:col-span-5 sw-card p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-[#e1ebe4] pb-3">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] flex items-center justify-center shrink-0">
                <Terminal className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#112018]">MCP Server Configuration</h3>
                <p className="text-xs text-[#52645a]">
                  Paste into Claude Desktop, Cursor, or Antigravity <code className="font-mono">mcpServers</code>.
                </p>
              </div>
            </div>
            <button type="button" onClick={handleCopyMcpJson} className="sw-btn-secondary text-xs py-1.5 px-2.5">
              {copiedConfig ? <Check className="w-3.5 h-3.5 text-[#0a5a32]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedConfig ? 'Copied' : 'Copy JSON'}
            </button>
          </div>

          <pre className="p-3.5 rounded-xl bg-[#112018] text-[#e1ebe4] font-mono text-[11px] overflow-x-auto leading-relaxed">
            {MCP_CONFIG_SNIPPET}
          </pre>

          <div className="p-3 rounded-xl bg-[#fef6e7] border border-[#f2d49b] text-xs text-[#7a4f0c] flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#b7740c]" />
            <span>
              Every MCP tool invocation validates <code className="font-mono">SWADYUM_API_KEY</code> scopes and logs an immutable entry to <code className="font-mono">admin_audit_logs</code>.
            </span>
          </div>
        </div>

        {/* 14 Tools Directory (7 cols) */}
        <div className="lg:col-span-7 sw-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#e1ebe4] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-[#fef6e7] text-[#b7740c] flex items-center justify-center shrink-0">
                <Bot className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#112018]">Swadyum MCP Toolset ({MCP_TOOLS.length} Tools)</h3>
                <p className="text-xs text-[#52645a]">
                  All tools registered by <code className="font-mono">mcp-server/index.js</code> with required scopes.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[420px] overflow-y-auto pr-1">
            {MCP_TOOLS.map((tool) => (
              <div
                key={tool.name}
                className="p-3 rounded-xl border border-[#e1ebe4] bg-[#f6f8f6] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <code className="text-xs font-mono font-bold text-[#0a5a32] truncate">{tool.name}</code>
                  <span className="px-1.5 py-0.5 rounded bg-white border border-[#cbe0d3] font-mono text-[10px] font-semibold text-[#112018] shrink-0">
                    {tool.scope}
                  </span>
                </div>
                <p className="text-[11px] text-[#52645a] leading-snug">{tool.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Create Key Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateKey}
            className="bg-white rounded-2xl border border-[#e1ebe4] shadow-xl w-full max-w-xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-[#f6f8f6] border-b border-[#e1ebe4] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0a5a32]" />
                <h3 className="text-sm font-bold text-[#112018]">Create Scoped API Key</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1.5 rounded-lg text-[#52645a] hover:bg-[#eaf3ee]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#112018] mb-1.5">Key Name</label>
                  <input
                    type="text"
                    required
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="e.g. Antigravity Ops Agent"
                    className="sw-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#112018] mb-1.5">
                    Expiry Date <span className="font-normal text-[#52645a]">(optional)</span>
                  </label>
                  <div className="relative">
                    <Calendar className="w-3.5 h-3.5 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="date"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      className="sw-input w-full pl-9 pr-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#112018]">Permission Scopes</label>
                  <div className="flex gap-2 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setSelectedScopes(ALL_SCOPES.map((s) => s.id))}
                      className="text-[#0a5a32] hover:underline"
                    >
                      Select All
                    </button>
                    <span className="text-[#cbd8cf]">|</span>
                    <button
                      type="button"
                      onClick={() => setSelectedScopes([])}
                      className="text-[#52645a] hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ALL_SCOPES.map((sc) => {
                    const checked = selectedScopes.includes(sc.id);
                    return (
                      <label
                        key={sc.id}
                        className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#eaf3ee]/60 border-[#0a5a32]/50'
                            : 'bg-[#f6f8f6] border-[#e1ebe4] hover:bg-[#f0f5f1]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleScope(sc.id)}
                          className="mt-0.5 accent-[#0a5a32]"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-mono font-bold text-[#112018]">{sc.id}</div>
                          <div className="text-[11px] text-[#52645a]">{sc.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#f6f8f6] border-t border-[#e1ebe4] flex justify-end gap-2.5">
              <button type="button" onClick={() => setCreateOpen(false)} className="sw-btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={creating} className="sw-btn-primary text-xs">
                {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                Generate Key
              </button>
            </div>
          </form>
        </div>
      )}

      {/* One-Time Plaintext Key Reveal Modal */}
      {revealedKey && (
        <div className="fixed inset-0 z-50 bg-[#112018]/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-[#eaf3ee] border-b border-[#cbe0d3] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#0a5a32]" />
                <h3 className="text-sm font-bold text-[#0a5a32]">Copy Your New API Key</h3>
              </div>
              <button
                type="button"
                onClick={() => setRevealedKey(null)}
                className="p-1 rounded-lg text-[#0a5a32] hover:bg-white/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">This key is shown only once.</p>
                  <p className="mt-0.5">
                    Store <strong className="font-semibold">{revealedKey.name}</strong> securely right now. Swadyum only stores its SHA-256 hash and cannot recover it later.
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-[#112018] text-white flex items-center justify-between gap-2">
                <code className="font-mono text-xs break-all select-all">{revealedKey.rawKey}</code>
                <button
                  type="button"
                  onClick={handleCopyReveal}
                  className="px-3 py-1.5 rounded-lg bg-[#0a5a32] hover:bg-[#084727] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedReveal ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedReveal ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#f6f8f6] border-t border-[#e1ebe4] flex justify-end">
              <button type="button" onClick={() => setRevealedKey(null)} className="sw-btn-primary text-xs">
                I Have Stored This Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
