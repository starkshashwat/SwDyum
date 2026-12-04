import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { NavLink, Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabase';
import { formatINR, shortId, timeAgo } from '../lib/orderUtils';
import {
  LayoutDashboard,
  Package,
  Tags,
  ShoppingCart,
  Users,
  Settings,
  LogOut,
  Menu,
  X,
  ClipboardList,
  Star,
  Tag,
  FileText,
  Mail,
  Truck,
  Zap,
  Megaphone,
  MessageSquare,
  ChevronRight,
  ChevronDown,
  Leaf,
  ExternalLink,
  Search,
  ArrowRight,
  ShieldCheck,
  Plus,
} from 'lucide-react';

const STOREFRONT_URL =
  import.meta.env.VITE_STOREFRONT_URL ||
  (import.meta.env.DEV ? 'http://localhost:8443' : 'https://swadyum.store');

const NAV_GROUPS = [
  {
    id: 'command',
    label: 'Command Center',
    items: [
      { name: 'Dashboard', path: '/dashboard', icon: LayoutDashboard, keywords: 'overview analytics home' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales & Fulfillment',
    items: [
      { name: 'Orders', path: '/orders', icon: ShoppingCart, badgeKey: 'readyToPack', keywords: 'fulfillment pack ship' },
      { name: 'Shipping', path: '/shipping', icon: Truck, keywords: 'velocity awb warehouse courier' },
      { name: 'Invoices', path: '/invoices', icon: FileText, keywords: 'gst tax billing pdf' },
    ],
  },
  {
    id: 'crm',
    label: 'CRM & Inbox',
    items: [
      { name: 'Inbox', path: '/inbox', icon: Mail, badgeKey: 'unreadChats', keywords: 'whatsapp chat messages' },
      { name: 'Contacts & Tags', path: '/customers', icon: Users, keywords: 'customers crm segments' },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing & Automation',
    items: [
      { name: 'Workflows', path: '/workflows', icon: Zap, keywords: 'automations triggers flows' },
      { name: 'Campaigns', path: '/campaigns', icon: Megaphone, keywords: 'broadcast whatsapp email' },
      { name: 'Templates', path: '/templates', icon: MessageSquare, keywords: 'whatsapp email templates' },
      { name: 'Coupons', path: '/coupons', icon: Tag, keywords: 'discounts promo codes' },
      { name: 'Reviews', path: '/reviews', icon: Star, keywords: 'ratings ugc testimonials' },
    ],
  },
  {
    id: 'catalog',
    label: 'Catalog & Control',
    items: [
      { name: 'Products', path: '/products', icon: Package, keywords: 'pickles jars sku catalog' },
      { name: 'Categories', path: '/categories', icon: Tags, keywords: 'collections storefront' },
      { name: 'Inventory', path: '/inventory', icon: ClipboardList, keywords: 'stock variants low' },
      { name: 'Settings', path: '/settings', icon: Settings, keywords: 'gst vault mfa security audit' },
    ],
  },
];

const QUICK_ACTIONS = [
  { id: 'act-pack', label: 'Open Ready-to-Pack Orders', subtitle: 'Filter Paid orders needing AWB', to: '/orders?queue=needs_action', icon: ShoppingCart },
  { id: 'act-inbox', label: 'Check Unread WhatsApp Chats', subtitle: 'Respond within 24h window', to: '/inbox', icon: Mail },
  { id: 'act-new-product', label: 'Add New Product', subtitle: 'Create a new pickle jar SKU', to: '/products/new', icon: Plus },
  { id: 'act-inventory', label: 'Review Low Stock Inventory', subtitle: 'Update variant stock levels', to: '/inventory', icon: ClipboardList },
  { id: 'act-invoices', label: 'Generate GST Invoices', subtitle: 'Check missing paid invoices', to: '/invoices', icon: FileText },
];

function getBreadcrumb(pathname) {
  if (pathname.startsWith('/products/new')) return { group: 'Catalog & Control', title: 'New Product' };
  if (pathname.startsWith('/products/')) return { group: 'Catalog & Control', title: 'Edit Product' };
  if (pathname.startsWith('/categories/new')) return { group: 'Catalog & Control', title: 'New Category' };
  if (pathname.startsWith('/categories/')) return { group: 'Catalog & Control', title: 'Edit Category' };
  if (pathname.startsWith('/customers/')) return { group: 'CRM & Inbox', title: 'Contact Details' };
  if (pathname.startsWith('/automations/')) return { group: 'Marketing & Automation', title: 'Workflow Editor' };
  if (pathname.startsWith('/notifications')) return { group: 'Marketing & Automation', title: 'Notifications & Alerts' };
  if (pathname.startsWith('/orders/')) return { group: 'Sales & Fulfillment', title: 'Order Details' };

  for (const group of NAV_GROUPS) {
    const match = group.items.find(
      (item) => pathname === item.path || pathname.startsWith(`${item.path}/`)
    );
    if (match) {
      return { group: group.label, title: match.name };
    }
  }
  return { group: 'Swadyum OS', title: 'Admin Console' };
}

export default function AdminLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [badges, setBadges] = useState({ readyToPack: 0, unreadChats: 0 });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [recentOrders, setRecentOrders] = useState([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const paletteInputRef = useRef(null);

  const navigate = useNavigate();
  const location = useLocation();
  const { logout, profile, role } = useAuth();

  const fetchLiveCounts = useCallback(async () => {
    try {
      const [ordersRes, chatsRes] = await Promise.all([
        supabase.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'Paid'),
        supabase.from('whatsapp_chats').select('unread_count').gt('unread_count', 0),
      ]);

      const readyToPack = !ordersRes.error && typeof ordersRes.count === 'number' ? ordersRes.count : 0;
      const unreadChats =
        !chatsRes.error && Array.isArray(chatsRes.data)
          ? chatsRes.data.reduce((sum, row) => sum + Number(row.unread_count || 0), 0)
          : 0;

      setBadges({ readyToPack, unreadChats });
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer;

    Promise.resolve().then(() => {
      if (!cancelled) fetchLiveCounts();
    });

    const debouncedRefresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!cancelled) fetchLiveCounts();
      }, 600);
    };

    const channel = supabase
      .channel('admin-layout-live-badges')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, debouncedRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'whatsapp_chats' }, debouncedRefresh)
      .subscribe();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [fetchLiveCounts]);

  const loadPaletteOrders = useCallback(async (search = '') => {
    setLoadingOrders(true);
    try {
      let query = supabase
        .from('orders')
        .select('id, customer_name, customer_phone, total, status, created_at')
        .order('created_at', { ascending: false })
        .limit(8);

      const clean = search.trim().replace(/[,()%#]/g, '');
      if (clean) {
        query = query.or(
          `id.ilike.%${clean}%,customer_name.ilike.%${clean}%,customer_phone.ilike.%${clean}%,tracking_number.ilike.%${clean}%`
        );
      }
      const { data } = await query;
      setRecentOrders(data || []);
    } catch {
      setRecentOrders([]);
    } finally {
      setLoadingOrders(false);
    }
  }, []);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => {
          const next = !prev;
          if (next) {
            setPaletteQuery('');
            setActiveIdx(0);
          }
          return next;
        });
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen) return undefined;
    const t = setTimeout(() => {
      paletteInputRef.current?.focus();
      loadPaletteOrders(paletteQuery);
    }, 120);
    return () => clearTimeout(t);
  }, [paletteOpen, paletteQuery, loadPaletteOrders]);

  const allPages = useMemo(
    () =>
      NAV_GROUPS.flatMap((g) =>
        g.items.map((item) => ({
          ...item,
          group: g.label,
        }))
      ),
    []
  );

  const filteredPages = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return allPages;
    return allPages.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        (p.keywords || '').toLowerCase().includes(q)
    );
  }, [allPages, paletteQuery]);

  const filteredActions = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return QUICK_ACTIONS;
    return QUICK_ACTIONS.filter(
      (a) => a.label.toLowerCase().includes(q) || a.subtitle.toLowerCase().includes(q)
    );
  }, [paletteQuery]);

  const paletteItems = useMemo(() => {
    const items = [];
    for (const p of filteredPages.slice(0, 8)) {
      items.push({
        key: `page-${p.path}`,
        type: 'page',
        label: p.name,
        subtitle: p.group,
        icon: p.icon,
        to: p.path,
      });
    }
    for (const o of recentOrders.slice(0, 6)) {
      items.push({
        key: `order-${o.id}`,
        type: 'order',
        label: `Order #${shortId(o.id)} · ${o.customer_name || 'Guest'}`,
        subtitle: `${o.status} · ${formatINR(o.total)} · ${timeAgo(o.created_at)}`,
        icon: ShoppingCart,
        to: `/orders?order=${o.id}`,
      });
    }
    for (const a of filteredActions.slice(0, 5)) {
      items.push({
        key: a.id,
        type: 'action',
        label: a.label,
        subtitle: a.subtitle,
        icon: a.icon,
        to: a.to,
      });
    }
    return items;
  }, [filteredPages, recentOrders, filteredActions]);

  const openPalette = () => {
    setPaletteQuery('');
    setActiveIdx(0);
    setPaletteOpen(true);
  };

  const handleSelectPaletteItem = (item) => {
    if (!item) return;
    setPaletteOpen(false);
    navigate(item.to);
  };

  const handlePaletteKeyDown = (e) => {
    if (paletteItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % paletteItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + paletteItems.length) % paletteItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      handleSelectPaletteItem(paletteItems[activeIdx] || paletteItems[0]);
    }
  };

  const toggleGroup = (groupId) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const { group, title } = getBreadcrumb(location.pathname);
  const displayName = profile?.name || profile?.email || 'Admin';
  const avatarInitial = displayName.charAt(0).toUpperCase();
  const isSuperAdmin = (role || '').toLowerCase().includes('super');

  return (
    <div className="h-screen bg-[#f6f8f6] text-[#112018] flex overflow-hidden">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-[#112018]/40 backdrop-blur-[1px] lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* 5-Group Collapsible Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 bg-white border-r border-[#e1ebe4] flex flex-col transform transition-transform duration-300 ease-in-out lg:translate-x-0 lg:static lg:inset-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-4 border-b border-[#e1ebe4] flex items-center justify-between shrink-0">
          <Link
            to="/dashboard"
            onClick={() => setIsSidebarOpen(false)}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div className="w-9 h-9 rounded-xl bg-[#0a5a32] text-white flex items-center justify-center shadow-sm shrink-0">
              <Leaf className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-base font-bold text-[#112018] leading-tight tracking-tight truncate">
                Swadyum OS
              </p>
              <p className="text-[11px] font-medium text-[#52645a] leading-tight truncate">
                D2C Command Center
              </p>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setIsSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#52645a] hover:bg-[#eaf3ee] hover:text-[#0a5a32]"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-3" aria-label="Main navigation">
          {NAV_GROUPS.map((navGroup) => {
            const isCollapsed = Boolean(collapsedGroups[navGroup.id]);
            const groupHasActive = navGroup.items.some(
              (item) => location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
            );

            return (
              <div key={navGroup.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(navGroup.id)}
                  aria-expanded={!isCollapsed}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-md text-[11px] font-bold uppercase tracking-wider text-[#52645a] hover:text-[#112018] hover:bg-[#f6f8f6] transition-colors"
                >
                  <span className={groupHasActive ? 'text-[#0a5a32]' : ''}>{navGroup.label}</span>
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5 text-[#52645a]" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-[#52645a]" />
                  )}
                </button>

                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {navGroup.items.map((item) => {
                      const badgeCount = item.badgeKey ? badges[item.badgeKey] || 0 : 0;
                      const badgeClass =
                        item.badgeKey === 'readyToPack'
                          ? 'bg-[#dc2626] text-white'
                          : 'bg-[#0a5a32] text-white';

                      return (
                        <NavLink
                          key={item.path}
                          to={item.path}
                          onClick={() => setIsSidebarOpen(false)}
                          className={({ isActive }) =>
                            `flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg transition-colors ${
                              isActive
                                ? 'bg-[#0a5a32] text-white shadow-sm'
                                : 'text-[#112018]/85 hover:bg-[#eaf3ee] hover:text-[#0a5a32]'
                            }`
                          }
                        >
                          {({ isActive }) => (
                            <>
                              <span className="flex items-center min-w-0">
                                <item.icon className="w-4 h-4 mr-2.5 shrink-0" />
                                <span className="truncate">{item.name}</span>
                              </span>
                              {badgeCount > 0 && (
                                <span
                                  className={`ml-2 px-1.5 py-0.5 min-w-[20px] text-center rounded-full text-[10px] font-bold tabular-nums leading-none ${
                                    isActive
                                      ? item.badgeKey === 'readyToPack'
                                        ? 'bg-[#dc2626] text-white'
                                        : 'bg-[#e8a83a] text-[#112018]'
                                      : badgeClass
                                  }`}
                                >
                                  {badgeCount > 99 ? '99+' : badgeCount}
                                </span>
                              )}
                            </>
                          )}
                        </NavLink>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Storefront Link + User Card + Sign Out */}
        <div className="shrink-0 border-t border-[#e1ebe4] p-3 bg-white space-y-2">
          <a
            href={STOREFRONT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold text-[#0a5a32] bg-[#eaf3ee]/70 border border-[#cbe0d3] hover:bg-[#eaf3ee] transition-colors"
          >
            <span className="flex items-center gap-2">
              <ExternalLink className="w-3.5 h-3.5" />
              View Storefront
            </span>
            <span className="text-[10px] text-[#52645a]">Live ↗</span>
          </a>

          <div className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4]">
            <div className="w-8 h-8 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center font-bold text-xs shrink-0">
              {avatarInitial}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-[#112018] truncate">{displayName}</p>
              <p className="text-[11px] text-[#52645a] truncate">{role || 'Admin'}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center w-full px-3 py-2 text-sm font-medium text-red-600 rounded-lg hover:bg-red-50 transition-colors"
          >
            <LogOut className="w-4 h-4 mr-2.5 shrink-0" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Command Bar */}
        <header className="h-16 px-4 lg:px-8 bg-white border-b border-[#e1ebe4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg text-[#52645a] hover:bg-[#eaf3ee] hover:text-[#0a5a32]"
              aria-label="Open sidebar"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-1.5 text-sm min-w-0">
              <span className="hidden sm:inline text-[#52645a] font-medium truncate">{group}</span>
              <ChevronRight className="hidden sm:inline w-4 h-4 text-[#52645a]/70 shrink-0" />
              <span className="font-semibold text-[#112018] truncate">{title}</span>
            </div>
          </div>

          {/* Command Palette Trigger */}
          <button
            type="button"
            onClick={openPalette}
            className="hidden sm:flex items-center justify-between gap-3 w-64 md:w-80 px-3 py-1.5 rounded-xl bg-[#f6f8f6] border border-[#e1ebe4] hover:border-[#0a5a32]/40 hover:bg-[#eaf3ee]/40 text-xs text-[#52645a] transition-colors"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-[#0a5a32] shrink-0" />
              <span className="truncate">Quick jump pages, orders, actions…</span>
            </span>
            <kbd className="px-1.5 py-0.5 text-[10px] font-bold bg-white border border-[#e1ebe4] rounded text-[#112018] shrink-0">
              ⌘K
            </kbd>
          </button>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openPalette}
              className="sm:hidden p-2 rounded-lg text-[#52645a] hover:bg-[#eaf3ee] hover:text-[#0a5a32]"
              aria-label="Quick search"
            >
              <Search className="w-4 h-4" />
            </button>

            <a
              href={STOREFRONT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#52645a] hover:text-[#0a5a32] hover:bg-[#f0f5f1] transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Storefront
            </a>

            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${
                isSuperAdmin
                  ? 'bg-[#fef6e7] text-[#92400e] border-[#fde68a]'
                  : 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {role || 'Admin'}
            </span>

            <div className="flex items-center gap-2 pl-1">
              <div className="w-8 h-8 rounded-full bg-[#eaf3ee] text-[#0a5a32] border border-[#cbe0d3] flex items-center justify-center font-bold text-xs">
                {avatarInitial}
              </div>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign Out"
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#52645a] hover:text-red-600 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Sign Out</span>
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 overflow-auto p-4 lg:p-8">
          <Outlet />
        </div>
      </main>

      {/* Cmd+K / Ctrl+K Quick Jump Command Palette */}
      {paletteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-[#112018]/45 backdrop-blur-[2px] sw-animate-fade"
          onClick={() => setPaletteOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Quick Jump Command Palette"
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl border border-[#e1ebe4] shadow-2xl overflow-hidden sw-animate-roll"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#e1ebe4]">
              <Search className="w-4 h-4 text-[#0a5a32] shrink-0" />
              <input
                ref={paletteInputRef}
                type="text"
                value={paletteQuery}
                onChange={(e) => {
                  setPaletteQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={handlePaletteKeyDown}
                placeholder="Search pages, recent orders (#ID, name, phone), or quick actions…"
                className="flex-1 bg-transparent text-sm text-[#112018] placeholder:text-[#7c8f83] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="px-2 py-0.5 text-[11px] font-semibold text-[#52645a] bg-[#f6f8f6] border border-[#e1ebe4] rounded"
              >
                ESC
              </button>
            </div>

            <div className="max-h-[62vh] overflow-y-auto p-2 space-y-1">
              {paletteItems.length === 0 ? (
                <div className="py-10 text-center text-sm text-[#52645a]">
                  {loadingOrders ? 'Searching orders…' : 'No matching pages, orders, or actions.'}
                </div>
              ) : (
                paletteItems.map((item, idx) => {
                  const Icon = item.icon;
                  const isActive = idx === activeIdx;
                  const typePill =
                    item.type === 'order'
                      ? 'bg-[#fef6e7] text-[#92400e] border-[#fde68a]'
                      : item.type === 'action'
                        ? 'bg-[#eaf3ee] text-[#0a5a32] border-[#cbe0d3]'
                        : 'bg-[#f6f8f6] text-[#52645a] border-[#e1ebe4]';

                  return (
                    <button
                      key={item.key}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => handleSelectPaletteItem(item)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        isActive ? 'bg-[#eaf3ee] text-[#0a5a32]' : 'hover:bg-[#f6f8f6] text-[#112018]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                            isActive
                              ? 'bg-[#0a5a32] text-white border-[#0a5a32]'
                              : 'bg-[#f6f8f6] text-[#0a5a32] border-[#e1ebe4]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">{item.label}</p>
                          <p className="text-xs text-[#52645a] truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${typePill}`}>
                          {item.type}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#52645a]" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 bg-[#f6f8f6] border-t border-[#e1ebe4] flex items-center justify-between text-[11px] text-[#52645a]">
              <span>↑↓ Navigate · ↵ Open · Esc Close</span>
              <span>{loadingOrders ? 'Syncing orders…' : `${recentOrders.length} recent orders`}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
