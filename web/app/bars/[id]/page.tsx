import { notFound } from "next/navigation";
import { LiveBar } from "@/components/BarLive";

export default function BarDetail({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id < 0) notFound();
  return <LiveBar id={id} />;
}
