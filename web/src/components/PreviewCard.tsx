import { rupees } from "../lib/api";

export type Preview = {
  confirmation_id: string;
  restaurant: { name: string };
  items: { dish_id: string; name: string; quantity: number; unit_price: number; line_total: number }[];
  total: number;
  eta_minutes: number;
  deliver_to: string;
  needs_high_value_ack: boolean;
  warnings: string[];
};

export default function PreviewCard({
  preview,
  active,
  onConfirm,
  onChange,
}: {
  preview: Preview;
  active: boolean;
  onConfirm: () => void;
  onChange: () => void;
}) {
  return (
    <div className={`rounded-xl border-2 bg-white p-4 ${active ? "border-orange-400" : "border-stone-200 opacity-70"}`}>
      <div className="flex items-center justify-between">
        <div className="font-semibold text-stone-900">Order preview</div>
        <div className="text-xs text-stone-500">{preview.restaurant.name}</div>
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {preview.items.map((i) => (
          <li key={i.dish_id} className="flex justify-between">
            <span>
              {i.quantity} × {i.name}
            </span>
            <span>{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex justify-between border-t border-stone-100 pt-2 font-semibold">
        <span>Total</span>
        <span>{rupees(preview.total)}</span>
      </div>
      <div className="mt-1 text-xs text-stone-500">
        ~{preview.eta_minutes} min · {preview.deliver_to}
      </div>
      {preview.needs_high_value_ack && (
        <div className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-800">
          Above ₹2,000: Genie will ask you to confirm the amount a second time.
        </div>
      )}
      {active && (
        <div className="mt-3 flex gap-2">
          <button onClick={onConfirm} className="flex-1 rounded-lg bg-orange-600 py-2 text-sm font-semibold text-white hover:bg-orange-700">
            Yes, place order
          </button>
          <button onClick={onChange} className="rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-700 hover:bg-stone-50">
            Change something
          </button>
        </div>
      )}
    </div>
  );
}
