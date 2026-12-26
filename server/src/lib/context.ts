import { CITIES, type City } from "./profile.js";

export type Weather = { temperature_c: number; condition: "rain" | "storm" | "cloudy" | "clear" | "fog"; is_day: boolean };

const CACHE_MS = 30 * 60_000;
const cache = new Map<string, { at: number; weather: Weather | null }>();

function condition(code: number): Weather["condition"] {
  if (code >= 95) return "storm";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code === 45 || code === 48) return "fog";
  if (code >= 2) return "cloudy";
  return "clear";
}

export async function cityWeather(city: string): Promise<Weather | null> {
  if (process.env.WEATHER === "off") return null;
  const hit = cache.get(city);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.weather;
  const c = CITIES[city as City];
  if (!c) return null;
  let weather: Weather | null = null;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lng}&current=temperature_2m,weather_code,is_day&timezone=Asia%2FKolkata`;
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    if (res.ok) {
      const j = (await res.json()) as { current: { temperature_2m: number; weather_code: number; is_day: number } };
      weather = { temperature_c: Math.round(j.current.temperature_2m), condition: condition(j.current.weather_code), is_day: j.current.is_day === 1 };
    }
  } catch {
    weather = null;
  }
  cache.set(city, { at: Date.now(), weather });
  return weather;
}

export function istNow(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  const hh = ist.getUTCHours();
  const mm = String(ist.getUTCMinutes()).padStart(2, "0");
  const meal = hh >= 5 && hh < 11 ? "breakfast" : hh >= 11 && hh < 16 ? "lunch" : hh >= 16 && hh < 19 ? "evening snacks" : hh >= 19 && hh < 23 ? "dinner" : "late-night food";
  return { time: `${hh}:${mm} IST`, hour: hh, meal };
}

const MEAL_IDEAS: Record<string, string[]> = {
  breakfast: ["Idli or dosa for breakfast", "A quick poha or upma"],
  lunch: ["A filling thali for lunch", "Biryani for lunch"],
  "evening snacks": ["Chaat or samosas for the evening", "Something sweet with chai"],
  dinner: ["A light dinner under ₹300", "Paneer or dal with rotis for dinner"],
  "late-night food": ["Something quick that's still open", "A late-night dessert"],
};

export function suggestionFor(meal: string, w: Weather | null) {
  const ideas = [...(MEAL_IDEAS[meal] ?? MEAL_IDEAS.dinner)];
  if (w?.condition === "rain" || w?.condition === "storm") ideas.unshift("It's raining: hot pakoras or soup?");
  else if (w && w.temperature_c >= 33) ideas.unshift("It's hot out: something light, or a cold dessert?");
  else if (w && w.temperature_c <= 15) ideas.unshift("It's chilly: something hot and spicy?");
  return ideas.slice(0, 3);
}

export async function orderingContext(city: string) {
  const now = istNow();
  const weather = await cityWeather(city);
  return { ...now, city, weather, suggestions: suggestionFor(now.meal, weather) };
}

export function describeContext(ctx: Awaited<ReturnType<typeof orderingContext>>) {
  const w = ctx.weather ? `, weather in ${ctx.city}: ${ctx.weather.condition}, ${ctx.weather.temperature_c}°C` : "";
  return `${ctx.time} (typical meal now: ${ctx.meal})${w}`;
}
