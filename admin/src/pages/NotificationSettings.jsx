import { Link } from 'react-router-dom';
import { BellRing, ArrowUpRight } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import MandatoryAlertsTab from './settings/MandatoryAlertsTab';

/**
 * Bridge wrapper for legacy `/notification-settings` and the NotificationsHub `alerts` tab.
 * Delegates to the unified MandatoryAlertsTab (WhatsApp + Email transactional alerts matrix).
 */
export default function NotificationSettings({ embedded = false }) {
  if (embedded) {
    return <MandatoryAlertsTab />;
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        icon={BellRing}
        title="Mandatory Transactional Alerts"
        subtitle="Configure automated WhatsApp and Email lifecycle alerts for orders, payments, and deliveries."
        actions={
          <Link to="/settings?tab=alerts" className="sw-btn-secondary text-xs">
            Open in Settings Hub
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0a5a32]" />
          </Link>
        }
      />
      <MandatoryAlertsTab />
    </div>
  );
}
