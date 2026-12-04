import { useState, useEffect, useCallback } from 'react';
import { X, RefreshCw, CheckCircle2, XCircle, Clock, SkipForward } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import StatusBadge from '../../components/ui/StatusBadge';

export default function LogsDrawer({ isOpen, onClose, event }) {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async (settingId) => {
    if (!settingId) return;
    try {
      const { data, error } = await supabase
        .from('notification_logs')
        .select(`
          *,
          profiles(name)
        `)
        .eq('setting_id', settingId)
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      setLogs(data || []);
    } catch (err) {
      console.error('Failed to fetch logs:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLogs = () => {
    if (!event) return;
    setLoading(true);
    loadLogs(event.id);
  };

  useEffect(() => {
    if (!isOpen || !event?.id) return;
    const timer = setTimeout(() => {
      loadLogs(event.id);
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, event?.id, loadLogs]);

  const getStatusIcon = (status) => {
    switch (status) {
      case 'Sent':
        return <CheckCircle2 className="w-4 h-4 text-[#0a5a32]" />;
      case 'Failed':
        return <XCircle className="w-4 h-4 text-red-600" />;
      case 'Pending':
        return <Clock className="w-4 h-4 text-[#e8a83a]" />;
      case 'Skipped':
        return <SkipForward className="w-4 h-4 text-[#52645a]" />;
      default:
        return <Clock className="w-4 h-4 text-[#52645a]" />;
    }
  };

  const getStatusTone = (status) => {
    if (status === 'Sent') return 'success';
    if (status === 'Failed') return 'danger';
    if (status === 'Pending') return 'warning';
    return 'neutral';
  };

  if (!isOpen || !event) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#112018]/45 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col border-l border-[#e1ebe4]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6]">
          <div>
            <h2 className="text-lg font-bold text-[#112018]">Event Logs</h2>
            <p className="text-sm text-[#52645a] capitalize">{event.event_type.replace(/_/g, ' ')}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={fetchLogs}
              className="text-[#52645a] hover:text-[#0a5a32] p-2 rounded-full hover:bg-[#eaf3ee] transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#52645a] hover:text-[#112018] p-2 rounded-full hover:bg-[#eaf3ee] transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto bg-white p-6">
          {loading && logs.length === 0 ? (
            <div className="flex items-center justify-center h-32">
              <RefreshCw className="w-6 h-6 animate-spin text-[#0a5a32]" />
            </div>
          ) : logs.length === 0 ? (
            <div className="text-center text-[#52645a] py-12 text-sm">
              <p>No logs found for this event yet.</p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {logs.map((log) => (
                <div key={log.id} className="sw-card p-4">
                  <div className="flex justify-between items-start mb-2">
                    <div className="flex items-center gap-2">
                      {getStatusIcon(log.status)}
                      <StatusBadge tone={getStatusTone(log.status)} label={log.status} />
                    </div>
                    <span className="text-xs text-[#52645a]">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm mt-3">
                    <div>
                      <span className="text-[#52645a] text-xs block">Recipient</span>
                      <span className="font-medium text-[#112018]">
                        {log.profiles?.name || log.phone || 'Unknown'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#52645a] text-xs block">Order ID</span>
                      <span className="font-medium text-[#112018] font-mono">
                        {log.order_id || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#52645a] text-xs block">Template Used</span>
                      <span className="font-medium text-[#112018]">
                        {log.template_name || '—'}
                      </span>
                    </div>
                  </div>

                  {log.error_reason && (
                    <div className="mt-3 bg-red-50 text-red-700 p-2.5 rounded-lg text-xs border border-red-200">
                      <strong>Error:</strong> {log.error_reason}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
