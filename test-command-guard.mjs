import assert from "node:assert/strict";

// Lightweight inline mirror for direct Node execution without TS transpiler
class SafeCommandExecutor {
  constructor() {
    this.estopLatched = false;
    this.processedIds = new Set();
    this.outbox = new Map();
  }

  enqueue(command) {
    if (!this.outbox.has(command.id)) {
      this.outbox.set(command.id, { command, status: "PENDING", attempts: 0, receipt: null });
    }
    return this.outbox.get(command.id);
  }

  async execute(command, sendToSerialOrPi, now = Date.now()) {
    const entry = this.enqueue(command);
    entry.attempts += 1;

    if (command.kind === "ESTOP") {
      this.estopLatched = true;
      await sendToSerialOrPi(command);
      this.processedIds.add(command.id);
      const receipt = { id: command.id, kind: command.kind, status: "EXECUTED", executedAt: now };
      entry.status = "SENT";
      entry.receipt = receipt;
      return receipt;
    }

    if (command.kind === "ESTOP_CLEAR") {
      if (this.processedIds.has(command.id)) {
        return { id: command.id, kind: command.kind, status: "DUPLICATE_RETIRED", executedAt: now };
      }
      this.processedIds.add(command.id);
      this.estopLatched = false;
      await sendToSerialOrPi(command);
      const receipt = { id: command.id, kind: command.kind, status: "EXECUTED", executedAt: now };
      entry.status = "SENT";
      entry.receipt = receipt;
      return receipt;
    }

    if (this.processedIds.has(command.id)) {
      return { id: command.id, kind: command.kind, status: "DUPLICATE_RETIRED", executedAt: now };
    }

    if (this.estopLatched) {
      this.processedIds.add(command.id);
      return { id: command.id, kind: command.kind, status: "REJECTED_ESTOP_ACTIVE", executedAt: now };
    }

    if (now - command.issuedAt > command.ttlMs) {
      this.processedIds.add(command.id);
      return { id: command.id, kind: command.kind, status: "EXPIRED_RETIRED", executedAt: now };
    }

    this.processedIds.add(command.id);
    await sendToSerialOrPi(command);
    const receipt = { id: command.id, kind: command.kind, status: "EXECUTED", executedAt: now };
    entry.status = "SENT";
    entry.receipt = receipt;
    return receipt;
  }
}

const sent = [];
const send = async (c) => sent.push(c.kind);
const exec = new SafeCommandExecutor();
const t0 = 1_700_000_000_000;

// 1. Valid jog executes
const r1 = await exec.execute(
  { kind: "MOTOR_JOG", id: "cmd-1", axis: "X", steps: 200, speedRpm: 120, issuedAt: t0, ttlMs: 1500 },
  send,
  t0 + 250
);
assert.equal(r1.status, "EXECUTED");

// 2. Duplicate ID is retired
const r2 = await exec.execute(
  { kind: "MOTOR_JOG", id: "cmd-1", axis: "X", steps: 200, speedRpm: 120, issuedAt: t0, ttlMs: 1500 },
  send,
  t0 + 300
);
assert.equal(r2.status, "DUPLICATE_RETIRED");

// 3. Stale jog past TTL is retired
const r3 = await exec.execute(
  { kind: "MOTOR_JOG", id: "cmd-2", axis: "Y", steps: 100, speedRpm: 90, issuedAt: t0, ttlMs: 1000 },
  send,
  t0 + 1800
);
assert.equal(r3.status, "EXPIRED_RETIRED");

// 4. E-Stop latches and blocks subsequent motion
const r4 = await exec.execute({ kind: "ESTOP", id: "cmd-estop", issuedAt: t0 + 2000 }, send, t0 + 2005);
assert.equal(r4.status, "EXECUTED");

const r5 = await exec.execute(
  { kind: "CALIBRATE", id: "cmd-cal", issuedAt: t0 + 2100, ttlMs: 5000 },
  send,
  t0 + 2150
);
assert.equal(r5.status, "REJECTED_ESTOP_ACTIVE");

// 5. Clearing E-Stop allows new motion
const r6 = await exec.execute({ kind: "ESTOP_CLEAR", id: "cmd-clear", issuedAt: t0 + 2200 }, send, t0 + 2210);
assert.equal(r6.status, "EXECUTED");

const r7 = await exec.execute(
  { kind: "MOTOR_JOG", id: "cmd-3", axis: "Z", steps: 50, speedRpm: 60, issuedAt: t0 + 2300, ttlMs: 1500 },
  send,
  t0 + 2350
);
assert.equal(r7.status, "EXECUTED");

assert.deepEqual(sent, ["MOTOR_JOG", "ESTOP", "ESTOP_CLEAR", "MOTOR_JOG"]);
console.log("SafeCommandExecutor tests passed.");
