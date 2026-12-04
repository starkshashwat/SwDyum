import { MarkerType } from '@xyflow/react';
import {
  Clock,
  MessageSquare,
  Mail,
  GitBranch,
  Tag,
  Ticket,
  Globe,
  StopCircle,
  ShoppingCart,
  Crown,
  Star,
  AlertTriangle,
  UserPlus,
} from 'lucide-react';

export const TRIGGER_LABELS = {
  customer_registered: 'Customer Registered',
  order_placed: 'Order Placed',
  order_shipped: 'Order Shipped',
  order_delivered: 'Order Delivered',
  cart_abandoned: 'Cart Abandoned',
  payment_failed: 'Payment Failed',
  order_cancelled: 'Order Cancelled',
  out_for_delivery: 'Out For Delivery',
  refund_initiated: 'Refund Initiated',
  refund_completed: 'Refund Completed',
};

export const STEP_VISUAL_META = {
  Wait: {
    label: 'Wait / Delay',
    icon: Clock,
    headerBg: 'bg-amber-50 border-amber-200',
    iconBox: 'bg-amber-100 text-amber-700 border-amber-200',
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
    accentBorder: 'border-amber-300',
  },
  'Send WhatsApp': {
    label: 'Send WhatsApp',
    icon: MessageSquare,
    headerBg: 'bg-emerald-50 border-emerald-200',
    iconBox: 'bg-emerald-100 text-emerald-700 border-emerald-200',
    pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    accentBorder: 'border-emerald-300',
  },
  'Send Email': {
    label: 'Send Email',
    icon: Mail,
    headerBg: 'bg-sky-50 border-sky-200',
    iconBox: 'bg-sky-100 text-sky-700 border-sky-200',
    pill: 'bg-sky-50 text-sky-800 border-sky-200',
    accentBorder: 'border-sky-300',
  },
  Condition: {
    label: 'If / Else Condition',
    icon: GitBranch,
    headerBg: 'bg-purple-50 border-purple-200',
    iconBox: 'bg-purple-100 text-purple-700 border-purple-200',
    pill: 'bg-purple-50 text-purple-800 border-purple-200',
    accentBorder: 'border-purple-300',
  },
  'Add Customer Tag': {
    label: 'Add Customer Tag',
    icon: Tag,
    headerBg: 'bg-indigo-50 border-indigo-200',
    iconBox: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    pill: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    accentBorder: 'border-indigo-300',
  },
  'Remove Customer Tag': {
    label: 'Remove Customer Tag',
    icon: Tag,
    headerBg: 'bg-indigo-50 border-indigo-200',
    iconBox: 'bg-indigo-100 text-indigo-700 border-indigo-200',
    pill: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    accentBorder: 'border-indigo-300',
  },
  'Generate Coupon': {
    label: 'Generate Coupon',
    icon: Ticket,
    headerBg: 'bg-orange-50 border-orange-200',
    iconBox: 'bg-orange-100 text-orange-700 border-orange-200',
    pill: 'bg-orange-50 text-orange-800 border-orange-200',
    accentBorder: 'border-orange-300',
  },
  'Send Coupon': {
    label: 'Send Coupon',
    icon: Ticket,
    headerBg: 'bg-orange-50 border-orange-200',
    iconBox: 'bg-orange-100 text-orange-700 border-orange-200',
    pill: 'bg-orange-50 text-orange-800 border-orange-200',
    accentBorder: 'border-orange-300',
  },
  Webhook: {
    label: 'Webhook Request',
    icon: Globe,
    headerBg: 'bg-slate-100 border-slate-200',
    iconBox: 'bg-slate-200 text-slate-700 border-slate-300',
    pill: 'bg-slate-100 text-slate-800 border-slate-200',
    accentBorder: 'border-slate-300',
  },
  'End Automation': {
    label: 'End Workflow',
    icon: StopCircle,
    headerBg: 'bg-red-50 border-red-200',
    iconBox: 'bg-red-100 text-red-700 border-red-200',
    pill: 'bg-red-50 text-red-700 border-red-200',
    accentBorder: 'border-red-300',
  },
};

