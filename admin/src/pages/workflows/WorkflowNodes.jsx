import { Handle, Position } from '@xyflow/react';
import {
  Zap,
  GitBranch,
} from 'lucide-react';
import { TRIGGER_LABELS, STEP_VISUAL_META } from './workflowConstants';

function getConfigSummary(stepType, config = {}, templateLookup = {}) {
  switch (stepType) {
    case 'Wait': {
      const val = config.value || '1';
      const unit = config.unit || 'hours';
      return `Delay ${val} ${unit}`;
    }
    case 'Send WhatsApp': {
      if (config.template_name) return config.template_name;
      if (config.template_id && templateLookup[config.template_id]) {
        return templateLookup[config.template_id];
      }
      return config.template_id ? `Template #${String(config.template_id).slice(0, 8)}` : 'Select WhatsApp template';
    }
    case 'Send Email': {
      if (config.template_name) return config.template_name;
      if (config.template_id && templateLookup[config.template_id]) {
        return templateLookup[config.template_id];
      }
      return config.template_id ? `Template #${String(config.template_id).slice(0, 8)}` : 'Select email template';
    }
    case 'Add Customer Tag':
    case 'Remove Customer Tag':
      return config.tag_name ? `Tag: ${config.tag_name}` : 'No tag selected';
    case 'Generate Coupon': {
      const val = config.discount_value || '10';
      const suffix = config.discount_type === 'fixed' ? '₹ off' : '% off';
      const days = config.expiry_days || '7';
      return `${val}${suffix} • ${days}d expiry`;
    }
    case 'Send Coupon': {
      const ch = config.channel === 'whatsapp' ? 'WhatsApp' : 'Email';
      return `Via ${ch}${config.discount_value ? ` (${config.discount_value}${config.coupon_type === 'fixed' ? '₹' : '%'})` : ''}`;
    }
    case 'Webhook': {
      if (!config.url) return 'Configure webhook URL';
      try {
        const u = new URL(config.url);
        return `${config.method || 'POST'} ${u.hostname}`;
      } catch {
        return `${config.method || 'POST'} ${String(config.url).slice(0, 22)}`;
      }
    }
    case 'End Automation':
      return 'Stops workflow execution';
    default:
      return 'Configure step';
  }
}

function getConditionSummary(config = {}) {
  const type = config.condition_type || 'order_completed';
  if (type === 'order_completed') {
    return `Order completed = ${config.expected_value || 'Yes'}`;
  }
  if (type === 'order_value') {
    const op = config.operator || '>=';
    const val = config.expected_value ?? config.value ?? '1000';
    return `Order total ${op} ₹${val}`;
  }
  if (type === 'customer_type') {
    return `Customer is ${config.expected_value || 'returning'}`;
  }
  if (type === 'payment_method') {
    return `Payment is ${config.expected_value || 'COD'}`;
  }
  if (type === 'product') {
    return `Contains product: ${config.product_id || config.expected_value || 'Any'}`;
  }
  if (type === 'category') {
    return `Contains category: ${config.category_id || config.expected_value || 'Any'}`;
  }
  return type;
}

export function TriggerNode({ data, selected }) {
  const eventKey = data?.trigger_event || 'order_placed';
  const eventLabel = TRIGGER_LABELS[eventKey] || eventKey;

  return (
    <div
      className={`w-[264px] rounded-2xl bg-white border transition-all shadow-sm ${
        selected
          ? 'border-[#0a5a32] ring-2 ring-[#0a5a32]/25 shadow-md'
          : 'border-[#c8d8cd] hover:border-[#0a5a32]/60'
      }`}
    >
      <div className="px-3.5 py-2.5 rounded-t-2xl bg-[#0a5a32] text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            <Zap className="w-3.5 h-3.5 text-[#c8dca0]" />
          </div>
          <span className="text-xs font-bold uppercase tracking-wider truncate">
            Workflow Trigger
          </span>
        </div>
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/15 text-white shrink-0">
          Start
        </span>
      </div>

      <div className="p-3.5 space-y-2">
        <p className="text-[11px] font-medium text-[#52645a]">When this event occurs:</p>
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#eaf3ee] border border-[#cbe0d3] text-xs font-semibold text-[#0a5a32] w-full">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0a5a32] shrink-0" />
          <span className="truncate">{eventLabel}</span>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Bottom}
        className="!w-3 !h-3 !bg-[#0a5a32] !border-2 !border-white"
      />
    </div>
  );
}

