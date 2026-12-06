import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AI-XForce Portal",
  description: "Benutzerverwaltung für AI-Workforce",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="de"><body>{children}</body></html>;
}
