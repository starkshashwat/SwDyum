import { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import DOMPurify from 'dompurify';
import { supabase } from '../../lib/supabase';
import {
  Send,
  User,
  Phone,
  Mail,
  Loader2,
  Image as ImageIcon,
  Video,
  Mic,
  FileText,
  Paperclip,
  Megaphone,
  X,
  MessageSquare,
  Check,
  CheckCheck,
  AlertCircle,
  Clock,
  ShieldCheck,
  Download,
  ExternalLink,
  Zap,
  MousePointerClick,
  Maximize2,
} from 'lucide-react';

const QUICK_REPLIES = [
  { label: 'Greeting', text: 'Namaste! Thank you for contacting Swadyum. How can we help you today?' },
  {
    label: 'Damaged Item Protocol',
    text: 'We are so sorry your pickle jar arrived damaged! Please share a photo of the jar and outer box, and we will ship a free replacement immediately.',
  },
  {
    label: 'Delivery Delay',
    text: 'We sincerely apologize for the delay in delivery. Let me check the live courier scan and update you right away.',
  },
  {
    label: 'Order Update',
    text: 'Your Bihari pickle order has been freshly packed and dispatched. Tracking details have been shared with you!',
  },
  {
    label: 'COD / Payment Help',
    text: 'If your payment was debited and order shows pending, please share your UPI/Razorpay reference ID — it auto-reconciles within minutes.',
  },
];

const MEDIA_OPTIONS = [
  { id: 'image', label: 'Image', accept: 'image/*', icon: ImageIcon, hint: 'JPG, PNG, WebP' },
  { id: 'video', label: 'Video', accept: 'video/mp4,video/webm', icon: Video, hint: 'MP4, WebM' },
  { id: 'audio', label: 'Audio / Voice', accept: 'audio/*', icon: Mic, hint: 'MP3, OGG, M4A' },
  { id: 'document', label: 'Document (PDF)', accept: 'application/pdf,.pdf', icon: FileText, hint: 'PDF files' },
];

function resolveMediaKind(msg) {
  const mime = (msg.media_mime || '').toLowerCase();
  const path = (msg.media_path || msg.media_filename || '').toLowerCase();
  const type = (msg.message_type || '').toLowerCase();

  if (type === 'image' || mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(path)) {
    return 'image';
  }
  if (type === 'video' || mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(path)) {
    return 'video';
  }
  if (type === 'audio' || mime.startsWith('audio/') || /\.(mp3|ogg|opus|wav|m4a|aac)$/i.test(path)) {
    return 'audio';
  }
  return 'document';
}

function WhatsAppMedia({ msg, onOpenLightbox }) {
  const path = msg.media_path;
  const externalUrl = msg.media_url;
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadUrl() {
      if (!path) {
        if (externalUrl) setUrl(externalUrl);
        return;
      }
      setFailed(false);
      const { data, error } = await supabase.storage.from('whatsapp_media').createSignedUrl(path, 3600);
      if (cancelled) return;
      if (error || !data?.signedUrl) {
        setFailed(true);
      } else {
        setUrl(data.signedUrl);
      }
    }
    loadUrl();
    return () => {
      cancelled = true;
    };
  }, [path, externalUrl]);

  const kind = resolveMediaKind(msg);
  const displayFilename =
    msg.media_filename || (path ? path.split('/').pop() : 'Attachment');

  if (failed) {
    return (
      <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>Unable to load private media ({displayFilename})</span>
      </div>
    );
  }

  if (!url) {
    return (
      <div className="flex items-center justify-center bg-[#f0f5f1] border border-[#e1ebe4] rounded-lg w-56 h-28">
        <Loader2 className="w-5 h-5 animate-spin text-[#0a5a32]" />
      </div>
    );
  }

  if (kind === 'image') {
    return (
      <div className="group relative inline-block">
        <button
          type="button"
          onClick={() => onOpenLightbox({ url, filename: displayFilename })}
          className="block rounded-lg overflow-hidden border border-[#e1ebe4] focus:outline-none"
          title="Click to zoom"
        >
          <img
            src={url}
            alt={displayFilename}
            className="max-w-full rounded-lg max-h-64 object-contain bg-black/5 cursor-pointer"
          />
          <span className="absolute top-2 right-2 p-1.5 rounded-full bg-black/55 text-white opacity-0 group-hover:opacity-100 transition-opacity">
            <Maximize2 className="w-3.5 h-3.5" />
          </span>
        </button>
      </div>
    );
  }

  if (kind === 'video') {
    return (
      <div className="rounded-lg overflow-hidden border border-[#e1ebe4] bg-black max-w-xs sm:max-w-sm">
        <video src={url} controls playsInline preload="metadata" className="w-full max-h-64" />
      </div>
    );
  }

  if (kind === 'audio') {
    return (
      <div className="flex flex-col gap-1.5 bg-[#f6f8f6] border border-[#e1ebe4] rounded-lg p-2.5 min-w-[230px]">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#52645a]">
          <Mic className="w-3.5 h-3.5 text-[#0a5a32]" />
          <span className="truncate">{displayFilename}</span>
        </div>
        <audio src={url} controls preload="metadata" className="w-full h-8" />
      </div>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="flex items-center justify-between gap-3 bg-[#f6f8f6] hover:bg-[#eaf3ee] border border-[#e1ebe4] rounded-lg px-3 py-2.5 transition-colors max-w-xs"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] text-[#0a5a32] border border-[#c8d8cd] flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#112018] truncate">{displayFilename}</p>
          <p className="text-[10px] text-[#52645a] uppercase">{msg.media_mime || 'Document'}</p>
        </div>
      </div>
      <Download className="w-4 h-4 text-[#0a5a32] shrink-0" />
    </a>
  );
}

