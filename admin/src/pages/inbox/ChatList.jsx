import { useMemo, useState } from 'react';
import { Search, MessageSquare, Clock, AlertTriangle } from 'lucide-react';

function isSessionWindowOpen(chat) {
  const ts = chat?.last_inbound_at;
  if (!ts) return false;
  const elapsed = Date.now() - new Date(ts).getTime();
  return elapsed >= 0 && elapsed < 24 * 60 * 60 * 1000;
}

function formatChatTime(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const diffDays = Math.floor((now - date) / (1000 * 60 * 60 * 24));
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

function getInitials(name, phone) {
  const raw = (name || phone || '?').trim();
  if (!raw) return '?';
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return raw.slice(0, 2).toUpperCase();
}

const PRIORITY_BADGE = {
  Urgent: 'bg-red-50 text-red-700 border-red-200',
  High: 'bg-amber-50 text-amber-800 border-amber-200',
};

const FILTER_TABS = ['All', 'Unread', 'Open', 'Resolved'];

export default function ChatList({
  chats = [],
  activeChatId,
  onSelectChat,
  loading,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const counts = useMemo(() => {
    let unread = 0;
    let open = 0;
    let resolved = 0;
    for (const c of chats) {
      if ((c.unread_count || 0) > 0) unread += 1;
      if (c.status === 'New' || c.status === 'Open' || c.status === 'Waiting Customer') open += 1;
      if (c.status === 'Resolved') resolved += 1;
    }
    return { All: chats.length, Unread: unread, Open: open, Resolved: resolved };
  }, [chats]);

  const filteredChats = useMemo(() => {
    const searchLower = searchTerm.trim().toLowerCase();
    return chats.filter((chat) => {
      if (searchLower) {
        const tagText = [
          ...(chat.resolvedTags || []).map((t) => t.name || ''),
          ...(Array.isArray(chat.tags) ? chat.tags : []),
        ]
          .join(' ')
          .toLowerCase();

        const matchesSearch =
          (chat.display_name || '').toLowerCase().includes(searchLower) ||
          (chat.phone || '').toLowerCase().includes(searchLower) ||
          (chat.email || '').toLowerCase().includes(searchLower) ||
          (chat.last_message || '').toLowerCase().includes(searchLower) ||
          tagText.includes(searchLower);

        if (!matchesSearch) return false;
      }

      if (statusFilter === 'Unread') return (chat.unread_count || 0) > 0;
      if (statusFilter === 'Open') {
        return chat.status === 'New' || chat.status === 'Open' || chat.status === 'Waiting Customer';
      }
      if (statusFilter === 'Resolved') return chat.status === 'Resolved';
      return true;
    });
  }, [chats, searchTerm, statusFilter]);

  return (
    <aside className="w-[310px] lg:w-[340px] shrink-0 border-r border-[#e1ebe4] flex flex-col bg-[#f6f8f6] h-full">
      {/* Header + Search + Filter Pills */}
      <div className="p-3.5 border-b border-[#e1ebe4] bg-white space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-[#eaf3ee] border border-[#c8d8cd] text-[#0a5a32] flex items-center justify-center">
              <MessageSquare className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#112018] leading-tight">Omnichannel Inbox</h2>
              <p className="text-[11px] text-[#52645a]">
                {counts.Unread > 0 ? `${counts.Unread} unread` : `${chats.length} conversations`}
              </p>
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#c8d8cd]"
            title="Green dot indicates an active 24-hour Meta session window"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#0a5a32]" />
            24h Live
          </span>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#52645a]" />
          <input
            type="text"
            placeholder="Search name, phone, email, or tag..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="sw-input w-full pl-9 pr-3 py-1.5 text-xs"
          />
        </div>

        <div className="grid grid-cols-4 gap-1 bg-[#f6f8f6] p-1 rounded-lg border border-[#e1ebe4]">
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-1.5 py-1 rounded-md text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 ${
                  active
                    ? 'bg-white text-[#0a5a32] shadow-xs border border-[#e1ebe4]'
                    : 'text-[#52645a] hover:text-[#112018]'
                }`}
              >
                <span>{tab}</span>
                {tab === 'Unread' && counts.Unread > 0 && (
                  <span className="px-1 min-w-[16px] h-4 rounded-full bg-[#dc2626] text-white text-[10px] font-bold inline-flex items-center justify-center">
                    {counts.Unread > 99 ? '99+' : counts.Unread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#e1ebe4]">
        {loading && chats.length === 0 ? (
          <div className="flex items-center justify-center p-10">
            <div className="w-6 h-6 animate-spin rounded-full border-2 border-[#e1ebe4] border-t-[#0a5a32]" />
          </div>
        ) : filteredChats.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-8 text-center text-[#52645a]">
            <MessageSquare className="w-9 h-9 mb-2 stroke-1 text-[#c8d8cd]" />
            <p className="text-sm font-semibold text-[#112018]">No conversations found</p>
            <p className="text-xs mt-1">Adjust your search or status filter.</p>
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isSelected = activeChatId === chat.id;
            const hasUnread = (chat.unread_count || 0) > 0;
            const sessionOpen = isSessionWindowOpen(chat);
            const coloredTags =
              chat.resolvedTags && chat.resolvedTags.length > 0
                ? chat.resolvedTags
                : (chat.tags || []).map((name) => ({ id: name, name, color: '#0a5a32' }));

            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat)}
                className={`w-full text-left px-3.5 py-3 flex items-start gap-3 transition-colors relative ${
                  isSelected
                    ? 'bg-[#eaf3ee]/75 border-l-4 border-l-[#0a5a32]'
                    : 'bg-white hover:bg-[#f6f8f6]'
                }`}
              >
                {/* Avatar + 24h Window Dot + Unread Badge */}
                <div className="relative shrink-0 mt-0.5">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold border ${
                      isSelected
                        ? 'bg-[#0a5a32] text-white border-[#0a5a32]'
                        : 'bg-[#eaf3ee] text-[#0a5a32] border-[#c8d8cd]'
                    }`}
                  >
                    {getInitials(chat.display_name, chat.phone)}
                  </div>

                  {/* 24h window active dot */}
                  <span
                    title={sessionOpen ? '24h WhatsApp session open' : '24h WhatsApp session expired'}
                    className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${
                      sessionOpen ? 'bg-[#0a5a32]' : 'bg-slate-300'
                    }`}
                  />

                  {/* Unread badge */}
                  {hasUnread && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#dc2626] rounded-full flex items-center justify-center text-[10px] font-bold text-white border-2 border-white shadow-xs">
                      {chat.unread_count > 99 ? '99+' : chat.unread_count}
                    </span>
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-baseline gap-2">
                    <span
                      className={`text-sm truncate ${
                        hasUnread ? 'font-bold text-[#112018]' : 'font-semibold text-[#112018]'
                      }`}
                    >
                      {chat.display_name || chat.phone}
                    </span>
                    <span
                      className={`text-[10px] whitespace-nowrap shrink-0 ${
                        hasUnread ? 'text-[#0a5a32] font-bold' : 'text-[#52645a]'
                      }`}
                    >
                      {formatChatTime(chat.last_message_at)}
                    </span>
                  </div>

                  <p
                    className={`text-xs truncate mt-0.5 ${
                      hasUnread ? 'text-[#112018] font-medium' : 'text-[#52645a]'
                    }`}
                  >
                    {chat.last_message || 'No messages yet'}
                  </p>

                  {/* Colored Tag Dots + Status/Priority */}
                  <div className="flex items-center justify-between gap-1.5 mt-1.5">
                    <div className="flex items-center gap-1 min-w-0 overflow-hidden">
                      {coloredTags.slice(0, 3).map((tag, i) => (
                        <span
                          key={tag.id || `${tag.name}-${i}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium border bg-white truncate max-w-[82px]"
                          style={{
                            borderColor: `${tag.color || '#0a5a32'}44`,
                            color: '#112018',
                          }}
                          title={tag.name}
                        >
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: tag.color || '#0a5a32' }}
                          />
                          <span className="truncate">{tag.name}</span>
                        </span>
                      ))}
                      {coloredTags.length > 3 && (
                        <span className="text-[10px] font-semibold text-[#52645a]">
                          +{coloredTags.length - 3}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {chat.priority && PRIORITY_BADGE[chat.priority] && (
                        <span
                          className={`inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded border ${PRIORITY_BADGE[chat.priority]}`}
                        >
                          {chat.priority === 'Urgent' && <AlertTriangle className="w-2.5 h-2.5" />}
                          {chat.priority}
                        </span>
                      )}
                      {chat.status === 'Resolved' && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200">
                          Resolved
                        </span>
                      )}
                      {!sessionOpen && (
                        <Clock
                          className="w-3 h-3 text-amber-600 shrink-0"
                          title="24h Meta session expired (template required)"
                        />
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