export function ActionNode({ data, selected }) {
  const stepType = data?.step_type || 'Wait';
  const meta = STEP_VISUAL_META[stepType] || STEP_VISUAL_META.Wait;
  const Icon = meta.icon;
  const isEnd = stepType === 'End Automation';
  const summary = getConfigSummary(stepType, data?.config, data?.templateLookup);

  return (
    <div
      className={`w-[264px] rounded-2xl bg-white border transition-all shadow-sm ${
        selected
          ? 'border-[#0a5a32] ring-2 ring-[#0a5a32]/25 shadow-md'
          : 'border-[#e1ebe4] hover:border-[#c8d8cd]'
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!w-3 !h-3 !bg-[#52645a] !border-2 !border-white"
      />

      <div className={`px-3.5 py-2.5 rounded-t-2xl border-b flex items-center justify-between gap-2 ${meta.headerBg}`}>
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${meta.iconBox}`}>
            <Icon className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold text-[#112018] truncate">{meta.label}</span>
        </div>
        {data?.step_order ? (
          <span className="text-[10px] font-mono font-semibold text-[#52645a] bg-white/80 px-1.5 py-0.5 rounded border border-[#e1ebe4]">
            #{data.step_order}
          </span>
        ) : null}
      </div>

      <div className="p-3.5">
        <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium max-w-full ${meta.pill}`}>
          <span className="truncate">{summary}</span>
        </div>
      </div>

      {!isEnd && (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!w-3 !h-3 !bg-[#0a5a32] !border-2 !border-white"
        />
      )}
    </div>
  );
}

export function ConditionNode({ data, selected }) {
  const summary = getConditionSummary(data?.config);

  return (
    <div
      className={`w-[276px] rounded-2xl bg-white border transition-all shadow-sm ${
        selected
          ? 'border-purple-600 ring-2 ring-purple-500/25 shadow-md'
          : 'border-purple-200 hover:border-purple-400'
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!w-3 !h-3 !bg-purple-600 !border-2 !border-white"
      />

      <div className="px-3.5 py-2.5 rounded-t-2xl bg-purple-50 border-b border-purple-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 border border-purple-200 flex items-center justify-center shrink-0">
            <GitBranch className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold text-purple-950 truncate">
            If / Else Branch
          </span>
        </div>
        {data?.step_order ? (
          <span className="text-[10px] font-mono font-semibold text-purple-700 bg-white px-1.5 py-0.5 rounded border border-purple-200">
            #{data.step_order}
          </span>
        ) : null}
      </div>

      <div className="p-3.5 pb-5">
        <div className="px-2.5 py-1.5 rounded-lg bg-purple-50/70 border border-purple-200 text-xs font-medium text-purple-900 truncate">
          {summary}
        </div>
        <div className="flex items-center justify-between mt-3 px-4 text-[10px] font-bold tracking-wider uppercase">
          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
            YES
          </span>
          <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200">
            NO
          </span>
        </div>
      </div>

      <Handle
        type="source"
        id="yes"
        position={Position.Bottom}
        style={{ left: '28%' }}
        className="!w-3.5 !h-3.5 !bg-emerald-600 !border-2 !border-white"
      />
      <Handle
        type="source"
        id="no"
        position={Position.Bottom}
        style={{ left: '72%' }}
        className="!w-3.5 !h-3.5 !bg-red-600 !border-2 !border-white"
      />
    </div>
  );
}
