import { useState, useEffect, useCallback } from 'react';
import { Truck, KeyRound, Warehouse, Box, CheckCircle2, RefreshCw, Plus } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { apiClient } from '../lib/apiClient';
import PageHeader from '../components/ui/PageHeader';
import StatusBadge from '../components/ui/StatusBadge';

export default function ShippingSettings({ embedded = false }) {
  const [activeTab, setActiveTab] = useState('credentials');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Credentials State
  const [credentialStatus, setCredentialStatus] = useState(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Warehouses State
  const [warehouses, setWarehouses] = useState([]);
  const [warehouseForm, setWarehouseForm] = useState(null);
  const [syncingWarehouseId, setSyncingWarehouseId] = useState(null);

  // Dimension Presets State
  const [presets, setPresets] = useState([]);
  const [presetForm, setPresetForm] = useState(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      if (activeTab === 'credentials') {
        const res = await apiClient.get('/admin/shipping/credentials/status');
        setCredentialStatus(res?.data || res);
      } else if (activeTab === 'warehouses') {
        const res = await apiClient.get('/admin/shipping/warehouses');
        setWarehouses(Array.isArray(res?.data) ? res.data : []);
      } else if (activeTab === 'presets') {
        const res = await apiClient.get('/admin/shipping/dimension-presets');
        setPresets(Array.isArray(res?.data) ? res.data : []);
      }
    } catch (err) {
      setError(err.message || 'Failed to load shipping settings');
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) loadData();
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const handleSaveCredentials = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError('');
      setSuccessMsg('');
      await apiClient.post('/admin/shipping/credentials', { username, password });
      setUsername('');
      setPassword('');
      const msg = 'Velocity credentials saved and encrypted successfully.';
      setSuccessMsg(msg);
      toast.success(msg);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to save credentials.');
      toast.error(err.message || 'Failed to save credentials.');
    } finally {
      setLoading(false);
    }
  };

  const handleTestConnection = async () => {
    try {
      setLoading(true);
      setError('');
      setSuccessMsg('');
      const data = await apiClient.post('/admin/shipping/test-connection', {});
      if (data?.status === 'connected' || data?.success) {
        const msg = data.message || 'Successfully connected to Velocity API.';
        setSuccessMsg(msg);
        toast.success(msg);
      } else {
        const errMsg = data?.message || 'Connection test failed.';
        setError(errMsg);
        toast.error(errMsg);
      }
      loadData();
    } catch (err) {
      setError(err.message || 'Connection test failed.');
      toast.error(err.message || 'Connection test failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveWarehouse = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError('');
      setSuccessMsg('');
      const payload = {
        name: warehouseForm.name || '',
        pickup_location: warehouseForm.pickup_location || '',
        phone: warehouseForm.phone || '',
        email: warehouseForm.email || '',
        address: warehouseForm.address || '',
        city: warehouseForm.city || '',
        state: warehouseForm.state || '',
        pincode: warehouseForm.pincode || '',
        country: warehouseForm.country || 'India',
        is_default: Boolean(warehouseForm.is_default),
      };

      if (warehouseForm.id) {
        await apiClient.patch(`/admin/shipping/warehouses/${warehouseForm.id}`, payload);
      } else {
        await apiClient.post('/admin/shipping/warehouses', payload);
      }
      setWarehouseForm(null);
      setSuccessMsg('Warehouse saved.');
      toast.success('Warehouse saved');
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to save warehouse.');
      toast.error(err.message || 'Failed to save warehouse.');
    } finally {
      setLoading(false);
    }
  };

  const handleSyncWarehouse = async (warehouseId) => {
    try {
      setSyncingWarehouseId(warehouseId);
      setError('');
      setSuccessMsg('');
      const data = await apiClient.post(`/admin/shipping/warehouses/${warehouseId}/sync-velocity`, {});
      const velId = data?.velocity_warehouse_id || data?.data?.velocity_warehouse_id || 'Synced';
      const msg = `Warehouse synced to Velocity (ID: ${velId}).`;
      setSuccessMsg(msg);
      toast.success(msg);
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to sync warehouse to Velocity.');
      toast.error(err.message || 'Failed to sync warehouse.');
    } finally {
      setSyncingWarehouseId(null);
    }
  };

  const handleSavePreset = async (e) => {
    e.preventDefault();
    try {
      setLoading(true);
      setError('');
      setSuccessMsg('');
      const payload = {
        label: presetForm.label || '',
        sort_order: Number(presetForm.sort_order || 0),
        is_default: Boolean(presetForm.is_default),
        min_weight_kg: Number(presetForm.min_weight_kg || 0),
        max_weight_kg: Number(presetForm.max_weight_kg || 0),
        length_cm: Number(presetForm.length_cm || 0),
        breadth_cm: Number(presetForm.breadth_cm || 0),
        height_cm: Number(presetForm.height_cm || 0),
      };

      if (presetForm.id) {
        await apiClient.patch(`/admin/shipping/dimension-presets/${presetForm.id}`, payload);
      } else {
        await apiClient.post('/admin/shipping/dimension-presets', payload);
      }
      setPresetForm(null);
      setSuccessMsg('Package preset saved.');
      toast.success('Package preset saved');
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to save preset.');
      toast.error(err.message || 'Failed to save preset.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeletePreset = async (id) => {
    if (!confirm('Are you sure you want to delete this package preset?')) return;
    try {
      setLoading(true);
      await apiClient.delete(`/admin/shipping/dimension-presets/${id}`);
      setSuccessMsg('Preset deleted.');
      toast.success('Preset deleted');
      loadData();
    } catch (err) {
      setError(err.message || 'Failed to delete preset.');
      toast.error(err.message || 'Failed to delete preset.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {!embedded && (
        <PageHeader
          title="Shipping Settings (Velocity)"
          subtitle="Manage Velocity credentials, pickup warehouses, and package dimension presets."
          icon={Truck}
        />
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {successMsg && (
        <div className="bg-[#eaf3ee] border border-[#cbe0d3] text-[#0a5a32] px-4 py-3 rounded-xl text-sm font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { id: 'credentials', label: 'Credentials', icon: KeyRound },
          { id: 'warehouses', label: 'Warehouses', icon: Warehouse },
          { id: 'presets', label: 'Package Presets', icon: Box },
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#0a5a32] text-white border-[#0a5a32] shadow-sm'
                  : 'bg-white text-[#52645a] border-[#e1ebe4] hover:bg-[#eaf3ee] hover:text-[#0a5a32]'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* CREDENTIALS TAB */}
      {activeTab === 'credentials' && (
        <div className="sw-card p-6 max-w-2xl">
          <h2 className="text-lg font-bold text-[#112018] mb-1">Velocity Account Credentials</h2>
          <p className="text-sm text-[#52645a] mb-5">
            Credentials are AES-encrypted server-side and used to obtain short-lived auth tokens for AWB &amp; pickup sync.
          </p>

          {credentialStatus && credentialStatus.status !== 'not_configured' && (
            <div className="mb-6 p-4 bg-[#f6f8f6] rounded-xl border border-[#e1ebe4] space-y-2.5">
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-[#52645a]">Username (last 4):</span>
                <span className="text-sm font-mono bg-white px-2.5 py-1 border border-[#e1ebe4] rounded-md text-[#112018]">
                  {credentialStatus.key_masked}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium text-[#52645a]">Connection Status:</span>
                <span>
                  {credentialStatus.test_status === 'connected' && <StatusBadge tone="success" label="Connected" dot />}
                  {credentialStatus.test_status === 'invalid_key' && <StatusBadge tone="danger" label="Invalid Credentials" dot />}
                  {credentialStatus.test_status === 'error' && <StatusBadge tone="warning" label="Connection Error" dot />}
                  {!credentialStatus.test_status && <StatusBadge tone="neutral" label="Untested" dot />}
                </span>
              </div>
              {credentialStatus.last_tested_at && (
                <div className="text-xs text-[#52645a]">
                  Last tested: {new Date(credentialStatus.last_tested_at).toLocaleString()}
                </div>
              )}
              {credentialStatus.updated_by && (
                <div className="text-xs text-[#52645a]">Last updated by: {credentialStatus.updated_by}</div>
              )}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={loading}
                  className="sw-btn-secondary"
                >
                  <RefreshCw className={`w-4 h-4 text-[#0a5a32] ${loading ? 'animate-spin' : ''}`} />
                  {loading ? 'Testing…' : 'Test Connection'}
                </button>
              </div>
            </div>
          )}

          <form onSubmit={handleSaveCredentials} className="space-y-4">
            <div>
              <label className="block text-sm font-semibold text-[#112018] mb-1">
                Velocity Username (Phone Number)
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="sw-input block w-full px-3 py-2"
                placeholder="e.g. 9876543210"
                autoComplete="off"
              />
            </div>
            <div>
              <label className="block text-sm font-semibold text-[#112018] mb-1">Velocity Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="sw-input block w-full px-3 py-2"
                placeholder="Enter password"
                autoComplete="new-password"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !username || !password}
              className="sw-btn-primary w-full py-2.5"
            >
              {loading ? 'Saving…' : 'Save & Encrypt Credentials'}
            </button>
          </form>
        </div>
      )}

      {/* WAREHOUSES TAB */}
      {activeTab === 'warehouses' && (
        <div className="sw-card p-6">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div>
              <h2 className="text-lg font-bold text-[#112018]">Warehouses &amp; Pickup Locations</h2>
              <p className="text-xs text-[#52645a]">Configure origin pickup addresses and sync them to Velocity.</p>
            </div>
            <button
              type="button"
              onClick={() => setWarehouseForm({ country: 'India', is_default: warehouses.length === 0 })}
              className="sw-btn-primary"
            >
              <Plus className="w-4 h-4" />
              Add Warehouse
            </button>
          </div>

          {warehouseForm ? (
            <form
              onSubmit={handleSaveWarehouse}
              className="border border-[#e1ebe4] p-5 rounded-xl mb-6 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#f6f8f6]"
            >
              <div className="sm:col-span-2">
                <h3 className="font-bold text-[#112018]">{warehouseForm.id ? 'Edit' : 'Add'} Warehouse</h3>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Name</label>
                <input
                  required
                  value={warehouseForm.name || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, name: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Pickup Location (Alias)</label>
                <input
                  value={warehouseForm.pickup_location || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, pickup_location: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Phone</label>
                <input
                  value={warehouseForm.phone || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, phone: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Email</label>
                <input
                  type="email"
                  value={warehouseForm.email || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, email: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Address</label>
                <input
                  value={warehouseForm.address || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, address: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">City</label>
                <input
                  value={warehouseForm.city || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, city: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">State</label>
                <input
                  value={warehouseForm.state || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, state: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Pincode</label>
                <input
                  required
                  value={warehouseForm.pincode || ''}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, pincode: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2 flex items-center">
                <input
                  type="checkbox"
                  checked={warehouseForm.is_default || false}
                  onChange={(e) => setWarehouseForm({ ...warehouseForm, is_default: e.target.checked })}
                  className="mr-2 accent-[#0a5a32]"
                  id="is_default"
                />
                <label htmlFor="is_default" className="text-sm font-medium text-[#112018]">
                  Set as Default Warehouse
                </label>
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 mt-2">
                <button type="button" onClick={() => setWarehouseForm(null)} className="sw-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={loading} className="sw-btn-primary">
                  {loading ? 'Saving…' : 'Save Warehouse'}
                </button>
              </div>
            </form>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#e1ebe4]">
                <thead className="bg-[#f6f8f6]">
                  <tr>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Name</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">City / Pin</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Velocity ID</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Default</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold text-[#52645a] uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-[#e1ebe4]">
                  {warehouses.map((w) => (
                    <tr key={w.id} className="hover:bg-[#f6f8f6]/70">
                      <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-[#112018]">
                        {w.name}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#52645a]">
                        {[w.city, w.pincode].filter(Boolean).join(', ')}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#52645a]">
                        {w.velocity_warehouse_id ? (
                          <StatusBadge tone="brand" label={w.velocity_warehouse_id} />
                        ) : (
                          <span className="text-[#52645a]/70 italic">Not synced</span>
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm">
                        {w.is_default && <StatusBadge tone="success" label="Default" dot />}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-right text-sm font-semibold space-x-3">
                        <button
                          type="button"
                          onClick={() => setWarehouseForm(w)}
                          className="text-[#0a5a32] hover:text-[#084727]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSyncWarehouse(w.id)}
                          disabled={syncingWarehouseId === w.id}
                          className="text-sky-700 hover:text-sky-900 disabled:opacity-50"
                        >
                          {syncingWarehouseId === w.id ? 'Syncing…' : 'Sync to Velocity'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {warehouses.length === 0 && (
                    <tr>
                      <td colSpan="5" className="px-6 py-8 text-center text-sm text-[#52645a]">
                        {loading ? 'Loading warehouses…' : 'No warehouses configured.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* PRESETS TAB */}
      {activeTab === 'presets' && (
        <div className="sw-card p-6">
          <div className="flex flex-wrap justify-between items-center gap-3 mb-4">
            <div>
              <h2 className="text-lg font-bold text-[#112018]">Package Dimension Presets</h2>
              <p className="text-xs text-[#52645a]">Auto-applied by order weight during 1-click shipping.</p>
            </div>
            <button type="button" onClick={() => setPresetForm({ sort_order: presets.length })} className="sw-btn-primary">
              <Plus className="w-4 h-4" />
              Add Preset
            </button>
          </div>

          {presetForm ? (
            <form
              onSubmit={handleSavePreset}
              className="border border-[#e1ebe4] p-5 rounded-xl mb-6 grid grid-cols-2 md:grid-cols-4 gap-4 bg-[#f6f8f6]"
            >
              <div className="col-span-full">
                <h3 className="font-bold text-[#112018]">{presetForm.id ? 'Edit' : 'Add'} Preset</h3>
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-[#52645a] mb-1">
                  Label (e.g. 0 to 0.5 kg)
                </label>
                <input
                  required
                  value={presetForm.label || ''}
                  onChange={(e) => setPresetForm({ ...presetForm, label: e.target.value })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Sort Order</label>
                <input
                  type="number"
                  required
                  value={presetForm.sort_order ?? 0}
                  onChange={(e) => setPresetForm({ ...presetForm, sort_order: parseInt(e.target.value, 10) || 0 })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  type="checkbox"
                  checked={presetForm.is_default || false}
                  onChange={(e) => setPresetForm({ ...presetForm, is_default: e.target.checked })}
                  className="accent-[#0a5a32]"
                  id="preset_default"
                />
                <label htmlFor="preset_default" className="text-sm font-medium text-[#112018]">
                  Default?
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Min Wt (kg)</label>
                <input
                  type="number"
                  step="0.001"
                  required
                  value={presetForm.min_weight_kg ?? ''}
                  onChange={(e) => setPresetForm({ ...presetForm, min_weight_kg: parseFloat(e.target.value) })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Max Wt (kg)</label>
                <input
                  type="number"
                  step="0.001"
                  required
                  value={presetForm.max_weight_kg ?? ''}
                  onChange={(e) => setPresetForm({ ...presetForm, max_weight_kg: parseFloat(e.target.value) })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Length (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={presetForm.length_cm ?? ''}
                  onChange={(e) => setPresetForm({ ...presetForm, length_cm: parseFloat(e.target.value) })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Breadth (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={presetForm.breadth_cm ?? ''}
                  onChange={(e) => setPresetForm({ ...presetForm, breadth_cm: parseFloat(e.target.value) })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#52645a] mb-1">Height (cm)</label>
                <input
                  type="number"
                  step="0.1"
                  required
                  value={presetForm.height_cm ?? ''}
                  onChange={(e) => setPresetForm({ ...presetForm, height_cm: parseFloat(e.target.value) })}
                  className="sw-input block w-full px-3 py-2"
                />
              </div>

              <div className="col-span-full flex justify-end gap-2 mt-2">
                <button type="button" onClick={() => setPresetForm(null)} className="sw-btn-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={loading} className="sw-btn-primary">
                  {loading ? 'Saving…' : 'Save Preset'}
                </button>
              </div>
            </form>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#e1ebe4]">
                <thead className="bg-[#f6f8f6]">
                  <tr>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Order</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Label</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Weight Range</th>
                    <th className="px-5 py-3 text-left text-xs font-semibold text-[#52645a] uppercase">Dimensions (L×B×H)</th>
                    <th className="px-5 py-3 text-right text-xs font-semibold text-[#52645a] uppercase">Action</th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-[#e1ebe4]">
                  {presets.map((p) => (
                    <tr key={p.id} className="hover:bg-[#f6f8f6]/70">
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#52645a]">{p.sort_order}</td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm font-semibold text-[#112018]">
                        {p.label}
                        {p.is_default && (
                          <span className="ml-2">
                            <StatusBadge tone="brand" label="Default" />
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#52645a]">
                        {p.min_weight_kg} – {p.max_weight_kg} kg
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-sm text-[#52645a]">
                        {p.length_cm} × {p.breadth_cm} × {p.height_cm} cm
                      </td>
                      <td className="px-5 py-4 whitespace-nowrap text-right text-sm font-semibold space-x-3">
                        <button
                          type="button"
                          onClick={() => setPresetForm(p)}
                          className="text-[#0a5a32] hover:text-[#084727]"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePreset(p.id)}
                          className="text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {presets.length === 0 && (
                    <tr>
                      <td colSpan="5" className="px-6 py-8 text-center text-sm text-[#52645a]">
                        {loading ? 'Loading presets…' : 'No package presets configured.'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
