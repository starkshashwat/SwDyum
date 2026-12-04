import { useSearchParams } from 'react-router-dom';
import { FileCode2, MessageSquare, Mail } from 'lucide-react';
import PageHeader from '../components/ui/PageHeader';
import WhatsAppTemplates from './WhatsAppTemplates';
import EmailTemplates from './EmailTemplates';

const VALID_CHANNELS = new Set(['whatsapp', 'email']);

export default function TemplatesHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawChannel = searchParams.get('channel');
  const activeChannel = VALID_CHANNELS.has(rawChannel) ? rawChannel : 'whatsapp';

  const handleChannelChange = (channel) => {
    const next = new URLSearchParams(searchParams);
    next.set('channel', channel);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-12">
      <PageHeader
        icon={FileCode2}
        title="Message Templates Hub"
        subtitle="Manage Meta-approved WhatsApp templates and build mobile-responsive Swadyum HTML emails with zero code."
        actions={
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
              Email Builder
            </button>
          </div>
        }
      />

      {activeChannel === 'whatsapp' ? (
        <WhatsAppTemplates embedded />
      ) : (
        <EmailTemplates embedded />
      )}
    </div>
  );
}
