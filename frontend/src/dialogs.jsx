import { useState } from 'react';
import { BookCover, Button, Icon, Input, Modal, Select } from './ui.jsx';
import { CONDITIONS, formatMoney, rules, validate } from './lib.js';

function useForm(initial, schema) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const bind = (key) => ({
    name: key,
    value: values[key] ?? '',
    error: errors[key],
    onChange: (e) => {
      setValues((v) => ({ ...v, [key]: e.target.value }));
      if (errors[key]) setErrors((x) => ({ ...x, [key]: undefined }));
    },
  });
  const check = () => {
    const found = validate(values, schema);
    setErrors(found);
    return Object.keys(found).length === 0;
  };
  return { values, bind, check };
}

function ServerError({ message }) {
  if (!message) return null;
  return (
    <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-md border-2 border-ink bg-tomato-soft px-3.5 py-3 text-sm font-medium">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0 text-tomato" />{message}
    </div>
  );
}

export function AuthDialog({ mode: initialMode, onClose, onSubmit }) {
  const [mode, setMode] = useState(initialMode);
  const register = mode === 'register';
  const form = useForm({ name: '', account: '', password: '' },
    register ? { name: rules.name, account: rules.account, password: rules.password } : { account: rules.account, password: rules.loginPassword });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.check()) return;
    setBusy(true);
    try {
      await onSubmit(mode, form.values);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={busy} title={register ? '建立帳號' : '歡迎回來'} description={register ? '註冊後即可上架書籍、申請購買與候補。' : '登入以管理你的書架與購買申請。'}>
      <ServerError message={error} />
      <form noValidate onSubmit={submit} className="space-y-4">
        {register && <Input id="auth-name" label="姓名" placeholder="王小明" autoComplete="name" maxLength={50} {...form.bind('name')} />}
        <Input id="auth-account" label="帳號" placeholder="英文字母、數字或底線" autoComplete="username" autoCapitalize="none" maxLength={100}
          hint={register ? '3–100 字，登入時不分大小寫。' : undefined} {...form.bind('account')} />
        <Input id="auth-password" label="密碼" type="password" autoComplete={register ? 'new-password' : 'current-password'}
          hint={register ? '至少 10 字，UTF-8 編碼不超過 72 bytes。' : undefined} {...form.bind('password')} />
        <Button type="submit" variant="primary" size="lg" loading={busy} className="w-full">{register ? '建立帳號' : '登入'}</Button>
      </form>
      <p className="mt-5 border-t-2 border-dashed border-ink/25 pt-4 text-center text-sm text-ink-soft">
        {register ? '已經有帳號了？' : '還沒有帳號？'}
        <button type="button" disabled={busy} className="ml-1 cursor-pointer font-bold text-ink underline decoration-tomato decoration-2 underline-offset-4 hover:bg-mustard" onClick={() => { setMode(register ? 'login' : 'register'); setError(''); }}>
          {register ? '登入' : '免費註冊'}
        </button>
      </p>
    </Modal>
  );
}

export function ListingDialog({ item, onClose, onSubmit }) {
  const form = useForm(
    { name: item?.name || '', author: item?.author || '', price: item ? String(item.price) : '', condition: item?.condition || 'GOOD' },
    { name: rules.title, author: rules.author, price: rules.price },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.check()) return;
    setBusy(true);
    try {
      await onSubmit({ ...form.values, name: form.values.name.trim(), author: form.values.author.trim(), price: Number(form.values.price) });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={busy} title={item ? '修改書籍' : '上架一本書'} description={item ? '有買家申請後，書籍資訊與價格會凍結。' : '填寫四個欄位即可完成上架。'}>
      <ServerError message={error} />
      <form noValidate onSubmit={submit} className="space-y-4">
        <Input id="listing-name" label="書名" placeholder="例如：Database System Concepts" maxLength={150} autoFocus {...form.bind('name')} />
        <Input id="listing-author" label="作者" placeholder="例如：Silberschatz" maxLength={100} {...form.bind('author')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="relative">
            <Input id="listing-price" label="售價（新臺幣）" inputMode="numeric" placeholder="300" className="pl-12" {...form.bind('price')} />
            <span className="pointer-events-none absolute top-[37px] left-3.5 font-mono text-sm font-semibold">NT$</span>
          </div>
          <Select id="listing-condition" label="書況" {...form.bind('condition')}>
            {Object.entries(CONDITIONS).map(([key, c]) => <option key={key} value={key}>{c.label}</option>)}
          </Select>
        </div>
        <p className="rounded-md border-2 border-dashed border-ink/40 px-3.5 py-2.5 text-[13px] text-ink-soft">
          <span className="font-bold text-ink">{CONDITIONS[form.values.condition].label}</span>：{CONDITIONS[form.values.condition].hint}
        </p>
        <Button type="submit" variant="brand" size="lg" loading={busy} className="w-full">{item ? '儲存修改' : '確認上架'}</Button>
      </form>
    </Modal>
  );
}

export function ApplyDialog({ item, onClose, onSubmit }) {
  const form = useForm({ contact_email: '' }, { contact_email: rules.email });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const first = item.status === 'AVAILABLE';

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.check()) return;
    setBusy(true);
    try {
      await onSubmit({ contact_email: form.values.contact_email.trim() });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={busy} title={first ? '申請購買' : '加入候補'}
      description={first ? '送出後你將成為第一順位，有 24 小時與賣家完成交易。' : '依申請先後排序；前面的人取消或逾期時，系統會自動遞補。'}>
      <div className="mb-5 flex items-center gap-4 rounded-md border-2 border-ink bg-white p-3 shadow-hard-xs">
        <BookCover id={item.listing_id} title={item.name} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-serif text-lg font-black">{item.name}</p>
          <p className="truncate text-sm text-ink-soft">{item.author}</p>
          <p className="mt-1 font-mono text-sm font-semibold">NT$ {formatMoney(item.price)} <span className="font-sans font-normal text-ink-soft">· {CONDITIONS[item.condition]?.label}</span></p>
        </div>
      </div>
      <ServerError message={error} />
      <form noValidate onSubmit={submit} className="space-y-4">
        <Input id="apply-email" label="聯絡信箱" type="email" autoComplete="email" placeholder="you@example.com" maxLength={254} autoFocus
          hint="僅在你取得未到期的第一順位時，賣家才看得到這個信箱。" {...form.bind('contact_email')} />
        <Button type="submit" variant="brand" size="lg" loading={busy} className="w-full">{first ? '送出購買申請' : '加入候補'}</Button>
      </form>
    </Modal>
  );
}

export function ConfirmDialog({ title, description, confirmLabel = '確認', danger, onClose, onConfirm }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setError('');
    setBusy(true);
    try {
      await onConfirm();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} busy={busy} title={title} description={description} size="max-w-sm">
      <ServerError message={error} />
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onClose} disabled={busy}>返回</Button>
        <Button variant={danger ? 'dangerSolid' : 'brand'} loading={busy} onClick={confirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}
