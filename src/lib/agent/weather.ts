import { getCityDefaults } from "@/lib/security/normalizer";

export interface WeatherContext {
  city: string;
  temperature_c: number | null;
  condition: string;
  is_rainy: boolean;
  meal_slot: "Breakfast" | "Lunch" | "Evening Snacks" | "Dinner" | "Late Night";
  suggested_query: string;
  headline: string;
}

const weatherCache = new Map<string, { data: Omit<WeatherContext, "meal_slot" | "suggested_query" | "headline">; fetchedAt: number }>();

function getMealSlotIST(now = new Date()): WeatherContext["meal_slot"] {
  const istHour = (now.getUTCHours() + 5 + Math.floor((now.getUTCMinutes() + 30) / 60)) % 24;
  if (istHour >= 6 && istHour < 11) return "Breakfast";
  if (istHour >= 11 && istHour < 16) return "Lunch";
  if (istHour >= 16 && istHour < 19) return "Evening Snacks";
  if (istHour >= 19 && istHour < 23) return "Dinner";
  return "Late Night";
}

function wmoCodeToCondition(code: number): { condition: string; isRainy: boolean } {
  if (code === 0) return { condition: "Clear", isRainy: false };
  if (code <= 3) return { condition: "Partly Cloudy", isRainy: false };
  if (code >= 45 && code <= 48) return { condition: "Hazy / Foggy", isRainy: false };
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95) {
    return { condition: "Rainy", isRainy: true };
  }
  return { condition: "Mild", isRainy: false };
}

export async function getCityWeatherContext(cityInput: string): Promise<WeatherContext> {
  const cityInfo = getCityDefaults(cityInput);
  const meal_slot = getMealSlotIST();

  let weather: Omit<WeatherContext, "meal_slot" | "suggested_query" | "headline"> = {
    city: cityInfo.city,
    temperature_c: null,
    condition: "Pleasant",
    is_rainy: false,
  };

  const cached = weatherCache.get(cityInfo.city);
  if (cached && Date.now() - cached.fetchedAt < 15 * 60 * 1000) {
    weather = cached.data;
  } else {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${cityInfo.lat}&longitude=${cityInfo.lng}&current=temperature_2m,weather_code`,
        { signal: controller.signal, next: { revalidate: 900 } },
      );
      clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json()) as {
          current?: { temperature_2m?: number; weather_code?: number };
        };
        const temp = json.current?.temperature_2m;
        const code = json.current?.weather_code ?? 0;
        const mapped = wmoCodeToCondition(code);
        weather = {
          city: cityInfo.city,
          temperature_c: typeof temp === "number" ? Math.round(temp) : null,
          condition: mapped.condition,
          is_rainy: mapped.isRainy,
        };
        weatherCache.set(cityInfo.city, { data: weather, fetchedAt: Date.now() });
      }
    } catch {
      // Graceful fallback — weather suggestions never break core ordering
    }
  }

  let suggested_query = "spicy biryani under 350";
  let headline = `${meal_slot} in ${weather.city}`;

  if (weather.is_rainy) {
    suggested_query = "hot spicy street food under 250";
    headline = `Rainy ${meal_slot.toLowerCase()} in ${weather.city} — craving something hot & crispy?`;
  } else if (weather.temperature_c !== null && weather.temperature_c >= 32) {
    suggested_query = "light healthy or dessert under 250";
    headline = `Warm ${weather.temperature_c}°C in ${weather.city} — try something light or cool`;
  } else if (meal_slot === "Breakfast") {
    suggested_query = "South Indian dosa breakfast under 250";
    headline = `Good morning ${weather.city} — quick South Indian bites?`;
  } else if (meal_slot === "Evening Snacks") {
    suggested_query = "Street Food snacks under 200";
    headline = `Chai-time in ${weather.city} — crispy evening snacks?`;
  } else if (meal_slot === "Late Night") {
    suggested_query = "Biryani under 350";
    headline = `Late-night cravings in ${weather.city}?`;
  } else if (meal_slot === "Lunch") {
    suggested_query = "quick lunch under 300 arriving in 30 minutes";
    headline = `Lunchtime in ${weather.city} — need something quick & satisfying?`;
  } else {
    suggested_query = "North Indian dinner under 350";
    headline = `Dinner time in ${weather.city} — craving comfort food tonight?`;
  }

  return {
    ...weather,
    meal_slot,
    suggested_query,
    headline,
  };
}