function DeliveryTicks({ msg }) {
  const status = String(msg.status || 'sent').toLowerCase();
  if (status === 'failed' || status === 'bounced') {
    return (
      <span title={msg.error_message || 'Delivery failed'} className="inline-flex items-center text-red-600">
        <AlertCircle className="w-3.5 h-3.5" />
      </span>
    );
  }
  if (status === 'read' || msg.read_at) {
    return (
      <span
        title={msg.read_at ? `Read at ${new Date(msg.read_at).toLocaleTimeString()}` : 'Read'}
        className="inline-flex items-center text-sky-500"
      >
        <CheckCheck className="w-3.5 h-3.5" />
      </span>
    );
  }
  if (status === 'delivered' || msg.delivered_at) {
    return (
      <span
        title={msg.delivered_at ? `Delivered at ${new Date(msg.delivered_at).toLocaleTimeString()}` : 'Delivered'}
        className="inline-flex items-center text-[#52645a]"
      >
        <CheckCheck className="w-3.5 h-3.5" />
      </span>
    );
  }
  return (
    <span title="Sent" className="inline-flex items-center text-[#52645a]">
      <Check className="w-3.5 h-3.5" />
    </span>
  );
}

function formatRemainingWindow(ms) {
  if (ms <= 0) return '0m';
  const totalMinutes = Math.floor(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0) return `${hours}h ${mins}m left`;
  return `${mins}m left`;
}

