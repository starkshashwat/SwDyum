import React from 'react';
import { ToggleLeft, ToggleRight, Settings, Eye, Play, FileText, CheckCircle2, AlertCircle } from 'lucide-react';
import StatusBadge from '../../components/ui/StatusBadge';

export default function EventTable({
  events,
  onToggleEvent,
  onPreview,
  onMapVariables,
  onTestSend,
  onViewLogs,
}) {
  const formatEventName = (eventName) => {
    return eventName
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  const getMappingStatus = (event) => {
    if (!event.template_name) return 'No Template';
    const mappings = event.variable_mappings || {};
    const hasMappings = Object.keys(mappings).length > 0;
    return hasMappings ? 'Mapped' : 'Missing';
  };

  const getAudienceTone = (audience) => {
    if (audience === 'Admin') return 'warning';
    if (audience === 'Both') return 'info';
    return 'brand';
  };

  const categories = [...new Set(events.map((e) => e.category || 'Uncategorized'))];

  return (
    <div className="sw-card overflow-hidden overflow-x-auto">
      <table className="min-w-full divide-y divide-[#e1ebe4] text-sm">
        <thead className="bg-[#f0f5f1]">
          <tr>
            <th className="px-6 py-3.5 text-left font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Event Name
            </th>
            <th className="px-6 py-3.5 text-left font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Audience
            </th>
            <th className="px-6 py-3.5 text-left font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Status
            </th>
            <th className="px-6 py-3.5 text-left font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Template
            </th>
            <th className="px-6 py-3.5 text-left font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Success Rate
            </th>
            <th className="px-6 py-3.5 text-right font-semibold text-[#52645a] uppercase tracking-wider text-xs">
              Actions
            </th>
          </tr>
        </thead>
        <tbody className="bg-white divide-y divide-[#e1ebe4]">
          {categories.map((category) => (
            <React.Fragment key={category}>
              <tr className="bg-[#f6f8f6] border-t border-[#e1ebe4]">
                <td
                  colSpan="6"
                  className="px-6 py-2 text-xs font-bold text-[#0a5a32] uppercase tracking-wider"
                >
                  {category} Events
                </td>
              </tr>

              {events
                .filter((e) => (e.category || 'Uncategorized') === category)
                .map((event) => {
                  const mappingStatus = getMappingStatus(event);

                  return (
                    <tr
                      key={event.id}
                      className={`hover:bg-[#f6f8f6] transition-colors ${
                        event.is_enabled ? '' : 'opacity-80 bg-[#f6f8f6]/40'
                      }`}
                    >
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="font-semibold text-[#112018]">
                          {formatEventName(event.event_type)}
                        </div>
                        {event.last_triggered_at && (
                          <div className="text-xs text-[#52645a] mt-0.5">
                            Last fired: {new Date(event.last_triggered_at).toLocaleDateString()}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <StatusBadge
                          tone={getAudienceTone(event.audience)}
                          label={event.audience || 'Customer'}
                        />
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onToggleEvent(event.id)}
                          className="flex items-center gap-2 focus:outline-none group"
                        >
                          {event.is_enabled ? (
                            <ToggleRight className="w-8 h-8 text-[#0a5a32]" />
                          ) : (
                            <ToggleLeft className="w-8 h-8 text-[#9fb4a7] group-hover:text-[#52645a]" />
                          )}
                          <span
                            className={`text-xs font-semibold ${
                              event.is_enabled ? 'text-[#0a5a32]' : 'text-[#52645a]'
                            }`}
                          >
                            {event.is_enabled ? 'Enabled' : 'Disabled'}
                          </span>
                        </button>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-[#112018] font-medium">
                          {event.template_name || (
                            <span className="text-[#52645a]/70 italic font-normal">None selected</span>
                          )}
                        </div>
                        {event.template_name && (
                          <div
                            className={`text-xs mt-0.5 flex items-center gap-1 ${
                              mappingStatus === 'Missing' ? 'text-red-600' : 'text-[#0a5a32]'
                            }`}
                          >
                            {mappingStatus === 'Missing' ? (
                              <AlertCircle className="w-3 h-3" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3" />
                            )}
                            {mappingStatus === 'Missing' ? 'Variables not mapped' : 'Ready'}
                          </div>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {event.success_rate !== null && event.success_rate !== undefined ? (
                          <span
                            className={`font-semibold ${
                              event.success_rate > 90
                                ? 'text-[#0a5a32]'
                                : event.success_rate > 70
                                ? 'text-[#b7740c]'
                                : 'text-red-600'
                            }`}
                          >
                            {event.success_rate}%
                          </span>
                        ) : (
                          <span className="text-[#52645a]/70 text-xs italic">No data</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right font-medium">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onMapVariables(event)}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors"
                            title="Configure & Map Variables"
                          >
                            <Settings className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPreview(event)}
                            disabled={!event.template_name}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Preview Template"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onTestSend(event)}
                            disabled={!event.template_name}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            title="Send Test Message"
                          >
                            <Play className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewLogs(event)}
                            className="p-2 text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee] rounded-lg transition-colors"
                            title="View Logs"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
