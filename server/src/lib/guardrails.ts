import type { Diet } from "./profile.js";

export const HIGH_VALUE_THRESHOLD = 2000;
export const MAX_QUANTITY_PER_ITEM = 20;

export type DishFacts = {
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
};

export type Profile = { diet: Diet; allergens: string[] };

export function dietAllows(diet: Diet, dish: DishFacts) {
  switch (diet) {
    case "nonveg":
      return true;
    case "eggetarian":
      return dish.vegType === "veg" || dish.vegType === "egg";
    case "veg":
      return dish.vegType === "veg";
    case "jain":
      return dish.vegType === "veg" && dish.jainFriendly;
  }
}

export function checkDish(dish: DishFacts, profile: Profile) {
  const reasons: string[] = [];
  if (!dietAllows(profile.diet, dish)) {
    const label = dish.vegType === "veg" ? "not Jain-friendly" : dish.vegType === "egg" ? "contains egg" : "non-vegetarian";
    reasons.push(`Breaks your ${profile.diet} diet (${label})`);
  }
  const hits = dish.allergens.filter((a) => profile.allergens.includes(a));
  for (const a of hits) reasons.push(`Contains ${a.replace("_", " ")}, which you are allergic to`);
  return { allowed: reasons.length === 0, reasons, allergenHits: hits };
}

export function needsHighValueAck(total: number) {
  return total > HIGH_VALUE_THRESHOLD;
}
