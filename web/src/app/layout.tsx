import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PlantPulse — контроль производства",
  description: "Чек-листы, обращения и аналитика производственных процессов",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
