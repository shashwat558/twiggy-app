import { useEffect, useState } from "react";
import { api, getToken, label, rupees, type Cart, type Order, type Profile } from "../lib/api";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

function useCart(refreshKey: number) {
  const [cart, setCart] = useState<Cart | null>(null);
  useEffect(() => {
    let live = true;
    api<Cart>("/me/cart")
      .then((c) => live && setCart(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refreshKey]);
  return cart;
}

function useLatestOrder(refreshKey: number) {
  const [order, setOrder] = useState<Order | null>(null);
  useEffect(() => {
    let live = true;
    api<{ orders: Order[] }>("/me/orders?limit=1")
      .then((r) => live && setOrder(r.orders[0] ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [refreshKey]);

  const id = order?.order_id;
  const done = !order || order.status === "DELIVERED" || order.status === "CANCELLED";
  useEffect(() => {
    if (!id || done) return;
    const es = new EventSource(`/api/me/orders/${id}/events?token=${encodeURIComponent(getToken() ?? "")}`);
    es.addEventListener("order", (e) => setOrder(JSON.parse((e as MessageEvent).data)));
    return () => es.close();
  }, [id, done]);
  return [order, setOrder] as const;
}

function CartCard({ cart }: { cart: Cart | null }) {
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-stone-900">🛒 Cart</h2>
        {cart?.restaurant && <span className="text-xs text-stone-500">{cart.item_count} items</span>}
      </div>
      {!cart || !cart.restaurant ? (
        <p className="mt-2 text-sm text-stone-500">Empty. Ask Genie for something.</p>
      ) : (
        <>
          <div className="mt-1 text-sm text-stone-600">
            {cart.restaurant.name}
            {!cart.restaurant.is_open && <span className="ml-1 text-red-600">(closed)</span>}
          </div>
          <ul className="mt-3 space-y-2">
            {cart.items.map((i) => (
              <li key={i.dish_id} className="flex items-start justify-between gap-2 text-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className={`inline-block h-2.5 w-2.5 shrink-0 rounded-sm border ${i.veg_type === "veg" ? "border-green-600 bg-green-500" : i.veg_type === "egg" ? "border-yellow-600 bg-yellow-400" : "border-red-700 bg-red-600"}`} />
                    <span className="truncate">{i.name}</span>
                  </div>
                  <div className="text-xs text-stone-500">
                    {i.quantity} × {rupees(i.unit_price)}
                    {!i.allowed_for_you && <span className="ml-1 text-red-600">not allowed for you</span>}
                  </div>
                </div>
                <span className="shrink-0 font-medium">{rupees(i.line_total)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 border-t border-stone-100 pt-2 text-sm">
            <div className="flex justify-between font-semibold">
              <span>Total</span>
              <span>{rupees(cart.total)}</span>
            </div>
            {cart.eta_minutes !== null && <div className="text-xs text-stone-500">Arrives in about {cart.eta_minutes} min</div>}
          </div>
          {cart.warnings.length > 0 && (
            <ul className="mt-2 space-y-1">
              {cart.warnings.map((w) => (
                <li key={w} className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
                  {w}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function OrderCard({ order, onChange }: { order: Order | null; onChange: (o: Order) => void }) {
  const [busy, setBusy] = useState(false);
  if (!order) return null;
  const cancel = async () => {
    setBusy(true);
    try {
      onChange(await api<Order>(`/me/orders/${order.order_id}/cancel`, { method: "POST" }));
    } finally {
      setBusy(false);
    }
  };
  const reached = new Set(order.history.map((h) => h.status));
  const cancelled = order.status === "CANCELLED";
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-stone-900">🛵 Latest order</h2>
        <span className="font-mono text-xs text-stone-500">{order.order_id}</span>
      </div>
      <div className="mt-1 text-sm text-stone-600">
        {order.restaurant.name} · {rupees(order.total)}
      </div>
      {cancelled ? (
        <div className="mt-3 rounded bg-stone-100 px-2 py-1 text-sm text-stone-600">Cancelled</div>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {STEPS.map((s) => {
            const on = reached.has(s);
            const current = order.status === s;
            return (
              <li key={s} className="flex items-center gap-2 text-sm">
                <span className={`h-2.5 w-2.5 rounded-full ${on ? "bg-orange-500" : "bg-stone-200"} ${current && s !== "DELIVERED" ? "animate-pulse" : ""}`} />
                <span className={`capitalize ${on ? "text-stone-900" : "text-stone-400"} ${current ? "font-semibold" : ""}`}>{label(s.toLowerCase())}</span>
              </li>
            );
          })}
        </ol>
      )}
      {order.next_status && !cancelled && (
        <div className="mt-2 text-xs text-stone-500">
          Next: {label(order.next_status.status.toLowerCase())} at {new Date(order.next_status.expected_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </div>
      )}
      <div className="mt-2 flex items-center justify-between text-[11px] text-stone-400">
        <span>{order.status === "DELIVERED" || cancelled ? "" : "● live"}</span>
        {order.can_cancel && (
          <button disabled={busy} onClick={cancel} className="text-xs text-red-600 hover:underline disabled:opacity-50">
            Cancel order
          </button>
        )}
      </div>
    </section>
  );
}

type Prefs = {
  notes: { id: number; note: string }[];
  order_count: number;
  favourite_dishes: { dish_id: string; name: string; restaurant_name: string; times: number }[];
  favourite_cuisines: { cuisine: string; times: number }[];
  typical_spice_level: number | null;
  average_order_total: number | null;
};

function MemoryCard({ refreshKey }: { refreshKey: number }) {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const load = () =>
    api<Prefs>("/me/preferences")
      .then(setPrefs)
      .catch(() => {});
  useEffect(() => {
    void load();
  }, [refreshKey]);
  if (!prefs) return null;
  const forget = async (id: number) => {
    await api(`/me/preferences/notes/${id}`, { method: "DELETE" }).catch(() => {});
    void load();
  };
  const empty = !prefs.notes.length && !prefs.order_count;
  return (
    <section className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
      <h2 className="font-semibold text-stone-900">🧠 Genie remembers</h2>
      {empty ? (
        <p className="mt-2 text-stone-500">Nothing yet. Order something, or say "remember I like it less oily".</p>
      ) : (
        <div className="mt-2 space-y-2">
          {prefs.notes.length > 0 && (
            <ul className="space-y-1">
              {prefs.notes.map((n) => (
                <li key={n.id} className="group flex items-start justify-between gap-2 rounded bg-violet-50 px-2 py-1 text-xs text-violet-900">
                  <span>{n.note}</span>
                  <button onClick={() => forget(n.id)} className="text-violet-400 hover:text-violet-900" title="Forget">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
          {prefs.favourite_dishes.length > 0 && (
            <div className="text-xs text-stone-600">
              <span className="text-stone-400">Often orders: </span>
              {prefs.favourite_dishes.slice(0, 3).map((d) => `${d.name} (${d.times}×)`).join(", ")}
            </div>
          )}
          {prefs.order_count > 0 && (
            <div className="text-xs text-stone-600">
              <span className="text-stone-400">Usual: </span>
              {prefs.favourite_cuisines.map((c) => c.cuisine).join(", ")}
              {prefs.typical_spice_level !== null && ` · spice ${prefs.typical_spice_level}/5`}
              {prefs.average_order_total !== null && ` · ~${rupees(prefs.average_order_total)}`}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function SidePanel({ profile, refreshKey, onLogout }: { profile: Profile; refreshKey: number; onLogout: () => void }) {
  const cart = useCart(refreshKey);
  const [order, setOrder] = useLatestOrder(refreshKey);
  return (
    <aside className="flex flex-col gap-3">
      <section className="rounded-xl border border-stone-200 bg-white p-4 text-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-stone-900">👤 {profile.name}</h2>
          <button onClick={onLogout} className="text-xs text-stone-500 hover:text-stone-900">
            Sign out
          </button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-green-50 px-2 py-0.5 text-xs capitalize text-green-700">{profile.diet === "nonveg" ? "non-veg" : profile.diet}</span>
          {profile.allergens.map((a) => (
            <span key={a} className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">
              no {label(a)}
            </span>
          ))}
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">{profile.city}</span>
          <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-700">budget {rupees(profile.budget)}</span>
        </div>
      </section>
      <CartCard cart={cart} />
      <OrderCard order={order} onChange={setOrder} />
      <MemoryCard refreshKey={refreshKey} />
    </aside>
  );
}
