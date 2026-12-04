import { X, Smartphone, AlertTriangle } from 'lucide-react';
import StatusBadge from '../../components/ui/StatusBadge';

const MOCK_PREVIEW_DATA = {
  customer_name: 'Aditi Sharma',
  phone: '+91 98765 43210',
  order_id: 'ORD-54321',
  order_total: '₹1,250',
  order_number: 'ORD-54321',
  order_date: '12 Nov 2026',
  total_amount: '₹1,250',
  payment_status: 'Paid',
  payment_method: 'UPI',
  shipping_status: 'Shipped',
  product_names: 'Assorted Bihari Pickles Box',
  variant_names: '500g',
  delivery_address: '123 Main Street, Bangalore',
  tracking_number: 'DEL123456789',
  tracking_link: 'https://track.swadyum.com/DEL123456789',
  tracking_url: 'https://track.swadyum.com/DEL123456789',
  courier_name: 'Delhivery',
  estimated_delivery: '15 Nov 2026',
  support_phone: '+91 98765 43210',
  brand_name: 'Swadyum',
};

export default function PreviewDrawer({ isOpen, onClose, event, templates }) {
  if (!isOpen || !event) return null;

  const template = templates?.find((t) => t.name === event.template_name);
  const mappings = event.variable_mappings || {};
  const mockData = MOCK_PREVIEW_DATA;

  const renderTemplateText = (component) => {
    if (!component || !component.text) return '';
    let text = component.text;

    const matches = [...text.matchAll(/\{\{(\d+)\}\}/g)];
    matches.forEach((match) => {
      const index = match[1];
      const compType = component.type.toLowerCase();
      const mappedField = mappings[compType]?.[index];

      if (mappedField && mockData[mappedField]) {
        text = text.replace(`{{${index}}}`, `**${mockData[mappedField]}**`);
      } else {
        text = text.replace(
          `{{${index}}}`,
          `<span class="bg-red-100 text-red-700 px-1 rounded">{{${index}: Missing}}</span>`
        );
      }
    });

    text = text.replace(/\*(.*?)\*/g, '<strong>$1</strong>');
    text = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/\n/g, '<br/>');

    return <div dangerouslySetInnerHTML={{ __html: text }} />;
  };

  const hasMissingVariables = () => {
    if (!template || !template.components) return false;
    let missing = false;
    template.components.forEach((comp) => {
      const text = comp.text || '';
      const matches = [...text.matchAll(/\{\{(\d+)\}\}/g)];
      matches.forEach((match) => {
        const index = match[1];
        const compType = comp.type.toLowerCase();
        if (!mappings[compType]?.[index]) {
          missing = true;
        }
      });
    });
    return missing;
  };

  const formatEventName = (eventName) => {
    if (!eventName) return '';
    return eventName
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-[#112018]/45 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col border-l border-[#e1ebe4]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6]">
          <div>
            <h2 className="text-lg font-bold text-[#112018]">Template Preview</h2>
            <p className="text-sm text-[#52645a]">{formatEventName(event.event_type)}</p>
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
        <div className="flex-1 overflow-y-auto p-6 bg-[#f6f8f6]">
          {hasMissingVariables() && (
            <div className="mb-6 bg-red-50 border border-red-200 rounded-xl p-4 flex gap-3 text-red-700">
              <AlertTriangle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <div>
                <h4 className="font-semibold text-sm">Missing Variables</h4>
                <p className="text-xs mt-1">
                  This template requires variables that have not been mapped. It will fail to send until all variables are mapped.
                </p>
              </div>
            </div>
          )}

          {!template ? (
            <div className="text-center text-[#52645a] py-10 text-sm">
              <p>No template selected for this event.</p>
            </div>
          ) : (
            <div className="bg-[#EFEAE2] rounded-2xl p-4 shadow-inner relative max-w-[320px] mx-auto border-[8px] border-[#112018] min-h-[540px] flex flex-col">
              <div className="absolute top-0 inset-x-0 h-5 bg-[#112018] rounded-b-xl flex justify-center">
                <div className="w-16 h-1.5 bg-[#52645a] rounded-full mt-1.5" />
              </div>

              <div className="mt-6 flex items-center gap-2 mb-4">
                <div className="w-8 h-8 rounded-full bg-[#0a5a32] flex items-center justify-center text-white">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-[#112018]">Swadyum</p>
                  <p className="text-xs text-[#52645a]">Business Account</p>
                </div>
              </div>

              <div className="bg-white rounded-lg rounded-tl-none p-3 shadow-sm text-sm text-[#112018] relative w-full mb-2">
                {template.components?.find((c) => c.type === 'HEADER') && (
                  <div className="font-bold mb-2 text-[15px]">
                    {renderTemplateText(template.components.find((c) => c.type === 'HEADER'))}
                  </div>
                )}

                {template.components?.find((c) => c.type === 'BODY') && (
                  <div className="whitespace-pre-wrap text-[14.2px] leading-relaxed">
                    {renderTemplateText(template.components.find((c) => c.type === 'BODY'))}
                  </div>
                )}

                {template.components?.find((c) => c.type === 'FOOTER') && (
                  <div className="text-xs text-[#52645a] mt-2">
                    {template.components.find((c) => c.type === 'FOOTER').text}
                  </div>
                )}
              </div>

              {template.components?.find((c) => c.type === 'BUTTONS') && (
                <div className="flex flex-col gap-1 w-full">
                  {template.components
                    .find((c) => c.type === 'BUTTONS')
                    .buttons?.map((btn, idx) => (
                      <div
                        key={idx}
                        className="bg-white rounded-lg p-2.5 text-center text-[#0a5a32] font-medium text-[14px] shadow-sm"
                      >
                        {btn.text}
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}

          {template && (
            <div className="mt-6 sw-card p-4">
              <h3 className="text-sm font-bold text-[#112018] mb-3">Template Info</h3>
              <div className="grid grid-cols-2 gap-y-2.5 text-sm items-center">
                <span className="text-[#52645a]">Name</span>
                <span className="text-[#112018] font-medium text-right truncate">{template.name}</span>
                <span className="text-[#52645a]">Language</span>
                <span className="text-[#112018] font-medium text-right">{template.language}</span>
                <span className="text-[#52645a]">Status</span>
                <div className="text-right">
                  <StatusBadge tone="brand" label={template.status} />
                </div>
                <span className="text-[#52645a]">Category</span>
                <span className="text-[#112018] font-medium text-right">{template.category}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
