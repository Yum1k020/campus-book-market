import { useEffect, useState } from 'react';
import { Badge, BookCover, Button, EmptyState, ErrorState, Icon, Input, PageHeader, Pagination, Segmented, Select, Skeleton } from './ui.jsx';
import { CONDITIONS, STATUS, formatDate, formatMoney, formatShort, remaining } from './lib.js';

/* Loads a paginated resource; reloads when deps change, on `revision`, and optionally on an interval. */
export function useResource(api, path, deps, { refreshMs } = {}) {
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    setState((s) => ({ ...s, loading: !s.data || s.path !== path, error: '' }));
    api(path)
      .then((data) => live && setState({ data, loading: false, error: '', path }))
      .catch((e) => live && setState({ data: null, loading: false, error: e.message, path }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  useEffect(() => {
    if (!refreshMs) return;
    const id = setInterval(() => document.visibilityState === 'visible' && setTick((t) => t + 1), refreshMs);
    const onFocus = () => setTick((t) => t + 1);
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(id); window.removeEventListener('focus', onFocus); };
  }, [refreshMs]);
  // Data fetched for a different path (e.g. the previous admin tab) is never rendered.
  const stale = state.path !== path;
  return { data: stale ? null : state.data, loading: state.loading || stale, error: stale ? '' : state.error, reload: () => setTick((t) => t + 1) };
}

function useNow(ms = 30000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

/* Chunky 24h countdown: 12 blocks that empty as the deadline approaches. */
function Deadline({ expiresAt, activatedAt, now }) {
  const total = 24 * 3600000;
  const left = Math.max(0, new Date(expiresAt).getTime() - now);
  const filled = activatedAt ? Math.ceil(Math.min(1, left / total) * 12) : 0;
  const urgent = left < 3 * 3600000;
  return (
    <div className="w-full sm:w-60">
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs whitespace-nowrap">
        <span className={`flex items-center gap-1 font-bold ${urgent ? 'text-tomato' : ''}`}><Icon name="clock" className="size-3.5" />{remaining(expiresAt, now)}</span>
        <span className="font-mono text-ink-soft" title={formatDate(expiresAt)}>至 {formatShort(expiresAt)}</span>
      </div>
      <div className="flex gap-0.5 rounded-sm border-2 border-ink bg-white p-0.5" role="img" aria-label={remaining(expiresAt, now)}>
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className={`h-2.5 flex-1 ${i < filled ? (urgent ? 'bg-tomato' : 'bg-ink') : 'bg-paper-2'}`} />
        ))}
      </div>
    </div>
  );
}

