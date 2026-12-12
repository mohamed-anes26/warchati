import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { supabase, configured } from './supabase';
import {
  LayoutDashboard, Users, CalendarDays, Package, Wallet, Plus, Trash2,
  Pencil, LogOut, Cloud, RefreshCw, FileDown, Settings, X, Check,
  Sprout, Smartphone, Monitor, AlertCircle, ClipboardList, Search, Save
} from 'lucide-react';
import './style.css';

const KG_PRICE = 25;
const DEFAULT_BOX_PRICE = 550;

const money = n => new Intl.NumberFormat('ar-DZ', { maximumFractionDigits: 2 }).format(Number(n || 0)) + ' دج';
const fmtKg = n => new Intl.NumberFormat('ar-DZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(n || 0));
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = d => new Date(d + 'T12:00:00').toLocaleDateString('ar-DZ', { year: 'numeric', month: 'short', day: 'numeric' });
const round2 = v => Math.round((Number(v) || 0) * 100) / 100;
const calcWage = (boxes, kg, boxPrice) => round2((Number(boxes) || 0) * (Number(boxPrice) || 0) + (Number(kg) || 0) * KG_PRICE);

function App() {
  const [session, setSession] = useState(null), [loading, setLoading] = useState(configured), [authMode, setAuthMode] = useState('login'), [email, setEmail] = useState(''), [password, setPassword] = useState(''), [authError, setAuthError] = useState('');
  const [periods, setPeriods] = useState([]), [workers, setWorkers] = useState([]), [entries, setEntries] = useState([]), [activePeriod, setActivePeriod] = useState(null), [price, setPrice] = useState(DEFAULT_BOX_PRICE);
  const [tab, setTab] = useState('dashboard'), [busy, setBusy] = useState(false), [notice, setNotice] = useState(''), [modal, setModal] = useState('');

  // العمال
  const [workerName, setWorkerName] = useState(''), [workerNumber, setWorkerNumber] = useState(''), [editingWorker, setEditingWorker] = useState(null);

  // السجل الفردي
  const [entryWorker, setEntryWorker] = useState(''), [entryDate, setEntryDate] = useState(today()), [entryBoxes, setEntryBoxes] = useState(''), [entryKg, setEntryKg] = useState(''), [editEntry, setEditEntry] = useState(null);

  // الفترات والتصفية
  const [periodName, setPeriodName] = useState(''), [periodStart, setPeriodStart] = useState(today()), [periodEnd, setPeriodEnd] = useState(''), [filterDate, setFilterDate] = useState('');

  // التسجيل اليومي الجماعي
  const [bulkDate, setBulkDate] = useState(today());
  const [bulkQuery, setBulkQuery] = useState('');
  const [bulkDraft, setBulkDraft] = useState({});
  const [bulkSaving, setBulkSaving] = useState(false);
  const [confirmBulkOpen, setConfirmBulkOpen] = useState(false);
  const bulkInputRefs = useRef({});

  useEffect(() => {
    if (!configured) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => { if (session) loadAll(); }, [session]);

  useEffect(() => {
    if (!session || !activePeriod) return;
    const channel = supabase.channel('workshop-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'production_entries' }, () => loadEntries())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workers' }, () => loadWorkers())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'work_periods' }, () => loadPeriods())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_settings' }, () => loadSettings())
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [session, activePeriod?.id]);

  async function loadAll() { setBusy(true); await Promise.all([loadPeriods(), loadWorkers(), loadSettings()]); setBusy(false); }

  async function loadSettings() {
    const { data, error } = await supabase.from('user_settings').select('box_price').maybeSingle();
    if (error) { notify(error.message); return; }
    if (data?.box_price) setPrice(data.box_price);
    else {
      const { error: insertError } = await supabase.from('user_settings').upsert({ user_id: session.user.id, box_price: DEFAULT_BOX_PRICE }, { onConflict: 'user_id' });
      if (insertError) notify(insertError.message);
      setPrice(DEFAULT_BOX_PRICE);
    }
  }

  async function loadPeriods() {
    const { data, error } = await supabase.from('work_periods').select('*').order('start_date', { ascending: false });
    if (error) { notify(error.message); return; }
    setPeriods(data || []);
    setActivePeriod(old => old ? (data || []).find(p => p.id === old.id) || ((data || [])[0] || null) : ((data || [])[0] || null));
  }

  async function loadWorkers() {
    const { data, error } = await supabase.from('workers').select('*').order('worker_number', { ascending: true }).order('name', { ascending: true });
    if (error) { notify(error.message); return; }
    setWorkers(data || []);
  }

  async function loadEntries() {
    if (!activePeriod) return;
    const { data, error } = await supabase
      .from('production_entries')
      .select('*, workers(name, worker_number)')
      .eq('period_id', activePeriod.id)
      .order('work_date', { ascending: false })
      .order('created_at', { ascending: false });
    if (error) { notify(error.message); return; }
    setEntries(data || []);
  }

  useEffect(() => { loadEntries(); }, [activePeriod?.id]);

  useEffect(() => {
    if (!activePeriod) return;
    setBulkDate(prev => {
      if (!prev) return activePeriod.start_date;
      if (prev < activePeriod.start_date) return activePeriod.start_date;
      if (prev > activePeriod.end_date) return activePeriod.end_date;
      return prev;
    });
  }, [activePeriod?.id, activePeriod?.start_date, activePeriod?.end_date]);

  useEffect(() => {
    if (!activePeriod || !bulkDate) return;
    const dayMap = {};
    for (const r of entries) {
      if (r.work_date === bulkDate) {
        dayMap[r.worker_id] = r;
      }
    }
    const nextDraft = {};
    for (const w of workers) {
      const existing = dayMap[w.id];
      nextDraft[w.id] = {
        boxes: existing ? String(existing.boxes ?? 0) : '',
        kg: existing ? String(existing.kilograms ?? 0) : ''
      };
    }
    setBulkDraft(nextDraft);
  }, [workers, entries, bulkDate, activePeriod?.id]);

  function notify(s) { setNotice(s); setTimeout(() => setNotice(''), 3500); }

  async function signIn(e) {
    e.preventDefault(); setAuthError('');
    const fn = authMode === 'signup' ? supabase.auth.signUp({ email, password }) : supabase.auth.signInWithPassword({ email, password });
    const { error } = await fn;
    if (error) setAuthError(error.message);
    else if (authMode === 'signup') setAuthError('تحقق من بريدك الإلكتروني لتأكيد الحساب، ثم سجّل الدخول.');
  }

  async function signOut() { await supabase.auth.signOut(); setSession(null); }

  async function saveWorker(e) {
    e.preventDefault();
    const trimmedName = workerName.trim();
    const num = Number(workerNumber);
    if (!trimmedName || !Number.isInteger(num) || num <= 0) {
      notify('أدخل اسم العامل ورقماً صحيحاً موجباً غير مكرر');
      return;
    }
    const duplicate = workers.find(w => Number(w.worker_number) === num && (!editingWorker || w.id !== editingWorker.id));
    if (duplicate) {
      notify(`رقم العامل (${num}) مستخدم بالفعل للعامل: ${duplicate.name}`);
      return;
    }
    const q = editingWorker
      ? supabase.from('workers').update({ name: trimmedName, worker_number: num }).eq('id', editingWorker.id)
      : supabase.from('workers').insert({ user_id: session.user.id, name: trimmedName, worker_number: num });
    const { error } = await q;
    if (error) {
      notify(error.code === '23505' ? 'رقم العامل مكرر، اختر رقماً آخر' : error.message);
      return;
    }
    setWorkerName(''); setWorkerNumber(''); setEditingWorker(null); setModal('');
    await loadWorkers();
    notify('تم حفظ بيانات العامل');
  }

  async function deleteWorker(w) {
    if (!confirm(`حذف العامل ${w.name}؟ لا يمكن حذف عامل لديه سجلات إنتاج.`)) return;
    const { error } = await supabase.from('workers').delete().eq('id', w.id);
    if (error) notify('تعذر الحذف: قد يكون للعامل سجلات إنتاج محفوظة.');
    else loadWorkers();
  }

  async function saveEntry(e) {
    e.preventDefault();
    const boxes = Number(entryBoxes || 0);
    const kg = round2(entryKg || 0);
    if (!entryWorker || !Number.isInteger(boxes) || boxes < 0 || Number.isNaN(kg) || kg < 0 || !activePeriod) {
      notify('تحقق من صحة عدد الصناديق والكيلوغرامات');
      return;
    }
    if (boxes === 0 && kg === 0 && !editEntry) {
      notify('أدخل كمية صناديق أو كيلوغرامات أكبر من صفر');
      return;
    }
    if (entryDate < activePeriod.start_date || entryDate > activePeriod.end_date) {
      notify('تاريخ الإنتاج خارج فترة العمل المحددة');
      return;
    }
    const payload = {
      user_id: session.user.id,
      period_id: activePeriod.id,
      worker_id: entryWorker,
      work_date: entryDate,
      boxes,
      kilograms: kg
    };
    const { error } = await supabase
      .from('production_entries')
      .upsert(payload, { onConflict: 'user_id,period_id,worker_id,work_date' });
    if (error) { notify(error.message); return; }
    setModal(''); setEditEntry(null); setEntryBoxes(''); setEntryKg('');
    await loadEntries();
    notify('تم حفظ الإنتاج ومزامنته');
  }

  async function deleteEntry(r) {
    if (!confirm('هل تريد حذف سجل الإنتاج هذا؟')) return;
    const { error } = await supabase.from('production_entries').delete().eq('id', r.id);
    if (error) notify(error.message);
    else loadEntries();
  }

  async function createPeriod(e) {
    e.preventDefault();
    if (!periodName.trim() || !periodStart || !periodEnd || periodEnd < periodStart) {
      notify('تحقق من اسم الفترة وتواريخها'); return;
    }
    const { data, error } = await supabase.from('work_periods').insert({ name: periodName.trim(), start_date: periodStart, end_date: periodEnd }).select().single();
    if (error) { notify(error.message); return; }
    setPeriods(p => [data, ...p]); setActivePeriod(data); setPeriodName(''); setModal('');
    notify('تم إنشاء الفترة الجديدة');
  }

  async function updatePrice(e) {
    e.preventDefault();
    const n = Number(price);
    if (!Number.isInteger(n) || n <= 0) { notify('أدخل سعراً صحيحاً'); return; }
    const { error } = await supabase.from('user_settings').upsert({ user_id: session.user.id, box_price: n }, { onConflict: 'user_id' });
    if (error) { notify(error.message); return; }
    setPrice(n); setModal('');
    notify('تم تحديث السعر ومزامنته بين الأجهزة');
  }

  const sortedWorkers = useMemo(() =>
    [...workers].sort((a, b) => (Number(a.worker_number) || 0) - (Number(b.worker_number) || 0) || a.name.localeCompare(b.name, 'ar')),
    [workers]
  );

  const totals = useMemo(() => {
    const map = {};
    let boxes = 0, kg = 0, pay = 0;
    for (const r of entries) {
      const id = r.worker_id;
      const wObj = workers.find(w => w.id === id);
      const rBoxes = Number(r.boxes || 0);
      const rKg = round2(r.kilograms || 0);
      map[id] ??= {
        id,
        worker_number: r.workers?.worker_number ?? wObj?.worker_number ?? '',
        name: r.workers?.name || wObj?.name || 'عامل',
        boxes: 0,
        kg: 0,
        pay: 0
      };
      map[id].boxes += rBoxes;
      map[id].kg = round2(map[id].kg + rKg);
      map[id].pay = calcWage(map[id].boxes, map[id].kg, price);
      boxes += rBoxes;
      kg = round2(kg + rKg);
    }
    pay = calcWage(boxes, kg, price);
    const list = Object.values(map).sort((a, b) => (Number(a.worker_number) || 0) - (Number(b.worker_number) || 0) || a.name.localeCompare(b.name, 'ar'));
    return { boxes, kg, pay, workers: list };
  }, [entries, workers, price]);

  const bulkPendingChanges = useMemo(() => {
    if (!activePeriod || !bulkDate) return [];
    const existingByWorker = {};
    for (const r of entries) {
      if (r.work_date === bulkDate) existingByWorker[r.worker_id] = r;
    }
    const changes = [];
    for (const w of sortedWorkers) {
      const draft = bulkDraft[w.id] || { boxes: '', kg: '' };
      const hasBoxesInput = draft.boxes !== '' && draft.boxes !== undefined;
      const hasKgInput = draft.kg !== '' && draft.kg !== undefined;
      const nextBoxes = hasBoxesInput ? Number(draft.boxes) : 0;
      const nextKg = hasKgInput ? round2(draft.kg) : 0;
      const prev = existingByWorker[w.id];

      if (!Number.isInteger(nextBoxes) || nextBoxes < 0 || Number.isNaN(nextKg) || nextKg < 0) continue;

      if (prev) {
        const prevBoxes = Number(prev.boxes || 0);
        const prevKg = round2(prev.kilograms || 0);
        if (nextBoxes !== prevBoxes || nextKg !== prevKg) {
          changes.push({ worker: w, boxes: nextBoxes, kilograms: nextKg, isUpdate: true });
        }
      } else {
        if (nextBoxes > 0 || nextKg > 0) {
          changes.push({ worker: w, boxes: nextBoxes, kilograms: nextKg, isUpdate: false });
        }
      }
    }
    return changes;
  }, [sortedWorkers, bulkDraft, entries, bulkDate, activePeriod]);

  const filteredBulkWorkers = useMemo(() => {
    const q = bulkQuery.trim().toLowerCase();
    if (!q) return sortedWorkers;
    return sortedWorkers.filter(w =>
      String(w.name || '').toLowerCase().includes(q) ||
      String(w.worker_number ?? '').includes(q)
    );
  }, [sortedWorkers, bulkQuery]);

  const bulkSummary = useMemo(() => {
    let boxes = 0, kg = 0, pay = 0;
    for (const w of sortedWorkers) {
      const d = bulkDraft[w.id] || { boxes: '', kg: '' };
      const b = Number(d.boxes || 0);
      const k = round2(d.kg || 0);
      boxes += Number.isInteger(b) && b > 0 ? b : 0;
      kg = round2(kg + (k > 0 ? k : 0));
    }
    pay = calcWage(boxes, kg, price);
    return { boxes, kg, pay };
  }, [sortedWorkers, bulkDraft, price]);

  function setBulkField(workerId, field, rawVal) {
    if (field === 'boxes') {
      if (rawVal !== '' && !/^\d+$/.test(rawVal)) return;
      setBulkDraft(prev => ({
        ...prev,
        [workerId]: { boxes: rawVal, kg: prev[workerId]?.kg ?? '' }
      }));
    } else {
      if (rawVal !== '' && !/^\d*(\.\d{0,2})?$/.test(rawVal)) return;
      setBulkDraft(prev => ({
        ...prev,
        [workerId]: { boxes: prev[workerId]?.boxes ?? '', kg: rawVal }
      }));
    }
  }

  function handleBulkKeyDown(e, rowIndex, field) {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      const nextRow = filteredBulkWorkers[rowIndex + 1];
      if (nextRow) {
        e.preventDefault();
        bulkInputRefs.current[`${nextRow.id}_${field}`]?.focus();
      }
    } else if (e.key === 'ArrowUp') {
      const prevRow = filteredBulkWorkers[rowIndex - 1];
      if (prevRow) {
        e.preventDefault();
        bulkInputRefs.current[`${prevRow.id}_${field}`]?.focus();
      }
    }
  }

  function requestBulkSave() {
    if (!activePeriod) { notify('اختر فترة عمل أولاً'); return; }
    if (bulkDate < activePeriod.start_date || bulkDate > activePeriod.end_date) {
      notify('تاريخ التسجيل خارج فترة العمل المحددة'); return;
    }
    if (!bulkPendingChanges.length) {
      notify('لا توجد تغييرات جديدة لحفظها في هذا التاريخ'); return;
    }
    setConfirmBulkOpen(true);
  }

  async function executeBulkSave() {
    setConfirmBulkOpen(false);
    if (!bulkPendingChanges.length || !activePeriod) return;
    setBulkSaving(true);
    try {
      const payload = bulkPendingChanges.map(c => ({
        worker_id: c.worker.id,
        boxes: c.boxes,
        kilograms: c.kilograms
      }));
      const { error } = await supabase.rpc('save_bulk_production_entries', {
        p_period_id: activePeriod.id,
        p_work_date: bulkDate,
        p_items: payload
      });
      if (error) throw error;
      await loadEntries();
      notify(`تم حفظ ${payload.length} سجل بنجاح في معاملة واحدة`);
    } catch (err) {
      notify(`تعذر الحفظ: ${err.message || 'حدث خطأ أثناء الحفظ'}`);
    } finally {
      setBulkSaving(false);
    }
  }

  const visibleEntries = filterDate ? entries.filter(e => e.work_date === filterDate) : entries;

  function exportPdf(worker = null) {
    const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const chosen = entries.filter(e => !worker || e.worker_id === worker.id);
    const totalBoxes = chosen.reduce((sum, e) => sum + Number(e.boxes || 0), 0);
    const totalKg = round2(chosen.reduce((sum, e) => sum + round2(e.kilograms || 0), 0));
    const totalPay = calcWage(totalBoxes, totalKg, price);
    const rows = chosen.map(e => {
      const wNum = e.workers?.worker_number ?? workers.find(w => w.id === e.worker_id)?.worker_number ?? '—';
      const wName = e.workers?.name || workers.find(w => w.id === e.worker_id)?.name || '';
      const rowPay = calcWage(e.boxes, e.kilograms, price);
      return `<tr><td>${safe(fmtDate(e.work_date))}</td><td>${safe(wNum)}</td><td>${safe(wName)}</td><td>${e.boxes}</td><td>${safe(fmtKg(e.kilograms))} كغ</td><td>${safe(money(rowPay))}</td></tr>`;
    }).join('');
    const w = window.open('', '_blank');
    if (!w) { notify('اسمح بفتح النافذة المنبثقة لتصدير التقرير'); return; }
    w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>كشف حساب الورشة</title><style>body{font-family:Tahoma,Arial,sans-serif;padding:28px;color:#1e2c25}h1{text-align:center;color:#174c3a;font-size:22px}.meta{color:#66756b;text-align:center;font-size:13px;margin-bottom:24px}.summary{display:flex;flex-wrap:wrap;gap:24px;background:#eef6ef;padding:14px;margin:18px 0;border-radius:8px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #dce5dd;padding:10px;text-align:right;font-size:13px}th{background:#174c3a;color:white}.total{font-weight:bold;color:#176640}@media print{button{display:none}}</style></head><body><h1>🌴 ورَشتي – كشف حساب الإنتاج</h1><div class="meta">${safe(activePeriod?.name)} | ${safe(activePeriod?.start_date)} — ${safe(activePeriod?.end_date)}</div>${worker ? `<h3>العامل: (${safe(worker.worker_number ?? '—')}) ${safe(worker.name)}</h3>` : ''}<div class="summary"><span>مجموع الصناديق: <b>${totalBoxes}</b></span><span>مجموع الكيلوغرامات: <b>${safe(fmtKg(totalKg))} كغ</b></span><span>سعر الصندوق: <b>${safe(money(price))}</b></span><span>سعر الكيلوغرام: <b>${safe(money(KG_PRICE))}</b></span><span>إجمالي الأجر: <b class="total">${safe(money(totalPay))}</b></span></div><table><thead><tr><th>التاريخ</th><th>الرقم</th><th>العامل</th><th>الصناديق</th><th>الكيلوغرامات</th><th>الأجر</th></tr></thead><tbody>${rows}</tbody></table><p style="margin-top:25px;color:#718078;font-size:11px">تم إنشاء هذا الكشف بواسطة تطبيق ورَشتي.</p><script>window.onload=()=>window.print()</script></body></html>`);
    w.document.close();
  }

  if (!configured) return <Setup />;
  if (loading) return <div className="center-screen"><div className="spinner" /> جارٍ التحميل...</div>;
  if (!session) return <div className="auth-page"><div className="auth-card"><div className="brand-mark"><Sprout size={30} /></div><h1>ورَشتي</h1><p className="muted">إدارة إنتاج وأجور ورشة التمور</p><form onSubmit={signIn} className="stack"><label>البريد الإلكتروني<input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" /></label><label>كلمة المرور<input type="password" minLength="6" required value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" /></label>{authError && <div className="alert">{authError}</div>}<button className="primary wide">{authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء الحساب'}</button></form><button className="link-btn" onClick={() => { setAuthMode(authMode === 'login' ? 'signup' : 'login'); setAuthError(''); }}>{authMode === 'login' ? 'إنشاء حساب جديد' : 'لدي حساب بالفعل'}</button><p className="tiny muted">حساب خاص بك. استخدم الحساب نفسه على الهاتف والكمبيوتر.</p></div></div>;

  const navItems = [
    ['dashboard', LayoutDashboard, 'لوحة التحكم'],
    ['workers', Users, 'العمال'],
    ['bulk', ClipboardList, 'التسجيل اليومي الجماعي'],
    ['production', Package, 'سجل الإنتاج'],
    ['periods', CalendarDays, 'فترات العمل']
  ];

  const pageTitles = {
    dashboard: 'لوحة التحكم',
    workers: 'إدارة العمال',
    bulk: 'التسجيل اليومي الجماعي',
    production: 'سجل الإنتاج',
    periods: 'فترات العمل'
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><Sprout /></div><div><b>ورَشتي</b><small>إدارة ورشة التمور</small></div></div>
        <nav>
          {navItems.map(([id, Icon, label]) => (
            <button key={id} className={tab === id ? 'nav-item active' : 'nav-item'} onClick={() => setTab(id)}>
              <Icon size={19} />{label}
            </button>
          ))}
        </nav>
        <div className="side-bottom">
          <div className="sync-status"><Cloud size={16} /><span>متصل بالمزامنة السحابية</span></div>
          <button className="nav-item" onClick={() => setModal('settings')}><Settings size={18} />الإعدادات</button>
          <button className="nav-item" onClick={signOut}><LogOut size={18} />تسجيل الخروج</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div><div className="eyebrow">مساحة العمل</div><h2>{pageTitles[tab]}</h2></div>
          <div className="top-actions">
            <span className="sync-pill"><span className="dot" /> متزامن</span>
            <button className="icon-btn" title="تحديث البيانات" onClick={loadAll}><RefreshCw size={18} /></button>
            <div className="avatar">و</div>
          </div>
        </header>

        <div className="content">
          <div className="period-strip">
            <div><span className="muted tiny">الفترة الحالية</span><b>{activePeriod?.name || 'لا توجد فترة محددة'}</b><small>{activePeriod ? `${fmtDate(activePeriod.start_date)} — ${fmtDate(activePeriod.end_date)}` : 'أنشئ فترة عمل للبدء'}</small></div>
            <select value={activePeriod?.id || ''} onChange={e => setActivePeriod(periods.find(p => p.id === e.target.value) || null)}>
              <option value="">اختر فترة</option>
              {periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <button className="primary" onClick={() => setModal('period')}><Plus size={16} /> فترة جديدة</button>
          </div>

          {!activePeriod ? (
            <div className="empty-state"><CalendarDays size={42} /><h3>ابدأ بإنشاء فترة العمل الأولى</h3><p>حدد تاريخ البداية والنهاية، ثم أضف العمال وسجّل إنتاجهم اليومي.</p><button className="primary" onClick={() => setModal('period')}><Plus size={17} /> إنشاء فترة عمل</button></div>
          ) : (
            <>
              {tab === 'dashboard' && (
                <>
                  <div className="stats-grid">
                    <Stat icon={Package} label="إجمالي الصناديق" value={fmtKg(totals.boxes)} suffix="صندوق" />
                    <Stat icon={Package} label="إجمالي الكيلوغرامات" value={fmtKg(totals.kg)} suffix="كغ" />
                    <Stat icon={Wallet} label="إجمالي أجور العمال" value={money(totals.pay)} tone="green" />
                    <Stat icon={CalendarDays} label="عدد سجلات الإنتاج" value={entries.length} suffix="سجل" />
                  </div>
                  <div className="section-grid">
                    <section className="panel">
                      <div className="panel-head"><div><h3>مستحقات العمال</h3><p>إجمالي الصناديق والكيلوغرامات والأجر خلال الفترة</p></div><button className="text-btn" onClick={() => setTab('workers')}>عرض العمال</button></div>
                      {totals.workers.length ? (
                        <div className="table-wrap">
                          <table>
                            <thead><tr><th>الرقم</th><th>العامل</th><th>الصناديق</th><th>الكيلوغرامات</th><th>المبلغ المستحق</th><th></th></tr></thead>
                            <tbody>
                              {totals.workers.map(w => (
                                <tr key={w.id}>
                                  <td><span className="num-badge">{w.worker_number ?? '—'}</span></td>
                                  <td className="worker-cell"><span className="worker-avatar">{w.name.slice(0, 1)}</span><b>{w.name}</b></td>
                                  <td>{fmtKg(w.boxes)}</td>
                                  <td>{fmtKg(w.kg)} كغ</td>
                                  <td className="amount">{money(w.pay)}</td>
                                  <td><button className="icon-btn small" onClick={() => exportPdf(w)} title="تقرير PDF"><FileDown size={16} /></button></td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : <Empty text="لا يوجد إنتاج مسجل في هذه الفترة بعد." />}
                    </section>
                    <section className="panel quick-panel">
                      <div className="panel-head"><div><h3>إضافة سريعة</h3><p>إجراءات يومية مباشرة</p></div><span className="quick-icon"><Plus /></span></div>
                      <button className="quick-action" onClick={() => setTab('bulk')}><ClipboardList /> <span><b>التسجيل اليومي الجماعي</b><small>سجّل كل العمال في جدول واحد</small></span></button>
                      <button className="quick-action" onClick={() => { setTab('workers'); setEditingWorker(null); setWorkerName(''); setWorkerNumber(''); setModal('worker'); }}><Users /> <span><b>إضافة عامل</b><small>أضف عاملاً جديداً برقم خاص</small></span></button>
                      <button className="quick-action" onClick={() => openEntry()}><Package /> <span><b>تسجيل إنتاج فردي</b><small>أدخل صناديق أو كيلوغرامات عامل</small></span></button>
                      <button className="quick-action" onClick={() => exportPdf()}><FileDown /> <span><b>تصدير التقرير</b><small>تحميل كشف حساب الفترة</small></span></button>
                    </section>
                  </div>
                  <section className="panel">
                    <div className="panel-head"><div><h3>أحدث سجلات الإنتاج</h3><p>آخر العمليات المسجلة</p></div><button className="text-btn" onClick={() => setTab('production')}>كل السجلات</button></div>
                    <EntryTable rows={entries.slice(0, 6)} workers={workers} price={price} onEdit={openEdit} onDelete={deleteEntry} />
                  </section>
                </>
              )}

              {tab === 'workers' && (
                <section className="panel">
                  <div className="panel-head">
                    <div><h3>العمال</h3><p>مرتبون تصاعدياً حسب رقم العامل مع إجمالي مستحقاتهم في الفترة المختارة</p></div>
                    <button className="primary" onClick={() => { setEditingWorker(null); setWorkerName(''); setWorkerNumber(''); setModal('worker'); }}><Plus size={17} /> إضافة عامل</button>
                  </div>
                  {sortedWorkers.length ? (
                    <div className="table-wrap">
                      <table>
                        <thead><tr><th>الرقم</th><th>اسم العامل</th><th>الصناديق</th><th>الكيلوغرامات</th><th>الأجر المستحق</th><th>إجراءات</th></tr></thead>
                        <tbody>
                          {sortedWorkers.map(w => {
                            const t = totals.workers.find(x => x.id === w.id);
                            return (
                              <tr key={w.id}>
                                <td><span className="num-badge">{w.worker_number ?? '—'}</span></td>
                                <td className="worker-cell"><span className="worker-avatar">{w.name.slice(0, 1)}</span><b>{w.name}</b></td>
                                <td>{fmtKg(t?.boxes || 0)}</td>
                                <td>{fmtKg(t?.kg || 0)} كغ</td>
                                <td className="amount">{money(t?.pay || 0)}</td>
                                <td>
                                  <div className="row-actions">
                                    <button className="icon-btn small" title="تعديل العامل ورقمه" onClick={() => { setEditingWorker(w); setWorkerName(w.name); setWorkerNumber(String(w.worker_number ?? '')); setModal('worker'); }}><Pencil size={15} /></button>
                                    <button className="icon-btn small danger" title="حذف العامل" onClick={() => deleteWorker(w)}><Trash2 size={15} /></button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : <Empty text="لم تضف أي عامل بعد." />}
                </section>
              )}

              {tab === 'bulk' && (
                <section className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>التسجيل اليومي الجماعي</h3>
                      <p>سعر الصندوق: <b>{money(price)}</b> — سعر الكيلوغرام: <b>{money(KG_PRICE)}</b></p>
                    </div>
                    <button className="primary" disabled={bulkSaving || !bulkPendingChanges.length} onClick={requestBulkSave}>
                      <Save size={16} /> {bulkSaving ? 'جارٍ الحفظ...' : `حفظ الكل (${bulkPendingChanges.length})`}
                    </button>
                  </div>

                  <div className="filters bulk-toolbar">
                    <label>
                      تاريخ التسجيل (يُحفظ عند التنقل بين العمال)
                      <input
                        type="date"
                        value={bulkDate}
                        min={activePeriod.start_date}
                        max={activePeriod.end_date}
                        onChange={e => setBulkDate(e.target.value)}
                      />
                    </label>
                    <label className="grow">
                      بحث بالاسم أو رقم العامل
                      <div className="search-wrap">
                        <Search size={15} />
                        <input
                          type="text"
                          value={bulkQuery}
                          onChange={e => setBulkQuery(e.target.value)}
                          placeholder="ابحث برقم العامل أو اسمه..."
                        />
                      </div>
                    </label>
                    {bulkQuery && <button className="text-btn" onClick={() => setBulkQuery('')}>مسح البحث</button>}
                  </div>

                  {!filteredBulkWorkers.length ? (
                    <Empty text="لا يوجد عمال مطابقون للبحث." />
                  ) : (
                    <>
                      <div className="table-wrap">
                        <table className="bulk-table">
                          <thead>
                            <tr>
                              <th>الرقم</th>
                              <th>العامل</th>
                              <th>الصناديق</th>
                              <th>الكيلوغرامات</th>
                              <th>الأجر المحسوب</th>
                            </tr>
                          </thead>
                          <tbody>
                            {filteredBulkWorkers.map((w, idx) => {
                              const d = bulkDraft[w.id] || { boxes: '', kg: '' };
                              const rowPay = calcWage(d.boxes, d.kg, price);
                              return (
                                <tr key={w.id}>
                                  <td><span className="num-badge">{w.worker_number ?? '—'}</span></td>
                                  <td className="worker-cell"><span className="worker-avatar">{w.name.slice(0, 1)}</span><b>{w.name}</b></td>
                                  <td>
                                    <input
                                      ref={el => { bulkInputRefs.current[`${w.id}_boxes`] = el; }}
                                      type="number"
                                      min="0"
                                      step="1"
                                      inputMode="numeric"
                                      className="cell-input"
                                      value={d.boxes}
                                      placeholder="0"
                                      onChange={e => setBulkField(w.id, 'boxes', e.target.value)}
                                      onKeyDown={e => handleBulkKeyDown(e, idx, 'boxes')}
                                    />
                                  </td>
                                  <td>
                                    <input
                                      ref={el => { bulkInputRefs.current[`${w.id}_kg`] = el; }}
                                      type="number"
                                      min="0"
                                      step="0.01"
                                      inputMode="decimal"
                                      className="cell-input"
                                      value={d.kg}
                                      placeholder="0.00"
                                      onChange={e => setBulkField(w.id, 'kg', e.target.value)}
                                      onKeyDown={e => handleBulkKeyDown(e, idx, 'kg')}
                                    />
                                  </td>
                                  <td className="amount">{money(rowPay)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="bulk-summary">
                        <div><span>إجمالي الصناديق:</span> <b>{fmtKg(bulkSummary.boxes)} صندوق</b></div>
                        <div><span>إجمالي الكيلوغرامات:</span> <b>{fmtKg(bulkSummary.kg)} كغ</b></div>
                        <div><span>إجمالي الأجور:</span> <b className="amount">{money(bulkSummary.pay)}</b></div>
                      </div>
                    </>
                  )}
                </section>
              )}

              {tab === 'production' && (
                <section className="panel">
                  <div className="panel-head">
                    <div><h3>سجل الإنتاج اليومي</h3><p>كل عمليات تسجيل الصناديق والكيلوغرامات في الفترة المختارة</p></div>
                    <button className="primary" onClick={() => openEntry()}><Plus size={17} /> تسجيل إنتاج</button>
                  </div>
                  <div className="filters">
                    <label>تصفية حسب اليوم<input type="date" value={filterDate} onChange={e => setFilterDate(e.target.value)} /></label>
                    {filterDate && <button className="text-btn" onClick={() => setFilterDate('')}>إزالة التصفية</button>}
                  </div>
                  <EntryTable rows={visibleEntries} workers={workers} price={price} onEdit={openEdit} onDelete={deleteEntry} />
                </section>
              )}

              {tab === 'periods' && (
                <section className="panel">
                  <div className="panel-head">
                    <div><h3>فترات العمل المحفوظة</h3><p>يمكنك الرجوع إلى أي فترة سابقة دون فقدان سجلاتها</p></div>
                    <button className="primary" onClick={() => setModal('period')}><Plus size={17} /> فترة جديدة</button>
                  </div>
                  <div className="period-list">
                    {periods.map(p => (
                      <button className={'period-card ' + (p.id === activePeriod.id ? 'selected' : '')} key={p.id} onClick={() => setActivePeriod(p)}>
                        <CalendarDays />
                        <span><b>{p.name}</b><small>{fmtDate(p.start_date)} — {fmtDate(p.end_date)}</small></span>
                        {p.id === activePeriod.id && <span className="current-tag">الحالية</span>}
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          <footer className="footer">
            <span>ورَشتي © {new Date().getFullYear()}</span>
            <span>الصندوق: <b>{money(price)}</b> | الكيلو: <b>{money(KG_PRICE)}</b></span>
            <span><Smartphone size={14} /> هاتف <Monitor size={14} /> كمبيوتر</span>
          </footer>
        </div>
      </main>

      {notice && <div className="toast"><Check size={17} />{notice}</div>}

      {confirmBulkOpen && (
        <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setConfirmBulkOpen(false)}>
          <div className="modal">
            <div className="modal-head"><h3>تأكيد حفظ التسجيل الجماعي</h3><button className="icon-btn" onClick={() => setConfirmBulkOpen(false)}><X /></button></div>
            <div className="stack">
              <div className="alert info">
                سيتم حفظ <b>{bulkPendingChanges.length}</b> سجل لتاريخ <b>{fmtDate(bulkDate)}</b> في معاملة واحدة دون المساس ببقية الأيام.
              </div>
              <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
                <button className="text-btn" onClick={() => setConfirmBulkOpen(false)}>إلغاء</button>
                <button className="primary" onClick={executeBulkSave}>تأكيد وحفظ الكل</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modal && (
        <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setModal('')}>
          <div className="modal">
            <div className="modal-head">
              <h3>{modal === 'worker' ? (editingWorker ? 'تعديل بيانات العامل' : 'إضافة عامل جديد') : modal === 'entry' ? (editEntry ? 'تعديل سجل الإنتاج' : 'تسجيل إنتاج يومي') : modal === 'period' ? 'إنشاء فترة عمل جديدة' : 'إعدادات الورشة'}</h3>
              <button className="icon-btn" onClick={() => setModal('')}><X /></button>
            </div>

            {modal === 'worker' && (
              <form className="stack" onSubmit={saveWorker}>
                <label>رقم العامل (غير مكرر)<input type="number" min="1" step="1" autoFocus value={workerNumber} onChange={e => setWorkerNumber(e.target.value)} placeholder="مثلاً: 1 أو 10" required /></label>
                <label>اسم العامل<input value={workerName} onChange={e => setWorkerName(e.target.value)} placeholder="مثلاً: أحمد" required /></label>
                <button className="primary wide">حفظ العامل</button>
              </form>
            )}

            {modal === 'entry' && (
              <form className="stack" onSubmit={saveEntry}>
                <label>العامل
                  <select value={entryWorker} onChange={e => setEntryWorker(e.target.value)} required>
                    <option value="">اختر العامل</option>
                    {sortedWorkers.map(w => <option value={w.id} key={w.id}>({w.worker_number ?? '—'}) {w.name}</option>)}
                  </select>
                </label>
                <label>تاريخ العمل<input type="date" value={entryDate} min={activePeriod.start_date} max={activePeriod.end_date} onChange={e => setEntryDate(e.target.value)} required /></label>
                <label>عدد الصناديق<input type="number" min="0" step="1" value={entryBoxes} onChange={e => setEntryBoxes(e.target.value)} placeholder="0" /></label>
                <label>الكمية بالكيلوغرام (حتى منزلتين عشريتين)<input type="number" min="0" step="0.01" value={entryKg} onChange={e => setEntryKg(e.target.value)} placeholder="0.00" /></label>
                {(Number(entryBoxes) > 0 || Number(entryKg) > 0) && (
                  <div className="calculation">الأجر المتوقع <b>{money(calcWage(entryBoxes, entryKg, price))}</b></div>
                )}
                <button className="primary wide" disabled={!workers.length}>حفظ سجل الإنتاج</button>
                {!workers.length && <small className="muted">أضف عاملاً أولاً لتسجيل إنتاجه.</small>}
              </form>
            )}

            {modal === 'period' && (
              <form className="stack" onSubmit={createPeriod}>
                <label>اسم الفترة<input value={periodName} onChange={e => setPeriodName(e.target.value)} placeholder="مثلاً: موسم نوفمبر 2026" required /></label>
                <label>تاريخ البداية<input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} required /></label>
                <label>تاريخ النهاية<input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)} min={periodStart} required /></label>
                <button className="primary wide">إنشاء الفترة</button>
              </form>
            )}

            {modal === 'settings' && (
              <form className="stack" onSubmit={updatePrice}>
                <label>سعر الصندوق الواحد (دج)<input type="number" min="1" value={price} onChange={e => setPrice(e.target.value)} required /></label>
                <div className="alert info">سعر الكيلوغرام ثابت عند <b>{money(KG_PRICE)}</b>. يُحفظ سعر الصندوق في قاعدة البيانات السحابية.</div>
                <button className="primary wide">حفظ الإعدادات</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );

  function openEntry() {
    setEditEntry(null);
    setEntryWorker(sortedWorkers[0]?.id || '');
    setEntryDate(today() < activePeriod.start_date ? activePeriod.start_date : today() > activePeriod.end_date ? activePeriod.end_date : today());
    setEntryBoxes('');
    setEntryKg('');
    setModal('entry');
  }

  function openEdit(r) {
    setEditEntry(r);
    setEntryWorker(r.worker_id);
    setEntryDate(r.work_date);
    setEntryBoxes(String(r.boxes ?? 0));
    setEntryKg(String(r.kilograms ?? 0));
    setModal('entry');
  }
}

function Stat({ icon: Icon, label, value, suffix, tone }) {
  return <div className="stat-card"><div className={'stat-icon ' + (tone || '')}><Icon size={20} /></div><div><small>{label}</small><strong>{value}</strong>{suffix && <em>{suffix}</em>}</div></div>;
}

function Empty({ text }) {
  return <div className="empty-inline"><Package size={25} />{text}</div>;
}

function EntryTable({ rows, workers, price, onEdit, onDelete }) {
  if (!rows.length) return <Empty text="لا توجد سجلات إنتاج هنا بعد." />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>التاريخ</th><th>الرقم</th><th>العامل</th><th>الصناديق</th><th>الكيلوغرامات</th><th>الأجر</th><th>إجراءات</th></tr></thead>
        <tbody>
          {rows.map(r => {
            const wObj = workers.find(w => w.id === r.worker_id);
            const wNum = r.workers?.worker_number ?? wObj?.worker_number ?? '—';
            const wName = r.workers?.name || wObj?.name || '—';
            return (
              <tr key={r.id}>
                <td>{fmtDate(r.work_date)}</td>
                <td><span className="num-badge">{wNum}</span></td>
                <td><b>{wName}</b></td>
                <td>{r.boxes}</td>
                <td>{fmtKg(r.kilograms)} كغ</td>
                <td className="amount">{money(calcWage(r.boxes, r.kilograms, price))}</td>
                <td>
                  <div className="row-actions">
                    <button className="icon-btn small" onClick={() => onEdit(r)}><Pencil size={15} /></button>
                    <button className="icon-btn small danger" onClick={() => onDelete(r)}><Trash2 size={15} /></button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Setup() {
  return <div className="setup-page"><div className="setup-card"><div className="brand-mark"><Sprout /></div><h1>إعداد ورَشتي</h1><p>بقي ربط قاعدة البيانات السحابية لتعمل المزامنة بين الهاتف والكمبيوتر.</p><ol><li>أنشئ مشروعاً مجانياً في <a href="https://supabase.com" target="_blank" rel="noreferrer">Supabase</a>.</li><li>افتح SQL Editor والصق محتوى الملف <code>supabase/schema.sql</code> المرفق مع المشروع ثم نفّذه.</li><li>من Project Settings ← API انسخ Project URL و anon public key.</li><li>انسخ <code>.env.example</code> إلى <code>.env</code> وضع القيمتين مكان القيم التجريبية.</li><li>انشر المشروع على Vercel، ثم افتح رابط الموقع وسجّل حسابك.</li></ol><div className="alert info"><AlertCircle size={17} /> لا تضع مفتاح service_role في الموقع أو في ملفات الواجهة. استخدم anon key فقط مع سياسات RLS المرفقة.</div><p className="muted tiny">بعد ضبط متغيرات البيئة وإعادة تشغيل المشروع ستظهر شاشة تسجيل الدخول.</p></div></div>;
}

if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
createRoot(document.getElementById('root')).render(<App />);