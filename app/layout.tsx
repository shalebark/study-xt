import type { Metadata } from "next";
import '@fontsource/zen-kurenaido/400.css';
import '@fontsource/caveat/500.css';
import OfflineSupport from '../components/offline-support';
import "./globals.css";

export const metadata: Metadata = {
  title: "Tsuzuri · Japanese notebook",
  description: "Your Japanese, on paper. A notebook with sources close by and room for your teacher’s red pen.",
  other: {
    "study-xt-shell": "1",
  },
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body><OfflineSupport />{children}</body>
    </html>
  );
}