const ListSkeleton = ({ rows = 3 }) => (
  <div className="space-y-4">{Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-32" />)}</div>
);

const MARQUEE = ['依申請先後排序', '第一順位 24 小時交易', '逾期自動遞補', '只有賣家看得到你的信箱', '校園面交', '讓好書繼續被閱讀'];

/* ===================== Browse (FR-14) ===================== */
export function BrowsePage({ api, user, onApply, onCreate }) {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const path = '/listings?' + new URLSearchParams({ page, ...(query ? { q: query } : {}), ...(status ? { status } : {}) });
  const { data, loading, error, reload } = useResource(api, path, []);

  return (
    <>
      {/* Hero: editorial headline + search */}
      <section className="relative mb-6 grid gap-10 pt-2 lg:grid-cols-[1.25fr_1fr] lg:items-center">
        <div className="animate-rise">
          <p className="font-mono text-xs font-semibold tracking-widest uppercase"><span className="text-tomato">VOL.01</span> · 校園二手書交易所</p>
          <h1 className="mt-4 font-serif text-[44px] leading-[1.08] font-black sm:text-6xl xl:text-7xl">
            二手書，<br />
            <span className="relative inline-block">
              <span className="absolute inset-x-[-4px] bottom-1 h-[38%] -rotate-1 bg-mustard" aria-hidden="true" />
              <span className="relative">第二次</span>
            </span>被翻開。
          </h1>
          <p className="mt-5 max-w-md text-base text-ink-soft">用書名或作者找課本。申請後依先後排隊，賣家交書確認即成交——沒有議價、沒有搶單。</p>
          <form className="mt-7 flex max-w-xl items-stretch rounded-md border-2 border-ink bg-white shadow-hard focus-within:shadow-hard-lg focus-within:-translate-x-0.5 focus-within:-translate-y-0.5 transition"
            onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(draft.trim()); }}>
            <Icon name="search" className="ml-4 size-5 self-center" />
            <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="搜尋書名或作者" placeholder="搜尋書名或作者…"
              className="h-14 min-w-0 flex-1 bg-transparent px-3 text-base placeholder:text-ink-soft/60 focus:outline-none" />
            <button type="submit" className="cursor-pointer border-l-2 border-ink bg-tomato px-5 font-bold text-paper transition hover:bg-ink sm:px-7">搜尋</button>
          </form>
        </div>

        {/* Decorative tilted book stack */}
        <div className="relative hidden h-80 lg:block" aria-hidden="true">
          <div className="absolute top-6 left-[8%] h-64 w-44 rotate-[-9deg] rounded-r-md border-2 border-ink bg-cobalt shadow-hard-lg">
            <span className="absolute inset-y-0 left-3 w-[3px] bg-ink/25" />
            <p className="absolute top-6 left-7 w-[3em] font-serif text-2xl leading-tight font-black text-paper">資料庫系統</p>
          </div>
          <div className="absolute top-0 left-[34%] h-72 w-48 rotate-[4deg] rounded-r-md border-2 border-ink bg-mustard shadow-hard-lg">
            <span className="absolute inset-y-0 left-3 w-[3px] bg-ink/25" />
            <span className="absolute top-5 left-7 h-2.5 w-12 border-2 border-ink bg-tomato" />
            <p className="absolute top-12 left-7 w-16 font-serif text-3xl leading-tight font-black">線性代數</p>
          </div>
          <div className="absolute top-14 right-[2%] h-60 w-40 rotate-[12deg] rounded-r-md border-2 border-ink bg-mint shadow-hard-lg">
            <span className="absolute inset-y-0 left-3 w-[3px] bg-ink/25" />
            <p className="absolute right-4 bottom-5 left-7 font-serif text-xl leading-tight font-black">微積分</p>
          </div>
          <div className="absolute right-[18%] bottom-0 grid size-24 rotate-[-12deg] place-items-center rounded-full border-2 border-ink bg-tomato text-center font-black text-paper shadow-hard">
            <span className="text-xs leading-tight">二手價<br /><span className="font-mono text-xl">↓70%</span></span>
          </div>
        </div>
      </section>

      {/* Marquee ribbon */}
      <div className="-mx-4 mb-12 overflow-hidden border-y-2 border-ink bg-ink py-2.5 text-paper sm:-mx-6 lg:-mx-10" aria-hidden="true">
        <div className="flex w-max animate-marquee">
          {[0, 1].map((k) => (
            <div key={k} className="flex shrink-0 items-center">
              {MARQUEE.map((t) => <span key={t} className="flex items-center gap-5 px-5 font-mono text-sm font-semibold tracking-wide whitespace-nowrap">{t}<Icon name="star" className="size-3.5 fill-mustard text-mustard" /></span>)}
            </div>
          ))}
        </div>
      </div>

      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs font-semibold tracking-widest text-tomato uppercase">{query ? 'Search' : 'New arrivals'}</p>
          <h2 className="mt-1 font-serif text-3xl font-black">{query ? <>「{query}」</> : '最新上架'}</h2>
          <p className="mt-1 text-sm text-ink-soft">{loading ? '讀取中…' : `共 ${data?.total_count ?? 0} 本`}
            {query && <button className="ml-3 cursor-pointer font-bold text-ink underline decoration-tomato decoration-2 underline-offset-4 hover:bg-mustard" onClick={() => { setDraft(''); setQuery(''); setPage(1); }}>清除搜尋</button>}</p>
        </div>
        <Segmented label="商品狀態" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={[['', '全部'], ['AVAILABLE', '販售中'], ['WAITING', '等待交易']]} />
      </div>

      {error ? <ErrorState message={error} onRetry={reload} />
        : loading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[420px]" />)}</div>
        ) : data.items.length === 0 ? (
          <EmptyState icon="search" title={query || status ? '找不到符合條件的書' : '書架上還沒有書'}
            description={query || status ? '換個關鍵字，或切換販售狀態試試。' : '成為第一位上架的人，讓讀過的書繼續被閱讀。'}
            action={<Button variant="brand" onClick={onCreate}><Icon name="plus" />上架書籍</Button>} />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {data.items.map((item, i) => {
              const mine = user && item.seller_id === user.user_id;
              return (
                <article key={item.listing_id} style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                  className="group flex animate-rise flex-col overflow-hidden rounded-lg border-2 border-ink bg-white shadow-hard transition duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-hard-lg">
                  <div className="relative border-b-2 border-ink">
                    <BookCover id={item.listing_id} title={item.name} author={item.author} className="aspect-[5/3] sm:aspect-[4/3]" />
                    <div className="absolute top-3.5 right-3.5 rotate-2"><Badge status={item.status} /></div>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="font-mono text-2xl font-semibold tracking-tight"><span className="mr-1 text-sm">NT$</span>{formatMoney(item.price)}</p>
                      <span className="rounded-sm border-2 border-ink px-1.5 text-xs font-bold" title={CONDITIONS[item.condition]?.hint}>{CONDITIONS[item.condition]?.label}</span>
                    </div>
                    <div className="mt-2 flex items-center gap-3 text-[13px] text-ink-soft">
                      <span className="truncate">賣家 <b className="font-semibold text-ink">{item.seller_name}</b></span>
                      {item.status === 'WAITING' && <span className="ml-auto flex shrink-0 items-center gap-1 font-semibold text-ink"><Icon name="users" className="size-3.5" />{item.queue_count} 人排隊</span>}
                    </div>
                    <div className="mt-auto pt-4">
                      <Button className="w-full" variant={mine ? 'secondary' : item.status === 'AVAILABLE' ? 'primary' : 'accent'} disabled={mine} onClick={() => onApply(item)}>
                        {mine ? '這是你的書' : item.status === 'AVAILABLE' ? <>我想買<Icon name="arrowRight" /></> : '加入候補'}
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      {data && !error && !loading && <Pagination page={data.page} totalPages={data.total_pages} total={data.total_count} onChange={(p) => { setPage(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />}

      {/* How it works */}
      <section className="mt-20">
        <p className="font-mono text-xs font-semibold tracking-widest text-tomato uppercase">How it works</p>
        <h2 className="mt-1 mb-7 font-serif text-3xl font-black">三步驟，把書交到下一個人手上</h2>
        <div className="grid gap-6 md:grid-cols-3">
          {[['search', '搜尋', '依書名或作者，不分大小寫找到你需要的課本。', 'bg-lilac'], ['users', '排隊', '依申請先後排序，第一順位有 24 小時完成交易，逾期自動遞補。', 'bg-mustard'], ['mail', '面交', '只有賣家看得到第一順位的聯絡信箱，雙方自行約定校園交付。', 'bg-mint']].map(([icon, title, text, bg], i) => (
            <div key={title} className={`relative rounded-lg border-2 border-ink p-6 shadow-hard ${bg}`}>
              <span className="absolute top-4 right-5 font-serif text-6xl leading-none font-black text-ink/15">{i + 1}</span>
              <span className="grid size-11 place-items-center rounded-md border-2 border-ink bg-white"><Icon name={icon} className="size-5" /></span>
              <h3 className="mt-5 font-serif text-2xl font-black">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed">{text}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/* ===================== My purchase requests (FR-15 buyer side) ===================== */
export function OrdersPage({ api, onCancel, revision }) {
  const [page, setPage] = useState(1);
  const now = useNow();
  const { data, loading, error, reload } = useResource(api, '/me/orders?page=' + page, [revision], { refreshMs: 15000 });

  return (
    <>
      <PageHeader index="02" eyebrow="Orders" title="我的申請" description="每一張票就是一筆申請：查看順位、交易期限與結果。第一順位有 24 小時完成交易。" />
      {error ? <ErrorState message={error} onRetry={reload} /> : loading ? <ListSkeleton /> : data.items.length === 0 ? (
        <EmptyState icon="bag" title="還沒有購買申請" description="到探索頁找一本想讀的書，送出申請後就會出現在這裡。" action={<Button variant="brand" onClick={() => (location.hash = '#/')}>探索書籍</Button>} />
      ) : (
        <div className="space-y-5">
          {data.items.map((o) => {
            const live = ['ACTIVE', 'QUEUED'].includes(o.status);
            return (
              <article key={o.order_id} className={`flex animate-rise flex-col overflow-hidden rounded-lg border-2 border-ink sm:flex-row ${live ? 'bg-white shadow-hard' : 'bg-white/60'}`}>
                {/* Ticket stub */}
                <div className={`relative flex shrink-0 items-center justify-between gap-3 border-b-2 border-dashed border-ink px-5 py-3 sm:w-36 sm:flex-col sm:justify-center sm:border-r-2 sm:border-b-0 sm:py-5 ${o.status === 'ACTIVE' ? 'bg-mustard' : o.status === 'QUEUED' ? 'bg-lilac' : 'bg-paper-2'}`}>
                  <p className="font-mono text-[10px] font-semibold tracking-widest uppercase">{live ? '順位' : '狀態'}</p>
                  {live ? <p className="font-serif text-4xl leading-none font-black sm:text-5xl">#{o.position}</p> : <Badge status={o.status} />}
                  <p className="font-mono text-[10px] text-ink-soft">申請 {o.order_id}</p>
                  <span className="absolute -top-3 -right-3 hidden size-6 rounded-full border-2 border-ink bg-paper sm:block" />
                  <span className="absolute -right-3 -bottom-3 hidden size-6 rounded-full border-2 border-ink bg-paper sm:block" />
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div className="flex min-w-0 flex-1 gap-4">
                    <BookCover id={o.listing_id} title={o.name} size="sm" />
                    <div className="min-w-0">
                      {live && <Badge status={o.status} />}
                      <h3 className="mt-1.5 truncate font-serif text-lg font-black">{o.name}</h3>
                      <p className="truncate text-sm text-ink-soft">{o.author} · <span className="font-mono font-semibold text-ink">NT$ {formatMoney(o.price)}</span> · 賣家 {o.seller_name}</p>
                      <p className="mt-1 font-mono text-[11px] text-ink-soft">建立 {formatDate(o.created_at)}{o.closed_at && ` · 結束 ${formatDate(o.closed_at)}`}</p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-3 sm:items-end">
                    {o.status === 'ACTIVE' && <Deadline expiresAt={o.expires_at} activatedAt={o.activated_at} now={now} />}
                    {o.status === 'QUEUED' && <p className="text-xs text-ink-soft">前一位取消或逾期時自動遞補</p>}
                    {live && <Button variant="danger" size="sm" onClick={() => onCancel(o)}>取消申請</Button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {data && !loading && !error && <Pagination page={data.page} totalPages={data.total_pages} total={data.total_count} onChange={setPage} />}
    </>
  );
}

/* ===================== My shelf (FR-03/04/05/10/15 seller side) ===================== */
export function ShelfPage({ api, revision, onCreate, onEdit, onCancelListing, onComplete }) {
  const [page, setPage] = useState(1);
  const now = useNow();
  const { data, loading, error, reload } = useResource(api, '/me/listings?page=' + page, [revision], { refreshMs: 15000 });

  return (
    <>
      <PageHeader index="03" eyebrow="My shelf" title="我的書架" description="管理上架的書、查看排隊名單，交書後按下確認售出。"
        action={<Button variant="brand" onClick={onCreate}><Icon name="plus" />上架書籍</Button>} />
      {error ? <ErrorState message={error} onRetry={reload} /> : loading ? <ListSkeleton /> : data.items.length === 0 ? (
        <EmptyState icon="shelf" title="書架是空的" description="把讀過的書上架，讓它找到下一位讀者。" action={<Button variant="brand" onClick={onCreate}><Icon name="plus" />上架第一本書</Button>} />
      ) : (
        <div className="space-y-6">
          {data.items.map((l) => {
            const live = l.orders.filter((o) => ['ACTIVE', 'QUEUED'].includes(o.status));
            const history = l.orders.filter((o) => !['ACTIVE', 'QUEUED'].includes(o.status));
            const open = ['AVAILABLE', 'WAITING'].includes(l.status);
            return (
              <article key={l.listing_id} className={`animate-rise overflow-hidden rounded-lg border-2 border-ink bg-white ${open ? 'shadow-hard' : ''}`}>
                <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
                  <div className="flex min-w-0 flex-1 gap-4">
                    <BookCover id={l.listing_id} title={l.name} size="sm" className="h-24 w-[68px]" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2"><Badge status={l.status} />{live.length > 0 && <span className="text-xs font-bold">{live.length} 人排隊中</span>}</div>
                      <h3 className="mt-1.5 truncate font-serif text-xl font-black">{l.name}</h3>
                      <p className="truncate text-sm text-ink-soft">{l.author} · <span className="font-mono font-semibold text-ink">NT$ {formatMoney(l.price)}</span> · {CONDITIONS[l.condition]?.label}</p>
                      <p className="mt-1 font-mono text-[11px] text-ink-soft">商品 #{l.listing_id} · 上架 {formatDate(l.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {l.status === 'AVAILABLE' && <Button variant="secondary" size="sm" onClick={() => onEdit(l)}><Icon name="edit" />修改</Button>}
                    {open && <Button variant="danger" size="sm" onClick={() => onCancelListing(l)}>取消販售</Button>}
                  </div>
                </div>
                {l.status === 'WAITING' && <p className="flex items-center gap-2 border-t-2 border-ink bg-mustard-soft px-5 py-2 text-xs font-semibold"><Icon name="alert" className="size-3.5" />已有買家申請，書籍資訊與價格已凍結。</p>}
                {live.length > 0 && (
                  <div className="border-t-2 border-ink bg-paper px-4 py-4 sm:px-5">
                    <p className="mb-2.5 font-mono text-[11px] font-semibold tracking-widest uppercase">排隊名單 Queue</p>
                    <ol className="overflow-hidden rounded-md border-2 border-ink bg-white">
                      {live.map((o, i) => (
                        <li key={o.order_id} className={`flex flex-col gap-3 p-3 sm:flex-row sm:items-center ${i > 0 ? 'border-t-2 border-dashed border-ink/25' : ''} ${o.status === 'ACTIVE' ? 'bg-mustard-soft/60' : ''}`}>
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <span className={`grid size-9 shrink-0 place-items-center rounded-md border-2 border-ink font-mono text-sm font-bold ${o.status === 'ACTIVE' ? 'bg-ink text-paper' : 'bg-white'}`}>{o.position}</span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold">{o.buyer_name} <span className="font-mono text-[11px] font-normal text-ink-soft">使用者 #{o.buyer_id} · 申請 #{o.order_id}</span></p>
                              {o.contact_email
                                ? <a href={'mailto:' + o.contact_email} className="mt-0.5 inline-flex items-center gap-1 text-sm font-semibold text-cobalt underline-offset-4 hover:underline"><Icon name="mail" className="size-3.5" />{o.contact_email}</a>
                                : <p className="text-xs text-ink-soft">{o.status === 'QUEUED' ? `候補中 · 申請於 ${formatDate(o.created_at)}` : '期限已到，等待系統遞補'}</p>}
                            </div>
                          </div>
                          {o.status === 'ACTIVE' && (
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                              <Deadline expiresAt={o.expires_at} activatedAt={o.activated_at} now={now} />
                              {o.contact_email && <Button size="sm" variant="brand" onClick={() => onComplete(l, o)}><Icon name="check" />確認售出</Button>}
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                {history.length > 0 && (
                  <details className="group border-t-2 border-ink px-4 py-3 sm:px-5">
                    <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-bold hover:text-tomato">
                      <Icon name="chevronRight" className="size-3.5 transition group-open:rotate-90" />歷史紀錄（{history.length}）
                    </summary>
                    <ul className="mt-2.5 space-y-1.5">
                      {history.map((o) => (
                        <li key={o.order_id} className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                          <Badge status={o.status} /><span className="font-semibold text-ink">{o.buyer_name}</span><span className="font-mono">#{o.buyer_id} · 申請 #{o.order_id} · 結束 {formatDate(o.closed_at)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
      {data && !loading && !error && <Pagination page={data.page} totalPages={data.total_pages} total={data.total_count} onChange={setPage} />}
    </>
  );
}

/* ===================== Admin (FR-11/12/13) ===================== */
const ADMIN_STATES = {
  users: ['ACTIVE', 'SUSPENDED'],
  listings: ['AVAILABLE', 'WAITING', 'SOLD', 'CANCELLED', 'REMOVED'],
  orders: ['ACTIVE', 'QUEUED', 'COMPLETED', 'CANCELLED', 'EXPIRED'],
};
const ADMIN_TABS = [['users', '使用者', 'users'], ['listings', '商品', 'book'], ['orders', '購買申請', 'bag']];
const Id = ({ children }) => <span className="rounded-sm bg-paper-2 px-1 font-mono text-[11px] font-semibold">#{children}</span>;

export function AdminPage({ api, revision, onSuspend, onRemove }) {
  const [tab, setTab] = useState('users');
  const [filters, setFilters] = useState({ user_id: '', listing_id: '', status: '' });
  const [applied, setApplied] = useState(filters);
  const [page, setPage] = useState(1);
  const params = Object.fromEntries(Object.entries({ ...applied, page }).filter(([, v]) => v !== ''));
  const { data, loading, error, reload } = useResource(api, `/admin/${tab}?` + new URLSearchParams(params), [revision]);

  function switchTab(next) {
    const empty = { user_id: '', listing_id: '', status: '' };
    setTab(next); setFilters(empty); setApplied(empty); setPage(1);
  }

  return (
    <>
      <PageHeader index="04" eyebrow="Admin" title="管理中心" description="依使用者、商品或狀態查詢全站資料；停權使用者或移除違規商品。" />

      {/* Folder tabs + filter panel */}
      <div role="tablist" aria-label="資料類型" className="relative z-10 -mb-0.5 flex gap-1 overflow-x-auto">
        {ADMIN_TABS.map(([key, label, icon]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => switchTab(key)}
            className={`flex cursor-pointer items-center gap-2 rounded-t-md border-2 border-ink px-4 py-2.5 text-sm font-bold whitespace-nowrap transition ${tab === key ? 'border-b-mustard bg-mustard' : 'bg-white/60 text-ink-soft hover:bg-white hover:text-ink'}`}>
            <Icon name={icon} />{label}
          </button>
        ))}
      </div>
      <div className="mb-6 rounded-tr-lg rounded-b-lg border-2 border-ink bg-mustard p-4 shadow-hard sm:p-5">
        <form className={`grid items-end gap-3 ${tab === 'users' ? 'sm:grid-cols-[1fr_1fr_auto]' : 'sm:grid-cols-[1fr_1fr_1fr_auto]'}`} onSubmit={(e) => { e.preventDefault(); setApplied(filters); setPage(1); }}>
          <Input id="f-user" label={tab === 'orders' ? '使用者編號（買家或賣家）' : tab === 'listings' ? '賣家編號' : '使用者編號'} inputMode="numeric" placeholder="例如 12"
            value={filters.user_id} onChange={(e) => setFilters({ ...filters, user_id: e.target.value.replace(/\D/g, '') })} />
          {tab !== 'users' ? (
            <Input id="f-listing" label="商品編號" inputMode="numeric" placeholder="例如 102" value={filters.listing_id} onChange={(e) => setFilters({ ...filters, listing_id: e.target.value.replace(/\D/g, '') })} />
          ) : null}
          <Select id="f-status" label="狀態" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">全部狀態</option>
            {ADMIN_STATES[tab].map((s) => <option key={s} value={s}>{tab === 'users' && s === 'ACTIVE' ? '正常' : STATUS[s].label}</option>)}
          </Select>
          <Button type="submit" variant="primary" className="h-12"><Icon name="filter" />查詢</Button>
        </form>
      </div>

      {error ? <ErrorState message={error} onRetry={reload} /> : loading ? <ListSkeleton rows={5} /> : data.items.length === 0 ? (
        <EmptyState icon="filter" title="沒有符合條件的資料" description="調整篩選條件後再試一次。" />
      ) : (
        <div className="overflow-hidden rounded-lg border-2 border-ink bg-white shadow-hard">
          <div className="hidden border-b-2 border-ink bg-ink px-4 py-2 font-mono text-[11px] font-semibold tracking-widest text-paper uppercase sm:block">
            {tab === 'users' ? 'User · Account · Joined' : tab === 'listings' ? 'Listing · Seller · Status' : 'Order · Buyer → Seller · Timeline'}
          </div>
          {data.items.map((item, i) => {
            const row = `${i > 0 ? 'border-t-2 border-ink/15' : ''} p-4 transition hover:bg-mustard-soft/40`;
            return tab === 'users' ? (
              <div key={item.user_id} className={`flex flex-col gap-3 sm:flex-row sm:items-center ${row}`}>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-md border-2 border-ink font-serif font-black ${item.status === 'SUSPENDED' ? 'bg-paper-2 text-ink-soft' : 'bg-lilac'}`}>{item.name.slice(0, 1)}</span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-bold">{item.name}
                      {item.role === 'ADMIN' && <Badge tone="brand">管理員</Badge>}
                      {item.status === 'SUSPENDED' ? <Badge status="SUSPENDED" /> : <Badge tone="emerald">正常</Badge>}
                      {item.deleted_at && <Badge tone="zinc">已刪除</Badge>}
                    </p>
                    <p className="flex flex-wrap items-center gap-1.5 text-sm text-ink-soft">@{item.account} <Id>{item.user_id}</Id> <span className="font-mono text-[11px]">註冊 {formatDate(item.created_at)}</span></p>
                  </div>
                </div>
                {item.role === 'USER' && item.status === 'ACTIVE' && !item.deleted_at && <Button variant="danger" size="sm" onClick={() => onSuspend(item)}>停權</Button>}
              </div>
            ) : tab === 'listings' ? (
              <div key={item.listing_id} className={`flex flex-col gap-3 sm:flex-row sm:items-center ${row}`}>
                <div className="flex min-w-0 flex-1 gap-3">
                  <BookCover id={item.listing_id} title={item.name} size="sm" className="h-14 w-10" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-bold"><span className="truncate">{item.name}</span><Badge status={item.status} /></p>
                    <p className="truncate text-sm text-ink-soft">{item.author} · <span className="font-mono font-semibold text-ink">NT$ {formatMoney(item.price)}</span> · {CONDITIONS[item.condition]?.label}</p>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-soft"><Id>{item.listing_id}</Id> 賣家 {item.seller_name} <Id>{item.seller_id}</Id> <span className="font-mono text-[11px]">上架 {formatDate(item.created_at)}</span></p>
                  </div>
                </div>
                {['AVAILABLE', 'WAITING'].includes(item.status) && <Button variant="danger" size="sm" onClick={() => onRemove(item)}>移除商品</Button>}
              </div>
            ) : (
              <div key={item.order_id} className={`grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center ${row}`}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-bold"><Id>{item.order_id}</Id><span className="truncate">{item.listing_name}</span><Badge status={item.status} /></p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-ink-soft">商品 <Id>{item.listing_id}</Id> · {item.buyer_name} <Id>{item.buyer_id}</Id><Icon name="arrowRight" className="size-3.5" />{item.seller_name} <Id>{item.seller_id}</Id></p>
                </div>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[11px] text-ink-soft sm:grid-cols-4 sm:text-right">
                  {[['建立', item.created_at], ['啟用', item.activated_at], ['到期', item.expires_at], ['結束', item.closed_at]].map(([k, v]) => (
                    <div key={k}><dt className="inline font-sans font-bold text-ink">{k} </dt><dd className="inline tabular-nums">{formatDate(v)}</dd></div>
                  ))}
                </dl>
              </div>
            );
          })}
        </div>
      )}
      {data && !loading && !error && <Pagination page={data.page} totalPages={data.total_pages} total={data.total_count} onChange={setPage} />}
    </>
  );
}
