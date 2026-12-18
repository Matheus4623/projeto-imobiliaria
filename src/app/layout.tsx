import type { Metadata } from "next";
import "@fontsource-variable/geist";
import { Theme } from "@/components/theme";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Gran Sul Financeiro",
    template: "%s | Gran Sul Financeiro",
  },
  description: "Gestão financeira e administrativa da Gran Sul Imóveis.",
  icons: { icon: "/marca/icone.png" },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>
        <Theme>{children}</Theme>
      </body>
    </html>
  );
}
