"use client";

import { NotDeployed } from "@/components/NotDeployed";
import { TreasuryBars } from "@/components/TreasuryBars";
import { engineDeployed } from "@/lib/config";

export default function BarsPage() {
  if (!engineDeployed) return <NotDeployed />;
  return (
    <main className="page bars">
      <TreasuryBars />
    </main>
  );
}
