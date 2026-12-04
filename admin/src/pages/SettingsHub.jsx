import { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Settings,
  Store,
  KeyRound,
  BellRing,
  Tag,
  ShieldCheck,
  Terminal,
  ShieldAlert,
} from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import { supabase } from '../lib/supabase';
import StoreBillingTab from './settings/StoreBillingTab';
import IntegrationsVaultTab from './settings/IntegrationsVaultTab';
import MandatoryAlertsTab from './settings/MandatoryAlertsTab';
import TagManagerTab from './settings/TagManagerTab';
import SecurityMfaAuditTab from './settings/SecurityMfaAuditTab';
import ApiKeysMcpTab from './settings/ApiKeysMcpTab';
import AccountDeletionList from './AccountDeletionList';

const VALID_TABS = new Set([
  'store',
  'integrations',
  'alerts',
  'tags',
  'security',
  'api-mcp',
  'deletions',
]);

export default function SettingsHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab = VALID_TABS.has(rawTab) ? rawTab : 'store';

  const [pendingDeletions, setPendingDeletions] = useState(0);

  const loadPendingDeletions = useCallback(async () => {
    try {
      const { count } = await supabase
        .from('account_deletion_requests')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'Pending');
      setPendingDeletions(count ?? 0);
    } catch {
      // Non-fatal if deletion requests table is restricted or offline
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPendingDeletions();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPendingDeletions]);

  const handleTabChange = (tabId) => {
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const tabs = [
    { id: 'store', label: 'Store & Billing', icon: Store },
    { id: 'integrations', label: 'Integrations Vault', icon: KeyRound },
    { id: 'alerts', label: 'Mandatory Alerts', icon: BellRing },
    { id: 'tags', label: 'Tag Manager', icon: Tag },
    { id: 'security', label: 'Security, 2FA & Audit', icon: ShieldCheck },
    { id: 'api-mcp', label: 'API Keys & MCP', icon: Terminal },
    {
      id: 'deletions',
      label: 'Data Deletions',
      icon: ShieldAlert,
      badge: pendingDeletions > 0 ? pendingDeletions : undefined,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        title="Settings Control Center"
        subtitle="Manage store GST & shipping rules, encrypted integration secrets, transactional alerts, tags, 2FA security, MCP API keys, and data deletions."
        icon={Settings}
      />

      <TabsBar tabs={tabs} activeTab={activeTab} onChange={handleTabChange} />

      <div>
        {activeTab === 'store' && <StoreBillingTab />}
        {activeTab === 'integrations' && <IntegrationsVaultTab />}
        {activeTab === 'alerts' && <MandatoryAlertsTab />}
        {activeTab === 'tags' && <TagManagerTab />}
        {activeTab === 'security' && <SecurityMfaAuditTab />}
        {activeTab === 'api-mcp' && <ApiKeysMcpTab />}
        {activeTab === 'deletions' && <AccountDeletionList embedded />}
      </div>
    </div>
  );
}
