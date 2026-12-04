import { useState } from 'react';
import {
  Printer, Copy, CheckCircle2, Package, MapPin, GripVertical, Clock, ArrowRight
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  KANBAN_COLUMNS,
  formatINR,
  getCustomerInfo,
  getItemCount,
  getPaymentStatusColor,
  shortId,
  timeAgo,
  copyToClipboard,
} from '../../lib/orderUtils';

function AwbMiniChip({ awb }) {
  const [copied, setCopied] = useState(false);
  if (!awb) return null;

  const handleCopy = async (e) => {
    e.stopPropagation();
    const ok = await copyToClipboard(awb);
    if (ok) {
      setCopied(true);
      toast.success('AWB copied');
      setTimeout(() => setCopied(false), 1400);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Copy AWB"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#f6f8f6] border border-[#e1ebe4] hover:border-[#0a5a32] text-[11px] font-mono font-semibold text-[#112018] transition-colors"
    >
      <span className="truncate max-w-[105px]">{awb}</span>
      {copied ? (
        <CheckCircle2 className="w-3 h-3 text-[#0a5a32] shrink-0" />
      ) : (
        <Copy className="w-3 h-3 text-[#52645a] shrink-0" />
      )}
    </button>
  );
}

export default function OrdersKanbanBoard({
  orders = [],
  orderTagsMap = {},
  busyOrderId = null,
  onSelectOrder,
  onMoveStatus,
  onOneClickShip,
}) {
  const [draggedOrder, setDraggedOrder] = useState(null);
  const [dragOverCol, setDragOverCol] = useState(null);

  const handleDragStart = (e, order) => {
    setDraggedOrder(order);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', order.id);
  };

  const handleDragOver = (e, colId) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCol !== colId) setDragOverCol(colId);
  };

  const handleDrop = async (e, col) => {
    e.preventDefault();
    setDragOverCol(null);
    const orderId = e.dataTransfer.getData('text/plain');
    const order = draggedOrder || orders.find((o) => o.id === orderId);
    setDraggedOrder(null);
    if (!order) return;

    const targetStatus = col.id;
    if (order.status === targetStatus) return;

    if (targetStatus === 'Cancelled') {
      if (!window.confirm(`Move Order #${shortId(order.id)} to Cancelled?`)) {
        return;
      }
    }
    await onMoveStatus(order, targetStatus);
  };

  const handleDragEnd = () => {
    setDraggedOrder(null);
    setDragOverCol(null);
  };

  return (
    <div className="overflow-x-auto pb-4">
      <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4 min-w-[1080px]">
        {KANBAN_COLUMNS.map((col) => {
          const colOrders = orders.filter((o) => col.statuses.includes(o.status || 'Pending'));
          const colTotal = colOrders.reduce((s, o) => s + Number(o.total || 0), 0);
          const isDropActive = dragOverCol === col.id;

          return (
            <div
              key={col.id}
              onDragOver={(e) => handleDragOver(e, col.id)}
              onDragLeave={() => {
                if (dragOverCol === col.id) setDragOverCol(null);
              }}
              onDrop={(e) => handleDrop(e, col)}
              className={`flex flex-col rounded-2xl border transition-all min-h-[520px] max-h-[72vh] ${
                isDropActive
                  ? 'border-[#0a5a32] bg-[#eaf3ee]/50 ring-2 ring-[#0a5a32]/20'
                  : 'border-[#e1ebe4] bg-[#f6f8f6]'
              }`}
            >
              {/* Column Header */}
              <div className={`px-3.5 py-3 rounded-t-2xl border-b ${col.headerBg} shrink-0`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${col.dotClass}`} />
                    <h3 className="text-xs font-bold text-[#112018] truncate uppercase tracking-wide">
                      {col.title}
                    </h3>
                  </div>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${col.countClass}`}>
                    {colOrders.length}
                  </span>
                </div>
                <div className="flex items-center justify-between mt-1 text-[11px] text-[#52645a]">
                  <span>{col.subtitle}</span>
                  <span className="font-semibold text-[#112018]">{formatINR(colTotal)}</span>
                </div>
              </div>

              {/* Cards */}
              <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
                {colOrders.length === 0 ? (
                  <div className="h-32 border border-dashed border-[#c8d8cd] rounded-xl flex items-center justify-center text-xs text-[#52645a] px-3 text-center">
                    Drop orders here to mark {col.title}
                  </div>
                ) : (
                  colOrders.map((order) => {
                    const customer = getCustomerInfo(order);
                    const shipping = order.shipping_address || order.shipping_details || {};
                    const cityPin = [shipping.city, shipping.zip || shipping.pin_code].filter(Boolean).join(' · ');
                    const tags = orderTagsMap[order.id] || [];
                    const isBusy = busyOrderId === order.id;
                    const isDragging = draggedOrder?.id === order.id;
                    const isReadyToPack = order.status === 'Paid';

                    return (
                      <div
                        key={order.id}
                        draggable={!isBusy}
                        onDragStart={(e) => handleDragStart(e, order)}
                        onDragEnd={handleDragEnd}
                        onClick={() => onSelectOrder(order.id)}
                        className={`bg-white rounded-xl border border-[#e1ebe4] p-3 shadow-xs hover:shadow-md hover:border-[#0a5a32]/40 cursor-pointer transition-all group ${
                          isDragging ? 'opacity-40 scale-[0.98]' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <GripVertical className="w-3.5 h-3.5 text-[#c8d8cd] group-hover:text-[#52645a] shrink-0 cursor-grab" />
                            <span className="font-mono font-bold text-xs text-[#112018] group-hover:text-[#0a5a32]">
                              #{shortId(order.id)}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${getPaymentStatusColor(
                              order.payment_status || 'Pending'
                            )}`}
                          >
                            {order.payment_status || 'Pending'}
                          </span>
                        </div>

                        <div className="mt-2">
                          <p className="text-sm font-semibold text-[#112018] truncate">{customer.name}</p>
                          {cityPin && (
                            <p className="text-[11px] text-[#52645a] flex items-center gap-1 mt-0.5 truncate">
                              <MapPin className="w-3 h-3 shrink-0 text-[#52645a]" />
                              {cityPin}
                            </p>
                          )}
                        </div>

                        {tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {tags.slice(0, 3).map((tag) => (
                              <span
                                key={tag.id || tag.name}
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border"
                                style={{
                                  backgroundColor: tag.color ? `${tag.color}18` : '#eaf3ee',
                                  borderColor: tag.color ? `${tag.color}55` : '#cbe0d3',
                                  color: tag.color || '#0a5a32',
                                }}
                              >
                                {tag.name}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="mt-2.5 pt-2 border-t border-[#e1ebe4] flex items-center justify-between text-xs">
                          <span className="text-[#52645a] inline-flex items-center gap-1">
                            <Package className="w-3.5 h-3.5" />
                            {getItemCount(order)} item{getItemCount(order) === 1 ? '' : 's'}
                          </span>
                          <span className="font-bold text-[#112018]">{formatINR(order.total)}</span>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[10px] text-[#52645a] inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {timeAgo(order.created_at)}
                          </span>
                          <AwbMiniChip awb={order.tracking_number} />
                        </div>

                        {isReadyToPack && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOneClickShip(order);
                            }}
                            className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg text-xs font-semibold bg-[#0a5a32] text-white hover:bg-[#084727] disabled:opacity-50 transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            {isBusy ? 'Shipping...' : 'Ship & Print'}
                          </button>
                        )}

                        {!isReadyToPack && col.id !== 'Delivered' && col.id !== 'Cancelled' && (
                          <div className="mt-2 flex justify-end">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                const nextStatus =
                                  col.id === 'Processing' ? 'Shipped' : col.id === 'Shipped' ? 'Delivered' : 'Processing';
                                onMoveStatus(order, nextStatus);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0a5a32] hover:underline disabled:opacity-50"
                            >
                              Move to {col.id === 'Processing' ? 'Shipped' : col.id === 'Shipped' ? 'Delivered' : 'Processing'}
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
