import { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { apiClient } from '../lib/apiClient';
import ChatList from './inbox/ChatList';
import ChatWindow from './inbox/ChatWindow';
import CustomerContext from './inbox/CustomerContext';

function normalizeDigits(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function phonesMatch(a, b) {
  const da = normalizeDigits(a);
  const db = normalizeDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 10 && db.length >= 10) {
    return da.slice(-10) === db.slice(-10);
  }
  return false;
}

function resolveMediaTypeFromFile(file) {
  const mime = String(file?.type || '').toLowerCase();
  const name = String(file?.name || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/i.test(name)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(name)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|ogg|opus|wav|m4a|aac)$/i.test(name)) return 'audio';
  return 'document';
}

export default function Inbox() {
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkPhone = searchParams.get('phone') || '';

  const [chats, setChats] = useState([]);
  const [messages, setMessages] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [activeChat, setActiveChat] = useState(null);
  const [channelFilter, setChannelFilter] = useState('all'); // 'all' | 'whatsapp' | 'email'
  const [templateTriggerCounter, setTemplateTriggerCounter] = useState(0);

  const [loadingChats, setLoadingChats] = useState(true);
  const [sending, setSending] = useState(false);

  // Templates & Tags
  const [templates, setTemplates] = useState([]);
  const [emailTemplates, setEmailTemplates] = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [availableTags, setAvailableTags] = useState([]);

  // Contact dossier summary for activeChat
  const [contactInfo, setContactInfo] = useState({
    contactKey: '',
    contactName: '',
    contactEmail: '',
    latestOrder: null,
    orders: [],
    ltv: 0,
    totalOrders: 0,
    source: 'WhatsApp',
    profile: null,
  });

  const deepLinkHandledRef = useRef('');

  const fetchAvailableTags = useCallback(async () => {
    try {
      const res = await apiClient.get('/settings/tags');
      setAvailableTags(res?.data || []);
      return res?.data || [];
    } catch {
      try {
        const { data } = await supabase
          .from('customer_tags')
          .select('id, name, color, description, category')
          .order('name', { ascending: true });
        setAvailableTags(data || []);
        return data || [];
      } catch {
        setAvailableTags([]);
        return [];
      }
    }
  }, []);

  const fetchChats = useCallback(async () => {
    setLoadingChats(true);
    try {
      const { data: chatRows, error } = await supabase
        .from('whatsapp_chats')
        .select('*')
        .order('last_message_at', { ascending: false, nullsFirst: false });
      if (error) throw error;

      const rows = chatRows || [];
      let tagMap = {};
      if (rows.length > 0) {
        try {
          const chatIds = rows.map((c) => String(c.id));
          const { data: tagAssignments } = await supabase
            .from('entity_tag_assignments')
            .select('entity_id, customer_tags(id, name, color)')
            .eq('entity_type', 'chat')
            .in('entity_id', chatIds);

          for (const row of tagAssignments || []) {
            if (!row.customer_tags) continue;
            if (!tagMap[row.entity_id]) tagMap[row.entity_id] = [];
            tagMap[row.entity_id].push(row.customer_tags);
          }
        } catch {
          // Graceful if entity_tag_assignments is not yet migrated
        }
      }

      const enriched = rows.map((c) => ({
        ...c,
        resolvedTags: tagMap[String(c.id)] || [],
      }));
      setChats(enriched);
      return enriched;
    } catch (err) {
      console.error('Error fetching chats:', err);
      return [];
    } finally {
      setLoadingChats(false);
    }
  }, []);

  const hydrateSignedUrls = useCallback(async (rows) => {
    const list = rows || [];
    const withPaths = list.filter((m) => m.media_path && !m.signed_url);
    if (withPaths.length === 0) return list;

    const urlEntries = await Promise.all(
      withPaths.map(async (m) => {
        try {
          const { data } = await supabase.storage
            .from('whatsapp_media')
            .createSignedUrl(m.media_path, 3600);
          return [m.id, data?.signedUrl || null];
        } catch {
          return [m.id, null];
        }
      })
    );
    const urlMap = new Map(urlEntries);
    return list.map((m) => (urlMap.has(m.id) ? { ...m, signed_url: urlMap.get(m.id) } : m));
  }, []);

  const fetchMessages = useCallback(
    async (chatId) => {
      if (!chatId) {
        setMessages([]);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('whatsapp_messages')
          .select('*')
          .eq('chat_id', chatId)
          .order('created_at', { ascending: true });
        if (error) throw error;
        const hydrated = await hydrateSignedUrls(data || []);
        setMessages(hydrated);
      } catch (err) {
        console.error('Error fetching messages:', err);
      }
    },
    [hydrateSignedUrls]
  );

  const fetchTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const [waResult, emailResult] = await Promise.allSettled([
        supabase.functions.invoke('whatsapp-templates', { method: 'GET' }),
        apiClient.get('/automations/config/templates', { channel: 'email' }).catch(async () => {
          const { data } = await supabase
            .from('email_templates')
            .select('*')
            .order('created_at', { ascending: false });
          return { data: data || [] };
        }),
      ]);

      if (waResult.status === 'fulfilled' && !waResult.value.error && waResult.value.data?.status === 'success') {
        setTemplates((waResult.value.data.data || []).filter((t) => t.status === 'APPROVED'));
      }
      if (emailResult.status === 'fulfilled') {
        setEmailTemplates(emailResult.value?.data || []);
      }
    } catch (err) {
      console.error('Failed to load templates:', err);
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const fetchContactAndEmailLogs = useCallback(async (chat) => {
    if (!chat) {
      setEmailLogs([]);
      setContactInfo({
        contactKey: '',
        contactName: '',
        contactEmail: '',
        latestOrder: null,
        orders: [],
        ltv: 0,
        totalOrders: 0,
        source: 'WhatsApp',
        profile: null,
      });
      return;
    }

    const cleanPhone = normalizeDigits(chat.phone);
    const tail10 = cleanPhone.length >= 10 ? cleanPhone.slice(-10) : cleanPhone;

    try {
      let profile = null;
      if (chat.customer_id) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .eq('id', chat.customer_id)
          .maybeSingle();
        profile = data || null;
      }
      if (!profile && tail10) {
        const { data } = await supabase
          .from('profiles')
          .select('*')
          .ilike('phone', `%${tail10}%`)
          .limit(1)
          .maybeSingle();
        profile = data || null;
      }

      const custId = profile?.id || chat.customer_id || null;
      let orders = [];
      if (custId) {
        const { data } = await supabase
          .from('orders')
          .select('id, total, status, payment_status, created_at, tracking_number, shipping_details')
          .eq('customer_id', custId)
          .order('created_at', { ascending: false })
          .limit(10);
        orders = data || [];
      } else if (tail10) {
        const { data } = await supabase
          .from('orders')
          .select('id, total, status, payment_status, created_at, tracking_number, shipping_details')
          .order('created_at', { ascending: false })
          .limit(80);
        orders = (data || []).filter((o) => {
          const shipPhone =
            o.shipping_details?.phone ||
            o.shipping_details?.mobile ||
            o.shipping_details?.contact ||
            '';
          return phonesMatch(shipPhone, tail10);
        });
      }

      const paidOrders = orders.filter(
        (o) => o.payment_status === 'Paid' || o.status === 'Paid' || o.status === 'Delivered' || o.status === 'Shipped' || o.status === 'Processing'
      );
      const ltv = paidOrders.reduce((sum, o) => sum + Number(o.total || 0), 0);

      const resolvedEmail =
        profile?.email ||
        chat.email ||
        orders.find((o) => o.shipping_details?.email)?.shipping_details?.email ||
        '';
      const resolvedName =
        profile?.name ||
        chat.display_name ||
        orders.find((o) => o.shipping_details?.name || o.shipping_details?.full_name)?.shipping_details?.name ||
        chat.phone;

      const key = custId || (chat.phone ? `phone:${cleanPhone}` : resolvedEmail ? `email:${resolvedEmail}` : '');
      const source = profile ? 'Registered' : orders.length > 0 ? 'Guest Order' : 'WhatsApp';

      setContactInfo({
        contactKey: key,
        contactName: resolvedName,
        contactEmail: resolvedEmail,
        latestOrder: orders[0] || null,
        orders,
        ltv,
        totalOrders: orders.length,
        source,
        profile,
      });

      // Fetch communication_logs (Email + WhatsApp automation logs)
      let commRows = [];
      if (custId) {
        const { data } = await supabase
          .from('communication_logs')
          .select('*')
          .eq('customer_id', custId)
          .order('sent_at', { ascending: true });
        commRows = data || [];
      } else if (resolvedEmail) {
        const { data } = await supabase
          .from('communication_logs')
          .select('*')
          .order('sent_at', { ascending: false })
          .limit(50);
        commRows = (data || [])
          .filter((r) => (r.recipient_email || '').toLowerCase() === resolvedEmail.toLowerCase())
          .reverse();
      }

      setEmailLogs(
        commRows.filter((r) => String(r.channel || '').toLowerCase() === 'email')
      );
    } catch (err) {
      console.error('Error fetching contact dossier/logs:', err);
    }
  }, []);

  const clearUnreadCount = useCallback(async (chatId) => {
    try {
      setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, unread_count: 0 } : c)));
      await supabase.from('whatsapp_chats').update({ unread_count: 0 }).eq('id', chatId);
    } catch (e) {
      console.error(e);
    }
  }, []);

  // Initialize chats, templates, tags and realtime chats subscription
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchChats();
        fetchTemplates();
        fetchAvailableTags();
      }
    });

    const chatsChannel = supabase
      .channel('whatsapp_chats_realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'whatsapp_chats' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            setChats((prev) => {
              if (prev.some((c) => c.id === payload.new.id)) return prev;
              return [{ ...payload.new, resolvedTags: [] }, ...prev].sort(
                (a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0)
              );
            });
          } else if (payload.eventType === 'UPDATE') {
            setChats((prev) =>
              prev
                .map((c) =>
                  c.id === payload.new.id
                    ? { ...payload.new, resolvedTags: c.resolvedTags || [] }
                    : c
                )
                .sort(
                  (a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0)
                )
            );
            setActiveChat((prev) =>
              prev?.id === payload.new.id
                ? { ...payload.new, resolvedTags: prev.resolvedTags || [] }
                : prev
            );
          }
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(chatsChannel);
    };
  }, [fetchChats, fetchTemplates, fetchAvailableTags]);

  // Deep-link ?phone= handler
  useEffect(() => {
    if (!deepLinkPhone || loadingChats) return;
    if (deepLinkHandledRef.current === deepLinkPhone) return;

    const match = chats.find((c) => phonesMatch(c.phone, deepLinkPhone));
    if (match) {
      deepLinkHandledRef.current = deepLinkPhone;
      Promise.resolve().then(() => {
        setActiveChat(match);
      });
      return;
    }

    // Create a new chat thread for this phone if none exists yet
    deepLinkHandledRef.current = deepLinkPhone;
    const clean = normalizeDigits(deepLinkPhone);
    const formattedPhone = clean.length === 10 ? `91${clean}` : clean || deepLinkPhone;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('whatsapp_chats')
          .upsert(
            {
              phone: formattedPhone,
              display_name: formattedPhone,
              status: 'New',
              priority: 'Normal',
            },
            { onConflict: 'phone' }
          )
          .select('*')
          .single();
        if (!error && data) {
          const enriched = { ...data, resolvedTags: [] };
          setChats((prev) =>
            prev.some((c) => c.id === data.id) ? prev : [enriched, ...prev]
          );
          setActiveChat(enriched);
        }
      } catch (err) {
        console.error('Could not open deep-linked chat:', err);
      }
    })();
  }, [deepLinkPhone, loadingChats, chats]);

  const activeChatId = activeChat?.id;
  const activeUnreadCount = activeChat?.unread_count || 0;

  // Subscribe to INSERT + UPDATE on whatsapp_messages for active chat + fetch contact context
  useEffect(() => {
    if (!activeChatId) return;

    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchMessages(activeChatId);
        fetchContactAndEmailLogs(activeChat);
      }
    });

    const messagesChannel = supabase
      .channel(`whatsapp_messages_${activeChatId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'whatsapp_messages',
          filter: `chat_id=eq.${activeChatId}`,
        },
        async (payload) => {
          const [hydrated] = await hydrateSignedUrls([payload.new]);
          setMessages((prev) => {
            if (prev.some((m) => m.id === hydrated.id)) return prev;
            return [...prev, hydrated];
          });
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'whatsapp_messages',
          filter: `chat_id=eq.${activeChatId}`,
        },
        async (payload) => {
          const [hydrated] = await hydrateSignedUrls([payload.new]);
          setMessages((prev) =>
            prev.map((m) => (m.id === hydrated.id ? { ...m, ...hydrated } : m))
          );
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(messagesChannel);
    };
  }, [activeChatId, activeChat, fetchMessages, fetchContactAndEmailLogs, hydrateSignedUrls]);

  // Clear unread count when a chat becomes active
  useEffect(() => {
    if (activeChatId && activeUnreadCount > 0) {
      Promise.resolve().then(() => clearUnreadCount(activeChatId));
    }
  }, [activeChatId, activeUnreadCount, clearUnreadCount]);

  const handleSelectChat = (chat) => {
    if (!chat) {
      setMessages([]);
      setEmailLogs([]);
    } else if (chat.phone) {
      setSearchParams({ phone: chat.phone }, { replace: true });
    }
    setActiveChat(chat);
  };

  // Outbound WhatsApp text
  const handleSendMessage = async (text) => {
    if (!activeChat || !text) return false;
    setSending(true);
    try {
      const { data, error } = await supabase.functions.invoke('send-whatsapp-message', {
        body: { phone: activeChat.phone, message: text, type: 'text' },
      });
      if (error) throw error;
      if (data?.status === 'error' || data?.error) {
        throw new Error(data.error || 'Failed to send message');
      }
      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
      return true;
    } catch (err) {
      console.error(err);
      toast.error('Failed to send message: ' + (err.message || 'Unknown error'));
      return false;
    } finally {
      setSending(false);
    }
  };

  // Outbound WhatsApp media to private whatsapp_media bucket
  const handleSendMedia = async (file, caption = '') => {
    if (!activeChat || !file) return false;
    setSending(true);
    try {
      const fileExt = (file.name.split('.').pop() || 'bin').toLowerCase();
      const fileName = `${Date.now()}-${Math.random().toString(36).slice(2)}.${fileExt}`;
      const filePath = `inbox/${activeChat.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('whatsapp_media')
        .upload(filePath, file, { contentType: file.type || 'application/octet-stream' });
      if (uploadError) throw uploadError;

      const { data: signedData, error: signedErr } = await supabase.storage
        .from('whatsapp_media')
        .createSignedUrl(filePath, 3600);
      if (signedErr || !signedData?.signedUrl) {
        throw signedErr || new Error('Could not generate signed media URL');
      }

      const type = resolveMediaTypeFromFile(file);
      const { error: sendError, data } = await supabase.functions.invoke('send-whatsapp-message', {
        body: {
          phone: activeChat.phone,
          type,
          mediaUrl: signedData.signedUrl,
          mediaPath: filePath,
          mediaMime: file.type || 'application/octet-stream',
          mediaFilename: file.name,
          caption: caption || '',
          message: caption || file.name,
        },
      });
      if (sendError) throw sendError;
      if (data?.status === 'error' || data?.error) {
        throw new Error(data.error || 'Failed to send media');
      }

      if (data?.message) {
        let savedMsg = data.message;
        // Backfill private media columns if older Edge Function did not persist them
        if (!savedMsg.media_path) {
          const patch = {
            media_path: filePath,
            media_mime: file.type || 'application/octet-stream',
            media_filename: file.name,
            ...(caption ? { caption } : {}),
          };
          const { data: updated } = await supabase
            .from('whatsapp_messages')
            .update(patch)
            .eq('id', savedMsg.id)
            .select('*')
            .maybeSingle();
          if (updated) savedMsg = updated;
          else savedMsg = { ...savedMsg, ...patch };
        }
        const [hydrated] = await hydrateSignedUrls([savedMsg]);
        setMessages((prev) =>
          prev.some((m) => m.id === hydrated.id) ? prev : [...prev, hydrated]
        );
      }
      toast.success('Media attachment sent');
      return true;
    } catch (err) {
      console.error(err);
      toast.error('Failed to send media: ' + (err.message || 'Unknown error'));
      return false;
    } finally {
      setSending(false);
    }
  };

  // Outbound Meta Template
  const handleSendTemplate = async (selectedTemplate, templateVariables = {}) => {
    if (!activeChat || !selectedTemplate) return false;
    setSending(true);
    try {
      const components = [];
      if (Object.keys(templateVariables).length > 0) {
        const parameters = Object.keys(templateVariables)
          .sort((a, b) => parseInt(a, 10) - parseInt(b, 10) || a.localeCompare(b))
          .map((k) => ({
            type: 'text',
            text: String(templateVariables[k] || ''),
          }));
        components.push({ type: 'body', parameters });
      }

      const templatePayload = {
        name: selectedTemplate.name,
        language: { code: selectedTemplate.language || 'en' },
        components: components.length > 0 ? components : undefined,
      };

      const { error, data } = await supabase.functions.invoke('send-whatsapp-message', {
        body: { phone: activeChat.phone, type: 'template', template: templatePayload },
      });
      if (error) throw error;
      if (data?.status === 'error' || data?.error) {
        throw new Error(data.error || 'Failed to send template');
      }

      if (data?.message) {
        setMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
      toast.success(`Template "${selectedTemplate.name}" sent`);
      return true;
    } catch (err) {
      console.error(err);
      toast.error('Failed to send template: ' + (err.message || 'Unknown error'));
      return false;
    } finally {
      setSending(false);
    }
  };

  // Outbound Email via backend
  const handleSendEmail = async ({ to, subject, text, html }) => {
    if (!activeChat) return false;
    setSending(true);
    try {
      const key = contactInfo.contactKey || `phone:${normalizeDigits(activeChat.phone)}`;
      let sent = false;
      try {
        await apiClient.post(`/contacts/${encodeURIComponent(key)}/email`, {
          to,
          subject,
          text,
          html,
          customer_id: contactInfo.profile?.id || activeChat.customer_id || null,
          phone: activeChat.phone,
        });
        sent = true;
      } catch (err) {
        if (err.status === 404) {
          await apiClient.post('/inbox/email', {
            to,
            subject,
            text,
            html,
            chat_id: activeChat.id,
            customer_id: contactInfo.profile?.id || activeChat.customer_id || null,
          });
          sent = true;
        } else {
          throw err;
        }
      }

      if (sent) {
        toast.success(`Email sent to ${to}`);
        await fetchContactAndEmailLogs(activeChat);
        return true;
      }
      return false;
    } catch (err) {
      const msg =
        err.status === 404
          ? 'Email send endpoint is not active on the backend yet.'
          : err.message || 'Failed to send email';
      toast.error(msg);
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleUpdateChat = (chatId, updates) => {
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, ...updates } : c)));
    if (activeChat?.id === chatId) {
      setActiveChat((prev) => (prev ? { ...prev, ...updates } : prev));
    }
  };

  return (
    <div className="flex h-[calc(100vh-7.5rem)] bg-white border border-[#e1ebe4] rounded-2xl overflow-hidden shadow-xs">
      <ChatList
        chats={chats}
        activeChatId={activeChat?.id}
        onSelectChat={handleSelectChat}
        loading={loadingChats}
      />
      <ChatWindow
        activeChat={activeChat}
        messages={messages}
        emailLogs={emailLogs}
        emailTemplates={emailTemplates}
        contactEmail={contactInfo.contactEmail}
        contactName={contactInfo.contactName}
        contactKey={contactInfo.contactKey}
        latestOrder={contactInfo.latestOrder}
        channelFilter={channelFilter}
        onChannelFilterChange={setChannelFilter}
        onSendMessage={handleSendMessage}
        onSendMedia={handleSendMedia}
        onSendTemplate={handleSendTemplate}
        onSendEmail={handleSendEmail}
        templates={templates}
        loadingTemplates={loadingTemplates}
        sending={sending}
        templateTriggerCounter={templateTriggerCounter}
      />
      <CustomerContext
        activeChat={activeChat}
        contactInfo={contactInfo}
        availableTags={availableTags}
        onRefreshTags={fetchAvailableTags}
        onUpdateChat={handleUpdateChat}
        onSendWhatsAppText={handleSendMessage}
        onSendEmail={handleSendEmail}
        onTriggerTemplate={() => setTemplateTriggerCounter((c) => c + 1)}
        sending={sending}
      />
    </div>
  );
}
