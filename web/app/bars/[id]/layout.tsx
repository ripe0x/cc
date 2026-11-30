import type { Metadata } from "next";

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 0) return {};
  const title = `Bar #${id}`;
  const description = `Bar #${id} of the protocol's Bars.`;
  return { title, description, openGraph: { title, description } };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
