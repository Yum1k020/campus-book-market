import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, EmptyState, Icon, useToast } from './ui.jsx';
import { ApiError, request, session } from './lib.js';
import { AuthDialog, ApplyDialog, ConfirmDialog, ListingDialog } from './dialogs.jsx';
import { AdminPage, BrowsePage, OrdersPage, ShelfPage } from './pages.jsx';

const ROUTES = {
  '/': { label: '探索', en: 'Browse', icon: 'compass', no: '01' },
  '/orders': { label: '我的申請', en: 'Orders', icon: 'bag', auth: true, no: '02' },
  '/shelf': { label: '我的書架', en: 'Shelf', icon: 'shelf', auth: true, no: '03' },
  '/admin': { label: '管理中心', en: 'Admin', icon: 'shield', admin: true, no: '04' },
};

function useHashRoute() {
  const read = () => (ROUTES[location.hash.slice(1)] ? location.hash.slice(1) : '/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onChange = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
const go = (path) => { location.hash = '#' + path; };

function Avatar({ user, className = 'size-9' }) {
  return <span className={`grid shrink-0 place-items-center rounded-md border-2 border-ink bg-lilac font-serif font-black ${className}`}>{user.name.slice(0, 1)}</span>;
}

/* Mobile-only account popover; desktop shows the account card in the sidebar. */
function UserMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu" aria-label="帳號選單" className="press cursor-pointer rounded-md">
        <Avatar user={user} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-64 animate-drop overflow-hidden rounded-md border-2 border-ink bg-white shadow-hard">
          <div className="border-b-2 border-ink bg-lilac px-4 py-3">
            <p className="truncate font-bold">{user.name}</p>
            <p className="truncate font-mono text-xs">@{user.account} · {user.role === 'ADMIN' ? '管理員' : '一般使用者'}</p>
          </div>
          <button role="menuitem" onClick={() => { setOpen(false); onLogout(); }} className="flex w-full cursor-pointer items-center gap-2.5 px-4 py-3 text-sm font-bold text-tomato hover:bg-tomato-soft">
            <Icon name="logout" />登出
          </button>
        </div>
      )}
    </div>
  );
}

function Logo() {
  return (
    <a href="#/" className="flex items-center gap-2.5" aria-label="書嶼首頁">
      <span className="grid size-10 rotate-[-6deg] place-items-center rounded-md border-2 border-ink bg-tomato font-serif text-xl font-black text-paper shadow-hard-xs">嶼</span>
      <span className="leading-none"><span className="block font-serif text-2xl font-black">書嶼</span><span className="font-mono text-[9px] font-semibold tracking-[.2em]">CAMPUS BOOKS</span></span>
    </a>
  );
}

