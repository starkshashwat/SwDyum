import { useState, useEffect, useCallback } from 'react';
import { ShieldAlert, Search, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import PageHeader from '../components/ui/PageHeader';
import StatusBadge from '../components/ui/StatusBadge';

const AccountDeletionList = ({ embedded = false }) => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');

  const fetchRequests = useCallback(async (showSpinner = true) => {
    try {
      if (showSpinner) setLoading(true);
      const { data, error: err } = await supabase
        .from('account_deletion_requests')
        .select('*')
        .order('requested_at', { ascending: false });

      if (err) throw err;
      setRequests(data || []);
    } catch (err) {
      console.error(err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase
        .from('account_deletion_requests')
        .select('*')
        .order('requested_at', { ascending: false });
      if (cancelled) return;
      if (err) {
        console.error(err);
        setError(err.message);
      } else {
        setRequests(data || []);
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleProcessRequest = async (id, userId) => {
    if (!window.confirm("Are you sure you want to process this deletion? This will anonymize the user's profile and mark the request as Processed.")) {
      return;
    }

    try {
      // 1. Anonymize user profile
      const { error: profileError } = await supabase
        .from('profiles')
        .update({
          name: 'Deleted User',
          email: 'deleted_' + userId + '@anonymized.local',
          phone: null,
          address: null,
          city: null,
          state: null,
          zip: null,
        })
        .eq('id', userId);

      if (profileError) throw profileError;

      // 2. Mark request as processed
      const { error: reqError } = await supabase
        .from('account_deletion_requests')
        .update({
          status: 'Processed',
          processed_at: new Date().toISOString(),
        })
        .eq('id', id);

      if (reqError) throw reqError;

      // Note: Full auth user deletion is typically done via Supabase Admin API
      // or edge function with service role. Here we do anonymization which preserves
      // order history constraints.

      alert('User anonymized and request processed successfully.');
      fetchRequests();
    } catch (err) {
      console.error(err);
      alert('Error processing request: ' + err.message);
    }
  };

  const filteredRequests = requests.filter(
    (req) =>
      req.email?.toLowerCase().includes(search.toLowerCase()) ||
      req.phone?.includes(search)
  );

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-6'}>
      {!embedded && (
        <PageHeader
          title="Data Deletion Requests"
          subtitle="Manage user account deletion requests (Meta/WhatsApp compliance)."
          icon={ShieldAlert}
        />
      )}

      {error && (
        <div className="p-4 bg-red-50 border border-red-200 text-red-700 rounded-xl flex items-center gap-2 text-sm">
          <ShieldAlert size={18} />
          {error}
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-[#e1ebe4] overflow-hidden">
        <div className="p-4 border-b border-[#e1ebe4] flex flex-col sm:flex-row justify-between sm:items-center gap-3 bg-[#f6f8f6]">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#52645a]" size={16} />
            <input
              type="text"
              placeholder="Search email or phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sw-input pl-9 pr-4 py-2 w-full"
            />
          </div>
          <div className="text-sm font-medium text-[#52645a]">
            {filteredRequests.length} Request{filteredRequests.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-[#f6f8f6] text-[#52645a] text-xs font-semibold uppercase tracking-wider border-b border-[#e1ebe4]">
              <tr>
                <th className="px-6 py-3">User Email</th>
                <th className="px-6 py-3">Phone</th>
                <th className="px-6 py-3">Requested At</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1ebe4]">
              {loading ? (
                <tr>
                  <td colSpan="5" className="px-6 py-8 text-center text-[#52645a] text-sm">
                    Loading requests...
                  </td>
                </tr>
              ) : filteredRequests.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-8 text-center text-[#52645a] text-sm">
                    No deletion requests found.
                  </td>
                </tr>
              ) : (
                filteredRequests.map((req) => (
                  <tr key={req.id} className="hover:bg-[#f6f8f6]/70">
                    <td className="px-6 py-4">
                      <div className="text-sm font-semibold text-[#112018]">{req.email || 'N/A'}</div>
                      <div className="text-xs text-[#52645a]">ID: {req.user_id.substring(0, 8)}...</div>
                    </td>
                    <td className="px-6 py-4 text-sm text-[#52645a]">{req.phone || 'N/A'}</td>
                    <td className="px-6 py-4 text-sm text-[#52645a]">
                      {new Date(req.requested_at).toLocaleDateString()}
                    </td>
                    <td className="px-6 py-4">
                      {req.status === 'Pending' ? (
                        <StatusBadge tone="warning" label="Pending" dot />
                      ) : (
                        <StatusBadge tone="success" label="Processed" dot />
                      )}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {req.status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => handleProcessRequest(req.id, req.user_id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 rounded-lg text-xs font-semibold transition-colors"
                        >
                          <Trash2 size={14} /> Process & Anonymize
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AccountDeletionList;