export default function ChatWindow({
  activeChat,
  messages = [],
  emailLogs = [],
  emailTemplates = [],
  contactEmail = '',
  contactName = '',
  contactKey = '',
  latestOrder = null,
  channelFilter = 'all',
  onChannelFilterChange,
  onSendMessage,
  onSendMedia,
  onSendTemplate,
  onSendEmail,
  templates = [],
  loadingTemplates,
  sending,
  templateTriggerCounter = 0,
}) {
  const [composerTab, setComposerTab] = useState('whatsapp'); // 'whatsapp' | 'email'
  const [newMessage, setNewMessage] = useState('');
  const [stagedFile, setStagedFile] = useState(null);
  const [stagedKind, setStagedKind] = useState('image');
  const [showMediaMenu, setShowMediaMenu] = useState(false);
  const [showQuickReplies, setShowQuickReplies] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [templateVariables, setTemplateVariables] = useState({});
  const [lightboxMedia, setLightboxMedia] = useState(null);
  const [expandedEmailHtml, setExpandedEmailHtml] = useState(null);

  // Email composer state
  const [emailTo, setEmailTo] = useState('');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');

  // Live clock for 24h Meta session countdown
  const [nowTs, setNowTs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowTs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const [fileAccept, setFileAccept] = useState('image/*,video/mp4,video/webm,audio/*,application/pdf');

  // Sync email input & reset transient composer state when contact changes
  const activeChatId = activeChat?.id;
  const resolvedEmail = contactEmail || activeChat?.email || '';
  const [prevSyncKey, setPrevSyncKey] = useState(() => `${activeChatId || ''}:${resolvedEmail}`);
  const nextSyncKey = `${activeChatId || ''}:${resolvedEmail}`;
  if (prevSyncKey !== nextSyncKey) {
    setPrevSyncKey(nextSyncKey);
    setEmailTo(resolvedEmail);
    if (prevSyncKey.split(':')[0] !== String(activeChatId || '')) {
      setEmailSubject('');
      setEmailBody('');
      setStagedFile(null);
      setShowMediaMenu(false);
      setShowQuickReplies(false);
    }
  }

  // Allow external trigger (from CustomerContext) to open template modal
  const [prevTriggerCounter, setPrevTriggerCounter] = useState(templateTriggerCounter);
  if (prevTriggerCounter !== templateTriggerCounter) {
    setPrevTriggerCounter(templateTriggerCounter);
    if (templateTriggerCounter > 0) {
      setShowTemplateModal(true);
    }
  }

  // Close lightbox on Escape
  useEffect(() => {
    if (!lightboxMedia && !expandedEmailHtml) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setLightboxMedia(null);
        setExpandedEmailHtml(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxMedia, expandedEmailHtml]);

  // Compute 24-hour Meta session window
  const sessionInfo = useMemo(() => {
    let lastInbound = activeChat?.last_inbound_at || null;
    if (!lastInbound && messages.length > 0) {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].direction === 'inbound' && messages[i].created_at) {
          lastInbound = messages[i].created_at;
          break;
        }
      }
    }
    if (!lastInbound) {
      return { open: false, remainingMs: 0, lastInbound: null };
    }
    const expiresAt = new Date(lastInbound).getTime() + 24 * 60 * 60 * 1000;
    const remainingMs = expiresAt - nowTs;
    return {
      open: remainingMs > 0,
      remainingMs: Math.max(0, remainingMs),
      lastInbound,
    };
  }, [activeChat?.last_inbound_at, messages, nowTs]);

  // Unified omnichannel timeline (WhatsApp + Email)
  const timelineItems = useMemo(() => {
    const waItems =
      channelFilter === 'email'
        ? []
        : messages.map((m) => ({
            ...m,
            _channel: 'whatsapp',
            _ts: m.created_at,
          }));

    const emItems =
      channelFilter === 'whatsapp'
        ? []
        : emailLogs.map((e) => ({
            ...e,
            _channel: 'email',
            _ts: e.sent_at || e.created_at,
          }));

    return [...waItems, ...emItems].sort((a, b) => new Date(a._ts) - new Date(b._ts));
  }, [messages, emailLogs, channelFilter]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [timelineItems.length, activeChatId]);

  if (!activeChat) {
    return (
      <div className="flex-1 border-r border-[#e1ebe4] flex flex-col items-center justify-center p-8 text-center text-[#52645a] bg-white">
        <div className="w-16 h-16 rounded-2xl bg-[#eaf3ee] border border-[#c8d8cd] text-[#0a5a32] flex items-center justify-center mb-4">
          <MessageSquare className="w-8 h-8" />
        </div>
        <h3 className="font-bold text-lg text-[#112018]">Select a Conversation</h3>
        <p className="text-sm max-w-sm mt-1">
          Choose a WhatsApp thread from the left rail to inspect the 24h Meta window, reply with media or email, and manage CRM actions.
        </p>
      </div>
    );
  }

  const handleSubmitWhatsApp = async (e) => {
    e.preventDefault();
    if (sending || !sessionInfo.open) return;

    if (stagedFile) {
      await onSendMedia(stagedFile, newMessage.trim());
      setStagedFile(null);
      setNewMessage('');
      return;
    }

    if (!newMessage.trim()) return;
    await onSendMessage(newMessage.trim());
    setNewMessage('');
  };

  const handleSubmitEmail = async (e) => {
    e.preventDefault();
    if (sending || !emailTo.trim() || !emailSubject.trim() || !emailBody.trim()) return;
    const html = `<div style="font-family:sans-serif;line-height:1.6;color:#112018">${emailBody
      .trim()
      .split('\n')
      .map((line) => `<p style="margin:0 0 10px">${line.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`)
      .join('')}</div>`;
    const ok = await onSendEmail({
      to: emailTo.trim(),
      subject: emailSubject.trim(),
      text: emailBody.trim(),
      html,
    });
    if (ok) {
      setEmailSubject('');
      setEmailBody('');
    }
  };

  const handlePickMediaOption = (opt) => {
    setShowMediaMenu(false);
    setStagedKind(opt.id);
    setFileAccept(opt.accept);
    setTimeout(() => {
      fileInputRef.current?.click();
    }, 0);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStagedFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const executeSendTemplate = async () => {
    if (!selectedTemplate) return;
    await onSendTemplate(selectedTemplate, templateVariables);
    setShowTemplateModal(false);
    setSelectedTemplate(null);
    setTemplateVariables({});
  };

  const orderShortRef = latestOrder ? String(latestOrder.id).slice(0, 8).toUpperCase() : '';
  const trackingLinkVal = latestOrder?.tracking_number
    ? `https://swadyum.store/track?awb=${encodeURIComponent(latestOrder.tracking_number)}`
    : latestOrder
    ? `https://swadyum.store/orders/${latestOrder.id}`
    : 'https://swadyum.store';

  const resolvedDisplayName = contactName || activeChat.display_name || 'Customer';

  return (
    <div className="flex-1 min-w-0 flex flex-col bg-white border-r border-[#e1ebe4] h-full relative">
      {/* Chat Header */}
      <div className="px-4 py-3 border-b border-[#e1ebe4] flex flex-wrap items-center justify-between gap-3 bg-white z-10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#eaf3ee] border border-[#c8d8cd] text-[#0a5a32] flex items-center justify-center shrink-0">
            <User className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm text-[#112018] truncate">{resolvedDisplayName}</h3>
              {contactKey && (
                <Link
                  to={`/customers/${encodeURIComponent(contactKey)}`}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0a5a32] hover:underline shrink-0"
                  title="Open 360° Contact Dossier"
                >
                  Dossier <ExternalLink className="w-3 h-3" />
                </Link>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#52645a]">
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3 h-3" />
                {activeChat.phone}
              </span>
              {(contactEmail || activeChat.email) && (
                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                  <Mail className="w-3 h-3" />
                  {contactEmail || activeChat.email}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Omnichannel Timeline Filter Toggle */}
        <div className="flex items-center gap-1 bg-[#f6f8f6] p-1 rounded-lg border border-[#e1ebe4]">
          {[
            { id: 'all', label: 'All' },
            { id: 'whatsapp', label: 'WhatsApp' },
            { id: 'email', label: `Email${emailLogs.length ? ` (${emailLogs.length})` : ''}` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChannelFilterChange?.(tab.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                channelFilter === tab.id
                  ? 'bg-white text-[#0a5a32] shadow-xs border border-[#e1ebe4]'
                  : 'text-[#52645a] hover:text-[#112018]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Live 24-Hour Meta Session Window Banner */}
      {sessionInfo.open ? (
        <div className="px-4 py-2 bg-[#eaf3ee] border-b border-[#cbe0d3] flex items-center justify-between gap-2 text-xs text-[#0a5a32]">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Session Open: {formatRemainingWindow(sessionInfo.remainingMs)}</span>
          </div>
          <span className="text-[11px] text-[#0a5a32]/80 hidden sm:inline">
            24h Meta customer care window active
          </span>
        </div>
      ) : (
        <div className="px-4 py-2 bg-[#fef6e7] border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2 font-medium">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              24h Meta session expired — free-text WhatsApp replies are locked until customer replies.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowTemplateModal(true)}
            className="px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold text-[11px] inline-flex items-center gap-1 transition-colors shrink-0"
          >
            <Megaphone className="w-3 h-3" />
            Send Approved Template
          </button>
        </div>
      )}

      {/* Unified Omnichannel Messages Thread */}
      <div className="flex-1 px-4 py-5 overflow-y-auto bg-[#f6f8f6] space-y-3.5">
        {timelineItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-[#52645a] py-12">
            <MessageSquare className="w-10 h-10 mb-2 text-[#c8d8cd]" />
            <p className="text-sm font-semibold text-[#112018]">No messages in this view</p>
            <p className="text-xs mt-1">
              {channelFilter === 'email'
                ? 'No emails logged yet. Switch to the Email tab below to send one.'
                : 'Send an approved template or message to start the conversation.'}
            </p>
          </div>
        ) : (
          timelineItems.map((item) => {
            if (item._channel === 'email') {
              const rawHtml = item.body_html || item.html_content || item.metadata?.html || '';
              const safeHtml = rawHtml ? DOMPurify.sanitize(rawHtml) : '';
              const previewText =
                item.body_text ||
                item.message ||
                item.error_message ||
                (safeHtml ? safeHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '');

              return (
                <div key={`email-${item.id}`} className="flex justify-center">
                  <div className="w-full max-w-lg bg-white border border-[#e1ebe4] rounded-xl p-3.5 shadow-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-sky-50 border border-sky-200 text-sky-700 flex items-center justify-center shrink-0">
                          <Mail className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-xs font-bold text-[#112018] truncate">
                          {item.subject || item.template_name || 'Email Notification'}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                          item.status === 'Failed' || item.status === 'Bounced'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : item.status === 'Read' || item.status === 'Clicked'
                            ? 'bg-sky-50 text-sky-700 border-sky-200'
                            : 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                        }`}
                      >
                        {item.status || 'Sent'}
                      </span>
                    </div>

                    {previewText && (
                      <p className="text-xs text-[#52645a] line-clamp-3 whitespace-pre-wrap">{previewText}</p>
                    )}

                    <div className="flex items-center justify-between text-[10px] text-[#52645a] pt-1 border-t border-[#e1ebe4]">
                      <span>
                        {item.recipient_email ? `To: ${item.recipient_email} • ` : ''}
                        {new Date(item._ts).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                      {safeHtml && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedEmailHtml({
                              subject: item.subject || item.template_name || 'Email Preview',
                              html: safeHtml,
                            })
                          }
                          className="font-semibold text-[#0a5a32] hover:underline"
                        >
                          View Email HTML
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            }

            // WhatsApp bubble
            const isInbound = item.direction === 'inbound';
            const msgType = String(item.message_type || 'text').toLowerCase();
            const isInteractive = msgType === 'interactive' || msgType === 'button';
            const hasMedia = Boolean(item.media_path || item.media_url);
            const bodyText = item.caption || item.message || item.message_body || '';

            return (
              <div
                key={`wa-${item.id}`}
                className={`flex ${isInbound ? 'justify-start' : 'justify-end'}`}
              >
                <div
                  className={`max-w-[82%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-xs text-sm ${
                    isInbound
                      ? 'bg-white border border-[#e1ebe4] text-[#112018] rounded-tl-sm'
                      : 'bg-[#eaf3ee] border border-[#cbe0d3] text-[#112018] rounded-tr-sm'
                  }`}
                >
                  {hasMedia && (
                    <div className="mb-2">
                      <WhatsAppMedia msg={item} onOpenLightbox={setLightboxMedia} />
                    </div>
                  )}

                  {isInteractive ? (
                    <div className="bg-[#f6f8f6] border border-[#c8d8cd] rounded-xl px-3 py-2 mb-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0a5a32] mb-1">
                        <MousePointerClick className="w-3 h-3" />
                        {msgType === 'button' ? 'Button Reply' : 'Interactive Selection'}
                      </div>
                      <p className="text-sm font-semibold text-[#112018] whitespace-pre-wrap">
                        {bodyText || item.interactive_payload?.title || '[Interactive Reply]'}
                      </p>
                    </div>
                  ) : msgType === 'template' ? (
                    <div className="space-y-1">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#0a5a32] bg-white/80 px-2 py-0.5 rounded-full border border-[#cbe0d3]">
                        <Megaphone className="w-2.5 h-2.5" /> Template
                      </span>
                      {bodyText && (
                        <p className="leading-relaxed whitespace-pre-wrap text-[13px]">{bodyText}</p>
                      )}
                    </div>
                  ) : (
                    bodyText && (
                      <p className="leading-relaxed whitespace-pre-wrap text-[13.5px]">{bodyText}</p>
                    )
                  )}

                  <div className="flex items-center justify-end gap-1.5 mt-1 text-[10px] text-[#52645a]">
                    <span>
                      {new Date(item.created_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {!isInbound && <DeliveryTicks msg={item} />}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Composer Area */}
      <div className="bg-white border-t border-[#e1ebe4] p-3 relative space-y-2.5">
        {/* Composer Channel Switcher */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 bg-[#f6f8f6] p-0.5 rounded-lg border border-[#e1ebe4]">
            <button
              type="button"
              onClick={() => setComposerTab('whatsapp')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                composerTab === 'whatsapp'
                  ? 'bg-white text-[#0a5a32] shadow-xs border border-[#e1ebe4]'
                  : 'text-[#52645a] hover:text-[#112018]'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              WhatsApp
            </button>
            <button
              type="button"
              onClick={() => setComposerTab('email')}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                composerTab === 'email'
                  ? 'bg-white text-[#0a5a32] shadow-xs border border-[#e1ebe4]'
                  : 'text-[#52645a] hover:text-[#112018]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              Email Reply
            </button>
          </div>

          {composerTab === 'whatsapp' && (
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="text-xs font-semibold text-[#0a5a32] hover:bg-[#eaf3ee] px-2.5 py-1 rounded-lg border border-[#c8d8cd] inline-flex items-center gap-1.5 transition-colors"
            >
              <Megaphone className="w-3.5 h-3.5" />
              Templates
            </button>
          )}
        </div>

        {/* WhatsApp Composer */}
        {composerTab === 'whatsapp' ? (
          <div className="relative">
            {/* Quick Replies Drawer */}
            {showQuickReplies && sessionInfo.open && (
              <div className="absolute bottom-full left-0 mb-2 w-full bg-white border border-[#e1ebe4] rounded-xl shadow-lg z-20 max-h-56 overflow-y-auto">
                <div className="px-3 py-2 text-[11px] font-bold text-[#52645a] uppercase tracking-wider border-b border-[#e1ebe4] bg-[#f6f8f6] flex justify-between items-center">
                  <span className="flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-[#0a5a32]" /> Quick Replies
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQuickReplies(false)}
                    className="text-[#52645a] hover:text-[#112018]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {QUICK_REPLIES.map((qr, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setNewMessage(qr.text);
                      setShowQuickReplies(false);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-[#f6f8f6] text-xs border-b border-[#e1ebe4] last:border-b-0 transition-colors"
                  >
                    <div className="font-bold text-[#0a5a32]">{qr.label}</div>
                    <div className="text-[#52645a] truncate mt-0.5">{qr.text}</div>
                  </button>
                ))}
              </div>
            )}

            {/* Media Picker Menu */}
            {showMediaMenu && sessionInfo.open && (
              <div className="absolute bottom-full left-0 mb-2 w-60 bg-white border border-[#e1ebe4] rounded-xl shadow-lg z-20 p-1.5">
                <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#52645a]">
                  Attach Private Media
                </div>
                {MEDIA_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handlePickMediaOption(opt)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg hover:bg-[#eaf3ee] text-left transition-colors"
                    >
                      <div className="w-7 h-7 rounded-lg bg-[#f6f8f6] border border-[#e1ebe4] text-[#0a5a32] flex items-center justify-center shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#112018]">{opt.label}</p>
                        <p className="text-[10px] text-[#52645a]">{opt.hint}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Staged file preview pill */}
            {stagedFile && (
              <div className="mb-2 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#eaf3ee] border border-[#c8d8cd] text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Paperclip className="w-3.5 h-3.5 text-[#0a5a32] shrink-0" />
                  <span className="font-semibold text-[#112018] truncate">{stagedFile.name}</span>
                  <span className="text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-white text-[#0a5a32] border border-[#c8d8cd]">
                    {stagedKind}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setStagedFile(null)}
                  className="text-[#52645a] hover:text-red-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {!sessionInfo.open ? (
              <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4]">
                <p className="text-xs text-[#52645a]">
                  Free-text input is locked outside the 24h Meta window. Send an approved template or switch to Email Reply.
                </p>
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(true)}
                  className="sw-btn-primary text-xs py-1.5 px-3 shrink-0"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  Send Template
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleSubmitWhatsApp}
                className="flex gap-1.5 items-center bg-[#f6f8f6] border border-[#c8d8cd] rounded-xl px-2 py-1.5 focus-within:border-[#0a5a32] focus-within:bg-white transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowMediaMenu((v) => !v);
                    setShowQuickReplies(false);
                  }}
                  className={`p-2 rounded-lg transition-colors ${
                    showMediaMenu
                      ? 'bg-[#eaf3ee] text-[#0a5a32]'
                      : 'text-[#52645a] hover:text-[#0a5a32] hover:bg-[#eaf3ee]'
                  }`}
                  title="Attach Image, Video, Audio, or PDF"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  onChange={handleFileChange}
                  accept={fileAccept}
                />

                <button
                  type="button"
                  onClick={() => {
                    setShowQuickReplies((v) => !v);
                    setShowMediaMenu(false);
                  }}
                  className={`text-[11px] font-bold px-2 py-1 rounded-lg border transition-colors ${
                    showQuickReplies
                      ? 'bg-[#eaf3ee] border-[#0a5a32] text-[#0a5a32]'
                      : 'bg-white border-[#e1ebe4] text-[#52645a] hover:border-[#c8d8cd]'
                  }`}
                  title="Quick Replies"
                >
                  QR
                </button>

                <input
                  type="text"
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  onFocus={() => {
                    setShowQuickReplies(false);
                    setShowMediaMenu(false);
                  }}
                  placeholder={stagedFile ? 'Add an optional caption...' : 'Type a WhatsApp reply...'}
                  disabled={sending}
                  className="flex-1 px-2 py-1.5 bg-transparent text-sm text-[#112018] focus:outline-none disabled:opacity-50"
                />

                <button
                  type="submit"
                  disabled={sending || (!newMessage.trim() && !stagedFile)}
                  className="sw-btn-primary py-1.5 px-3 text-xs shrink-0"
                >
                  {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            )}
          </div>
        ) : (
          /* 1-Click Email Composer */
          <form onSubmit={handleSubmitEmail} className="space-y-2 bg-[#f6f8f6] border border-[#e1ebe4] rounded-xl p-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="Customer email address"
                className="sw-input px-3 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
                placeholder="Email subject..."
                className="sw-input px-3 py-1.5 text-xs"
              />
            </div>

            {emailTemplates.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  const tpl = emailTemplates.find((t) => String(t.id) === e.target.value);
                  if (!tpl) return;
                  setEmailSubject(tpl.subject || tpl.name);
                  const stripped = String(tpl.body_html || '')
                    .replace(/<[^>]+>/g, ' ')
                    .replace(/\s+/g, ' ')
                    .trim();
                  setEmailBody(stripped || tpl.preheader || '');
                }}
                className="sw-input w-full px-3 py-1.5 text-xs text-[#52645a]"
              >
                <option value="">Insert saved Email Template (optional)...</option>
                {emailTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} — {t.subject}
                  </option>
                ))}
              </select>
            )}

            <textarea
              required
              rows={3}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder={`Write an email to ${resolvedDisplayName}...`}
              className="sw-input w-full px-3 py-2 text-xs resize-none"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={sending || !emailTo.trim() || !emailSubject.trim() || !emailBody.trim()}
                className="sw-btn-primary text-xs py-1.5 px-4"
              >
                {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                Send Email
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Image Lightbox Modal */}
      {lightboxMedia && (
        <div
          className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4"
          onClick={() => setLightboxMedia(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between w-full text-white text-xs">
              <span className="truncate max-w-md font-medium">{lightboxMedia.filename}</span>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxMedia.url}
                  download={lightboxMedia.filename}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxMedia(null)}
                  className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <img
              src={lightboxMedia.url}
              alt={lightboxMedia.filename}
              className="max-h-[82vh] max-w-full rounded-xl object-contain shadow-2xl"
            />
          </div>
        </div>
      )}

      {/* Sandboxed Email HTML Preview Modal */}
      {expandedEmailHtml && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setExpandedEmailHtml(null)}
        >
          <div
            className="bg-white rounded-xl border border-[#e1ebe4] shadow-xl w-full max-w-2xl h-[75vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[#e1ebe4] flex items-center justify-between bg-[#f6f8f6]">
              <h3 className="font-bold text-sm text-[#112018] truncate">{expandedEmailHtml.subject}</h3>
              <button
                type="button"
                onClick={() => setExpandedEmailHtml(null)}
                className="text-[#52645a] hover:text-[#112018]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <iframe
              sandbox=""
              title={expandedEmailHtml.subject}
              srcDoc={expandedEmailHtml.html}
              className="flex-1 w-full bg-white border-0"
            />
          </div>
        </div>
      )}

      {/* WhatsApp Approved Template Modal with Variable Autofill */}
      {showTemplateModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#e1ebe4] shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-[#e1ebe4] bg-[#f6f8f6]">
              <div>
                <h2 className="text-lg font-bold text-[#112018]">Send Approved WhatsApp Template</h2>
                <p className="text-xs text-[#52645a]">
                  Works anytime — including outside the 24h Meta session window.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowTemplateModal(false);
                  setSelectedTemplate(null);
                }}
                className="text-[#52645a] hover:text-[#112018]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1">
              {!selectedTemplate ? (
                loadingTemplates ? (
                  <div className="flex justify-center p-10">
                    <Loader2 className="w-7 h-7 animate-spin text-[#0a5a32]" />
                  </div>
                ) : templates.length === 0 ? (
                  <p className="text-center text-sm text-[#52645a] py-8">
                    No approved Meta templates found.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {templates.map((t) => (
                      <button
                        key={t.id || t.name}
                        type="button"
                        onClick={() => {
                          setSelectedTemplate(t);
                          setTemplateVariables({});
                        }}
                        className="w-full text-left p-4 border border-[#e1ebe4] rounded-xl hover:border-[#0a5a32] hover:bg-[#eaf3ee]/40 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-bold text-sm text-[#112018]">{t.name}</h4>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3]">
                            {t.language || 'en'}
                          </span>
                        </div>
                        <p className="text-xs text-[#52645a] mt-1 line-clamp-2">
                          {t.components?.find((c) => c.type === 'BODY')?.text || t.body_text || ''}
                        </p>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-5">
                  <div>
                    <h4 className="font-bold text-sm text-[#112018] mb-2">
                      Preview: {selectedTemplate.name}
                    </h4>
                    <div className="p-4 bg-[#f6f8f6] border border-[#e1ebe4] rounded-xl text-sm text-[#112018] whitespace-pre-wrap">
                      {(() => {
                        let preview =
                          selectedTemplate.components?.find((c) => c.type === 'BODY')?.text ||
                          selectedTemplate.body_text ||
                          '';
                        Object.entries(templateVariables).forEach(([k, val]) => {
                          if (val) preview = preview.replaceAll(`{{${k}}}`, val);
                        });
                        return preview;
                      })()}
                    </div>
                  </div>

                  {(() => {
                    const bodyText =
                      selectedTemplate.components?.find((c) => c.type === 'BODY')?.text ||
                      selectedTemplate.body_text ||
                      '';
                    const matches = bodyText.match(/\{\{\d+\}\}/g) || [];
                    const uniqueVars = [...new Set(matches)].map((v) => v.replace(/[{}]/g, ''));

                    if (uniqueVars.length === 0) {
                      return (
                        <p className="text-xs text-[#52645a]">
                          No dynamic variables required for this template.
                        </p>
                      );
                    }

                    return (
                      <div className="space-y-4">
                        <h4 className="font-bold text-xs uppercase tracking-wider text-[#52645a]">
                          Template Variables & Autofill
                        </h4>
                        {uniqueVars.map((v) => (
                          <div key={v} className="space-y-1.5">
                            <label className="block text-xs font-semibold text-[#112018]">
                              Variable {`{{${v}}}`}
                            </label>
                            <input
                              type="text"
                              value={templateVariables[v] || ''}
                              onChange={(e) =>
                                setTemplateVariables((prev) => ({ ...prev, [v]: e.target.value }))
                              }
                              placeholder={`Enter value for {{${v}}}`}
                              className="sw-input w-full px-3 py-2 text-sm"
                            />
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setTemplateVariables((prev) => ({ ...prev, [v]: resolvedDisplayName }))
                                }
                                className="text-[11px] font-semibold bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] px-2.5 py-1 rounded-md hover:bg-[#dcecdf]"
                              >
                                Customer Name ({resolvedDisplayName})
                              </button>
                              {orderShortRef && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTemplateVariables((prev) => ({ ...prev, [v]: orderShortRef }))
                                  }
                                  className="text-[11px] font-semibold bg-[#f6f8f6] text-[#112018] border border-[#e1ebe4] px-2.5 py-1 rounded-md hover:bg-[#eaf3ee]"
                                >
                                  Order # ({orderShortRef})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setTemplateVariables((prev) => ({ ...prev, [v]: trackingLinkVal }))
                                }
                                className="text-[11px] font-semibold bg-[#f6f8f6] text-[#112018] border border-[#e1ebe4] px-2.5 py-1 rounded-md hover:bg-[#eaf3ee]"
                              >
                                Tracking Link
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setTemplateVariables((prev) => ({ ...prev, [v]: 'Swadyum' }))
                                }
                                className="text-[11px] font-semibold bg-[#f6f8f6] text-[#52645a] border border-[#e1ebe4] px-2.5 py-1 rounded-md hover:bg-[#eaf3ee]"
                              >
                                &apos;Swadyum&apos;
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-[#e1ebe4] flex justify-end gap-3 bg-[#f6f8f6]">
              <button
                type="button"
                onClick={() => {
                  if (selectedTemplate) setSelectedTemplate(null);
                  else setShowTemplateModal(false);
                }}
                className="sw-btn-secondary text-xs"
              >
                {selectedTemplate ? 'Back' : 'Cancel'}
              </button>
              {selectedTemplate && (
                <button
                  type="button"
                  onClick={executeSendTemplate}
                  disabled={sending}
                  className="sw-btn-primary text-xs"
                >
                  {sending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Send Template
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
