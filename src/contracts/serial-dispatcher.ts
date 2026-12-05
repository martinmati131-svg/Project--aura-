import { ActuatorCommand, CommandReceipt, SafeCommandExecutor } from "./aura-wire";

export async function dispatchActuatorCommand(
  executor: SafeCommandExecutor,
  command: ActuatorCommand,
  writer?: WritableStreamDefaultWriter<Uint8Array> | null,
  piBridgeUrl?: string
): Promise<CommandReceipt> {
  return executor.execute(command, async (validCmd) => {
    const line = `${JSON.stringify(validCmd)}\n`;

    if (writer) {
      await writer.write(new TextEncoder().encode(line));
    }

    if (piBridgeUrl) {
      const res = await fetch(`${piBridgeUrl.replace(/\/$/, "")}/api/command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validCmd),
      });
      if (!res.ok) {
        throw new Error(`Pi 5 bridge rejected command (${res.status})`);
      }
    }
  });
}
