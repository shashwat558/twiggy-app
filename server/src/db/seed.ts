import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { db, sql, schema } from "./client.js";

type RawRestaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
};

type RawDish = {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
};

const dataDir = join(dirname(fileURLToPath(import.meta.url)), "../../data");
const load = <T>(file: string): T => JSON.parse(readFileSync(join(dataDir, file), "utf8"));

const rawRestaurants = load<RawRestaurant[]>("restaurants.json");
const rawDishes = load<RawDish[]>("dishes.json");

if (process.argv.includes("--if-empty")) {
  const [{ n }] = await sql`select count(*)::int as n from restaurants`;
  if (n > 0) {
    console.log(`Database already has ${n} restaurants, skipping seed`);
    await sql.end();
    process.exit(0);
  }
}

await db.transaction(async (tx) => {
  await tx.delete(schema.orderItems);
  await tx.delete(schema.orders);
  await tx.delete(schema.confirmations);
  await tx.delete(schema.cartItems);
  await tx.delete(schema.dishes);
  await tx.delete(schema.restaurants);

  await tx.insert(schema.restaurants).values(
    rawRestaurants.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.description,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
    })),
  );

  for (let i = 0; i < rawDishes.length; i += 500) {
    await tx.insert(schema.dishes).values(
      rawDishes.slice(i, i + 500).map((d) => ({
        id: d.id,
        restaurantId: d.restaurant_id,
        name: d.name,
        vegType: d.veg_type,
        jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level,
        allergens: d.allergens,
        price: d.price,
        prepMinutes: d.prep_minutes,
        rating: d.rating,
      })),
    );
  }
});

console.log(`Seeded ${rawRestaurants.length} restaurants and ${rawDishes.length} dishes`);
await sql.end();
