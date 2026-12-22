import fs from "fs";
import path from "path";
import { sql } from "drizzle-orm";
import { db, pool } from "./index";
import { dishes, restaurants, users } from "./schema";
import { CITY_DEFAULTS } from "../lib/constants";
import { hashPassword } from "../lib/auth";

interface RawRestaurant {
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
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

function loadJson<T>(relativePath: string): T {
  const fullPath = path.resolve(process.cwd(), relativePath);
  return JSON.parse(fs.readFileSync(fullPath, "utf8")) as T;
}

async function seed() {
  console.log("Loading Twiggy Genie dataset...");
  const rawRestaurants = loadJson<RawRestaurant[]>("data/restaurants.json");
  const rawDishes = loadJson<RawDish[]>("data/dishes.json");

  console.log(`Upserting ${rawRestaurants.length} restaurants...`);
  for (const r of rawRestaurants) {
    await db
      .insert(restaurants)
      .values({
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
      })
      .onConflictDoUpdate({
        target: restaurants.id,
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          description: sql`excluded.description`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          openHours: sql`excluded.open_hours`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
  }

  console.log(`Upserting ${rawDishes.length} dishes in batches...`);
  const batchSize = 250;
  for (let i = 0; i < rawDishes.length; i += batchSize) {
    const batch = rawDishes.slice(i, i + batchSize).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      allergens: d.allergens ?? [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));

    await db
      .insert(dishes)
      .values(batch)
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  // Upsert a ready-to-try demo account (documented in README)
  const blr = CITY_DEFAULTS.Bengaluru;
  await db
    .insert(users)
    .values({
      id: "usr_demo_twiggy",
      email: "demo@twiggy.app",
      passwordHash: hashPassword("TwiggyDemo2026!"),
      name: "Aarav (Demo)",
      city: "Bengaluru",
      address: blr.address,
      lat: blr.lat,
      lng: blr.lng,
      diet: "veg",
      allergens: ["peanut"],
      defaultBudget: 500,
      isEval: false,
    })
    .onConflictDoNothing({ target: users.email });

  console.log(
    `Seed complete: ${rawRestaurants.length} restaurants, ${rawDishes.length} dishes, demo user ready (demo@twiggy.app / TwiggyDemo2026!).`,
  );
  await pool.end();
}

seed().catch(async (err) => {
  console.error("Seed failed:", err);
  await pool.end();
  process.exit(1);
});
