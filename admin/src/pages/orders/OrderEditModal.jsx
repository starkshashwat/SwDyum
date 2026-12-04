import { useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { apiClient } from '../../lib/apiClient';
import { getCustomerInfo } from '../../lib/orderUtils';

export default function OrderEditModal({ order, onClose, onSave }) {
  const shipping = order?.shipping_address || order?.shipping_details || {};
  const customer = getCustomerInfo(order);

  const [name, setName] = useState(order?.customer_name || shipping.name || customer.name || '');
  const [phone, setPhone] = useState(order?.customer_phone || shipping.phone || customer.phone || '');
  const [email, setEmail] = useState(order?.customer_email || customer.email || '');
  const [address, setAddress] = useState(
    shipping.address ||
      [shipping.address_line1, shipping.address_line2, shipping.house_number, shipping.street]
        .filter(Boolean)
        .join(', ') ||
      ''
  );
  const [city, setCity] = useState(shipping.city || '');
  const [state, setState] = useState(shipping.state || '');
  const [pinCode, setPinCode] = useState(shipping.zip || shipping.pin_code || '');
  const [country, setCountry] = useState(shipping.country || 'India');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      setSaving(true);
      setError('');
      const addressObj = {
        name: name.trim(),
        address: address.trim(),
        address_line1: address.trim(),
        city: city.trim(),
        state: state.trim(),
        pin_code: pinCode.trim(),
        zip: pinCode.trim(),
        country: country.trim(),
        phone: phone.trim(),
      };

      const payload = {
        customer_name: name.trim(),
        customer_phone: phone.trim(),
        shipping_address: addressObj,
        shipping_details: addressObj,
        tracking_entry: {
          status: order.status || 'Updated',
          note: 'Customer & shipping details updated by admin',
        },
      };
      if (email.trim()) {
        payload.customer_email = email.trim();
      }

      await apiClient.patch(`/orders/${order.id}`, payload);
      toast.success('Customer & shipping details updated');
      if (onSave) onSave();
      onClose();
    } catch (err) {
      const msg = err.message || 'Failed to update order details.';
      setError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'sw-input w-full px-3 py-2';

  return (
    <div
      className="fixed inset-0 bg-[#112018]/45 backdrop-blur-[2px] z-[60] flex items-center justify-center p-4 sw-animate-fade"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Edit Customer & Shipping Address"
    >
      <div
        className="bg-white rounded-2xl shadow-xl max-w-lg w-full overflow-hidden border border-[#e1ebe4] sw-animate-roll"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-[#e1ebe4] flex justify-between items-center bg-[#f6f8f6]">
          <h3 className="font-semibold text-[#112018] text-base">Edit Customer & Shipping Address</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-[#52645a] hover:text-[#112018] p-1 rounded-lg hover:bg-[#eaf3ee] transition-colors"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 text-red-700 text-sm rounded-lg border border-red-200">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="col-span-2">
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Customer Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Phone Number</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Street Address</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
                className={inputClass}
                placeholder="House/Flat No, Street, Landmark"
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                required
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">State</label>
              <input
                type="text"
                value={state}
                onChange={(e) => setState(e.target.value)}
                required
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Pincode / ZIP</label>
              <input
                type="text"
                value={pinCode}
                onChange={(e) => setPinCode(e.target.value)}
                required
                maxLength={10}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-[#112018] text-xs font-semibold mb-1.5">Country</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                required
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-[#e1ebe4]">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="sw-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="sw-btn-primary"
            >
              {saving ? 'Saving…' : 'Save Address'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
