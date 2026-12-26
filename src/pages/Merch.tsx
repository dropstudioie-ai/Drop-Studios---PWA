import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Field, Notice, Sheet } from '../components/ui';
import { formatPrice } from '../domain/money';
import { useAuth } from '../auth/AuthProvider';
import {
  CATEGORIES, DELIVERY, FREE_DELIVERY_FROM_CENTS, IRISH_COUNTIES, PRODUCTS, defaultSelection, describeSelection, figureImage,
  isEircode, missingChoice, stockLeft, unitPrice, type MerchCategory, type MerchProduct, type Selection,
} from '../config/merch';

interface BagLine { key: string; product: MerchProduct; sel: Selection; qty: number }
type Step = 'shop' | 'checkout' | 'done';
interface Address { name: string; phone: string; line1: string; line2: string; city: string; county: string; eircode: string }

const eur = (c: number) => formatPrice(c, 'EUR', { forceDecimals: true });

/** Clothing is drawn, not photographed, until we have real product photos. */
function ProductArt({ product, sel, className = '' }: { product: MerchProduct; sel?: Selection; className?: string }) {
  if (product.image) return <img src={product.image} alt={product.name} loading="lazy" className={`h-full w-full object-cover ${className}`} />;
  const white = sel?.colour === 'white';
  const body = white ? '#ffffff' : '#111114';
  const name = sel?.name?.trim().toUpperCase();
  const hoodie = product.art === 'hoodie';
  return (
    <div className={`flex h-full w-full items-center justify-center bg-[#f2efea] ${className}`}>
      <svg viewBox="0 0 200 200" className="h-[82%] w-[82%] drop-shadow-md" role="img" aria-label={product.name}>
        {hoodie ? (
          <>
            <path d="M70 32 Q100 14 130 32 L170 52 L184 120 L160 126 L154 84 L154 180 L46 180 L46 84 L40 126 L16 120 L30 52 Z" fill={body} stroke={white ? '#d6d6d6' : '#000'} strokeWidth="1.5" />
            <path d="M74 34 Q100 62 126 34" fill="none" stroke="#2a2a2e" strokeWidth="5" />
            <rect x="46" y="172" width="108" height="8" fill="#ff7a00" />
            <rect x="16" y="114" width="25" height="6" fill="#ff7a00" transform="rotate(4 28 117)" />
            <rect x="159" y="114" width="25" height="6" fill="#ff7a00" transform="rotate(-4 172 117)" />
            <path d="M74 138 L126 138 L130 162 L70 162 Z" fill="none" stroke="#2a2a2e" strokeWidth="2" />
          </>
        ) : product.art === 'slim-tee' ? (
          <path d="M76 38 Q100 50 124 38 L158 52 L152 78 L136 74 Q132 110 138 160 L62 160 Q68 110 64 74 L48 78 L42 52 Z" fill={body} stroke={white ? '#d6d6d6' : '#000'} strokeWidth="1.5" />
        ) : (
          <path d="M74 28 Q100 40 126 28 L174 50 L162 90 L144 84 L144 182 L56 182 L56 84 L38 90 L26 50 Z" fill={body} stroke={white ? '#d6d6d6' : '#000'} strokeWidth="1.5" />
        )}
        {hoodie ? (name ? (
          <>
            <text x="100" y="98" textAnchor="middle" fontFamily="Archivo, sans-serif" fontWeight="900" fontSize={name.length > 8 ? 15 : 19} fill="#ff7a00">{name}</text>
            <image href="/brand/drop-logo-white.svg" x="82" y="106" width="36" height="14" />
            <text x="100" y="196" textAnchor="middle" fontFamily="Inter, sans-serif" fontWeight="700" fontSize="9" fill="#646b80">BACK</text>
          </>
        ) : <image href="/brand/drop-logo-white.svg" x="70" y="70" width="60" height="24" />)
          : <image href="/brand/drop-icon-black.svg" x={product.art === 'slim-tee' ? 89 : 110} y={product.art === 'slim-tee' ? 60 : 56} width="22" height="22" />}
      </svg>
    </div>
  );
}

