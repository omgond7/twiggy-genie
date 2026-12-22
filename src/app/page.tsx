import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GenieWorkspace } from "@/components/GenieWorkspace";
import { getUserFromToken } from "@/lib/auth";
import { SESSION_COOKIE_NAME } from "@/lib/constants";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const user = await getUserFromToken(token);

  if (!user) {
    redirect("/login");
  }

  return (
    <GenieWorkspace
      initialUser={{
        id: user.id,
        email: user.email,
        name: user.name,
        city: user.city,
        address: user.address,
        diet: user.diet,
        allergens: user.allergens,
        defaultBudget: user.defaultBudget,
      }}
    />
  );
}
