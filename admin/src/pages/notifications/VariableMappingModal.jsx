import { useState } from 'react';
import { X, Save, Settings, AlertTriangle } from 'lucide-react';

const AVAILABLE_FIELDS = [
  { id: 'customer_name', label: 'Customer Name' },
  { id: 'phone', label: 'Customer Phone' },
  { id: 'order_id', label: 'Order Number (ID)' },
  { id: 'order_total', label: 'Total Amount' },
  { id: 'payment_status', label: 'Payment Status' },
  { id: 'shipping_status', label: 'Shipping Status' },
  { id: 'tracking_link', label: 'Tracking URL' },
  { id: 'estimated_delivery', label: 'Estimated Delivery Date' },
  { id: 'product_names', label: 'Product Names' },
  { id: 'support_phone', label: 'Support Phone' },
];

export default function VariableMappingModal({ isOpen, onClose, event, templates, onSave }) {
  if (!isOpen || !event) return null;

  return (
    <VariableMappingForm
      key={`${event.id}-${event.updated_at || ''}`}
      event={event}
      templates={templates}
      onSave={onSave}
      onClose={onClose}
    />
  );
}

function VariableMappingForm({ event, templates, onSave, onClose }) {
  const [templateName, setTemplateName] = useState(event.template_name || '');
  const [mappings, setMappings] = useState(event.variable_mappings || {});
  const [conditions, setConditions] = useState(event.conditions || {});
  const [error, setError] = useState(null);

  const getTemplateVariables = (tName) => {
    const template = templates.find((t) => t.name === tName);
    if (!template || !template.components) return [];

    const variables = [];
    template.components.forEach((comp) => {
      const text = comp.text || '';
      const matches = [...text.matchAll(/\{\{(\d+)\}\}/g)];
      matches.forEach((match) => {
        const index = match[1];
        if (!variables.find((v) => v.type === comp.type.toLowerCase() && v.index === index)) {
          variables.push({ type: comp.type.toLowerCase(), index });
        }
      });
    });
    return variables.sort((a, b) => parseInt(a.index, 10) - parseInt(b.index, 10));
  };

  const handleMappingChange = (compType, varIndex, fieldId) => {
    setMappings((prev) => ({
      ...prev,
      [compType]: {
        ...(prev[compType] || {}),
        [varIndex]: fieldId,
      },
    }));
  };

  const handleSave = () => {
    if (!templateName && event.is_enabled) {
      setError('You must select a template if the event is enabled.');
      return;
    }

    const requiredVars = getTemplateVariables(templateName);
    let missing = false;
    requiredVars.forEach((v) => {
      if (!mappings[v.type]?.[v.index]) {
        missing = true;
      }
    });

    if (missing) {
      setError('Please map all required template variables.');
      return;
    }

    const templateLanguage = templates.find((t) => t.name === templateName)?.language;

    onSave({
      id: event.id,
      template_name: templateName,
      template_language: templateLanguage,
      variable_mappings: mappings,
      conditions,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#112018]/45 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl border border-[#e1ebe4] w-full max-w-2xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6] rounded-t-2xl">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-[#0a5a32]" />
            <h2 className="text-lg font-bold text-[#112018] capitalize">
              Configure Event: {event.event_type.replace(/_/g, ' ')}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#52645a] hover:text-[#112018] p-2 rounded-full hover:bg-[#eaf3ee] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {error && (
            <div className="bg-red-50 text-red-700 p-3 rounded-xl border border-red-200 text-sm flex gap-2">
              <AlertTriangle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {event.event_type === 'damaged_wrong_order_support' && (
            <div className="bg-[#fef6e7] text-[#7a4f0c] p-3 rounded-xl border border-[#f2d49b] text-sm flex gap-2">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 text-[#b7740c]" />
              <span>
                <strong>Swadyum Policy:</strong> Do not use generic return/refund language here. Use &ldquo;damaged/wrong-order support&rdquo; wording appropriate for food products.
              </span>
            </div>
          )}

          {/* Template Selection */}
          <div>
            <label className="block text-sm font-semibold text-[#112018] mb-1">
              WhatsApp Template
            </label>
            <p className="text-xs text-[#52645a] mb-2">
              Select the approved Meta template to use for this event.
            </p>
            <select
              value={templateName}
              onChange={(e) => {
                setTemplateName(e.target.value);
                setMappings({});
              }}
              className="sw-input block w-full pl-3 pr-10 py-2 bg-white"
            >
              <option value="">-- None Selected --</option>
              {templates.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name} ({t.language}) - {t.category}
                </option>
              ))}
            </select>
          </div>

          {/* Variable Mappings */}
          {templateName && (
            <div className="bg-[#f6f8f6] p-4 rounded-xl border border-[#e1ebe4]">
              <h3 className="text-sm font-semibold text-[#112018] mb-1">Variable Mapping</h3>
              <p className="text-xs text-[#52645a] mb-4">
                Map the dynamic fields in your template (e.g. {'{{1}}'}) to Swadyum system data.
              </p>

              {getTemplateVariables(templateName).length > 0 ? (
                <div className="space-y-3">
                  {getTemplateVariables(templateName).map((v) => (
                    <div key={`${v.type}-${v.index}`} className="flex items-center gap-3">
                      <span className="w-20 text-[#0a5a32] font-mono text-xs bg-[#eaf3ee] px-2 py-1.5 rounded-lg border border-[#cbe0d3] text-center font-semibold">
                        {v.type === 'header' ? 'HDR' : 'BDY'} {'{{'}
                        {v.index}
                        {'}}'}
                      </span>
                      <span className="text-[#52645a] text-sm">→</span>
                      <select
                        value={mappings[v.type]?.[v.index] || ''}
                        onChange={(e) => handleMappingChange(v.type, v.index, e.target.value)}
                        className="sw-input flex-1 block w-full pl-3 pr-8 py-1.5 bg-white"
                      >
                        <option value="">Select system field...</option>
                        {AVAILABLE_FIELDS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#52645a] italic py-2">
                  This template has no dynamic variables.
                </p>
              )}
            </div>
          )}

          {/* Conditions */}
          <div>
            <label className="block text-sm font-semibold text-[#112018] mb-1">Conditions</label>
            <p className="text-xs text-[#52645a] mb-2">
              Optional rules for when this notification should be sent.
            </p>
            <div className="space-y-2.5">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={conditions.requires_consent || false}
                  onChange={(e) =>
                    setConditions((c) => ({ ...c, requires_consent: e.target.checked }))
                  }
                  className="rounded border-[#c8d8cd] text-[#0a5a32] accent-[#0a5a32] focus:ring-[#0a5a32]"
                />
                <span className="text-sm text-[#112018]">
                  Only send if customer has opted-in to WhatsApp updates
                </span>
              </label>

              {event.event_type === 'out_for_delivery' && (
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={conditions.requires_tracking || false}
                    onChange={(e) =>
                      setConditions((c) => ({ ...c, requires_tracking: e.target.checked }))
                    }
                    className="rounded border-[#c8d8cd] text-[#0a5a32] accent-[#0a5a32] focus:ring-[#0a5a32]"
                  />
                  <span className="text-sm text-[#112018]">
                    Only send if a tracking link exists
                  </span>
                </label>
              )}

              {event.event_type === 'review_request' && (
                <div className="flex items-center gap-2 mt-2">
                  <span className="text-sm text-[#112018]">Send</span>
                  <input
                    type="number"
                    min="1"
                    max="30"
                    value={conditions.delay_days || 3}
                    onChange={(e) =>
                      setConditions((c) => ({
                        ...c,
                        delay_days: parseInt(e.target.value, 10) || 1,
                      }))
                    }
                    className="sw-input w-16 px-2 py-1"
                  />
                  <span className="text-sm text-[#112018]">days after delivery</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#e1ebe4] bg-[#f6f8f6] rounded-b-2xl flex justify-end gap-3">
          <button type="button" onClick={onClose} className="sw-btn-secondary">
            Cancel
          </button>
          <button type="button" onClick={handleSave} className="sw-btn-primary">
            <Save className="w-4 h-4" />
            Save Configuration
          </button>
        </div>
      </div>
    </div>
  );
}