export default function App() {
  const toast = useToast();
  const route = useHashRoute();
  const [token, setToken] = useState(session.get);
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(!!session.get());
  const [dialog, setDialog] = useState(null);
  const [revision, setRevision] = useState(0);
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const logout = useCallback((message) => {
    session.clear();
    setToken('');
    setUser(null);
    if (message) toast(message, 'error');
  }, [toast]);

  // Every call reads the latest token; a 401 or suspension ends the session immediately (§5.2).
  const api = useCallback(async (path, options = {}) => {
    try {
      return await request(path, { ...options, token: tokenRef.current });
    } catch (err) {
      if (err instanceof ApiError && tokenRef.current && (err.status === 401 || err.code === 'SUSPENDED')) {
        logout(err.code === 'SUSPENDED' ? '帳號已停權，已為你登出。' : '登入已過期，請重新登入。');
      }
      throw err;
    }
  }, [logout]);

  useEffect(() => {
    if (!token) { setChecking(false); return; }
    setChecking(true);
    api('/me').then(setUser).catch(() => {}).finally(() => setChecking(false));
  }, [token, api]);

  const close = () => setDialog(null);
  const done = (message) => { setDialog(null); setRevision((r) => r + 1); toast(message); };
  const requireLogin = (fn) => (user ? fn() : setDialog({ type: 'auth', mode: 'login' }));

  async function authenticate(mode, values) {
    if (mode === 'register') await request('/auth/register', { method: 'POST', body: values });
    const result = await request('/auth/login', { method: 'POST', body: { account: values.account, password: values.password } });
    session.set(result.token);
    tokenRef.current = result.token;
    setToken(result.token);
    setUser(result.user);
    setDialog(null);
    toast(mode === 'register' ? `註冊成功，歡迎加入，${result.user.name}！` : `歡迎回來，${result.user.name}`);
  }

  const actions = {
    create: () => requireLogin(() => setDialog({ type: 'listing' })),
    edit: (item) => setDialog({ type: 'listing', item }),
    apply: (item) => requireLogin(() => setDialog({ type: 'apply', item })),
    cancelOrder: (o) => setDialog({ type: 'confirm', title: '取消這筆申請？', description: o.status === 'ACTIVE' ? '你目前是第一順位，取消後將由下一位候補者遞補。' : '取消候補不會影響其他人的順位。', confirmLabel: '取消申請', danger: true, run: () => api(`/orders/${o.order_id}/cancel`, { method: 'POST', body: {} }), message: '已取消申請。' }),
    cancelListing: (l) => setDialog({ type: 'confirm', title: '取消販售？', description: `「${l.name}」將下架，所有有效申請會一併取消。此操作無法復原。`, confirmLabel: '取消販售', danger: true, run: () => api(`/listings/${l.listing_id}/cancel`, { method: 'POST', body: {} }), message: '已取消販售。' }),
    complete: (l, o) => setDialog({ type: 'confirm', title: '確認售出？', description: `確認已將「${l.name}」交給 ${o.buyer_name}。成交後無法撤銷，其他候補會自動取消。`, confirmLabel: '確認售出', run: () => api(`/listings/${l.listing_id}/complete`, { method: 'POST', body: { order_id: o.order_id } }), message: '交易完成，恭喜成交！' }),
    suspend: (u) => setDialog({ type: 'confirm', title: `停權 ${u.name}？`, description: '其販售中商品將移除、所有有效申請將取消並遞補。本版不提供復權。', confirmLabel: '停權', danger: true, run: () => api(`/admin/users/${u.user_id}/suspend`, { method: 'POST', body: {} }), message: '已停權使用者。' }),
    remove: (l) => setDialog({ type: 'confirm', title: '移除違規商品？', description: `「${l.name}」將被移除，所有有效申請會取消。`, confirmLabel: '移除商品', danger: true, run: () => api(`/admin/listings/${l.listing_id}/remove`, { method: 'POST', body: {} }), message: '已移除商品。' }),
  };

  const current = ROUTES[route];
  const blocked = (current.auth || current.admin) && !user;
  const forbidden = current.admin && user && user.role !== 'ADMIN';
  const navItems = Object.entries(ROUTES).filter(([, r]) => !r.admin || user?.role === 'ADMIN');

  const onLogout = () => { logout(); toast('已登出。'); go('/'); };

  return (
    <div className="min-h-dvh lg:pl-72">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-72 flex-col border-r-2 border-ink bg-paper lg:flex">
        <div className="border-b-2 border-ink px-6 py-6"><Logo /></div>
        <nav className="flex-1 space-y-1 px-4 py-6" aria-label="主要導覽">
          {navItems.map(([path, r]) => {
            const active = route === path;
            return (
              <a key={path} href={'#' + path} aria-current={active ? 'page' : undefined}
                className={`group flex items-center gap-3 rounded-md border-2 px-3 py-3 transition ${active ? 'border-ink bg-mustard shadow-hard-xs' : 'border-transparent hover:border-ink hover:bg-white'}`}>
                <span className={`font-mono text-xs font-semibold ${active ? '' : 'text-ink-soft'}`}>{r.no}</span>
                <span className="flex-1 font-serif text-lg font-black">{r.label}</span>
                <span className="font-mono text-[10px] tracking-wider text-ink-soft uppercase">{r.en}</span>
              </a>
            );
          })}
          <div className="pt-5">
            <Button variant="brand" size="lg" className="w-full" onClick={actions.create}><Icon name="plus" />上架一本書</Button>
          </div>
        </nav>
        <div className="border-t-2 border-ink p-4">
          {user ? (
            <div className="flex items-center gap-3 rounded-md border-2 border-ink bg-white p-2.5 shadow-hard-xs">
              <Avatar user={user} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{user.name}</p>
                <p className="truncate font-mono text-[11px] text-ink-soft">@{user.account}{user.role === 'ADMIN' && ' · 管理員'}</p>
              </div>
              <button onClick={onLogout} aria-label="登出" title="登出" className="grid size-8 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-tomato-soft hover:text-tomato"><Icon name="logout" /></button>
            </div>
          ) : !checking && (
            <div className="rounded-md border-2 border-dashed border-ink p-4">
              <p className="font-serif text-lg font-black">還沒登入？</p>
              <p className="mt-0.5 text-xs text-ink-soft">登入後可申請購買、上架與管理書架。</p>
              <Button variant="primary" size="sm" className="mt-3 w-full" onClick={() => setDialog({ type: 'auth', mode: 'login' })}>登入 / 註冊</Button>
            </div>
          )}
          <p className="mt-3 font-mono text-[10px] text-ink-soft">所有時間皆為臺北時間（Asia/Taipei）</p>
        </div>
      </aside>

      {/* Mobile / tablet top bar */}
      <header className="sticky top-0 z-40 border-b-2 border-ink bg-paper lg:hidden">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <Logo />
          <div className="ml-auto flex items-center gap-2">
            <Button variant="brand" size="sm" onClick={actions.create} aria-label="上架書籍"><Icon name="plus" /><span className="hidden sm:inline">上架</span></Button>
            {user ? <UserMenu user={user} onLogout={onLogout} />
              : !checking && <Button variant="secondary" size="sm" onClick={() => setDialog({ type: 'auth', mode: 'login' })}>登入</Button>}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pt-8 pb-32 sm:px-6 lg:px-10 lg:pt-12 lg:pb-20">
        {checking && (current.auth || current.admin) ? null
          : blocked ? <EmptyState icon="shield" title="請先登入" description="登入後即可查看你的購買申請與書架。" action={<Button variant="primary" onClick={() => setDialog({ type: 'auth', mode: 'login' })}>登入 / 註冊</Button>} />
          : forbidden ? <EmptyState icon="shield" title="需要管理員權限" description="此頁面僅提供管理員使用。" action={<Button variant="secondary" onClick={() => go('/')}>回到首頁</Button>} />
          : route === '/orders' ? <OrdersPage api={api} revision={revision} onCancel={actions.cancelOrder} />
          : route === '/shelf' ? <ShelfPage api={api} revision={revision} onCreate={actions.create} onEdit={actions.edit} onCancelListing={actions.cancelListing} onComplete={actions.complete} />
          : route === '/admin' ? <AdminPage api={api} revision={revision} onSuspend={actions.suspend} onRemove={actions.remove} />
          : <BrowsePage key={revision} api={api} user={user} onApply={actions.apply} onCreate={actions.create} />}
      </main>

      {/* Mobile tab bar */}
      <nav aria-label="行動版導覽" className="fixed inset-x-3 bottom-3 z-40 mb-[env(safe-area-inset-bottom)] overflow-hidden rounded-lg border-2 border-ink bg-white shadow-hard lg:hidden">
        <div className="mx-auto flex">
          {navItems.map(([path, r], i) => (
            <a key={path} href={'#' + path} aria-current={route === path ? 'page' : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-bold transition ${i > 0 ? 'border-l-2 border-ink' : ''} ${route === path ? 'bg-mustard' : 'text-ink-soft'}`}>
              <Icon name={r.icon} className="size-5" />{r.label}
            </a>
          ))}
        </div>
      </nav>

      {dialog?.type === 'auth' && <AuthDialog mode={dialog.mode} onClose={close} onSubmit={authenticate} />}
      {dialog?.type === 'listing' && (
        <ListingDialog item={dialog.item} onClose={close}
          onSubmit={async (values) => {
            if (dialog.item) await api(`/listings/${dialog.item.listing_id}`, { method: 'PATCH', body: values });
            else await api('/listings', { method: 'POST', body: values });
            done(dialog.item ? '商品已更新。' : '上架成功！可在「我的書架」管理。');
          }} />
      )}
      {dialog?.type === 'apply' && (
        <ApplyDialog item={dialog.item} onClose={close}
          onSubmit={async (values) => {
            const order = await api(`/listings/${dialog.item.listing_id}/orders`, { method: 'POST', body: values });
            done(order.status === 'ACTIVE' ? '你是第一順位！請在 24 小時內與賣家完成交易。' : '已加入候補，可在「購買紀錄」查看順位。');
          }} />
      )}
      {dialog?.type === 'confirm' && (
        <ConfirmDialog title={dialog.title} description={dialog.description} confirmLabel={dialog.confirmLabel} danger={dialog.danger} onClose={close}
          onConfirm={async () => { await dialog.run(); done(dialog.message); }} />
      )}
    </div>
  );
}
