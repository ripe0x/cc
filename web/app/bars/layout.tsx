import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "bars",
  description: "Bars held by the protocol.",
  openGraph: { title: "bars", description: "Bars held by the protocol." },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