function OptionPicker({ product, sel, onChange }: { product: MerchProduct; sel: Selection; onChange: (s: Selection) => void }) {
  return (
    <div className="space-y-4">
      {product.options.map((o) => {
        if (o.kind === 'choice') {
          return (
            <fieldset key={o.id}>
              <legend className="label">{o.label}</legend>
              <div className={`flex flex-wrap gap-2 ${o.values.some((v) => v.hint) ? 'grid grid-cols-2' : ''}`}>
                {o.values.map((v) => {
                  const on = sel[o.id] === v.value;
                  const left = o.id === 'size' ? stockLeft(product, sel, v.value) : null;
                  const pick = () => {
                    const next = { ...sel, [o.id]: v.value };
                    // A new colour can leave the chosen size sold out: clear it.
                    if (o.id === 'colour' && next.size && stockLeft(product, next) === 0) delete next.size;
                    onChange(next);
                  };
                  return (
                    <button key={v.value} type="button" onClick={pick} aria-pressed={on} disabled={left === 0}
                      title={left === 0 ? 'Sold out' : left !== null && left <= 3 ? `Only ${left} left` : undefined}
                      className={`relative min-h-11 min-w-12 rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold transition disabled:cursor-not-allowed disabled:border-dashed disabled:bg-canvas disabled:text-muted/60 disabled:line-through ${on ? 'border-accent-500 bg-accent-50 text-ink' : 'border-line bg-white text-ink-soft hover:border-ink/30'}`}>
                      <span className="flex items-center justify-between gap-2">
                        <span>{v.label}</span>
                        {v.extraCents ? <span className="text-xs font-bold text-accent-600">+{eur(v.extraCents)}</span> : null}
                      </span>
                      {v.hint && <span className="block text-xs font-normal text-muted">{v.hint}</span>}
                    </button>
                  );
                })}
              </div>
              {o.id === 'size' && product.stock && (() => {
                const left = sel.size ? stockLeft(product, sel) : null;
                const any = o.values.some((v) => (stockLeft(product, sel, v.value) ?? 0) > 0);
                return <p className="mt-1.5 text-xs font-semibold text-muted">{!sel.colour ? '' : !any ? 'Sold out in this colour. Try another one.' : left ? (left <= 3 ? `🔥 Only ${left} left in ${sel.size}` : `✓ In stock, ready to collect`) : 'Crossed-out sizes are sold out.'}</p>;
              })()}
            </fieldset>
          );
        }
        if (o.kind === 'text') {
          return (
            <Field key={o.id} label={`${o.label}${o.optional ? ' (optional)' : ''}${o.extraCents ? ` · +${eur(o.extraCents)}` : ''}`}>
              <input className="input" value={sel[o.id] ?? ''} maxLength={o.maxLength} placeholder={o.placeholder}
                onChange={(e) => onChange({ ...sel, [o.id]: e.target.value })} />
            </Field>
          );
        }
        return (
          <Field key={o.id} label={o.label} hint={o.hint}>
            <label className="flex min-h-12 cursor-pointer items-center justify-center gap-3 rounded-xl border-2 border-dashed border-line bg-canvas px-4 py-2 text-sm font-semibold text-ink-soft hover:border-accent-500">
              {sel[`${o.id}Preview`] && <img src={sel[`${o.id}Preview`]} alt="Your photo" className="h-20 w-16 rounded-lg object-cover" />}
              {sel[o.id] ? <span>{sel[o.id]}<span className="block text-xs font-normal text-muted">Tap to change</span></span> : 'Choose a photo'}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onChange({ ...sel, [o.id]: f.name, [`${o.id}Preview`]: URL.createObjectURL(f) });
              }} />
            </label>
          </Field>
        );
      })}
    </div>
  );
}

