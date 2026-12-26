import { useState } from "react";
import { ALLERGENS, CITIES, DIETS, api, label, setToken, type Profile } from "../lib/api";

type Mode = "quick" | "login" | "signup";

export default function Login({ onAuth }: { onAuth: (p: Profile) => void }) {
  const [mode, setMode] = useState<Mode>("quick");
  const [diet, setDiet] = useState<(typeof DIETS)[number]>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [city, setCity] = useState<string>("Bengaluru");
  const [budget, setBudget] = useState(500);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = (a: string) => setAllergens((xs) => (xs.includes(a) ? xs.filter((x) => x !== a) : [...xs, a]));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const profile = { diet, allergens, city, budget };
      const res =
        mode === "quick"
          ? await api<{ token: string; user: Profile }>("/eval/token", { method: "POST", body: JSON.stringify(profile) })
          : mode === "login"
            ? await api<{ token: string; user: Profile }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })
            : await api<{ token: string; user: Profile }>("/auth/signup", {
                method: "POST",
                body: JSON.stringify({ ...profile, name, email, password, address }),
              });
      setToken(res.token);
      onAuth(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-orange-500";

  return (
    <main className="min-h-screen bg-gradient-to-b from-orange-50 to-white flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <div className="text-5xl">🧞</div>
          <h1 className="mt-2 text-3xl font-bold text-stone-900">Genie</h1>
          <p className="text-stone-600">Tell Genie what you feel like eating. It orders from Twiggy, safely.</p>
        </div>
        <div className="rounded-2xl bg-white shadow-sm border border-stone-200 p-6">
          <div className="flex gap-1 rounded-lg bg-stone-100 p-1 text-sm mb-5">
            {(["quick", "login", "signup"] as Mode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`flex-1 rounded-md py-1.5 font-medium ${mode === m ? "bg-white shadow-sm text-stone-900" : "text-stone-500"}`}
              >
                {m === "quick" ? "Quick start" : m === "login" ? "Sign in" : "Sign up"}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="space-y-4">
            {mode !== "quick" && (
              <>
                {mode === "signup" && <input className={input} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} required />}
                <input className={input} type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                <input
                  className={input}
                  type="password"
                  placeholder="Password (8+ characters)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={mode === "signup" ? 8 : undefined}
                />
              </>
            )}
            {mode !== "login" && (
              <>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-1.5">Diet</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {DIETS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDiet(d)}
                        className={`rounded-lg border py-1.5 text-sm capitalize ${diet === d ? "border-orange-500 bg-orange-50 text-orange-700" : "border-stone-200 text-stone-600"}`}
                      >
                        {d === "nonveg" ? "non-veg" : d}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-1.5">Allergies</div>
                  <div className="flex flex-wrap gap-1.5">
                    {ALLERGENS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggle(a)}
                        className={`rounded-full border px-3 py-1 text-sm ${allergens.includes(a) ? "border-red-400 bg-red-50 text-red-700" : "border-stone-200 text-stone-600"}`}
                      >
                        {label(a)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    City
                    <select className={`${input} mt-1.5 normal-case font-normal tracking-normal`} value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                    Usual budget (₹)
                    <input
                      className={`${input} mt-1.5 font-normal`}
                      type="number"
                      min={50}
                      step={50}
                      value={budget}
                      onChange={(e) => setBudget(Number(e.target.value))}
                    />
                  </label>
                </div>
                {mode === "signup" && (
                  <input className={input} placeholder="Delivery address" value={address} onChange={(e) => setAddress(e.target.value)} required minLength={3} />
                )}
              </>
            )}
            {error && <p className="text-sm text-red-600">{error}</p>}
            <button disabled={busy} className="w-full rounded-lg bg-orange-600 py-2.5 font-semibold text-white hover:bg-orange-700 disabled:opacity-60">
              {busy ? "…" : mode === "quick" ? "Start ordering" : mode === "login" ? "Sign in" : "Create account"}
            </button>
            {mode === "quick" && <p className="text-xs text-center text-stone-500">Creates a demo account delivering to the city centre.</p>}
          </form>
        </div>
      </div>
    </main>
  );
}
