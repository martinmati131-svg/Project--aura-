import { CommandConsole } from "@/components/CommandConsole";
import { ModelRegistryCard } from "@/components/ModelRegistryCard";
import { SessionBadge } from "@/components/SessionBadge";
import { XorCheckpointCard } from "@/components/XorCheckpointCard";

export default function DashboardPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">AURA Telemetry Dashboard</h1>
        <SessionBadge />
      </header>
      <CommandConsole />
      <ModelRegistryCard />
      <XorCheckpointCard />
    </main>
  );
}