function makeEdge(id, source, target, sourceHandle = undefined) {
  const isYes = sourceHandle === 'yes';
  const isNo = sourceHandle === 'no';
  return {
    id,
    source,
    target,
    ...(sourceHandle ? { sourceHandle } : {}),
    type: 'smoothstep',
    animated: isYes || isNo,
    ...(isYes
      ? {
          label: 'YES',
          labelStyle: { fill: '#047857', fontWeight: 700, fontSize: 11 },
          labelBgStyle: { fill: '#ecfdf5', stroke: '#a7f3d0' },
          labelBgPadding: [6, 3],
          style: { stroke: '#059669', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#059669' },
        }
      : isNo
      ? {
          label: 'NO',
          labelStyle: { fill: '#b91c1c', fontWeight: 700, fontSize: 11 },
          labelBgStyle: { fill: '#fef2f2', stroke: '#fecaca' },
          labelBgPadding: [6, 3],
          style: { stroke: '#dc2626', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#dc2626' },
        }
      : {
          style: { stroke: '#6b8274', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#6b8274' },
        }),
  };
}

export const WORKFLOW_RECIPES = [
  {
    id: 'abandoned-cart-recovery',
    name: 'Abandoned Cart 3-Step Recovery',
    description:
      'Wait 1h after cart abandonment, check if order was completed, and recover with WhatsApp + 24h follow-up 10% coupon email.',
    trigger_event: 'cart_abandoned',
    status: 'Draft',
    icon: ShoppingCart,
    badge: 'High ROI',
    tone: 'bg-amber-50 text-amber-800 border-amber-200',
    nodes: [
      {
        id: 'trigger',
        type: 'triggerNode',
        position: { x: 260, y: 30 },
        deletable: false,
        data: { trigger_event: 'cart_abandoned' },
      },
      {
        id: 'step_1',
        type: 'actionNode',
        position: { x: 260, y: 195 },
        data: { step_type: 'Wait', step_order: 1, config: { value: '1', unit: 'hours' } },
      },
      {
        id: 'step_2',
        type: 'conditionNode',
        position: { x: 254, y: 350 },
        data: {
          step_type: 'Condition',
          step_order: 2,
          config: { condition_type: 'order_completed', expected_value: 'Yes', operator: '=' },
        },
      },
      {
        id: 'step_3',
        type: 'actionNode',
        position: { x: 40, y: 540 },
        data: { step_type: 'End Automation', step_order: 3, config: {} },
      },
      {
        id: 'step_4',
        type: 'actionNode',
        position: { x: 420, y: 540 },
        data: {
          step_type: 'Send WhatsApp',
          step_order: 4,
          config: { template_id: '', template_name: 'Cart Reminder WA' },
        },
      },
      {
        id: 'step_5',
        type: 'actionNode',
        position: { x: 420, y: 700 },
        data: { step_type: 'Wait', step_order: 5, config: { value: '24', unit: 'hours' } },
      },
      {
        id: 'step_6',
        type: 'actionNode',
        position: { x: 420, y: 860 },
        data: {
          step_type: 'Generate Coupon',
          step_order: 6,
          config: { discount_type: 'percentage', discount_value: '10', expiry_days: '7' },
        },
      },
      {
        id: 'step_7',
        type: 'actionNode',
        position: { x: 420, y: 1020 },
        data: {
          step_type: 'Send Coupon',
          step_order: 7,
          config: { channel: 'email', template_id: '', coupon_type: 'percentage', discount_value: '10' },
        },
      },
    ],
    edges: [
      makeEdge('e-t-1', 'trigger', 'step_1'),
      makeEdge('e-1-2', 'step_1', 'step_2'),
      makeEdge('e-2-yes', 'step_2', 'step_3', 'yes'),
      makeEdge('e-2-no', 'step_2', 'step_4', 'no'),
      makeEdge('e-4-5', 'step_4', 'step_5'),
      makeEdge('e-5-6', 'step_5', 'step_6'),
      makeEdge('e-6-7', 'step_6', 'step_7'),
    ],
  },
  {
    id: 'vip-repeat-buyer',
    name: 'VIP Repeat Buyer Thank You',
    description:
      'When an order >= ₹1,000 is delivered, tag the customer as VIP and send an exclusive appreciation coupon.',
    trigger_event: 'order_delivered',
    status: 'Draft',
    icon: Crown,
    badge: 'Retention',
    tone: 'bg-purple-50 text-purple-800 border-purple-200',
    nodes: [
      {
        id: 'trigger',
        type: 'triggerNode',
        position: { x: 260, y: 30 },
        deletable: false,
        data: { trigger_event: 'order_delivered' },
      },
      {
        id: 'step_1',
        type: 'conditionNode',
        position: { x: 254, y: 200 },
        data: {
          step_type: 'Condition',
          step_order: 1,
          config: { condition_type: 'order_value', operator: '>=', expected_value: '1000', value: '1000' },
        },
      },
      {
        id: 'step_2',
        type: 'actionNode',
        position: { x: 60, y: 390 },
        data: {
          step_type: 'Add Customer Tag',
          step_order: 2,
          config: { tag_name: 'vip' },
        },
      },
      {
        id: 'step_3',
        type: 'actionNode',
        position: { x: 60, y: 550 },
        data: {
          step_type: 'Generate Coupon',
          step_order: 3,
          config: { discount_type: 'percentage', discount_value: '15', expiry_days: '30' },
        },
      },
      {
        id: 'step_4',
        type: 'actionNode',
        position: { x: 60, y: 710 },
        data: {
          step_type: 'Send Coupon',
          step_order: 4,
          config: { channel: 'email', template_id: '', coupon_type: 'percentage', discount_value: '15' },
        },
      },
      {
        id: 'step_5',
        type: 'actionNode',
        position: { x: 430, y: 390 },
        data: { step_type: 'End Automation', step_order: 5, config: {} },
      },
    ],
    edges: [
      makeEdge('e-t-1', 'trigger', 'step_1'),
      makeEdge('e-1-yes', 'step_1', 'step_2', 'yes'),
      makeEdge('e-2-3', 'step_2', 'step_3'),
      makeEdge('e-3-4', 'step_3', 'step_4'),
      makeEdge('e-1-no', 'step_1', 'step_5', 'no'),
    ],
  },
  {
    id: 'post-delivery-review',
    name: 'Post-Delivery Review Collector',
    description:
      'Wait 3 days after order delivery so customers taste the pickle, then send a friendly WhatsApp review request.',
    trigger_event: 'order_delivered',
    status: 'Draft',
    icon: Star,
    badge: 'UGC Growth',
    tone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    nodes: [
      {
        id: 'trigger',
        type: 'triggerNode',
        position: { x: 260, y: 30 },
        deletable: false,
        data: { trigger_event: 'order_delivered' },
      },
      {
        id: 'step_1',
        type: 'actionNode',
        position: { x: 260, y: 200 },
        data: { step_type: 'Wait', step_order: 1, config: { value: '3', unit: 'days' } },
      },
      {
        id: 'step_2',
        type: 'actionNode',
        position: { x: 260, y: 365 },
        data: {
          step_type: 'Send WhatsApp',
          step_order: 2,
          config: { template_id: '', template_name: 'Review Request WA' },
        },
      },
    ],
    edges: [
      makeEdge('e-t-1', 'trigger', 'step_1'),
      makeEdge('e-1-2', 'step_1', 'step_2'),
    ],
  },
  {
    id: 'failed-payment-rescue',
    name: 'Failed Payment Instant Rescue',
    description:
      'Wait 15 minutes after a payment failure, verify if they paid on retry, and send a WhatsApp payment reminder if unpaid.',
    trigger_event: 'payment_failed',
    status: 'Draft',
    icon: AlertTriangle,
    badge: 'Conversion',
    tone: 'bg-red-50 text-red-700 border-red-200',
    nodes: [
      {
        id: 'trigger',
        type: 'triggerNode',
        position: { x: 260, y: 30 },
        deletable: false,
        data: { trigger_event: 'payment_failed' },
      },
      {
        id: 'step_1',
        type: 'actionNode',
        position: { x: 260, y: 195 },
        data: { step_type: 'Wait', step_order: 1, config: { value: '15', unit: 'minutes' } },
      },
      {
        id: 'step_2',
        type: 'conditionNode',
        position: { x: 254, y: 350 },
        data: {
          step_type: 'Condition',
          step_order: 2,
          config: { condition_type: 'order_completed', expected_value: 'Yes', operator: '=' },
        },
      },
      {
        id: 'step_3',
        type: 'actionNode',
        position: { x: 50, y: 540 },
        data: { step_type: 'End Automation', step_order: 3, config: {} },
      },
      {
        id: 'step_4',
        type: 'actionNode',
        position: { x: 420, y: 540 },
        data: {
          step_type: 'Send WhatsApp',
          step_order: 4,
          config: { template_id: '', template_name: 'Payment Reminder WA' },
        },
      },
    ],
    edges: [
      makeEdge('e-t-1', 'trigger', 'step_1'),
      makeEdge('e-1-2', 'step_1', 'step_2'),
      makeEdge('e-2-yes', 'step_2', 'step_3', 'yes'),
      makeEdge('e-2-no', 'step_2', 'step_4', 'no'),
    ],
  },
  {
    id: 'welcome-first-time-buyer',
    name: 'Welcome First-Time Buyer',
    description:
      'Greet newly registered customers with Swadyum story email and automatically tag them as a new-lead.',
    trigger_event: 'customer_registered',
    status: 'Draft',
    icon: UserPlus,
    badge: 'Onboarding',
    tone: 'bg-sky-50 text-sky-800 border-sky-200',
    nodes: [
      {
        id: 'trigger',
        type: 'triggerNode',
        position: { x: 260, y: 30 },
        deletable: false,
        data: { trigger_event: 'customer_registered' },
      },
      {
        id: 'step_1',
        type: 'actionNode',
        position: { x: 260, y: 200 },
        data: {
          step_type: 'Send Email',
          step_order: 1,
          config: { template_id: '', template_name: 'Welcome to Swadyum' },
        },
      },
      {
        id: 'step_2',
        type: 'actionNode',
        position: { x: 260, y: 365 },
        data: {
          step_type: 'Add Customer Tag',
          step_order: 2,
          config: { tag_name: 'new-lead' },
        },
      },
    ],
    edges: [
      makeEdge('e-t-1', 'trigger', 'step_1'),
      makeEdge('e-1-2', 'step_1', 'step_2'),
    ],
  },
];