function ProductSheet({ product, inBag, onClose, onAdd }: { product: MerchProduct; inBag: (sel: Selection) => number; onClose: () => void; onAdd: (sel: Selection, qty: number) => void }) {
  const [sel, setSel] = useState<Selection>(() => defaultSelection(product));
  const [qty, setQty] = useState(1);
  const [photo, setPhoto] = useState(0);
  const left = stockLeft(product, sel);
  const max = left === null ? 10 : Math.max(0, Math.min(10, left - inBag(sel)));
  const missing = missingChoice(product, sel) ?? (max === 0 ? 'All in your bag already' : null);
  const price = unitPrice(product, sel);
  const q = Math.max(1, Math.min(qty, max));
  return (
    <Sheet open onClose={onClose} title={product.name} wide>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <div className="aspect-[4/5] overflow-hidden rounded-2xl bg-[#f2efea]">
            {product.gallery ? <img src={product.gallery[photo]} alt={product.name} className="h-full w-full object-cover" /> : <ProductArt product={product} sel={sel} />}
          </div>
          {product.gallery && (
            <div className="mt-2 flex gap-2">
              {product.gallery.map((g, i) => (
                <button key={g} type="button" onClick={() => setPhoto(i)} aria-label={`Photo ${i + 1}`}
                  className={`h-16 w-14 overflow-hidden rounded-lg border-2 ${photo === i ? 'border-accent-500' : 'border-transparent opacity-70'}`}>
                  <img src={g} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col">
          <p className="text-ink-soft">{product.blurb}</p>
          <p className="mt-2 font-display text-3xl font-black">{eur(price)}</p>
          {product.madeToOrder && <p className="mt-1 text-sm text-muted">🛠️ {product.madeToOrder}</p>}
          <div className="mt-5"><OptionPicker product={product} sel={sel} onChange={setSel} /></div>
          <div className="mt-5 flex items-center gap-3">
            <div className="flex items-center rounded-xl border border-line">
              <button type="button" className="h-12 w-11 text-xl font-bold text-ink-soft disabled:opacity-30" disabled={q <= 1} onClick={() => setQty(q - 1)} aria-label="One less">−</button>
              <span className="w-8 text-center font-bold" aria-live="polite">{q}</span>
              <button type="button" className="h-12 w-11 text-xl font-bold text-ink-soft disabled:opacity-30" disabled={q >= max} onClick={() => setQty(q + 1)} aria-label="One more">+</button>
            </div>
            <button className="btn-secondary flex-1 font-bold" disabled={!!missing} onClick={() => onAdd(sel, q)}>
              {missing ?? `Add to bag · ${eur(price * q)}`}
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}

function Totals({ subtotal, delivery }: { subtotal: number; delivery: number }) {
  return (
    <dl className="space-y-1.5 text-sm">
      <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd className="font-semibold">{eur(subtotal)}</dd></div>
      <div className="flex justify-between"><dt className="text-ink-soft">Delivery</dt><dd className="font-semibold">{delivery ? eur(delivery) : 'Free'}</dd></div>
      <div className="flex justify-between border-t border-line pt-2 text-base"><dt className="font-bold">Total</dt><dd className="font-display text-xl font-black">{eur(subtotal + delivery)}</dd></div>
      <p className="text-xs text-muted">Prices include VAT.</p>
    </dl>
  );
}

/** /merch: the members' shop. Admins only while we decide prices and suppliers. */
export default function Merch() {
  const { profile } = useAuth();
  const [category, setCategory] = useState<MerchCategory | 'all'>('all');
  const [open, setOpen] = useState<MerchProduct | null>(null);
  const [bag, setBag] = useState<BagLine[]>([]);
  const [bagOpen, setBagOpen] = useState(false);
  const [step, setStep] = useState<Step>('shop');
  const [method, setMethod] = useState<keyof typeof DELIVERY>('collect');
  const [addr, setAddr] = useState<Address>({ name: profile?.full_name ?? '', phone: '', line1: '', line2: '', city: 'Dublin', county: 'Dublin', eircode: '' });
  const [tried, setTried] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);

  const subtotal = bag.reduce((s, l) => s + unitPrice(l.product, l.sel) * l.qty, 0);
  const count = bag.reduce((s, l) => s + l.qty, 0);
  const delivery = method === 'post' && subtotal < FREE_DELIVERY_FROM_CENTS ? DELIVERY.post.cents : 0;
  const shown = useMemo(() => PRODUCTS.filter((p) => category === 'all' || p.category === category), [category]);
  const madeToOrder = bag.some((l) => l.product.madeToOrder);

  const add = (product: MerchProduct, sel: Selection, qty: number) => {
    const key = `${product.id}|${JSON.stringify(sel)}`;
    setBag((b) => b.some((l) => l.key === key) ? b.map((l) => l.key === key ? { ...l, qty: Math.min(10, stockLeft(product, sel) ?? 10, l.qty + qty) } : l) : [...b, { key, product, sel, qty }]);
    setOpen(null);
    setJustAdded(product.name);
    window.setTimeout(() => setJustAdded(null), 2500);
  };
  const setQty = (key: string, qty: number) => setBag((b) => qty <= 0 ? b.filter((l) => l.key !== key) : b.map((l) => l.key === key ? { ...l, qty } : l));

  const addrErrors: Partial<Record<keyof Address, string>> = method === 'post' ? {
    ...(!addr.name.trim() && { name: 'Add your name' }),
    ...(!/^\+?[\d\s()-]{8,}$/.test(addr.phone.trim()) && { phone: 'Add a phone number for the courier' }),
    ...(!addr.line1.trim() && { line1: 'Add your street address' }),
    ...(!addr.city.trim() && { city: 'Add your town or city' }),
    ...(!isEircode(addr.eircode) && { eircode: 'Check your Eircode, e.g. D01 AX84' }),
  } : {};
  const field = (k: keyof Address, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label}>
      <input className={`input ${tried && addrErrors[k] ? 'border-danger' : ''}`} value={addr[k]} onChange={(e) => setAddr({ ...addr, [k]: e.target.value })} {...props} />
      {tried && addrErrors[k] && <span className="mt-1 block text-xs font-semibold text-danger">{addrErrors[k]}</span>}
    </Field>
  );

  const banner = (
    <div className="bg-ink px-4 py-2 text-center text-xs font-semibold text-white">
      👀 Preview: only admins can see this shop. Nothing is charged. <Link to="/admin" className="underline">Back to admin</Link>
    </div>
  );

  if (step === 'done') {
    return (
      <>{banner}
        <div className="container-page max-w-lg py-14 text-center">
          <p className="text-6xl">🧡</p>
          <h1 className="mt-4 text-3xl font-black">Thank you! Your order is in.</h1>
          <p className="mt-3 text-ink-soft">
            {madeToOrder ? 'We’ll start making your items now. ' : ''}
            {method === 'collect' ? 'We’ll text you when it’s ready to collect at reception.' : `We’ll post it to ${addr.line1}, ${addr.city} and text you the tracking number.`}
          </p>
          <div className="card mt-6 p-4 text-left"><Totals subtotal={subtotal} delivery={delivery} /></div>
          <Notice tone="test">Preview only: in the live shop this screen comes after a Square payment.</Notice>
          <button className="btn-outline mt-6" onClick={() => { setBag([]); setStep('shop'); setTried(false); }}>Back to the shop</button>
        </div>
      </>
    );
  }

  if (step === 'checkout') {
    return (
      <>{banner}
        <div className="container-page max-w-4xl py-8">
          <button className="text-sm font-semibold text-brand-700" onClick={() => setStep('shop')}>← Back to the shop</button>
          <h1 className="mt-2 text-3xl font-black">Checkout</h1>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
            <div className="space-y-6">
              <fieldset>
                <legend className="text-sm font-bold uppercase tracking-wider text-accent-600">1. How do you want it?</legend>
                <div className="mt-2 grid gap-2">
                  {(Object.keys(DELIVERY) as (keyof typeof DELIVERY)[]).map((k) => {
                    const d = DELIVERY[k];
                    const free = k === 'post' && subtotal >= FREE_DELIVERY_FROM_CENTS;
                    return (
                      <label key={k} className={`flex cursor-pointer items-start justify-between gap-3 rounded-2xl border-2 p-4 ${method === k ? 'border-accent-500 bg-accent-50' : 'border-line bg-white'}`}>
                        <span className="flex gap-3">
                          <input type="radio" name="delivery" className="mt-1 h-5 w-5 accent-[#ff7a00]" checked={method === k} onChange={() => setMethod(k)} />
                          <span><span className="block font-bold">{k === 'collect' ? '🏠 ' : '📦 '}{d.label}</span><span className="text-sm text-muted">{d.hint}</span></span>
                        </span>
                        <span className="font-bold">{d.cents && !free ? eur(d.cents) : 'Free'}</span>
                      </label>
                    );
                  })}
                </div>
                {method === 'post' && subtotal < FREE_DELIVERY_FROM_CENTS && <p className="mt-2 text-sm text-muted">Add {eur(FREE_DELIVERY_FROM_CENTS - subtotal)} more for free delivery.</p>}
              </fieldset>
              {method === 'post' && (
                <fieldset className="space-y-3">
                  <legend className="text-sm font-bold uppercase tracking-wider text-accent-600">2. Delivery address</legend>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {field('name', 'Full name', { autoComplete: 'name' })}
                    {field('phone', 'Phone', { type: 'tel', autoComplete: 'tel', placeholder: '+353 8X XXX XXXX' })}
                  </div>
                  {field('line1', 'Address', { autoComplete: 'address-line1', placeholder: 'House number and street' })}
                  {field('line2', 'Apartment, floor (optional)', { autoComplete: 'address-line2' })}
                  <div className="grid gap-3 sm:grid-cols-3">
                    {field('city', 'Town or city', { autoComplete: 'address-level2' })}
                    <Field label="County">
                      <select className="input" value={addr.county} onChange={(e) => setAddr({ ...addr, county: e.target.value })}>
                        {IRISH_COUNTIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </Field>
                    {field('eircode', 'Eircode', { autoComplete: 'postal-code', placeholder: 'D01 AX84', className: 'input uppercase' })}
                  </div>
                </fieldset>
              )}
            </div>
            <aside className="card h-fit space-y-4 p-4 lg:sticky lg:top-20">
              <h2 className="font-bold">Your order</h2>
              <ul className="space-y-3">
                {bag.map((l) => (
                  <li key={l.key} className="flex gap-3">
                    <div className="h-16 w-14 shrink-0 overflow-hidden rounded-lg"><ProductArt product={l.product} sel={l.sel} /></div>
                    <div className="min-w-0 flex-1 text-sm">
                      <p className="font-semibold">{l.qty} × {l.product.name}</p>
                      <p className="truncate text-muted">{describeSelection(l.product, l.sel)}</p>
                    </div>
                    <p className="text-sm font-semibold">{eur(unitPrice(l.product, l.sel) * l.qty)}</p>
                  </li>
                ))}
              </ul>
              <Totals subtotal={subtotal} delivery={delivery} />
              {madeToOrder && <p className="rounded-xl bg-accent-50 p-3 text-xs text-ink-soft">🛠️ Some items are made to order, so your order is ready in about 3 weeks.</p>}
              <button className="btn-primary w-full text-lg" onClick={() => { setTried(true); if (!Object.keys(addrErrors).length) { setStep('done'); window.scrollTo(0, 0); } }}>
                Pay {eur(subtotal + delivery)}
              </button>
              <p className="text-center text-xs text-muted">Secure payment by Square (card, Apple Pay, Google Pay).</p>
            </aside>
          </div>
        </div>
      </>
    );
  }

  return (
    <>{banner}
      <section className="bg-ink text-white">
        <div className="container-page grid items-center gap-6 py-8 sm:grid-cols-[1fr_auto] sm:py-10">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.3em] text-accent-400">Drop shop</p>
            <h1 className="mt-2 font-display text-4xl font-black uppercase leading-[0.95] sm:text-5xl">Take Drop home</h1>
            <p className="mt-3 max-w-md text-white/80">Your teachers as collectible figures, plus clothing and keepsakes. Collect at reception or get it delivered.</p>
          </div>
          <div className="hidden h-44 items-end sm:flex">
            {['jorginho', 'ana', 'joao'].map((s, i) => (
              <img key={s} src={figureImage(s)} alt="" className={`h-full rounded-2xl object-cover ${i === 1 ? 'z-10 -mx-4 scale-110' : 'opacity-90'}`} />
            ))}
          </div>
        </div>
      </section>

      <div className="sticky top-14 z-20 border-b md:top-16 border-line bg-white/95 backdrop-blur">
        <div className="container-page flex gap-2 overflow-x-auto py-3">
          {CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => setCategory(c.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${category === c.id ? 'bg-ink text-white' : 'bg-canvas text-ink-soft hover:bg-line'}`}>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="container-page py-6 pb-28">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
          {shown.map((p) => (
            <button key={p.id} onClick={() => setOpen(p)} className="card group overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-lg">
              <div className="relative aspect-[4/5] overflow-hidden bg-[#f2efea]">
                <ProductArt product={p} className="transition duration-300 group-hover:scale-105" />
                {p.badge && <span className="absolute left-2 top-2 rounded-full bg-accent-500 px-2.5 py-1 text-xs font-bold text-white">{p.badge}</span>}
              </div>
              <div className="p-3">
                <p className="font-bold leading-tight">{p.name}</p>
                <p className="mt-1 text-sm text-ink-soft">{p.options.some((o) => o.kind === 'choice' && o.values.some((v) => v.extraCents)) ? 'From ' : ''}{eur(p.priceCents)}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 border-t border-line bg-white p-3 shadow-[0_-8px_24px_rgba(0,0,0,0.25)] md:bottom-0 md:pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <div className="container-page flex items-center gap-3 text-ink">
            <p className="flex-1 text-sm">{justAdded ? <span className="font-semibold text-success">✓ {justAdded} added</span> : <><span className="font-bold">{count} {count === 1 ? 'item' : 'items'}</span> · {eur(subtotal)}</>}</p>
            <button className="btn-secondary font-bold" onClick={() => setBagOpen(true)}>🛍️ View bag</button>
          </div>
        </div>
      )}

      {open && <ProductSheet product={open} inBag={(sel) => bag.find((l) => l.key === `${open.id}|${JSON.stringify(sel)}`)?.qty ?? 0} onClose={() => setOpen(null)} onAdd={(sel, qty) => add(open, sel, qty)} />}

      <Sheet open={bagOpen} onClose={() => setBagOpen(false)} title="Your bag">
        {bag.length === 0 ? <p className="text-muted">Your bag is empty.</p> : (
          <div className="space-y-4">
            <ul className="divide-y divide-line">
              {bag.map((l) => (
                <li key={l.key} className="flex gap-3 py-3">
                  <div className="h-20 w-16 shrink-0 overflow-hidden rounded-xl"><ProductArt product={l.product} sel={l.sel} /></div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{l.product.name}</p>
                    <p className="text-sm text-muted">{describeSelection(l.product, l.sel)}</p>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="flex items-center rounded-lg border border-line">
                        <button className="h-9 w-9 font-bold text-ink-soft" onClick={() => setQty(l.key, l.qty - 1)} aria-label="One less">−</button>
                        <span className="w-6 text-center text-sm font-bold">{l.qty}</span>
                        <button className="h-9 w-9 font-bold text-ink-soft disabled:opacity-30" disabled={l.qty >= Math.min(10, stockLeft(l.product, l.sel) ?? 10)} onClick={() => setQty(l.key, l.qty + 1)} aria-label="One more">+</button>
                      </div>
                      <button className="text-sm font-semibold text-muted underline" onClick={() => setQty(l.key, 0)}>Remove</button>
                    </div>
                  </div>
                  <p className="font-semibold">{eur(unitPrice(l.product, l.sel) * l.qty)}</p>
                </li>
              ))}
            </ul>
            <Totals subtotal={subtotal} delivery={0} />
            <p className="text-xs text-muted">Collect free at reception, or delivery in Ireland for {eur(DELIVERY.post.cents)} (free over {eur(FREE_DELIVERY_FROM_CENTS)}). You choose at checkout.</p>
            <button className="btn-primary w-full text-lg" onClick={() => { setBagOpen(false); setStep('checkout'); window.scrollTo(0, 0); }}>Checkout</button>
          </div>
        )}
      </Sheet>
    </>
  );
}
