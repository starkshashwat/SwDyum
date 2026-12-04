import { useState, useEffect, useCallback } from 'react';
import { RefreshCw, AlertCircle, Copy, CheckCircle2, ExternalLink, MapPin } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { apiClient } from '../../lib/apiClient';
import { copyToClipboard, formatDateSafe } from '../../lib/orderUtils';

export default function ShipmentPanel({ order, onUpdate }) {
  const [shipment, setShipment] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('forward');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [copiedAwb, setCopiedAwb] = useState(false);
  const [serviceability, setServiceability] = useState(null);
  const [checkingPincode, setCheckingPincode] = useState(false);

  const [overrides, setOverrides] = useState({
    length_cm: '',
    breadth_cm: '',
    height_cm: '',
    weight_kg: '',
  });
  const [reversePayload, setReversePayload] = useState({
    length: 15,
    breadth: 10,
    height: 8,
    weight: 0.5,
  });

  const orderId = order?.id;
  const shippingAddr = order?.shipping_address || order?.shipping_details || {};
  const destinationPincode = String(shippingAddr.zip || shippingAddr.pin_code || shippingAddr.pincode || '').trim();
  const [reloadKey, setReloadKey] = useState(0);

  const refreshShipment = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    async function loadShipment() {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      try {
        const res = await apiClient.get('/shipments', { order_id: orderId });
        const list = Array.isArray(res?.data) ? res.data : [];
        const latest = list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null;

        if (!cancelled && latest?.id) {
          try {
            const detailRes = await apiClient.get(`/shipments/${latest.id}`);
            if (!cancelled) {
              setShipment(detailRes?.data || latest);
            }
          } catch {
            if (!cancelled) setShipment(latest);
          }
        } else if (!cancelled) {
          setShipment(null);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to load shipment', err);
          setShipment(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    loadShipment();
    return () => {
      cancelled = true;
    };
  }, [orderId, reloadKey]);

  const handleCheckServiceability = async () => {
    if (!destinationPincode || destinationPincode.length !== 6) {
      toast.error('Order shipping address does not have a valid 6-digit pincode');
      return;
    }
    try {
      setCheckingPincode(true);
      const method = (order?.payment_method || '').toLowerCase();
      const paymentMode = method === 'cod' || method === 'cash on delivery' ? 'cod' : 'prepaid';
      const res = await apiClient.post('/shipping/check-serviceability', {
        pincode: destinationPincode,
        payment_mode: paymentMode,
        shipment_type: 'forward',
      });
      setServiceability(res?.data || res);
      toast.success(`Serviceability checked for ${destinationPincode}`);
    } catch (err) {
      toast.error(err.message || 'Serviceability check failed');
    } finally {
      setCheckingPincode(false);
    }
  };

  const handleCreateShipment = async (e, type = 'orchestration') => {
    if (e) e.preventDefault();
    try {
      setSaving(true);
      setError('');
      const payload = { creation_type: type };
      if (overrides.length_cm) payload.length_cm = overrides.length_cm;
      if (overrides.breadth_cm) payload.breadth_cm = overrides.breadth_cm;
      if (overrides.height_cm) payload.height_cm = overrides.height_cm;
      if (overrides.weight_kg) payload.weight_kg = overrides.weight_kg;

      await apiClient.post(`/orders/${order.id}/create-shipment`, payload);
      toast.success(type === 'order_only' ? 'Velocity order created' : 'Shipment & AWB created');
      refreshShipment();
      if (onUpdate) onUpdate();
    } catch (err) {
      const msg = err.message || 'Failed to create shipment.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateReverseShipment = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      setError('');
      await apiClient.post(`/orders/${order.id}/create-reverse-shipment`, reversePayload);
      toast.success('Return pickup initiated');
      refreshShipment();
      if (onUpdate) onUpdate();
    } catch (err) {
      const msg = err.message || 'Failed to create return pickup.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    if (!shipment?.id) return;
    try {
      setSaving(true);
      await apiClient.post(`/shipments/${shipment.id}/sync`, {});
      toast.success('Shipment status synced');
      refreshShipment();
      if (onUpdate) onUpdate();
    } catch (err) {
      toast.error(`Sync error: ${err.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async () => {
    if (!shipment?.id) return;
    if (!confirm('Cancel this shipment in Velocity?')) return;
    try {
      setSaving(true);
      await apiClient.post(`/shipments/${shipment.id}/cancel`, {});
      toast.success('Shipment cancelled in Velocity');
      refreshShipment();
      if (onUpdate) onUpdate();
    } catch (err) {
      toast.error(`Cancel error: ${err.message || 'Unknown error'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCopyAwb = async () => {
    if (!shipment?.awb_code) return;
    const ok = await copyToClipboard(shipment.awb_code);
    if (ok) {
      setCopiedAwb(true);
      toast.success('AWB copied');
      setTimeout(() => setCopiedAwb(false), 1500);
    }
  };

  if (loading) {
    return (
      <div className="text-center text-[#52645a] py-4">
        <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#0a5a32]" />
      </div>
    );
  }

  const paymentStatusLower = (order.payment_status || '').toLowerCase();
  const paymentMethodLower = (order.payment_method || '').toLowerCase();
  const canCreate =
    paymentStatusLower === 'paid' ||
    paymentMethodLower === 'cod' ||
    paymentMethodLower === 'cash on delivery';

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h4 className="font-semibold text-[#112018] text-sm">Velocity Shipping Integration</h4>
        <div className="flex items-center gap-2">
          {destinationPincode && !shipment && (
            <button
              type="button"
              onClick={handleCheckServiceability}
              disabled={checkingPincode}
              className="text-xs text-[#112018] hover:text-[#0a5a32] flex items-center gap-1.5 font-semibold bg-[#f6f8f6] hover:bg-[#eaf3ee] border border-[#e1ebe4] px-2.5 py-1.5 rounded-lg transition-colors disabled:opacity-50"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0a5a32]" />
              {checkingPincode ? 'Checking…' : `Check PIN ${destinationPincode}`}
            </button>
          )}
          {shipment && (
            <button
              type="button"
              onClick={handleSync}
              disabled={saving}
              className="text-xs text-[#0a5a32] hover:text-[#084727] flex items-center gap-1.5 font-semibold bg-[#eaf3ee] hover:bg-[#dcebe2] border border-[#cbe0d3] px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${saving ? 'animate-spin' : ''}`} />
              Sync Tracking
            </button>
          )}
        </div>
      </div>

      {serviceability && (
        <div className="mb-4 p-3 rounded-xl bg-[#eaf3ee]/70 border border-[#cbe0d3] text-xs text-[#112018] flex items-center justify-between">
          <span>
            <strong>PIN {destinationPincode}:</strong>{' '}
            {serviceability.serviceable === false
              ? 'Not serviceable by courier'
              : serviceability.courier_name
                ? `Serviceable (${serviceability.courier_name})`
                : 'Serviceable for dispatch'}
          </span>
          {serviceability.estimated_delivery_days && (
            <span className="font-semibold text-[#0a5a32]">
              ETA: {serviceability.estimated_delivery_days}d
            </span>
          )}
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200 font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!shipment ? (
        canCreate ? (
          <div>
            <div className="flex gap-4 border-b border-[#e1ebe4] mb-4">
              <button
                type="button"
                className={`pb-2 text-sm font-semibold transition-colors border-b-2 ${
                  activeTab === 'forward'
                    ? 'border-[#0a5a32] text-[#0a5a32]'
                    : 'border-transparent text-[#52645a] hover:text-[#112018]'
                }`}
                onClick={() => setActiveTab('forward')}
              >
                Forward Shipment
              </button>
              <button
                type="button"
                className={`pb-2 text-sm font-semibold transition-colors border-b-2 ${
                  activeTab === 'return'
                    ? 'border-[#0a5a32] text-[#0a5a32]'
                    : 'border-transparent text-[#52645a] hover:text-[#112018]'
                }`}
                onClick={() => setActiveTab('return')}
              >
                Return Pickup
              </button>
            </div>

            {activeTab === 'forward' && (
              <form onSubmit={(e) => handleCreateShipment(e, 'orchestration')} className="space-y-4">
                <p className="text-sm text-[#52645a] leading-relaxed">
                  Generate an AWB for this order. Box dimensions and weight are automatically calculated from product presets.
                </p>

                {showAdvanced && (
                  <div className="grid grid-cols-2 gap-3 text-sm bg-[#f7faf8] p-4 rounded-xl border border-[#e1ebe4]">
                    <div>
                      <label className="text-[#112018] text-xs font-semibold block mb-1">Length (cm)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={overrides.length_cm}
                        onChange={(e) => setOverrides({ ...overrides, length_cm: e.target.value })}
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="text-[#112018] text-xs font-semibold block mb-1">Breadth (cm)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={overrides.breadth_cm}
                        onChange={(e) => setOverrides({ ...overrides, breadth_cm: e.target.value })}
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="text-[#112018] text-xs font-semibold block mb-1">Height (cm)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={overrides.height_cm}
                        onChange={(e) => setOverrides({ ...overrides, height_cm: e.target.value })}
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                    <div>
                      <label className="text-[#112018] text-xs font-semibold block mb-1">Weight (kg)</label>
                      <input
                        type="number"
                        step="0.001"
                        value={overrides.weight_kg}
                        onChange={(e) => setOverrides({ ...overrides, weight_kg: e.target.value })}
                        className="sw-input w-full px-3 py-2"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowAdvanced(!showAdvanced)}
                    className="text-sm text-[#0a5a32] hover:text-[#084727] font-semibold transition-colors w-full sm:w-auto text-left"
                  >
                    {showAdvanced ? 'Hide Advanced Dimensions' : 'Edit Advanced Dimensions'}
                  </button>
                  <div className="flex gap-2 w-full sm:w-auto">
                    <button
                      type="button"
                      onClick={(e) => handleCreateShipment(e, 'order_only')}
                      disabled={saving}
                      className="flex-1 sm:flex-none sw-btn-secondary whitespace-nowrap"
                    >
                      {saving ? 'Creating…' : 'Create Order Only'}
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 sm:flex-none sw-btn-primary whitespace-nowrap"
                    >
                      {saving ? 'Creating…' : 'Create Shipment'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {activeTab === 'return' && (
              <form onSubmit={handleCreateReverseShipment} className="space-y-4">
                <p className="text-sm text-[#52645a] leading-relaxed">
                  Initiate a return pickup from the customer&apos;s address back to your default warehouse.
                </p>

                <div className="grid grid-cols-2 gap-3 text-sm bg-[#f7faf8] p-4 rounded-xl border border-[#e1ebe4]">
                  <div>
                    <label className="text-[#112018] text-xs font-semibold block mb-1">Length (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={reversePayload.length}
                      onChange={(e) =>
                        setReversePayload({ ...reversePayload, length: parseFloat(e.target.value) || 0 })
                      }
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[#112018] text-xs font-semibold block mb-1">Breadth (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={reversePayload.breadth}
                      onChange={(e) =>
                        setReversePayload({ ...reversePayload, breadth: parseFloat(e.target.value) || 0 })
                      }
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[#112018] text-xs font-semibold block mb-1">Height (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={reversePayload.height}
                      onChange={(e) =>
                        setReversePayload({ ...reversePayload, height: parseFloat(e.target.value) || 0 })
                      }
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[#112018] text-xs font-semibold block mb-1">Weight (kg)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={reversePayload.weight}
                      onChange={(e) =>
                        setReversePayload({ ...reversePayload, weight: parseFloat(e.target.value) || 0 })
                      }
                      className="sw-input w-full px-3 py-2"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={saving}
                    className="bg-[#e8a83a] text-[#112018] px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#d99726] disabled:opacity-50 transition-colors shadow-sm"
                  >
                    {saving ? 'Creating…' : 'Initiate Return Pickup'}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          <div className="bg-amber-50 text-amber-900 p-4 rounded-xl border border-amber-200 text-sm font-medium">
            Order must be Paid or COD to create a shipment.
          </div>
        )
      ) : (
        <div className="space-y-4 text-sm">
          <div className="flex justify-between items-center bg-[#f7faf8] p-3.5 rounded-xl border border-[#e1ebe4]">
            <span className="font-semibold text-[#52645a] uppercase tracking-wide text-xs">Current Status</span>
            <span className="px-3 py-1 bg-[#0a5a32] text-white rounded-full text-xs font-bold tracking-wider">
              {shipment.velocity_status || shipment.internal_status || 'CREATED'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="bg-[#f7faf8] p-3.5 rounded-xl border border-[#e1ebe4]">
              <span className="text-[#52645a] text-xs font-semibold uppercase tracking-wide block mb-1">
                AWB Code
              </span>
              <div className="flex items-center gap-2 font-mono text-[#112018] font-bold text-sm">
                <span className="truncate">{shipment.awb_code || '—'}</span>
                {shipment.awb_code && (
                  <button
                    type="button"
                    onClick={handleCopyAwb}
                    className="text-[#52645a] hover:text-[#0a5a32] bg-white p-1 rounded-md border border-[#e1ebe4] transition-colors shrink-0"
                    title="Copy AWB"
                  >
                    {copiedAwb ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#0a5a32]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            </div>
            <div className="bg-[#f7faf8] p-3.5 rounded-xl border border-[#e1ebe4]">
              <span className="text-[#52645a] text-xs font-semibold uppercase tracking-wide block mb-1">
                Courier Partner
              </span>
              <div className="font-bold text-[#112018] text-sm truncate">{shipment.courier_name || '—'}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            {shipment.label_url && (
              <a
                href={shipment.label_url}
                target="_blank"
                rel="noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 border border-[#cbe0d3] bg-[#eaf3ee] text-[#0a5a32] rounded-lg text-sm font-semibold hover:bg-[#dcebe2] transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                Download PDF Label
              </a>
            )}
            {shipment.internal_status !== 'cancelled' && shipment.internal_status !== 'delivered' && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={saving}
                className="flex-1 text-center py-2.5 px-3 border border-red-200 bg-red-50 text-red-700 rounded-lg text-sm font-semibold hover:bg-red-100 disabled:opacity-50 transition-colors"
              >
                Cancel Shipment
              </button>
            )}
          </div>

          {shipment.shipment_events && shipment.shipment_events.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[#e1ebe4]">
              <h5 className="text-[11px] font-bold text-[#52645a] uppercase tracking-wider mb-3">
                Courier Tracking Log
              </h5>
              <div className="space-y-3">
                {shipment.shipment_events.slice(0, 3).map((ev, i) => (
                  <div key={i} className="text-sm bg-[#f7faf8] p-3 rounded-lg border border-[#e1ebe4]">
                    <div className="flex justify-between items-start gap-2 mb-0.5">
                      <p className="font-semibold text-[#112018]">{ev.velocity_status}</p>
                      <p className="text-xs text-[#52645a] font-medium shrink-0">
                        {formatDateSafe(ev.event_time, 'dd MMM, hh:mm a')}
                      </p>
                    </div>
                    {(ev.message || ev.location) && (
                      <p className="text-[#52645a] text-xs leading-relaxed">
                        {[ev.location, ev.message].filter(Boolean).join(' — ')}
                      </p>
                    )}
                  </div>
                ))}
                {shipment.shipment_events.length > 3 && (
                  <p className="text-xs font-medium text-[#0a5a32] pt-1">
                    + {shipment.shipment_events.length - 3} older events synced
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
