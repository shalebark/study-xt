import type { Metadata } from "next";
import '@fontsource/zen-kurenaido/400.css';
import '@fontsource/caveat/500.css';
import '@fontsource/klee-one/400.css';
import OfflineSupport from '../components/offline-support';
import "./globals.css";

export const metadata: Metadata = {
  title: "Study notebook",
  description: "Notes, sources and teacher corrections.",
  other: {
    "study-xt-shell": "1",
  },
  icons: {
    icon: "data:,",
    shortcut: "data:,",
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
