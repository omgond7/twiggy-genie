import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Twiggy Genie — Order Food Over MCP",
  description:
    "Order food from any AI assistant over MCP, or chat with Twiggy Genie. Code-enforced allergen, diet, budget, and prompt-injection guardrails.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[var(--twiggy-bg)] text-[var(--twiggy-ink)] antialiased">
        {children}
      </body>
    </html>
  );
}
