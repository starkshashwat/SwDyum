import { Link, useSearchParams } from 'react-router-dom';
import { BellRing, Zap, FileCode2, ScrollText, MessageSquare, Mail, Settings } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import TabsBar from '../components/ui/TabsBar';
import NotificationSettings from './NotificationSettings';
import AutomationsList from './AutomationsList';
import WhatsAppTemplates from './WhatsAppTemplates';
import EmailTemplates from './EmailTemplates';
import DeliveryLogsPanel from './notifications/DeliveryLogsPanel';

const VALID_TABS = new Set(['alerts', 'workflows', 'templates', 'logs']);
const VALID_CHANNELS = new Set(['whatsapp', 'email']);

const HUB_TABS = [
  { id: 'alerts', label: 'Mandatory Alerts', icon: BellRing },
  { id: 'workflows', label: 'Workflows', icon: Zap },
  { id: 'templates', label: 'Templates', icon: FileCode2 },
  { id: 'logs', label: 'Delivery Logs', icon: ScrollText },
];

export default function NotificationsHub() {
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab');
  const activeTab = VALID_TABS.has(rawTab) ? rawTab : 'alerts';

  const rawChannel = searchParams.get('channel');
  const activeChannel = VALID_CHANNELS.has(rawChannel) ? rawChannel : 'whatsapp';

  const handleTabChange = (tabId) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tabId);
    if (tabId === 'templates' && !VALID_CHANNELS.has(next.get('channel'))) {
      next.set('channel', 'whatsapp');
    }
    setSearchParams(next, { replace: true });
  };

  const handleChannelChange = (channel) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', 'templates');
    next.set('channel', channel);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        icon={BellRing}
        title="Notifications & Automations"
        subtitle="Configure transactional WhatsApp & Email alerts, multi-step customer workflows, message templates, and delivery logs."
        actions={
          <Link to="/settings?tab=integrations" className="sw-btn-secondary text-xs">
            <Settings className="w-3.5 h-3.5 text-[#0a5a32]" />
            Provider Vault
          </Link>
        }
      />

      <TabsBar tabs={HUB_TABS} activeTab={activeTab} onChange={handleTabChange} />

      <div>
        {activeTab === 'alerts' && <NotificationSettings embedded />}

        {activeTab === 'workflows' && <AutomationsList embedded />}

        {activeTab === 'templates' && (
          <div className="space-y-5">
            <div className="inline-flex items-center p-1 rounded-xl bg-[#eaf3ee] border border-[#d1e4d8]">
              <button
                type="button"
                onClick={() => handleChannelChange('whatsapp')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                  activeChannel === 'whatsapp'
                    ? 'bg-[#0a5a32] text-white shadow-sm'
                    : 'text-[#52645a] hover:text-[#112018]'
                }`}
              >
                <MessageSquare className="w-4 h-4" />
                WhatsApp (Meta)
              </button>
              <button
                type="button"
                onClick={() => handleChannelChange('email')}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                  activeChannel === 'email'
                    ? 'bg-[#0a5a32] text-white shadow-sm'
                    : 'text-[#52645a] hover:text-[#112018]'
                }`}
              >
                <Mail className="w-4 h-4" />
                Email (HTML)
              </button>
            </div>

            {activeChannel === 'whatsapp' ? (
              <WhatsAppTemplates embedded />
            ) : (
              <EmailTemplates embedded />
            )}
          </div>
        )}

        {activeTab === 'logs' && <DeliveryLogsPanel />}
      </div>
    </div>
  );
}
