import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { apiClient } from '../../lib/apiClient';
import {
  Search,
  RefreshCw,
  MessageSquare,
  Mail,
  ScrollText,
  AlertCircle,
  WifiOff,
  Filter,
} from 'lucide-react';
import StatusBadge from '../../components/ui/StatusBadge';
import EmptyState from '../../components/ui/EmptyState';

const STATUS_TONE = {
  Sent: 'success',
  Delivered: 'success',
  Read: 'success',
  Clicked: 'brand',
  Queued: 'warning',
  Pending: 'warning',
  Failed: 'danger',
  Bounced: 'danger',
  Skipped: 'neutral',
};

export default function DeliveryLogsPanel() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [supabaseError, setSupabaseError] = useState(null);
  const [backendOffline, setBackendOffline] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  const loadLogs = useCallback(async () => {
    const [waResult, commResult] = await Promise.allSettled([
      supabase
        .from('notification_logs')
        .select('*, profiles(*)')
        .order('created_at', { ascending: false })
        .limit(100),
      apiClient.get('/automations/data/logs'),
    ]);

    const combined = [];

    if (waResult.status === 'fulfilled') {
      const { data, error } = waResult.value;
      if (error) {
        setSupabaseError(error.message || 'Failed to load event alert logs.');
      } else {
        setSupabaseError(null);
        (data || []).forEach((row) => {
          combined.push({
            id: `alert-${row.id}`,
            source: 'Event Alert',
            channel: 'WhatsApp',
            eventOrTemplate: row.template_name || row.event_type || '—',
            subLabel: row.template_name && row.event_type ? row.event_type.replace(/_/g, ' ') : null,
            recipientOrOrder: row.profiles?.name || row.phone || row.order_id || 'Unknown',
            recipientMeta: row.order_id && (row.profiles?.name || row.phone)
              ? `Order ${row.order_id}`
              : row.phone && row.profiles?.name
              ? row.phone
              : null,
            status: row.status || 'Pending',
            timestamp: row.created_at,
            errorReason: row.error_reason || null,
          });
        });
      }
    } else {
      setSupabaseError(waResult.reason?.message || 'Failed to load event alert logs.');
    }

    if (commResult.status === 'fulfilled') {
      setBackendOffline(false);
      const rows = commResult.value?.data || [];
      rows.forEach((row) => {
        combined.push({
          id: `workflow-${row.id}`,
          source: 'Workflow',
          channel: row.channel || 'Email',
          eventOrTemplate: row.template_name || 'Workflow Message',
          subLabel: row.automation_run?.automation_id ? 'Automation Run' : null,
          recipientOrOrder: row.customer?.name || row.customer?.email || row.customer?.phone || 'Customer',
          recipientMeta: row.customer?.email && row.customer?.name ? row.customer.email : null,
          status: row.status || 'Queued',
          timestamp: row.sent_at || row.created_at,
          errorReason: row.error_message || null,
        });
      });
    } else {
      setBackendOffline(true);
    }

    combined.sort((a, b) => {
      const ta = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tb = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tb - ta;
    });

    setLogs(combined);
    setLoading(false);
  }, []);

  const fetchLogs = () => {
    setLoading(true);
    setSupabaseError(null);
    setBackendOffline(false);
    loadLogs();
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      loadLogs();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const statuses = useMemo(() => {
    const unique = new Set(logs.map((l) => l.status).filter(Boolean));
    return ['All', ...Array.from(unique)];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (channelFilter !== 'All' && log.channel.toLowerCase() !== channelFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter !== 'All' && log.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (log.eventOrTemplate || '').toLowerCase().includes(q) ||
        (log.subLabel || '').toLowerCase().includes(q) ||
        (log.recipientOrOrder || '').toLowerCase().includes(q) ||
        (log.recipientMeta || '').toLowerCase().includes(q) ||
        (log.errorReason || '').toLowerCase().includes(q) ||
        (log.channel || '').toLowerCase().includes(q)
      );
    });
  }, [logs, searchQuery, channelFilter, statusFilter]);

  return (
    <div className="space-y-4">
      {backendOffline && (
        <div className="bg-[#fef6e7] border border-[#f2d49b] text-[#7a4f0c] px-4 py-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2.5">
            <WifiOff className="w-4 h-4 text-[#b7740c] shrink-0" />
            <span>
              Express backend is unreachable — showing Supabase event alert logs only. Workflow communication logs will appear when the API is online.
            </span>
          </div>
          <button
            type="button"
            onClick={fetchLogs}
            className="sw-btn-secondary text-xs py-1.5 px-3 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {supabaseError && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl flex items-center justify-between gap-3 text-sm">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{supabaseError}</span>
          </div>
          <button type="button" onClick={fetchLogs} className="sw-btn-secondary text-xs py-1.5 px-3">
            Retry
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="sw-card p-3.5 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <div className="flex-1 relative">
          <Search className="w-4 h-4 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by event, template, recipient, order ID, or error..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="sw-input w-full pl-9 pr-3 py-2"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Filter className="w-3.5 h-3.5 text-[#52645a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="sw-input pl-8 pr-7 py-2 bg-white"
              aria-label="Filter by channel"
            >
              <option value="All">All Channels</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Email">Email</option>
            </select>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="sw-input px-3 py-2 bg-white"
            aria-label="Filter by status"
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s === 'All' ? 'All Statuses' : s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={fetchLogs}
            disabled={loading}
            className="sw-btn-secondary"
            title="Refresh logs"
          >
            <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Table */}
      {loading && logs.length === 0 ? (
        <div className="sw-card p-12 flex flex-col items-center justify-center text-[#52645a]">
          <RefreshCw className="w-7 h-7 animate-spin text-[#0a5a32] mb-3" />
          <p className="text-sm font-medium">Loading delivery logs...</p>
        </div>
      ) : filteredLogs.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No delivery logs found"
          description={
            logs.length === 0
              ? 'Notification and automation deliveries will appear here once messages are sent.'
              : 'No logs match your current search or filter criteria.'
          }
        />
      ) : (
        <div className="sw-card overflow-hidden overflow-x-auto">
          <table className="min-w-full divide-y divide-[#e1ebe4] text-sm">
            <thead className="bg-[#f0f5f1]">
              <tr>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Channel
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Event / Template
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Recipient / Order
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Status
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Timestamp
                </th>
                <th className="px-5 py-3.5 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                  Error Reason
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-[#e1ebe4]">
              {filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#f6f8f6] transition-colors">
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border ${
                          log.channel === 'WhatsApp'
                            ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                            : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}
                      >
                        {log.channel === 'WhatsApp' ? (
                          <MessageSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Mail className="w-3.5 h-3.5" />
                        )}
                        {log.channel}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#112018]">{log.eventOrTemplate}</div>
                    <div className="text-xs text-[#52645a] mt-0.5 flex items-center gap-1.5">
                      <span>{log.source}</span>
                      {log.subLabel && (
                        <>
                          <span>•</span>
                          <span className="capitalize">{log.subLabel}</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-medium text-[#112018]">{log.recipientOrOrder}</div>
                    {log.recipientMeta && (
                      <div className="text-xs text-[#52645a] font-mono mt-0.5">{log.recipientMeta}</div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <StatusBadge
                      tone={STATUS_TONE[log.status] || 'neutral'}
                      label={log.status}
                      dot
                    />
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap text-xs text-[#52645a]">
                    {log.timestamp ? new Date(log.timestamp).toLocaleString() : '—'}
                  </td>
                  <td className="px-5 py-3.5 text-xs max-w-xs">
                    {log.errorReason ? (
                      <span className="text-red-700 bg-red-50 border border-red-200 px-2 py-1 rounded-md inline-block break-words">
                        {log.errorReason}
                      </span>
                    ) : (
                      <span className="text-[#52645a]/60">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
