export type AuraScope = "telemetry:read" | "actuator:operate" | "estop:trigger";

export type ActuatorAxis = "X" | "Y" | "Z" | "GRIPPER";

export type ActuatorCommand =
  | {
      kind: "ESTOP";
      id: string;
      issuedAt: number;
    }
  | {
      kind: "ESTOP_CLEAR";
      id: string;
      issuedAt: number;
    }
  | {
      kind: "CALIBRATE";
      id: string;
      issuedAt: number;
      ttlMs: number;
    }
  | {
      kind: "MOTOR_JOG";
      id: string;
      axis: ActuatorAxis;
      steps: number;
      speedRpm: number;
      issuedAt: number;
      ttlMs: number;
    };

export type CommandReceiptStatus =
  | "EXECUTED"
  | "DUPLICATE_RETIRED"
  | "EXPIRED_RETIRED"
  | "REJECTED_ESTOP_ACTIVE";

export interface CommandReceipt {
  id: string;
  kind: ActuatorCommand["kind"];
  status: CommandReceiptStatus;
  executedAt: number;
  reason?: string;
}

export interface CommandOutboxEntry {
  command: ActuatorCommand;
  status: "PENDING" | "SENT" | "RETIRED";
  attempts: number;
  updatedAt: number;
  receipt?: CommandReceipt;
}

export class SafeCommandExecutor {
  private estopLatched = false;
  private processedIds = new Set<string>();
  private outbox = new Map<string, CommandOutboxEntry>();

  public isEstopLatched(): boolean {
    return this.estopLatched;
  }

  public getOutboxSnapshot(): CommandOutboxEntry[] {
    return Array.from(this.outbox.values());
  }

  public enqueue(command: ActuatorCommand): CommandOutboxEntry {
    const existing = this.outbox.get(command.id);
    if (existing) {
      return existing;
    }
    const entry: CommandOutboxEntry = {
      command,
      status: "PENDING",
      attempts: 0,
      updatedAt: Date.now(),
    };
    this.outbox.set(command.id, entry);
    return entry;
  }

  public async execute(
    command: ActuatorCommand,
    sendToSerialOrPi: (cmd: ActuatorCommand) => Promise<void>,
    now = Date.now()
  ): Promise<CommandReceipt> {
    const entry = this.enqueue(command);
    entry.attempts += 1;
    entry.updatedAt = now;

    // 1. E-Stop always bypasses motion guards, executes immediately, and latches
    if (command.kind === "ESTOP") {
      this.estopLatched = true;
      await sendToSerialOrPi(command);
      this.processedIds.add(command.id);
      const receipt: CommandReceipt = {
        id: command.id,
        kind: command.kind,
        status: "EXECUTED",
        executedAt: now,
      };
      entry.status = "SENT";
      entry.receipt = receipt;
      return receipt;
    }

    // 2. Explicit E-Stop clear (requires dedicated ESTOP_CLEAR command)
    if (command.kind === "ESTOP_CLEAR") {
      if (this.processedIds.has(command.id)) {
        const dupReceipt: CommandReceipt = {
          id: command.id,
          kind: command.kind,
          status: "DUPLICATE_RETIRED",
          executedAt: now,
          reason: "Command ID already processed",
        };
        entry.status = "RETIRED";
        entry.receipt = dupReceipt;
        return dupReceipt;
      }
      this.processedIds.add(command.id);
      this.estopLatched = false;
      await sendToSerialOrPi(command);
      const receipt: CommandReceipt = {
        id: command.id,
        kind: command.kind,
        status: "EXECUTED",
        executedAt: now,
      };
      entry.status = "SENT";
      entry.receipt = receipt;
      return receipt;
    }

    // 3. Idempotency check: retire duplicate command IDs across reconnects/retries
    if (this.processedIds.has(command.id)) {
      const receipt: CommandReceipt = {
        id: command.id,
        kind: command.kind,
        status: "DUPLICATE_RETIRED",
        executedAt: now,
        reason: "Duplicate command ID retired",
      };
      entry.status = "RETIRED";
      entry.receipt = receipt;
      return receipt;
    }

    // 4. Latch guard: reject motion/calibration while E-Stop is active
    if (this.estopLatched) {
      this.processedIds.add(command.id);
      const receipt: CommandReceipt = {
        id: command.id,
        kind: command.kind,
        status: "REJECTED_ESTOP_ACTIVE",
        executedAt: now,
        reason: "E-Stop latch is active",
      };
      entry.status = "RETIRED";
      entry.receipt = receipt;
      return receipt;
    }

    // 5. TTL guard: retire stale motion/calibration commands delayed in transit
    const ageMs = now - command.issuedAt;
    if (ageMs > command.ttlMs) {
      this.processedIds.add(command.id);
      const receipt: CommandReceipt = {
        id: command.id,
        kind: command.kind,
        status: "EXPIRED_RETIRED",
        executedAt: now,
        reason: `Exceeded TTL (${ageMs}ms > ${command.ttlMs}ms)`,
      };
      entry.status = "RETIRED";
      entry.receipt = receipt;
      return receipt;
    }

    // 6. Commit execution
    this.processedIds.add(command.id);
    await sendToSerialOrPi(command);
    const receipt: CommandReceipt = {
      id: command.id,
      kind: command.kind,
      status: "EXECUTED",
      executedAt: now,
    };
    entry.status = "SENT";
    entry.receipt = receipt;
    return receipt;
  }

  public retireStalePending(now = Date.now()): CommandReceipt[] {
    const retired: CommandReceipt[] = [];
    for (const entry of this.outbox.values()) {
      if (entry.status !== "PENDING") continue;
      const cmd = entry.command;
      if (cmd.kind === "MOTOR_JOG" || cmd.kind === "CALIBRATE") {
        if (now - cmd.issuedAt > cmd.ttlMs) {
          this.processedIds.add(cmd.id);
          const receipt: CommandReceipt = {
            id: cmd.id,
            kind: cmd.kind,
            status: "EXPIRED_RETIRED",
            executedAt: now,
            reason: "Retired pending outbox command on recovery/TTL expiry",
          };
          entry.status = "RETIRED";
          entry.receipt = receipt;
          entry.updatedAt = now;
          retired.push(receipt);
        }
      }
    }
    return retired;
  }
}
