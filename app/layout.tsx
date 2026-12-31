import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lupa",
  description: "Leé el 5-10% del código que escribió un agente, no el 100%.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
