import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '../lib/apiClient';
import { BarChart3, TrendingUp, Package, AlertCircle, Truck, RefreshCw } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import BreakdownStatCard from '../components/ui/BreakdownStatCard';

function getDefaultDateRange() {
  const now = new Date();
  const start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return {
    start_date: start.toISOString().split('T')[0],
    end_date: now.toISOString().split('T')[0],
    shipment_type: 'forward',
  };
}

export default function ShippingReports({ embedded = false }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);
  const [dateRange, setDateRange] = useState(getDefaultDateRange);

  const fetchReport = useCallback(async (params) => {
    try {
      setLoading(true);
      setError('');
      const res = await apiClient.post('/admin/shipping/reports', params);
      setReport(res?.data || res);
    } catch (err) {
      setError(err.message || 'Failed to fetch courier SLA reports from Velocity.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchReport(getDefaultDateRange());
    });
    return () => {
      cancelled = true;
    };
  }, [fetchReport]);

  const handleGenerateReport = (e) => {
    e.preventDefault();
    fetchReport(dateRange);
  };

  const total = Number(report?.total_shipments || 0);
  const delivered = Number(report?.delivered_shipments || 0);
  const inTransit = Number(report?.in_transit_shipments || 0);
  const rto = Number(report?.rto_shipments || 0);
  const deliveryRate = total > 0 ? Math.round((delivered / total) * 100) : 0;
  const rtoRate = total > 0 ? Math.round((rto / total) * 100) : 0;

  return (
    <div className="space-y-6">
      {!embedded && (
        <PageHeader
          title="Courier SLA Reports"
          subtitle="Track delivery success rates, in-transit SLA, and RTO ratios directly from Velocity."
          icon={BarChart3}
        />
      )}

      <div className="sw-card p-5">
        <form onSubmit={handleGenerateReport} className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#52645a] uppercase tracking-wider mb-1">
              Start Date
            </label>
            <input
              type="date"
              required
              value={dateRange.start_date}
              onChange={(e) => setDateRange({ ...dateRange, start_date: e.target.value })}
              className="sw-input block px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#52645a] uppercase tracking-wider mb-1">
              End Date
            </label>
            <input
              type="date"
              required
              value={dateRange.end_date}
              onChange={(e) => setDateRange({ ...dateRange, end_date: e.target.value })}
              className="sw-input block px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#52645a] uppercase tracking-wider mb-1">
              Direction
            </label>
            <select
              value={dateRange.shipment_type}
              onChange={(e) => setDateRange({ ...dateRange, shipment_type: e.target.value })}
              className="sw-input block px-3 py-2"
            >
              <option value="forward">Forward Shipments</option>
              <option value="reverse">Reverse (Returns)</option>
            </select>
          </div>
          <button type="submit" disabled={loading} className="sw-btn-primary py-2">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Generating…' : 'Run SLA Report'}
          </button>
        </form>

        {error && (
          <div className="mt-4 bg-red-50 text-red-700 p-3 rounded-xl text-sm border border-red-200 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {report && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <BreakdownStatCard
              title="Total Shipments"
              value={total}
              subtitle={`${dateRange.start_date} to ${dateRange.end_date}`}
              icon={Package}
              defaultExpanded={false}
              segments={[
                { label: 'Delivered', value: delivered, color: '#0a5a32' },
                { label: 'In Transit', value: inTransit, color: '#e8a83a' },
                { label: 'RTO / Failed', value: rto, color: '#dc2626' },
              ]}
            />
            <BreakdownStatCard
              title="Delivered"
              value={delivered}
              subtitle="Completed handoffs"
              delta={{ value: `${deliveryRate}% rate`, tone: deliveryRate >= 80 ? 'positive' : 'warning' }}
              icon={TrendingUp}
            />
            <BreakdownStatCard
              title="In Transit"
              value={inTransit}
              subtitle="Currently with courier"
              delta={{ value: 'Active', tone: 'neutral' }}
              icon={Truck}
            />
            <BreakdownStatCard
              title="RTO / Exceptions"
              value={rto}
              subtitle="Return to origin or failed"
              delta={{ value: `${rtoRate}% RTO`, tone: rtoRate > 10 ? 'negative' : 'positive' }}
              icon={AlertCircle}
            />
          </div>

          {Array.isArray(report.status_breakdown) && report.status_breakdown.length > 0 && (
            <div className="sw-card overflow-hidden">
              <div className="px-6 py-4 border-b border-[#e1ebe4] bg-[#f6f8f6]">
                <h3 className="text-base font-bold text-[#112018]">Courier Status Breakdown</h3>
              </div>
              <table className="min-w-full divide-y divide-[#e1ebe4]">
                <thead className="bg-[#f6f8f6]">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                      Count
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-semibold text-[#52645a] uppercase tracking-wider">
                      Share
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-[#e1ebe4]">
                  {report.status_breakdown.map((item, idx) => {
                    const share = total > 0 ? Math.round((item.count / total) * 100) : 0;
                    return (
                      <tr key={idx} className="hover:bg-[#f6f8f6]/70">
                        <td className="px-6 py-3.5 whitespace-nowrap text-sm font-semibold text-[#112018]">
                          {item.status}
                        </td>
                        <td className="px-6 py-3.5 whitespace-nowrap text-sm font-bold text-[#112018] text-right tabular-nums">
                          {item.count}
                        </td>
                        <td className="px-6 py-3.5 whitespace-nowrap text-sm text-[#52645a] text-right tabular-nums">
                          {share}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
