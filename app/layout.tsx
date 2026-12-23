import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

/** Drawn by the Braille Institute so that similar letters are hard to mix up. */
const atkinson = Atkinson_Hyperlegible_Next({
  subsets: ["latin", "latin-ext"],
  variable: "--font-atkinson",
  display: "swap",
});

export const metadata: Metadata = {
  title: "FormBridge: paper forms, in your language",
  description:
    "Take a photo of a paper form. FormBridge explains each question, asks for your answers in your language, and gives you a filled form to print.",
};

export const viewport: Viewport = { themeColor: "#14203a", colorScheme: "light" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={atkinson.variable}>
      <body>{children}</body>
    </html>
  );
}
