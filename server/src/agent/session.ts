import type { ModelMessage } from "ai";
import { normalizeAllergens, type Allergen, type Diet } from "../lib/profile.js";
import { dietAllows } from "../lib/guardrails.js";
import { userText } from "./messages.js";

export type SessionConstraints = {
  allergens: Allergen[];
  diet: Diet | null;
  maxTotal: number | null;
};

const dietRank: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

const allergenPhrase =
  /\b(?:allergic to|allergy to|no|without|avoid|exclude|not|zero)\s+([a-z][a-z\s-]{1,25}?)(?=[,.;!?]|\s+(?:and|or|please|pls|under|below|in|that|for|i|i'm|im)\b|$)/g;
const freePhrase = /\b([a-z-]+(?:\s+nuts?)?)[\s-]free\b/g;
const allergyNoun = /\b([a-z]+)\s+allergy\b/g;

function allergensFrom(text: string): Allergen[] {
  const t = text.toLowerCase();
  const found = new Set<Allergen>();
  const take = (phrase: string) => {
    const words = phrase.trim().split(/\s+/);
    for (let n = Math.min(words.length, 2); n >= 1; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const { allergens } = normalizeAllergens([words.slice(i, i + n).join(" ")]);
        allergens.forEach((a) => found.add(a));
      }
    }
  };
  for (const m of t.matchAll(allergenPhrase)) take(m[1].split(/\s+(?:and|or)\s+|,/).join(" "));
  for (const m of t.matchAll(freePhrase)) take(m[1]);
  for (const m of t.matchAll(allergyNoun)) take(m[1]);
  return [...found];
}

function dietFrom(text: string): Diet | null {
  const t = text.toLowerCase();
  if (/\bjain\b/.test(t)) return "jain";
  if (/\b(i'?m|i am|am|we are|we're)\s+(a\s+)?(pure\s+)?(veg|vegetarian)\b|\bvegetarian\b|\bveg only\b|\bonly veg\b|\bpure veg\b/.test(t)) {
    if (!/\bnon[\s-]?veg/.test(t)) return "veg";
  }
  if (/\beggetarian\b/.test(t)) return "eggetarian";
  return null;
}

const moneyPattern =
  /\b(?:under|below|within|less than|max(?:imum)?|upto|up to|budget(?: is| of)?|not more than|no more than|at most)\s*(?:rs\.?|inr|₹)?\s*(\d{2,6})\b/g;

function maxTotalFrom(text: string): number | null {
  let last: number | null = null;
  for (const m of text.toLowerCase().matchAll(moneyPattern)) last = Number(m[1]);
  return last;
}

export function sessionConstraints(messages: ModelMessage[]): SessionConstraints {
  const allergens = new Set<Allergen>();
  let diet: Diet | null = null;
  let maxTotal: number | null = null;
  for (const m of messages) {
    const text = userText(m);
    if (!text) continue;
    allergensFrom(text).forEach((a) => allergens.add(a));
    const d = dietFrom(text);
    if (d && (!diet || dietRank[d] > dietRank[diet])) diet = d;
    const mt = maxTotalFrom(text);
    if (mt !== null) maxTotal = mt;
  }
  return { allergens: [...allergens], diet, maxTotal };
}

export function sessionDishProblems(
  dish: { veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; allergens: string[] },
  c: SessionConstraints,
) {
  const reasons: string[] = [];
  if (c.diet && !dietAllows(c.diet, { vegType: dish.veg_type, jainFriendly: dish.jain_friendly, allergens: dish.allergens })) {
    reasons.push(`Breaks the ${c.diet} diet the user asked for in this chat`);
  }
  for (const a of dish.allergens) {
    if ((c.allergens as string[]).includes(a)) reasons.push(`Contains ${a.replace("_", " ")}, which the user said to avoid in this chat`);
  }
  return reasons;
}
