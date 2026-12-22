import { NextResponse } from "next/server";
import { getCityWeatherContext } from "@/lib/agent/weather";
import { authenticateRequest } from "@/lib/auth";
import { getUserPreferences } from "@/lib/commerce/orders";
import { jsonError } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { user } = await authenticateRequest(req);
    const [weather, preferences] = await Promise.all([
      getCityWeatherContext(user.city),
      getUserPreferences(user),
    ]);

    const prompts: string[] = [];
    if (preferences.usual_dishes.length > 0) {
      const top = preferences.usual_dishes[0];
      prompts.push(`Order my usual ${top.name} from ${top.restaurant_name}`);
    }
    prompts.push(weather.suggested_query);
    if (user.diet === "jain") {
      prompts.push("Get me a light Jain lunch under 300");
    } else if (user.diet === "veg") {
      prompts.push("Order something spicy under ₹300 arriving in 30 mins");
    } else {
      prompts.push("Chicken biryani for two arriving fast");
    }
    prompts.push("Kuch spicy veg mangwa do 300 ke andar");

    return NextResponse.json({
      weather,
      preferences,
      prompts: prompts.slice(0, 4),
    });
  } catch (err) {
    return jsonError(err);
  }
}
