// Phase ledger for orchestration and research execution: authorized
// continuation, absolute UTC deadlines, cumulative limits, explicit recovery
// authorization, delegation scope, and durable handoff. Stdlib only.
//
// Time is injected: `now` defaults to the live wall clock, and persisted
// deadlines are absolute UTC instants. Report/handoff timestamps are
// historical records, never evidence of the current time.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, stat, writeFile, lstat, open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LEDGER_SCHEMA = 'sdlc-lean/phase-ledger@1';
export const HANDOFF_SCHEMA = 'sdlc-lean/handoff@1';
export const MAX_STATE_BYTES = 8 * 1024 * 1024;

export const PHASE_STATUSES = Object.freeze(['active', 'closed', 'expired']);
export const DISPATCH_STATUSES = Object.freeze([
  'in-flight', 'completed', 'failed', 'launch-failed', 'uncertain',
]);

const UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// Quota-aware routing vocabulary (Task 3 ledger integration; frozen allowlists).
// VOCAB MIRROR: this QUOTA_POOL/QUOTA_FALLBACK/QUOTA_ALLOWED_ACCOUNTS/QUOTA_DENYLIST/QUOTA_CIRCUIT_STATES
// vocabulary is duplicated in .opencode/plugins/sdlc-lean.js
// (POOL/FALLBACK/ACCOUNTS/DENYLIST/CIRCUIT_STATES)
// and eval/lib/free-models.mjs (FALLBACK_TRIO). Keep all three in sync on edits
// (intentional duplication: V1/V2 compat + drift risk accepted over shared-module
// coupling). No shared import (zero-dep). Tests pin all three copies.
// CROSS-PIN (MUSCLE pin, QUOTA_VOCAB_PIN@2): QUOTA_POOL == POOL == FALLBACK_TRIO
// == the single MUSCLE link 'opencode-go/beam-contributor'. QUOTA_DENYLIST == DENYLIST
// (muse-spark-1.3 in sync). No 3-tail, no round-robin. A 429/provider-error on
// the link → resolveNextFreeQuotaLink returns null → stop + escalate; never
// substitute another free model, never auto-paid, never silently downgrade.
// Secret handling here is stricter than the plugin isSecretLike token-shape
// heuristic (SECRET_VALUE_RES + isSecretKey). Patterns intentionally differ
// (best-effort, not a guarantee); do not merge.
export const QUOTA_VOCAB_PIN = '2';
export const QUOTA_POOL = Object.freeze(['opencode-go/beam-contributor']);
export const QUOTA_MUSCLE_VARIANT = 'max';
export const QUOTA_MUSCLE_VARIANTS = 'low|medium|high|xhigh|max';
export const QUOTA_MUSCLE_PIN = QUOTA_MUSCLE_VARIANT ? `${QUOTA_POOL[0]}#${QUOTA_MUSCLE_VARIANT}` : QUOTA_POOL[0];
export const QUOTA_FALLBACK = null; // dynamic via resolveQuotaFallback(sessionModel, account); no hardcoded model
export const QUOTA_ALLOWED_MODELS = Object.freeze([...QUOTA_POOL]);
export const QUOTA_ALLOWED_ACCOUNTS = Object.freeze([
  'console-openrouter', 'console-openrouter2', 'console-nvidia', 'console-orcarouter', 'opencode-go',
]);
// Denylist normalization (HIGH audit, mirrors plugin): strip :variant and
// trailing -free/-contributor before the exact base compare so suffixed
// paid IDs (*-free/*-contributor) cannot bypass. Only -free/-contributor
// are stripped; other suffixes (-pro/-flash/...) stay in the base and
// fail closed as unknown unless allowlisted via isQualifiedQuotaModelId.
// The gpt-oss paid family is denied by `gpt-oss` containment (any
// suffix). No startsWith (too broad: would block future free models
// sharing a prefix). Resolver returns identity only; caller checks
// cost/cap — a paid session model is allowed ONLY with cap+ask (cap
// enforced at dispatch/beginDispatch, not here).
// TTL/staleness (LOW): free discovery is cached for discovery only,
// bound 60s (default); caller must revalidate isFree()
// (isSafeQuotaModel) immediately before beginDispatch — beginDispatch
// validates model/account separately via validateQuotaModel and never
// trusts a stale discovery answer.
export const QUOTA_DENYLIST = Object.freeze(['gpt-oss-120b', 'muse-spark', 'muse-spark-1.3']);
export const QUOTA_CIRCUIT_STATES = Object.freeze(['CLOSED', 'OPEN', 'HALF-OPEN']);
// Key-name heuristic: credential-shaped names are refused, while usage
// counters that merely contain "token" stay usable.
const SECRET_KEY_RE = /(secret|token|password|passwd|api[-_]?key|credential|passphrase|private[-_]?key)/i;
const BENIGN_USAGE_KEY_RE = /^(?:(?:input|output|prompt|completion|total|cached|max|min|num|used)?tokens?|tokenizers?)$/i;
const isSecretKey = (key) => SECRET_KEY_RE.test(key)
  && !BENIGN_USAGE_KEY_RE.test(key.trim());
// Value heuristic for common credential shapes; a leak can also hide in free
// text, so this is documented as best-effort, not a guarantee.
const SECRET_VALUE_RES = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsk-(?:proj-)?[A-Za-z0-9]{20,}(?![A-Za-z0-9_-])/,
  /\bghp_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/,
];

/** Thrown when persisted state is malformed, ambiguous, or a transition is denied. */
export class WorkflowStateError extends Error {
  /**
   * @param {string} reason - stable machine-readable reason
   * @param {string} [detail] - human-readable detail
   */
  constructor(reason, detail) {
    super(`workflow state rejected: ${reason}${detail ? ` — ${detail}` : ''}`);
    this.name = 'WorkflowStateError';
    this.reason = reason;
  }
}

const reject = (reason, detail) => {
  throw new WorkflowStateError(reason, detail);
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const requireString = (value, field) => {
  if (typeof value !== 'string' || value.trim() === '') {
    reject('invalid-ledger', `${field} must be a non-empty string`);
  }
  return value;
};

const requireNonNegativeNumber = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    reject('invalid-ledger', `${field} must be a finite number >= 0`);
  }
  return value;
};

const requireNonNegativeInt = (value, field) => {
  if (!Number.isInteger(value) || value < 0) {
    reject('invalid-ledger', `${field} must be an integer >= 0`);
  }
  return value;
};

const validateStringArray = (value, field) => {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v.trim() === '')) {
    reject('invalid-ledger', `${field} must be an array of non-empty strings`);
  }
  return value;
};

/** Resolve an injected clock; Date or finite epoch ms only (no ambiguous strings). */
const resolveNow = (now) => {
  const ms = now === undefined ? Date.now() : now instanceof Date ? now.getTime() : now;
  if (typeof ms !== 'number' || !Number.isFinite(ms) || Math.abs(ms) > 8.64e15) {
    reject('invalid-clock', 'now must be a Date or finite epoch milliseconds in range');
  }
  return { ms, iso: new Date(ms).toISOString() };
};

/** Parse a strict absolute UTC timestamp; round-trip rejects impossible dates. */
const parseUtc = (value, field) => {
  if (typeof value !== 'string' || !UTC_RE.test(value)) {
    reject('invalid-deadline', `${field} must be an absolute UTC timestamp (YYYY-MM-DDTHH:mm:ss.sssZ)`);
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) {
    reject('invalid-deadline', `${field} is not a real UTC instant`);
  }
  return ms;
};

const validateUsage = (usage, field) => {
  if (!isObject(usage)) reject('invalid-ledger', `${field} must be an object`);
  for (const [key, value] of Object.entries(usage)) {
    if (key.trim() === '') reject('invalid-ledger', `${field} must not contain empty keys`);
    if (isSecretKey(key)) reject('invalid-ledger', `${field} must not contain secret-like keys`);
    requireNonNegativeNumber(value, `${field}.${key}`);
  }
  return usage;
};

const addUsage = (target, delta) => {
  if (delta === undefined || delta === null) return target;
  validateUsage(delta, 'usage delta');
  for (const [key, value] of Object.entries(delta)) {
    target[key] = (target[key] ?? 0) + value;
  }
  return target;
};

const exceededLimit = (usage, limits) => {
  if (!isObject(limits)) return null;
  for (const [key, limit] of Object.entries(limits)) {
    if ((usage[key] ?? 0) >= limit) return key;
  }
  return null;
};

const validateDispatch = (dispatch, phaseId) => {
  if (!isObject(dispatch)) reject('invalid-ledger', `dispatch in ${phaseId} must be an object`);
  requireString(dispatch.attemptId, 'dispatch.attemptId');
  requireString(dispatch.actionId, 'dispatch.actionId');
  requireString(dispatch.description, 'dispatch.description');
  if (dispatch.model !== undefined) validateQuotaModel(dispatch.model, 'dispatch.model');
  if (dispatch.account !== undefined) validateQuotaAccount(dispatch.account, 'dispatch.account');
  if (dispatch.effort !== undefined) {
    requireString(dispatch.effort, 'dispatch.effort');
    assertNoSecrets(dispatch.effort, 'dispatch.effort');
  }
  if (!DISPATCH_STATUSES.includes(dispatch.status)) {
    reject('invalid-ledger', `dispatch ${dispatch.attemptId} has an unknown status`);
  }
  parseUtc(dispatch.startedAt, 'dispatch.startedAt');
  if (dispatch.status !== 'in-flight') {
    parseUtc(dispatch.settledAt, 'dispatch.settledAt');
    if (!Array.isArray(dispatch.evidence) || dispatch.evidence.some((e) => typeof e !== 'string')) {
      reject('invalid-ledger', `dispatch ${dispatch.attemptId} evidence must be strings`);
    }
    if (dispatch.status === 'uncertain' && dispatch.evidence.length === 0) {
      reject('invalid-ledger', `uncertain dispatch ${dispatch.attemptId} must preserve evidence`);
    }
  }
  if (dispatch.reconciledAt !== undefined) parseUtc(dispatch.reconciledAt, 'dispatch.reconciledAt');
  if (dispatch.settledAfterCloseout !== undefined && typeof dispatch.settledAfterCloseout !== 'boolean') {
    reject('invalid-ledger', 'settledAfterCloseout must be a boolean');
  }
  if (dispatch.retryOf !== undefined) {
    requireString(dispatch.retryOf, 'dispatch.retryOf');
    if (!isObject(dispatch.approval)
      || typeof dispatch.approval.approver !== 'string' || dispatch.approval.approver.trim() === '') {
      reject('invalid-ledger', `retry ${dispatch.attemptId} must record its approval`);
    }
    const approvalKeys = Object.keys(dispatch.approval);
    if (approvalKeys.length !== 2 || !approvalKeys.includes('approver') || !approvalKeys.includes('approvedAt')) {
      reject('invalid-ledger', `retry ${dispatch.attemptId} approval must not carry extra fields`);
    }
    parseUtc(dispatch.approval.approvedAt, 'dispatch.approval.approvedAt');
  }
  if (['failed', 'launch-failed'].includes(dispatch.status)) {
    if (!isObject(dispatch.failure) || typeof dispatch.failure.message !== 'string' || dispatch.failure.message.trim() === '') {
      reject('invalid-ledger', `dispatch ${dispatch.attemptId} needs failure.message`);
    }
  }
  return dispatch;
};

const validatePhase = (phase) => {
  if (!isObject(phase)) reject('invalid-ledger', 'phase must be an object');
  requireString(phase.phaseId, 'phase.phaseId');
  requireString(phase.authorizationRef, 'phase.authorizationRef');
  if (!PHASE_STATUSES.includes(phase.status)) reject('invalid-ledger', `phase ${phase.phaseId} has an unknown status`);
  parseUtc(phase.openedAt, 'phase.openedAt');
  parseUtc(phase.deadlineUtc, 'phase.deadlineUtc');
  requireNonNegativeInt(phase.observationAllowanceMs, 'phase.observationAllowanceMs');
  validateUsage(phase.usage, `${phase.phaseId}.usage`);
  if (phase.limits !== undefined && phase.limits !== null) validateUsage(phase.limits, `${phase.phaseId}.limits`);
  if (!Array.isArray(phase.checkpoints)) reject('invalid-ledger', `phase ${phase.phaseId} checkpoints must be an array`);
  for (const checkpoint of phase.checkpoints) {
    if (!isObject(checkpoint)) reject('invalid-ledger', 'checkpoint must be an object');
    parseUtc(checkpoint.at, 'checkpoint.at');
    requireString(checkpoint.note, 'checkpoint.note');
  }
  if (!Array.isArray(phase.dispatches)) reject('invalid-ledger', `phase ${phase.phaseId} dispatches must be an array`);
  for (const dispatch of phase.dispatches) validateDispatch(dispatch, phase.phaseId);

  if (phase.status === 'active') {
    if (phase.closeout !== null && phase.closeout !== undefined) {
      reject('invalid-ledger', `active phase ${phase.phaseId} must not have a closeout`);
    }
  } else {
    if (!isObject(phase.closeout)) reject('invalid-ledger', `phase ${phase.phaseId} is missing a closeout`);
    const closeout = phase.closeout;
    if (!['completed', 'aborted', 'expired'].includes(closeout.status)) {
      reject('invalid-ledger', `phase ${phase.phaseId} has an unknown closeout status`);
    }
    requireString(closeout.reason, 'closeout.reason');
    assertNoSecrets(closeout.reason, 'closeout.reason');
    parseUtc(closeout.at, 'closeout.at');
    validateStringArray(closeout.evidence, 'closeout.evidence');
    assertNoSecrets(closeout.evidence, 'closeout.evidence');
    if (closeout.unresolved !== undefined) validateStringArray(closeout.unresolved, 'closeout.unresolved');
    if (phase.status === 'expired' && closeout.status !== 'expired') {
      reject('invalid-ledger', `expired phase ${phase.phaseId} needs an expired closeout`);
    }
    if (phase.status === 'closed' && closeout.status === 'expired') {
      reject('invalid-ledger', `closed phase ${phase.phaseId} cannot have an expired closeout`);
    }
  }
  return phase;
};

const allDispatches = (ledger) => ledger.phases.flatMap((phase) => phase.dispatches);

const activePhaseOf = (ledger) => ledger.phases.find((phase) => phase.status === 'active') ?? null;

const locateDispatch = (ledger, attemptId) => {
  for (const phase of ledger.phases) {
    const record = phase.dispatches.find((dispatch) => dispatch.attemptId === attemptId);
    if (record) return { phase, record };
  }
  return null;
};

/**
 * Separable invocation gate (D-011): the model path must not bypass the phase
 * ledger. Checkpoint/continuation/recovery entry points call this before
 * `validateLedger` so an unloaded ledger fails closed as `ledger-unreadable`
 * instead of a generic `invalid-ledger`. Pure validators stay untouched;
 * this checks only the loaded marker (object + ledger schema + phases array),
 * never full validity. Pass-through: a loaded ledger returns as-is.
 * @param {object} ledgerLike
 * @returns {object} the same ledger
 * @throws {WorkflowStateError} `ledger-unreadable` when no ledger is loaded
 */
export function assertLedgerLoaded(ledgerLike) {
  if (!isObject(ledgerLike)) reject('ledger-unreadable', 'phase ledger must be loaded before checkpoint/continuation');
  if (ledgerLike.schema !== LEDGER_SCHEMA) {
    reject('ledger-unreadable', 'phase ledger must be loaded before checkpoint/continuation (unknown schema)');
  }
  if (!Array.isArray(ledgerLike.phases)) {
    reject('ledger-unreadable', 'phase ledger must be loaded before checkpoint/continuation (no phases)');
  }
  return ledgerLike;
}

/**
 * Validate a ledger fail-closed. Every public entry point calls this before
 * reading or mutating persisted state.
 * @param {object} ledger
 * @returns {object} the same ledger
 * @throws {WorkflowStateError} on any malformed, ambiguous, or inconsistent state
 */
export function validateLedger(ledger) {
  if (!isObject(ledger)) reject('invalid-ledger', 'ledger must be an object');
  if (ledger.schema !== LEDGER_SCHEMA) reject('invalid-ledger', `schema must be ${LEDGER_SCHEMA}`);
  requireString(ledger.taskId, 'taskId');
  requireString(ledger.authorizationRef, 'authorizationRef');
  parseUtc(ledger.createdAt, 'createdAt');
  validateUsage(ledger.cumulativeUsage, 'cumulativeUsage');
  if (ledger.cumulativeLimits !== undefined && ledger.cumulativeLimits !== null) {
    validateUsage(ledger.cumulativeLimits, 'cumulativeLimits');
  }
  if (!Array.isArray(ledger.phases)) reject('invalid-ledger', 'phases must be an array');

  const phaseIds = new Set();
  let activeCount = 0;
  for (const phase of ledger.phases) {
    validatePhase(phase);
    if (phaseIds.has(phase.phaseId)) reject('invalid-ledger', `duplicate phaseId ${phase.phaseId}`);
    phaseIds.add(phase.phaseId);
    if (phase.status === 'active') activeCount += 1;
  }
  if (activeCount > 1) reject('invalid-ledger', 'at most one phase may be active');

  const active = activePhaseOf(ledger);
  if (active) {
    if (ledger.activePhaseId !== active.phaseId) {
      reject('invalid-ledger', 'activePhaseId does not match the active phase');
    }
  } else if (ledger.activePhaseId !== null && ledger.activePhaseId !== undefined) {
    reject('invalid-ledger', 'activePhaseId is set but no phase is active');
  }

  const attemptIds = new Set();
  for (const dispatch of allDispatches(ledger)) {
    if (attemptIds.has(dispatch.attemptId)) reject('invalid-ledger', `duplicate attemptId ${dispatch.attemptId}`);
    attemptIds.add(dispatch.attemptId);
  }

  // Cumulative accounting may exceed the sum (reservations/holds), never lag it.
  const phaseUsageTotals = {};
  for (const phase of ledger.phases) {
    for (const [key, value] of Object.entries(phase.usage)) {
      phaseUsageTotals[key] = (phaseUsageTotals[key] ?? 0) + value;
    }
  }
  for (const [key, total] of Object.entries(phaseUsageTotals)) {
    if ((ledger.cumulativeUsage[key] ?? 0) < total) {
      reject('invalid-ledger', `cumulativeUsage.${key} is below the sum of phase usage (${total})`);
    }
  }
  return ledger;
}

/**
 * Create an empty ledger for one task/authorization.
 * @param {{taskId: string, authorizationRef: string, cumulativeLimits?: object, now?: Date|number}} input
 * @returns {object} validated ledger
 */
export function createLedger({ taskId, authorizationRef, cumulativeLimits, now } = {}) {
  const clock = resolveNow(now);
  const ledger = {
    schema: LEDGER_SCHEMA,
    taskId: requireString(taskId, 'taskId'),
    authorizationRef: requireString(authorizationRef, 'authorizationRef'),
    createdAt: clock.iso,
    activePhaseId: null,
    cumulativeUsage: {},
    phases: [],
  };
  if (cumulativeLimits !== undefined && cumulativeLimits !== null) {
    validateUsage(cumulativeLimits, 'cumulativeLimits');
    ledger.cumulativeLimits = { ...cumulativeLimits };
  }
  return validateLedger(ledger);
}

/** Whether an approval record is explicit and scoped exactly to `scope`. Strict:
 * rejects unknown top-level fields; `at` must be <= `nowMs` and >= `anchorMs`.
 * `nowMs` accepts Date|number, defaults to Date.now(); `anchorMs` is optional. */
const approvalMatches = (approval, scope, nowMs = Date.now(), anchorMs = null) => {
  if (!isObject(approval)) return false;
  const allowedTop = ['approved', 'approver', 'at', 'scope'];
  const topKeys = Object.keys(approval);
  if (topKeys.length !== allowedTop.length || allowedTop.some((key) => !topKeys.includes(key))) return false;
  if (approval.approved !== true) return false;
  if (typeof approval.approver !== 'string' || approval.approver.trim() === '') return false;
  let atMs;
  try {
    atMs = parseUtc(approval.at, 'approval.at');
  } catch (err) {
    if (err instanceof WorkflowStateError) return false;
    throw err;
  }
  const nowNum = nowMs instanceof Date ? nowMs.getTime() : nowMs;
  if (typeof nowNum !== 'number' || !Number.isFinite(nowNum)) return false;
  if (atMs > nowNum) return false;
  if (anchorMs !== null && anchorMs !== undefined && atMs < anchorMs) return false;
  const actual = approval.scope;
  if (!isObject(actual)) return false;
  const expectedKeys = Object.keys(scope);
  const actualKeys = Object.keys(actual);
  if (actualKeys.length !== expectedKeys.length) return false;
  return expectedKeys.every((key) => actualKeys.includes(key) && actual[key] === scope[key]);
};

/**
 * A retry authorization is the token `planRetry` issues: it must carry the
 * approval evidence and match exactly one task/phase/action/attempt. Strict:
 * `approvedAt` must be <= `nowMs` and >= `anchorMs` (failure time) when given.
 */
const retryAuthorizationMatches = (authorization, {
  taskId, phaseId, actionId, attemptId,
}, nowMs = Date.now(), anchorMs = null) => {
  if (!isObject(authorization) || authorization.approved !== true) return false;
  const expectedKeys = ['approved', 'taskId', 'phaseId', 'actionId', 'forAttemptId', 'approver', 'approvedAt'];
  const keys = Object.keys(authorization);
  if (keys.length !== expectedKeys.length || expectedKeys.some((key) => !keys.includes(key))) return false;
  if (typeof authorization.approver !== 'string' || authorization.approver.trim() === '') return false;
  if (authorization.taskId !== taskId) return false;
  if (authorization.phaseId !== phaseId) return false;
  if (authorization.actionId !== actionId) return false;
  if (authorization.forAttemptId !== attemptId) return false;
  let approvedAtMs;
  try {
    approvedAtMs = parseUtc(authorization.approvedAt, 'authorization.approvedAt');
  } catch (err) {
    if (err instanceof WorkflowStateError) return false;
    throw err;
  }
  const nowNum = nowMs instanceof Date ? nowMs.getTime() : nowMs;
  if (typeof nowNum !== 'number' || !Number.isFinite(nowNum)) return false;
  if (approvedAtMs > nowNum) return false;
  if (anchorMs !== null && anchorMs !== undefined && approvedAtMs < anchorMs) return false;
  return true;
};

/**
 * Open a phase. The first phase carries its own authorization; every later
 * phase needs a separate explicit approval record scoped to that phase.
 * @param {object} ledger
 * @param {{phaseId: string, authorizationRef: string, deadlineUtc: string,
 *   observationAllowanceMs: number, limits?: object, approval?: object, now?: Date|number}} input
 * @returns {object} the same ledger
 */
export function openPhase(ledger, {
  phaseId, authorizationRef, deadlineUtc, observationAllowanceMs, limits, approval, now,
} = {}) {
  validateLedger(ledger);
  const clock = resolveNow(now);
  requireString(phaseId, 'phaseId');
  requireString(authorizationRef, 'authorizationRef');
  const deadline = parseUtc(deadlineUtc, 'deadlineUtc');
  if (deadline <= clock.ms) reject('deadline-expired', 'a phase cannot open at or after its deadline');
  requireNonNegativeInt(observationAllowanceMs, 'observationAllowanceMs');
  if (limits !== undefined && limits !== null) validateUsage(limits, 'limits');
  if (ledger.activePhaseId != null) reject('phase-active', 'close or expire the active phase first');
  if (ledger.phases.some((phase) => phase.phaseId === phaseId)) reject('duplicate-phase', phaseId);

  if (ledger.phases.length > 0) {
    const scope = { taskId: ledger.taskId, phaseId, authorizationRef };
    const createdAtMs = parseUtc(ledger.createdAt, 'createdAt');
    if (!approvalMatches(approval, scope, clock.ms, createdAtMs)) {
      reject('approval-required', 'an additional phase needs a separate approval bound to this phase and authorization');
    }
  }

  const phase = {
    phaseId,
    authorizationRef,
    status: 'active',
    openedAt: clock.iso,
    deadlineUtc,
    observationAllowanceMs,
    usage: {},
    checkpoints: [],
    dispatches: [],
    closeout: null,
  };
  if (limits !== undefined && limits !== null) phase.limits = { ...limits };
  ledger.phases.push(phase);
  ledger.activePhaseId = phaseId;
  return validateLedger(ledger);
}

/**
 * Internal launch gate shared by `evaluateLaunch` and `beginDispatch` so the
 * two can never disagree.
 */
const launchGate = (ledger, phase, clock, observationMs) => {
  const deadline = parseUtc(phase.deadlineUtc, 'deadlineUtc');
  const remainingMs = deadline - clock.ms;
  if (remainingMs <= 0) {
    return {
      allowed: false, reason: 'deadline-expired', phaseId: phase.phaseId, deadlineUtc: phase.deadlineUtc, remainingMs: 0,
    };
  }

  let requiredMs = phase.observationAllowanceMs;
  if (observationMs !== undefined && observationMs !== null) {
    requireNonNegativeInt(observationMs, 'observationMs');
    requiredMs = Math.max(requiredMs, observationMs);
  }
  if (remainingMs < requiredMs) {
    return {
      allowed: false,
      reason: 'insufficient-observation-window',
      phaseId: phase.phaseId,
      deadlineUtc: phase.deadlineUtc,
      requiredMs,
      remainingMs,
    };
  }

  const exceeded = exceededLimit(phase.usage, phase.limits)
    ?? exceededLimit(ledger.cumulativeUsage, ledger.cumulativeLimits);
  if (exceeded !== null) {
    return {
      allowed: false, reason: 'limit-exceeded', phaseId: phase.phaseId, limit: exceeded,
    };
  }

  return {
    allowed: true, reason: 'allowed', phaseId: phase.phaseId, deadlineUtc: phase.deadlineUtc, requiredMs, remainingMs,
  };
};

/**
 * Live-clock launch gate. Derives eligibility from the remaining wall clock
 * and the required observation allowance; never trusts a report timestamp.
 * @param {object} ledger
 * @param {{now?: Date|number, observationMs?: number}} [input]
 * @returns {{allowed: boolean, reason: string}} decision (blocked decisions do not throw)
 */
export function evaluateLaunch(ledger, { now, observationMs } = {}) {
  validateLedger(ledger);
  const clock = resolveNow(now);
  const phase = activePhaseOf(ledger);
  if (!phase) return { allowed: false, reason: 'no-active-phase' };
  return launchGate(ledger, phase, clock, observationMs);
}

/**
 * Record an informational checkpoint. It never renews or requests approval;
 * the phase stays active until a stop condition.
 * @param {object} ledger
 * @param {{now?: Date|number, note: string, usage?: object}} input
 * @returns {object} the same ledger
 */
export function recordCheckpoint(ledger, { now, note, usage } = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const phase = activePhaseOf(ledger);
  if (!phase) reject('no-active-phase', 'checkpoint needs an active phase');
  if (clock.ms >= parseUtc(phase.deadlineUtc, 'deadlineUtc')) {
    reject('deadline-expired', 'checkpoint not recorded; close or resume the expired phase');
  }
  requireString(note, 'checkpoint.note');
  assertNoSecrets(note, 'checkpoint.note');
  validateCooldownNote(note);
  if (usage !== undefined && usage !== null) validateUsage(usage, 'usage delta');
  addUsage(phase.usage, usage);
  addUsage(ledger.cumulativeUsage, usage);
  phase.checkpoints.push({ at: clock.iso, note });
  return validateLedger(ledger);
}

/**
 * Resume an approved phase on the live clock. Never resets the deadline or
 * cumulative usage. An expired phase is closed and stays closed.
 * @param {object} ledger
 * @param {{now?: Date|number}} [input]
 * @returns {{resumed: boolean, reason: string}} snapshot or blocked decision
 */
export function resumePhase(ledger, { now } = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const phase = activePhaseOf(ledger);
  if (!phase) return { resumed: false, reason: 'no-active-phase' };

  const deadline = parseUtc(phase.deadlineUtc, 'deadlineUtc');
  if (clock.ms >= deadline) {
    const unresolved = phase.dispatches
      .filter((dispatch) => dispatch.status === 'in-flight' || dispatch.status === 'uncertain')
      .map((dispatch) => dispatch.attemptId);
    phase.status = 'expired';
    phase.closeout = {
      status: 'expired', reason: 'deadline-expired', at: clock.iso, evidence: [],
    };
    if (unresolved.length > 0) phase.closeout.unresolved = unresolved;
    ledger.activePhaseId = null;
    return {
      resumed: false,
      reason: 'deadline-expired',
      phaseId: phase.phaseId,
      deadlineUtc: phase.deadlineUtc,
      usage: structuredClone(phase.usage),
      cumulativeUsage: structuredClone(ledger.cumulativeUsage),
    };
  }

  return {
    resumed: true,
    reason: 'resumed',
    phaseId: phase.phaseId,
    authorizationRef: phase.authorizationRef,
    deadlineUtc: phase.deadlineUtc,
    observationAllowanceMs: phase.observationAllowanceMs,
    limits: phase.limits ? structuredClone(phase.limits) : null,
    usage: structuredClone(phase.usage),
    cumulativeUsage: structuredClone(ledger.cumulativeUsage),
    checkpoints: structuredClone(phase.checkpoints),
  };
}

/**
 * Close the active phase with a preserved stop reason and evidence. Unresolved
 * in-flight/uncertain attempts must be declared (`allowUnresolved`) so a later
 * settlement stays explicit.
 * @param {object} ledger
 * @param {{now?: Date|number, status?: 'completed'|'expired'|'aborted',
 *   reason: string, evidence?: string[], allowUnresolved?: boolean}} input
 * @returns {object} the same ledger
 */
export function closePhase(ledger, {
  now, status = 'completed', reason, evidence = [], allowUnresolved = false,
} = {}) {
  validateLedger(ledger);
  const clock = resolveNow(now);
  const phase = activePhaseOf(ledger);
  if (!phase) reject('no-active-phase', 'closeout needs an active phase');
  if (!['completed', 'expired', 'aborted'].includes(status)) reject('invalid-close-status', status);
  requireString(reason, 'closeout reason');
  assertNoSecrets(reason, 'closeout reason');
  validateStringArray(evidence, 'closeout evidence');
  assertNoSecrets(evidence, 'closeout evidence');
  if (status === 'completed' && clock.ms >= parseUtc(phase.deadlineUtc, 'deadlineUtc')) {
    reject('deadline-expired', 'a completed closeout must precede the deadline; use status expired');
  }
  const unresolved = phase.dispatches
    .filter((dispatch) => dispatch.status === 'in-flight' || dispatch.status === 'uncertain');
  if (unresolved.length > 0 && allowUnresolved !== true) {
    reject('unresolved-work', `${unresolved.length} attempt(s) are still in flight or uncertain`);
  }

  phase.status = status === 'expired' ? 'expired' : 'closed';
  phase.closeout = {
    status, reason, at: clock.iso, evidence: [...evidence],
  };
  if (unresolved.length > 0) phase.closeout.unresolved = unresolved.map((dispatch) => dispatch.attemptId);
  ledger.activePhaseId = null;
  return validateLedger(ledger);
}

/**
 * Begin a dispatch under the active phase. The same live-clock launch gate as
 * `evaluateLaunch` is enforced (deadline, observation allowance, limits).
 * A repeated actionId within the phase is blocked while in flight, uncertain,
 * or completed; a failed attempt needs an explicit retry authorization from
 * `planRetry`, with approval evidence, and the approval is persisted.
 * @param {object} ledger
 * @param {{actionId: string, description: string, attemptId?: string,
 *   authorization?: object, now?: Date|number}} input
 * @returns {{attemptId: string, actionId: string, phaseId: string, retryOf: string|null}}
 */
export function beginDispatch(ledger, {
  actionId, description, attemptId, authorization, model, account, effort, usage, now,
} = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const phase = activePhaseOf(ledger);
  if (!phase) reject('no-active-phase', 'dispatch needs an active phase');
  requireString(actionId, 'actionId');
  requireString(description, 'description');
  assertNoSecrets(description, 'dispatch.description');
  if (model !== undefined) validateQuotaModel(model, 'dispatch.model');
  if (account !== undefined) validateQuotaAccount(account, 'dispatch.account');
  if (effort !== undefined) {
    requireString(effort, 'dispatch.effort');
    assertNoSecrets(effort, 'dispatch.effort');
  }
  if (usage !== undefined && usage !== null) validateUsage(usage, 'usage delta');

  const gate = launchGate(ledger, phase, clock, undefined);
  if (!gate.allowed) reject(gate.reason, `dispatch not started (${gate.reason})`);

  const prior = phase.dispatches.filter((dispatch) => dispatch.actionId === actionId);
  let retryOf = null;
  let retryApproval = null;
  if (prior.length > 0) {
    if (prior.some((dispatch) => dispatch.status === 'in-flight')) reject('dispatch-in-flight', actionId);
    if (prior.some((dispatch) => dispatch.status === 'uncertain')) reject('reconcile-required', actionId);
    if (prior.some((dispatch) => dispatch.status === 'completed')) reject('already-completed', actionId);

    const failed = prior
      .filter((dispatch) => ['failed', 'launch-failed'].includes(dispatch.status))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .at(-1);
    if (!failed) reject('invalid-ledger', `no retryable attempt for ${actionId}`);
    let failureMs = null;
    try {
      failureMs = parseUtc(failed.reconciledAt ?? failed.settledAt, 'dispatch.settledAt');
    } catch {
      reject('recovery-not-authorized', `${actionId} needs an explicit, narrowly scoped retry approval`);
    }
    const valid = retryAuthorizationMatches(authorization, {
      taskId: ledger.taskId,
      phaseId: phase.phaseId,
      actionId,
      attemptId: failed.attemptId,
    }, clock.ms, failureMs);
    if (!valid) reject('recovery-not-authorized', `${actionId} needs an explicit, narrowly scoped retry approval`);
    retryOf = failed.attemptId;
    retryApproval = { approver: authorization.approver, approvedAt: authorization.approvedAt };
  } else if (authorization !== undefined && authorization !== null) {
    reject('invalid-authorization', 'retry authorization supplied without a failed attempt');
  }

  const id = attemptId === undefined ? randomUUID() : requireString(attemptId, 'attemptId');
  if (allDispatches(ledger).some((dispatch) => dispatch.attemptId === id)) reject('duplicate-attempt', id);
  const record = {
    attemptId: id, actionId, description, status: 'in-flight', startedAt: clock.iso,
  };
  if (model !== undefined) record.model = model;
  if (account !== undefined) record.account = account;
  if (effort !== undefined) record.effort = effort;
  if (retryOf !== null) {
    record.retryOf = retryOf;
    record.approval = retryApproval;
  }
  phase.dispatches.push(record);
  if (usage !== undefined && usage !== null) {
    addUsage(phase.usage, usage);
    addUsage(ledger.cumulativeUsage, usage);
  }
  try {
    validateLedger(ledger);
  } catch (err) {
    if (usage !== undefined && usage !== null) {
      for (const [key, value] of Object.entries(usage)) {
        phase.usage[key] = (phase.usage[key] ?? 0) - value;
        ledger.cumulativeUsage[key] = (ledger.cumulativeUsage[key] ?? 0) - value;
      }
    }
    phase.dispatches.pop();
    throw err;
  }
  const check = locateDispatch(ledger, id);
  if (!check || check.record !== record || check.phase.phaseId !== phase.phaseId) {
    phase.dispatches.pop();
    reject('invalid-ledger', `dispatch ${id} post-write mismatch`);
  }
  return {
    attemptId: id, actionId, phaseId: phase.phaseId, retryOf,
    ...(model !== undefined ? { model } : {}),
    ...(account !== undefined ? { account } : {}),
    ...(effort !== undefined ? { effort } : {}),
  };
}

const validateSettlement = ({ status, evidence, failure }) => {
  if (!['completed', 'failed', 'launch-failed', 'uncertain'].includes(status)) {
    reject('invalid-dispatch-status', status);
  }
  validateStringArray(evidence, 'evidence');
  if (status === 'uncertain' && evidence.length === 0) {
    reject('evidence-required', 'an uncertain outcome must preserve evidence');
  }
  if (['failed', 'launch-failed'].includes(status)) {
    if (!isObject(failure) || typeof failure.message !== 'string' || failure.message.trim() === '') {
      reject('invalid-failure', 'failure.message is required');
    }
    if (failure.stage !== undefined && typeof failure.stage !== 'string') {
      reject('invalid-failure', 'failure.stage must be a string');
    }
  } else if (failure !== undefined && failure !== null) {
    reject('invalid-failure', 'failure is only valid for failed statuses');
  }
};

/** Settlement is allowed on the active phase, or after a closeout that listed the attempt as unresolved. */
const settlementAfterCloseout = (phase, attemptId) => {
  if (phase.status === 'active') return false;
  const unresolved = phase.closeout?.unresolved ?? [];
  if (!unresolved.includes(attemptId)) {
    reject('phase-not-active', 'settle before closeout, or close with the attempt recorded as unresolved');
  }
  return true;
};

/**
 * Settle an in-flight dispatch. `uncertain` records an unresolved external
 * action and blocks re-dispatch until reconciled.
 * @param {object} ledger
 * @param {{attemptId: string, status: 'completed'|'failed'|'launch-failed'|'uncertain',
 *   evidence?: string[], failure?: object, now?: Date|number}} input
 * @returns {object} the recorded dispatch
 */
export function settleDispatch(ledger, {
  attemptId, status, evidence = [], failure, usage, now,
} = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const found = locateDispatch(ledger, attemptId);
  if (!found) reject('unknown-attempt', String(attemptId));
  const { phase, record } = found;
  if (record.status !== 'in-flight') reject('dispatch-not-in-flight', attemptId);
  validateSettlement({ status, evidence, failure });
  assertNoSecrets(evidence, 'dispatch.evidence');
  if (failure !== undefined && failure !== null) assertNoSecrets(failure, 'dispatch.failure');
  if (usage !== undefined && usage !== null) validateUsage(usage, 'usage delta');
  const afterCloseout = settlementAfterCloseout(phase, attemptId);

  record.status = status;
  record.settledAt = clock.iso;
  record.evidence = [...evidence];
  if (failure !== undefined && failure !== null) record.failure = { ...failure };
  if (afterCloseout) record.settledAfterCloseout = true;
  if (usage !== undefined && usage !== null) {
    addUsage(phase.usage, usage);
    addUsage(ledger.cumulativeUsage, usage);
  }
  return { ...structuredClone(record), phaseId: phase.phaseId };
}

/**
 * Resolve an uncertain dispatch from observed evidence before any recovery.
 * @param {object} ledger
 * @param {{attemptId: string, status: 'completed'|'failed'|'launch-failed',
 *   evidence: string[], failure?: object, now?: Date|number}} input
 * @returns {object} the recorded dispatch
 */
export function reconcileDispatch(ledger, {
  attemptId, status, evidence = [], failure, usage, now,
} = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const found = locateDispatch(ledger, attemptId);
  if (!found) reject('unknown-attempt', String(attemptId));
  const { phase, record } = found;
  if (record.status !== 'uncertain') reject('not-uncertain', attemptId);
  if (!['completed', 'failed', 'launch-failed'].includes(status)) reject('invalid-dispatch-status', status);
  validateSettlement({ status, evidence, failure });
  if (evidence.length === 0) reject('evidence-required', 'reconciliation requires evidence');
  assertNoSecrets(evidence, 'dispatch.evidence');
  if (failure !== undefined && failure !== null) assertNoSecrets(failure, 'dispatch.failure');
  if (usage !== undefined && usage !== null) validateUsage(usage, 'usage delta');
  const afterCloseout = settlementAfterCloseout(phase, attemptId);

  record.status = status;
  record.reconciledAt = clock.iso;
  record.evidence = [...evidence];
  if (failure !== undefined && failure !== null) record.failure = { ...failure };
  if (afterCloseout) record.settledAfterCloseout = true;
  if (usage !== undefined && usage !== null) {
    addUsage(phase.usage, usage);
    addUsage(ledger.cumulativeUsage, usage);
  }
  return { ...structuredClone(record), phaseId: phase.phaseId };
}

/**
 * Decide whether a failed attempt may be retried. Default is no; a retry
 * needs an explicit approval scoped to exactly this task, phase, and action.
 * A step-zero failure is never self-authorizing.
 * @param {object} ledger
 * @param {{attemptId: string, approval?: object, now?: Date|number}} input
 * @returns {{allowed: boolean, reason: string, stepZero?: boolean, authorization?: object}}
 */
export function planRetry(ledger, { attemptId, approval, now } = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const clock = resolveNow(now);
  const found = locateDispatch(ledger, attemptId);
  if (!found) reject('unknown-attempt', String(attemptId));
  const { phase, record } = found;
  const active = activePhaseOf(ledger);
  if (!active) return { allowed: false, reason: 'no-active-phase' };
  if (active.phaseId !== phase.phaseId) return { allowed: false, reason: 'phase-not-active' };
  if (clock.ms >= parseUtc(active.deadlineUtc, 'deadlineUtc')) {
    return { allowed: false, reason: 'deadline-expired' };
  }

  if (record.status === 'in-flight') return { allowed: false, reason: 'dispatch-in-flight' };
  if (record.status === 'uncertain') return { allowed: false, reason: 'reconcile-required' };
  if (record.status === 'completed') return { allowed: false, reason: 'already-completed' };
  if (!['failed', 'launch-failed'].includes(record.status)) return { allowed: false, reason: 'invalid-state' };

  const scope = { taskId: ledger.taskId, phaseId: phase.phaseId, actionId: record.actionId };
  let failureMs = null;
  try {
    failureMs = parseUtc(record.reconciledAt ?? record.settledAt, 'dispatch.settledAt');
  } catch {
    return {
      allowed: false,
      reason: 'recovery-not-authorized',
      stepZero: record.failure?.stage === 'step-0',
    };
  }
  if (!approvalMatches(approval, scope, clock.ms, failureMs)) {
    return {
      allowed: false,
      reason: 'recovery-not-authorized',
      stepZero: record.failure?.stage === 'step-0',
    };
  }
  return {
    allowed: true,
    reason: 'authorized',
    authorization: {
      approved: true,
      taskId: ledger.taskId,
      phaseId: phase.phaseId,
      actionId: record.actionId,
      forAttemptId: record.attemptId,
      approver: approval.approver,
      approvedAt: approval.at,
    },
  };
}

/**
 * Delegation may narrow scope, never expand it. Only the coordinator opens
 * phases and grants approvals; this guards the mechanical subset rule.
 * @param {{taskId: string, phaseId: string, actions: string[]}} parent
 * @param {{taskId: string, phaseId: string, actions: string[]}} child
 * @returns {boolean} true when the child scope is a subset
 * @throws {WorkflowStateError} when the child expands task, phase, or actions
 */
export function assertDelegationWithin(parent, child) {
  const normalized = (scope, field) => {
    if (!isObject(scope)) reject('invalid-delegation', `${field} scope must be an object`);
    requireString(scope.taskId, `${field}.taskId`);
    requireString(scope.phaseId, `${field}.phaseId`);
    const actions = validateStringArray(scope.actions, `${field}.actions`);
    if (new Set(actions).size !== actions.length) reject('invalid-delegation', `${field}.actions must be unique`);
    return scope;
  };
  const p = normalized(parent, 'parent');
  const c = normalized(child, 'child');
  if (c.taskId !== p.taskId) reject('delegation-expanded', 'taskId outside parent scope');
  if (c.phaseId !== p.phaseId) reject('delegation-expanded', 'phaseId outside parent scope');
  const allowed = new Set(p.actions);
  const extra = c.actions.filter((action) => !allowed.has(action));
  if (extra.length > 0) reject('delegation-expanded', `actions outside parent scope: ${extra.join(', ')}`);
  return true;
}

/**
 * Dispatch counts by status: failed launches stay separate from completed work.
 * @param {object} ledger
 * @returns {{inFlight: number, completed: number, failed: number, launchFailed: number, uncertain: number}}
 */
export function summarizeDispatches(ledger) {
  validateLedger(ledger);
  const counts = {
    inFlight: 0, completed: 0, failed: 0, launchFailed: 0, uncertain: 0,
  };
  for (const dispatch of allDispatches(ledger)) {
    if (dispatch.status === 'in-flight') counts.inFlight += 1;
    else if (dispatch.status === 'completed') counts.completed += 1;
    else if (dispatch.status === 'failed') counts.failed += 1;
    else if (dispatch.status === 'launch-failed') counts.launchFailed += 1;
    else if (dispatch.status === 'uncertain') counts.uncertain += 1;
  }
  return counts;
}

const assertNoSecrets = (value, trail = 'handoff') => {
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSecrets(item, `${trail}[${index}]`));
    return;
  }
  if (typeof value === 'string') {
    if (SECRET_VALUE_RES.some((re) => re.test(value))) {
      reject('secret-in-handoff', `${trail} looks like a credential value`);
    }
    return;
  }
  if (!isObject(value)) return;
  for (const [key, nested] of Object.entries(value)) {
    if (isSecretKey(key)) reject('secret-in-handoff', `${trail}.${key} must not carry secrets`);
    assertNoSecrets(nested, `${trail}.${key}`);
  }
};

export const isQualifiedQuotaModelId = (id) => {
  if (typeof id !== 'string' || id !== id.trim() || /\s/.test(id)) return false;
  const slash = id.indexOf('/');
  if (slash <= 0 || slash === id.length - 1) return false;
  const prefix = id.slice(0, slash);
  const rest = id.slice(slash + 1);
  if (!rest || rest.startsWith('/') || rest.endsWith('/') || id.includes('//')) return false;
  const root = rest.split(':')[0];
  if (!root) return false;
  if (!/^[A-Za-z0-9._-]+$/.test(prefix)) return false;
  if (prefix === 'console-openrouter' || prefix === 'console-openrouter2') {
    if (!rest.endsWith(':free')) return false;
  } else if (prefix === 'opencode-go') {
    if (!rest.endsWith('-free') && !rest.endsWith('-contributor')) return false;
  } else if (prefix === 'console-nvidia') {
    if (!/^nvidia\/nemotron-[a-z0-9._-]+$/.test(rest) || /safety-guard/i.test(rest)) return false;
  } else if (prefix === 'console-orcarouter') {
    if (!/^[a-z0-9._-]+\/[a-z0-9._-]+-free$/i.test(rest) || /^orcarouter\//i.test(rest)) return false;
  }
  return true;
};

export const isDeniedQuotaModel = (id) => {
  if (typeof id !== 'string' || !id) return false;
  const bare = (id.slice(id.lastIndexOf('/') + 1) || '').toLowerCase();
  if (bare.includes('gpt-oss')) return true;
  const normalized = bare.split('#')[0].split(':')[0].replace(/(-(free|contributor))+$/, '');
  return QUOTA_DENYLIST.some((d) => d.toLowerCase() === normalized);
};

export const isSafeQuotaModel = (id) => {
  try {
    if (id && typeof id === 'object' && !Array.isArray(id)) return isFreeQuotaCapable(id);
    if (typeof id !== 'string' || !id) return false;
    try { if (SECRET_VALUE_RES.some((re) => re.test(id))) return false; } catch { return false; }
    if (isDeniedQuotaModel(id)) return false;
    if (QUOTA_POOL.includes(id)) return true;
    if (!isQualifiedQuotaModelId(id)) return false;
    const prefix = id.slice(0, id.indexOf('/'));
    if (!QUOTA_ALLOWED_ACCOUNTS.includes(prefix)) return false;
    return true;
  } catch {
    return false;
  }
};

// --- Free-pool autodetect (capability predicate, additive, mirrors plugin) ---
// Admission: price===0 + tools + text-output + not-expired. Suffixless ids
// admit (no :free/-free requirement). Secrets never free. Zero-dep, sync,
// never throws (fail-open false on bad input). Supports stub
// {id,price,tools,text,expired} (+secret marker) and spec
// {id,price,tools,textOutput,expiresAt},{now}. Secret guard uses phase
// SECRET_VALUE_RES (stricter than plugin isSecretLike); patterns
// intentionally differ (best-effort, not a guarantee); do not merge.
export const LONGCAT_DAILY_CAP = 100;
export const OR_FREE_DAILY_CAP = 50;
export const OR_FREE_DAILY_CAP_WITH_CREDITS = 1000;
export const OR_FREE_MINUTE_CAP = 20;
export const QUOTA_LONGCAT_DAILY_CAP = LONGCAT_DAILY_CAP;
export const QUOTA_OR_FREE_DAILY_CAP = OR_FREE_DAILY_CAP;
export const QUOTA_OR_FREE_DAILY_CAP_WITH_CREDITS = OR_FREE_DAILY_CAP_WITH_CREDITS;
export const QUOTA_OR_FREE_MINUTE_CAP = OR_FREE_MINUTE_CAP;

export const isFreeQuotaCapable = (model, nowOrOpts) => {
  try {
    if (!model || typeof model !== 'object' || Array.isArray(model)) return false;
    const id = model.id ?? model.model ?? model.name;
    if (typeof id !== 'string' || id.trim() === '') return false;
    try { if (SECRET_VALUE_RES.some((re) => re.test(id))) return false; } catch { return false; }
    if (model.secret === true) return false;
    const price = model.price ?? model.cost ?? model.promptPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price !== 0) return false;
    const tools = model.tools ?? model.hasTools ?? model.supportsTools;
    const toolsOk = tools === true || (Array.isArray(tools) && tools.length > 0);
    if (!toolsOk) return false;
    const text = model.text ?? model.textOutput ?? model.outputText ?? model.supportsText;
    const textOk = text === true || (Array.isArray(text) && text.indexOf('text') !== -1);
    if (!textOk) return false;
    if (model.expired) return false;
    const expiresAt = model.expiresAt ?? model.expires_at ?? model.expiry;
    if (typeof expiresAt === 'boolean' || expiresAt === undefined || expiresAt === null || expiresAt === '') {
      return true;
    }
    let nowMs = Date.now();
    try {
      if (typeof nowOrOpts === 'number' && Number.isFinite(nowOrOpts)) nowMs = nowOrOpts;
      else if (nowOrOpts && typeof nowOrOpts === 'object' && !Array.isArray(nowOrOpts)) {
        const n = nowOrOpts.now ?? nowOrOpts.at ?? nowOrOpts.time;
        if (typeof n === 'number' && Number.isFinite(n)) nowMs = n;
      }
    } catch { /* keep Date.now */ }
    let expMs = NaN;
    if (typeof expiresAt === 'number' && Number.isFinite(expiresAt)) expMs = expiresAt;
    else if (typeof expiresAt === 'string' && expiresAt.trim() !== '') {
      const t = Date.parse(expiresAt);
      if (!Number.isNaN(t)) expMs = t;
    } else if (expiresAt instanceof Date) {
      const t = expiresAt.getTime();
      if (!Number.isNaN(t)) expMs = t;
    }
    if (!Number.isFinite(expMs)) return false;
    if (expMs <= nowMs) return false;
    return true;
  } catch {
    return false;
  }
};
export const isFreeCapable = isFreeQuotaCapable;

export const buildFreeQuotaPool = (models, nowOrOpts) => {
  try {
    if (!Array.isArray(models)) return [];
    const out = [];
    for (const m of models) {
      try { if (isFreeQuotaCapable(m, nowOrOpts)) out.push(m); } catch { /* skip */ }
    }
    return out;
  } catch {
    return [];
  }
};
export const buildFreePool = buildFreeQuotaPool;

// Legacy discovery helper: not used by dispatch; MUSCLE selection is the single POOL/QUOTA_POOL pin.
export const nextFreeQuotaLink = (pool, state) => {
  try {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    const st = state && typeof state === 'object' && !Array.isArray(state) ? state : null;
    let idx = 0;
    if (st) {
      const n = st.index ?? st.i ?? st.cursor;
      if (typeof n === 'number' && Number.isFinite(n)) idx = Math.floor(n);
    }
    const len = pool.length;
    const start = ((idx % len) + len) % len;
    const cool = st ? (st.cooldown ?? st.cool ?? st.cooling ?? null) : null;
    const isCool = (cid) => {
      try {
        if (!cool) return false;
        if (cool instanceof Set) return cool.has(cid);
        if (Array.isArray(cool)) return cool.indexOf(cid) !== -1;
        return false;
      } catch {
        return false;
      }
    };
    const idOf = (e) => {
      if (typeof e === 'string') return e;
      if (e && typeof e === 'object' && !Array.isArray(e)) {
        const v = e.id ?? e.model ?? e.name;
        return typeof v === 'string' ? v : null;
      }
      return null;
    };
    for (let k = 0; k < len; k++) {
      const j = (start + k) % len;
      const entry = pool[j];
      const cid = idOf(entry);
      if (typeof cid !== 'string' || cid === '') continue;
      if (isCool(cid)) continue;
      if (st) { try { st.index = (j + 1) % len; } catch { /* no-op */ } }
      return entry;
    }
    return null;
  } catch {
    return null;
  }
};
export const nextFreeLink = nextFreeQuotaLink;

// Per-source caps (check-before-dispatch, fail-open on unobservable) --------
// opencode-go (incl LongCat100) → LONGCAT_DAILY_CAP; console-openrouter* →
// OR_FREE_DAILY_CAP (50) or OR_FREE_DAILY_CAP_WITH_CREDITS (1000) with
// { withCredits:true }; OR minute window → OR_FREE_MINUTE_CAP. Unknown
// source/id → null (unobservable → fail-open allow). Never throws.
export const capForFreeQuotaModel = (idOrModel, opts) => {
  try {
    const o = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
    const raw = typeof idOrModel === 'string' ? idOrModel
      : (idOrModel && typeof idOrModel === 'object' && !Array.isArray(idOrModel)
        ? (idOrModel.id ?? idOrModel.model ?? idOrModel.name) : null);
    if (typeof raw !== 'string' || raw.trim() === '') return null;
    const id = raw.trim();
    const slash = id.indexOf('/');
    if (slash <= 0) return null;
    const prefix = id.slice(0, slash);
    const minute = o.window === 'minute' || o.minute === true || o.perMinute === true;
    if (prefix === 'opencode-go') {
      if (minute) return null;
      return LONGCAT_DAILY_CAP;
    }
    if (prefix === 'console-openrouter' || prefix === 'console-openrouter2') {
      if (minute) return OR_FREE_MINUTE_CAP;
      if (o.withCredits === true || o.hasCredits === true || o.credits === true) return OR_FREE_DAILY_CAP_WITH_CREDITS;
      return OR_FREE_DAILY_CAP;
    }
    return null;
  } catch {
    return null;
  }
};
export const capForFreeModel = capForFreeQuotaModel;
export const capForFreeSource = capForFreeQuotaModel;
export const capForModel = capForFreeQuotaModel;

// Fail-closed strict: only finite numbers admitted. Never throws.
export const admitsQuota = (input) => {
  const o = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
  if (!o) return false;
  const settled = o.settled;
  const outstanding = o.outstanding;
  const next = o.next;
  const cap = o.cap;
  if (typeof settled !== 'number' || typeof outstanding !== 'number' || typeof next !== 'number' || typeof cap !== 'number') {
    return false;
  }
  if (!Number.isFinite(settled) || !Number.isFinite(outstanding) || !Number.isFinite(next) || !Number.isFinite(cap)) {
    return false;
  }
  return settled + outstanding + next <= cap;
};
export const admits = admitsQuota;

// Check-before-dispatch against the per-source cap. Fail-open true on
// unobservable (missing usage, unknown source cap, non-finite). Otherwise
// delegates to admitsQuota({ settled, outstanding, next, cap }). Never throws.
export const admitsForFreeQuotaModel = (idOrModel, usage, opts) => {
  try {
    const u = usage && typeof usage === 'object' && !Array.isArray(usage) ? usage : null;
    if (!u) return true;
    const o = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
    let cap = null;
    if (typeof o.cap === 'number' && Number.isFinite(o.cap)) cap = o.cap;
    else cap = capForFreeQuotaModel(idOrModel, o);
    if (typeof cap !== 'number' || !Number.isFinite(cap)) return true;
    const { settled, outstanding, next } = u;
    if (typeof settled !== 'number' || typeof outstanding !== 'number' || typeof next !== 'number') return true;
    if (!Number.isFinite(settled) || !Number.isFinite(outstanding) || !Number.isFinite(next)) return true;
    return admitsQuota({ settled, outstanding, next, cap });
  } catch {
    return true;
  }
};
export const admitsForFreeModel = admitsForFreeQuotaModel;
export const admitsForFreeSource = admitsForFreeQuotaModel;
export const admitsWithCap = admitsForFreeQuotaModel;

// Discovery/eval only — never dispatch; MUSCLE selection is POOL/QUOTA_POOL only.
// Unified free pool: frozen QUOTA_POOL ids first, then live capability-admitted
// ids (buildFreeQuotaPool) deduped, order-preserving. Live may hold capability
// objects (isFreeQuotaCapable) and/or string ids (isSafeQuotaModel string-path,
// old graders pin it). Returns string ids only. Never throws; empty live → [...QUOTA_POOL].
export const buildUnifiedFreeQuotaPool = (liveModels, nowOrOpts) => {
  try {
    const out = [...QUOTA_POOL];
    const seen = new Set(out);
    const live = Array.isArray(liveModels) ? liveModels : [];
    let admittedObjects = [];
    try { admittedObjects = buildFreeQuotaPool(live, nowOrOpts); } catch { admittedObjects = []; }
    for (const m of admittedObjects) {
      try {
        const v = m && typeof m === 'object' && !Array.isArray(m) ? (m.id ?? m.model ?? m.name) : null;
        if (typeof v !== 'string' || v.trim() === '' || seen.has(v)) continue;
        seen.add(v);
        out.push(v);
      } catch { /* skip */ }
    }
    for (const e of live) {
      try {
        if (typeof e !== 'string' || e.trim() === '' || seen.has(e)) continue;
        if (!isSafeQuotaModel(e)) continue;
        seen.add(e);
        out.push(e);
      } catch { /* skip */ }
    }
    return out;
  } catch {
    try { return [...QUOTA_POOL]; } catch { return []; }
  }
};
export const buildUnifiedFreePool = buildUnifiedFreeQuotaPool;
export const buildUnifiedPool = buildUnifiedFreeQuotaPool;
export const unifiedFreePool = buildUnifiedFreeQuotaPool;

const isAllowedQuotaModel = (id) => isSafeQuotaModel(id);
const isAllowedQuotaAccount = (id) => typeof id === 'string' && QUOTA_ALLOWED_ACCOUNTS.includes(id);

/**
 * Dynamic fallback resolver (mirrors plugin `resolveFallback`): explicit
 * session model (+ optional explicit account) at dispatch time. Unobservable
 * session (absent/empty/non-string model) fails OPEN with null (pass-through);
 * observable-but-unsafe input fails CLOSED with `invalid-ledger`. Explicit
 * account must match the model prefix and be allowlisted; otherwise it is
 * derived from the prefix. No hardcoded fallback model.
 */
export const resolveQuotaFallback = (sessionModel, account) => {
  let model = sessionModel;
  let acct = account;
  if (model && typeof model === 'object' && !Array.isArray(model)) {
    acct = model.sessionAccount ?? model.account ?? model.session_account ?? acct;
    model = model.sessionModel ?? model.model ?? model.session_model;
  }
  // Fail-open pass-through: unobservable/absent/empty session model yields
  // null — the caller decides what to dispatch; no fallback model is endorsed.
  if (typeof model !== 'string' || model.trim() === '') return null;
  if (!isSafeQuotaModel(model)) {
    reject('invalid-ledger', `fallback model is not an allowlisted model: ${model}`);
  }
  const prefix = model.slice(0, model.indexOf('/'));
  if (typeof acct === 'string' && acct.trim() !== '') {
    const trimmed = acct.trim();
    if (trimmed !== prefix) {
      reject('invalid-ledger', `fallback account mismatch: model "${model}" is not on account "${trimmed}"`);
    }
    if (!QUOTA_ALLOWED_ACCOUNTS.includes(trimmed)) {
      reject('invalid-ledger', `fallback account is not an allowlisted account: ${trimmed}`);
    }
    return { model, account: trimmed };
  }
  return { model, account: prefix };
};
export const resolveDynamicQuotaFallback = resolveQuotaFallback;

/**
 * File-based cooldown store + dispatch ledger (Task 2 mirror, fail-open).
 * Quota-named primaries; plain aliases for plugin parity. Caps mirror plugin
 * host-evidence: 0700 dir / 0600 file, 500-row / 2MB cap, symlink-safe,
 * append-only, hash-only rows (no raw commands/outputs). Ledger rows carry
 * model + account + effort + thinking only. Corrupt/absent → fail-open [].
 * Billing codes never trigger (caller gates via 429/provider-error only).
 * Resolver consults the store when opts.stateDir/storeDir/cooldownDir/root/
 * cooldownFile/cooldowns is supplied; null→escalate preserved. No network.
 * Ledger/dispatch/phase logic untouched.
 */
export const QUOTA_COOLDOWN_MAX_ROWS = 500;
export const QUOTA_COOLDOWN_MAX_BYTES = 2 * 1024 * 1024;
export const QUOTA_LEDGER_MAX_ROWS = 500;
export const QUOTA_LEDGER_MAX_BYTES = 2 * 1024 * 1024;
export const COOLDOWN_MAX_ROWS = QUOTA_COOLDOWN_MAX_ROWS;
export const COOLDOWN_MAX_BYTES = QUOTA_COOLDOWN_MAX_BYTES;
export const LEDGER_MAX_ROWS = QUOTA_LEDGER_MAX_ROWS;
export const LEDGER_MAX_BYTES = QUOTA_LEDGER_MAX_BYTES;

export const quotaCooldownPath = (stateDir) => path.join(String(stateDir), 'cooldown.jsonl');
export const quotaLedgerPath = (stateDir) => path.join(String(stateDir), 'dispatch-ledger.jsonl');
export const cooldownPath = quotaCooldownPath;
export const dispatchLedgerPath = quotaLedgerPath;

const _quotaDefaultDir = () => {
  try {
    const base = process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state');
    return path.join(base, 'sdlc-lean');
  } catch {
    return null;
  }
};

const _quotaStoreCounts = new Map();
const _quotaCountRows = (file) => {
  let st;
  try {
    st = fsSync.lstatSync(file);
  } catch (err) {
    if (err && err.code === 'ENOENT') return 0;
    throw err;
  }
  if (st.isSymbolicLink() || !st.isFile()) return QUOTA_COOLDOWN_MAX_ROWS;
  if (st.size >= QUOTA_COOLDOWN_MAX_BYTES) return QUOTA_COOLDOWN_MAX_ROWS;
  try {
    const text = fsSync.readFileSync(file, 'utf8');
    return text.split('\n').filter((line) => line.trim() !== '').length;
  } catch {
    return QUOTA_COOLDOWN_MAX_ROWS;
  }
};

const _quotaAppendJsonl = (dir, file, row, maxRows, maxBytes) => {
  if (typeof dir !== 'string' || !dir) return false;
  try {
    fsSync.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const dirStat = fsSync.lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) return false;
    try { fsSync.chmodSync(dir, 0o700); } catch { /* best effort */ }
    let state = _quotaStoreCounts.get(file);
    if (!state) {
      state = { count: _quotaCountRows(file) };
      _quotaStoreCounts.set(file, state);
    } else {
      let st = null;
      try {
        st = fsSync.lstatSync(file);
      } catch (err) {
        if (!err || err.code !== 'ENOENT') return false;
      }
      if (st && (st.isSymbolicLink() || !st.isFile())) return false;
      if (st && st.size >= maxBytes) return false;
    }
    if (state.count >= maxRows) return false;
    let logStat = null;
    try {
      logStat = fsSync.lstatSync(file);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') return false;
    }
    if (logStat && (logStat.isSymbolicLink() || !logStat.isFile())) return false;
    const fd = fsSync.openSync(
      file,
      constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0),
      0o600,
    );
    try {
      const openStat = fsSync.fstatSync(fd);
      if (!openStat.isFile()) return false;
      fsSync.fchmodSync(fd, 0o600);
      fsSync.writeSync(fd, `${JSON.stringify(row)}\n`);
      state.count += 1;
      return true;
    } finally {
      fsSync.closeSync(fd);
    }
  } catch {
    return false;
  }
};

const _quotaNormalizeDirRow = (first, second) => {
  if (typeof first === 'string' && second && typeof second === 'object' && !Array.isArray(second)) {
    return { dir: first, row: second };
  }
  if (first && typeof first === 'object' && !Array.isArray(first)) {
    const o = first;
    const dir = typeof o.stateDir === 'string' ? o.stateDir
      : (typeof o.dir === 'string' ? o.dir
        : (typeof o.storeDir === 'string' ? o.storeDir
          : (typeof o.root === 'string' ? o.root : null)));
    const { stateDir: _sd, dir: _d, storeDir: _std, root: _r, ...row } = o;
    return { dir: dir || _quotaDefaultDir(), row: (second && typeof second === 'object' ? { ...row, ...second } : row) };
  }
  return { dir: _quotaDefaultDir(), row: {} };
};

const _quotaIsSecretLike = (value) => {
  try {
    return typeof value === 'string' && SECRET_VALUE_RES.some((re) => re.test(value));
  } catch {
    return false;
  }
};

const _quotaIsValidCooldownUntil = (value) =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) && !Number.isNaN(Date.parse(value));

export const readQuotaCooldowns = (stateDir, nowMs) => {
  try {
    if (typeof stateDir !== 'string' || !stateDir) return [];
    const file = quotaCooldownPath(stateDir);
    let st;
    try {
      st = fsSync.lstatSync(file);
    } catch {
      return [];
    }
    if (st.isSymbolicLink() || !st.isFile()) return [];
    if (st.size >= QUOTA_COOLDOWN_MAX_BYTES) return [];
    let text;
    try {
      text = fsSync.readFileSync(file, 'utf8');
    } catch {
      return [];
    }
    const out = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let r;
      try {
        r = JSON.parse(line);
      } catch {
        continue;
      }
      if (!r || typeof r !== 'object' || Array.isArray(r)) continue;
      if (r.type !== 'cooldown') continue;
      if (!_quotaIsValidCooldownUntil(r.cooldown_until)) continue;
      if (typeof r.circuit !== 'string' || QUOTA_CIRCUIT_STATES.indexOf(r.circuit) === -1) continue;
      out.push(r);
    }
    void nowMs;
    return out;
  } catch {
    return [];
  }
};
export const readCooldowns = readQuotaCooldowns;

export const isQuotaCoolingDown = (id, stateDir, nowMs) => {
  try {
    if (typeof id !== 'string' || !id) return false;
    if (typeof stateDir !== 'string' || !stateDir) return false;
    const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
    for (const r of readQuotaCooldowns(stateDir)) {
      try {
        if (r.model !== id) continue;
        const exp = Date.parse(r.cooldown_until);
        if (Number.isFinite(exp) && exp > now) return true;
      } catch { /* skip */ }
    }
    return false;
  } catch {
    return false;
  }
};
export const isCoolingDownId = isQuotaCoolingDown;

export const appendQuotaCooldown = (first, second) => {
  try {
    const { dir, row } = _quotaNormalizeDirRow(first, second);
    if (!dir) return false;
    const r = row && typeof row === 'object' && !Array.isArray(row) ? row : {};
    let cooldownUntil = r.cooldown_until ?? r.cooldownUntil ?? r.cooldown_until_utc;
    if (typeof cooldownUntil !== 'string' || !_quotaIsValidCooldownUntil(cooldownUntil)) {
      let ms = r.cooldownMs ?? r.cooldown_ms ?? r.cooldownDurationMs;
      if (typeof r.cooldownMinutes === 'number' && Number.isFinite(r.cooldownMinutes)) ms = r.cooldownMinutes * 60_000;
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) ms = 5 * 60_000;
      cooldownUntil = new Date(Date.now() + ms).toISOString();
      if (!_quotaIsValidCooldownUntil(cooldownUntil)) return false;
    }
    const circuit = typeof r.circuit === 'string' && QUOTA_CIRCUIT_STATES.indexOf(r.circuit) !== -1 ? r.circuit : 'OPEN';
    const clean = { type: 'cooldown', cooldown_until: cooldownUntil, circuit };
    if (typeof r.model === 'string' && r.model.trim() !== '') {
      if (_quotaIsSecretLike(r.model)) return false;
      clean.model = r.model;
    }
    if (typeof r.account === 'string' && r.account.trim() !== '') {
      if (_quotaIsSecretLike(r.account)) return false;
      clean.account = r.account;
    }
    if (typeof r.at === 'string' && r.at.trim() !== '') clean.at = r.at;
    return _quotaAppendJsonl(dir, quotaCooldownPath(dir), clean, QUOTA_COOLDOWN_MAX_ROWS, QUOTA_COOLDOWN_MAX_BYTES);
  } catch {
    return false;
  }
};
export const appendCooldown = appendQuotaCooldown;

export const appendQuotaLedger = (first, second) => {
  try {
    const { dir, row } = _quotaNormalizeDirRow(first, second);
    if (!dir) return false;
    const r = row && typeof row === 'object' && !Array.isArray(row) ? row : {};
    const model = typeof r.model === 'string' ? r.model.trim() : '';
    const account = typeof r.account === 'string' ? r.account.trim() : '';
    const effort = typeof r.effort === 'string' ? r.effort.trim() : '';
    if (!model || !account || !effort) return false;
    if (_quotaIsSecretLike(model) || _quotaIsSecretLike(account) || _quotaIsSecretLike(effort)) return false;
    if (typeof r.thinking === 'string' && r.thinking && _quotaIsSecretLike(r.thinking)) return false;
    if (typeof r.outcome === 'string' && r.outcome && _quotaIsSecretLike(r.outcome)) return false;
    const clean = { type: 'ledger', model, account, effort };
    if (typeof r.thinking === 'string' && r.thinking.trim() !== '') clean.thinking = r.thinking.trim();
    clean.outcome = typeof r.outcome === 'string' && r.outcome.trim() !== '' ? r.outcome.trim() : 'dispatch';
    clean.at = typeof r.at === 'string' && r.at.trim() !== '' ? r.at.trim() : new Date().toISOString();
    return _quotaAppendJsonl(dir, quotaLedgerPath(dir), clean, QUOTA_LEDGER_MAX_ROWS, QUOTA_LEDGER_MAX_BYTES);
  } catch {
    return false;
  }
};
export const appendLedger = appendQuotaLedger;
export const appendDispatchLedger = appendQuotaLedger;
export const appendQuotaDispatchLedger = appendQuotaLedger;

// Hook helper mirror: 429/provider-error only → cooldown + ledger, fail-open.
export const recordQuotaCooldownOnFailure = (event, root) => {
  try {
    if (!event || typeof event !== 'object' || Array.isArray(event)) return { handled: false };
    const err = event.error ?? event.err ?? event.failure
      ?? (event.result && typeof event.result === 'object' ? (event.result.error ?? event.result.err) : null)
      ?? (event.metadata && typeof event.metadata === 'object' ? event.metadata.error : null)
      ?? event.outputError ?? null;
    const candidate = err ?? event;
    const isQuotaErr = (e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
      if (e.status === 429) return true;
      if (e.code === 'provider-error') return true;
      return false;
    };
    if (!isQuotaErr(candidate) && !isQuotaErr(err)) return { handled: false };
    const input = event.input && typeof event.input === 'object' ? event.input : {};
    const result = event.result && typeof event.result === 'object' ? event.result : {};
    const rawModel = event.model ?? input.model ?? result.model ?? null;
    const rawStr = typeof rawModel === 'string' ? rawModel.trim() : '';
    const hashIdx = rawStr.indexOf('#');
    const bareModel = hashIdx > 0 ? rawStr.slice(0, hashIdx) : rawStr;
    const variant = hashIdx > 0 ? rawStr.slice(hashIdx + 1).trim() : '';
    const account = event.account ?? input.account ?? result.account
      ?? (bareModel.includes('/') ? bareModel.slice(0, bareModel.indexOf('/')) : null);
    if (rawStr && (_quotaIsSecretLike(rawStr) || isDeniedQuotaModel(rawStr) || isDeniedQuotaModel(bareModel))) return { handled: false };
    let safeModel = null;
    if (bareModel !== '') {
      try {
        if (isSafeQuotaModel(bareModel)) safeModel = bareModel;
        else return { handled: false };
      } catch {
        return { handled: false };
      }
    }
    const defaultEffort = variant || (QUOTA_POOL.includes(safeModel) ? QUOTA_MUSCLE_VARIANT : 'medium');
    const effort = event.effort ?? input.effort ?? result.effort ?? defaultEffort;
    const thinking = event.thinking ?? input.thinking ?? result.thinking ?? null;
    let safeAccount = null;
    if (typeof account === 'string' && account.trim() !== '') {
      const a = account.trim();
      if (QUOTA_ALLOWED_ACCOUNTS.indexOf(a) !== -1) safeAccount = a;
      else if (safeModel) safeAccount = safeModel.slice(0, safeModel.indexOf('/'));
    } else if (safeModel) {
      safeAccount = safeModel.slice(0, safeModel.indexOf('/'));
    }
    const dir = typeof root === 'string' && root ? path.join(root, '.sdlc') : _quotaDefaultDir();
    if (!dir) return { handled: false };
    const cooldownUntil = new Date(Date.now() + 5 * 60_000).toISOString();
    const coolRow = { type: 'cooldown', cooldown_until: cooldownUntil, circuit: 'OPEN' };
    if (safeModel) coolRow.model = safeModel;
    if (safeAccount) coolRow.account = safeAccount;
    appendQuotaCooldown(dir, coolRow);
    if (safeModel && safeAccount) {
      const ledgerRow = { model: safeModel, account: safeAccount, effort: String(effort || 'medium') };
      if (typeof thinking === 'string' && thinking.trim() !== '') ledgerRow.thinking = thinking.trim();
      ledgerRow.outcome = 'cooldown';
      appendQuotaLedger(dir, ledgerRow);
    }
    return { handled: true, cooledUntil: cooldownUntil, escalated: true };
  } catch {
    return { handled: false };
  }
};
export const recordCooldownOnFailure = recordQuotaCooldownOnFailure;

/**
 * Explicit failover selector (pure, unwired, orchestrator-called only):
 * mirrors plugin `resolveNextFreeLink`. Returns the next eligible pool id
 * in pool order, or null; never throws (invalid input fails open to null;
 * a throwing predicate skips that candidate). Defaults reuse
 * `isDeniedQuotaModel`, the secret-value guard, and `isSafeQuotaModel`
 * revalidation; the file cooldown store is consulted when
 * opts.stateDir/storeDir/cooldownDir/root/cooldownFile/cooldowns is supplied
 * (fail-open: corrupt/absent → allow), otherwise the cooling default is a
 * plain false and the caller injects the `isCoolingDown` predicate.
 * Capability-driven: object entries must also pass `isFreeQuotaCapable` (live
 * admission); string entries keep the `isSafeQuotaModel` string-path (old
 * graders pin it). Per-source caps are check-before-dispatch and fail-open:
 * opts.usage (map id→{settled, outstanding, next} or single usage for the
 * candidate) consults LONGCAT/OR caps via `capForFreeQuotaModel`;
 * unobservable/unknown cap allows. Optional opts.isCapped/isOverCap
 * predicate filters capped candidates; a throwing cap predicate allows
 * (fail-open). No auto-dispatch, no network.
 */
export const resolveNextFreeLink = (pool, failedId, predicates) => {
  try {
    if (!Array.isArray(pool)) return null;
    const opts = predicates && typeof predicates === 'object' && !Array.isArray(predicates) ? predicates : {};
    const bareId = (v) => (typeof v === 'string' ? v.split('#')[0] : v);
    const failedBare = bareId(failedId);
    const isDenied = typeof opts.isDenied === 'function' ? opts.isDenied
      : (typeof opts.isDeniedModel === 'function' ? opts.isDeniedModel
        : (typeof opts.isDeniedQuotaModel === 'function' ? opts.isDeniedQuotaModel : isDeniedQuotaModel));
    const isSecretLikeOpt = typeof opts.isSecretLike === 'function' ? opts.isSecretLike
      : (v) => typeof v === 'string' && SECRET_VALUE_RES.some((re) => re.test(v));
    const isSafe = typeof opts.isSafe === 'function' ? opts.isSafe
      : (typeof opts.isSafeModel === 'function' ? opts.isSafeModel
        : (typeof opts.isSafeQuotaModel === 'function' ? opts.isSafeQuotaModel : isSafeQuotaModel));
    const isCoolingDown = typeof opts.isCoolingDown === 'function' ? opts.isCoolingDown
      : (typeof opts.isCooling === 'function' ? opts.isCooling : () => false);
    const fileCooled = new Set();
    try {
      let dir = typeof opts.stateDir === 'string' ? opts.stateDir
        : (typeof opts.storeDir === 'string' ? opts.storeDir
          : (typeof opts.cooldownDir === 'string' ? opts.cooldownDir : null));
      if (!dir && typeof opts.root === 'string' && opts.root) dir = path.join(opts.root, '.sdlc');
      if (!dir && typeof opts.cooldownFile === 'string' && opts.cooldownFile) {
        dir = path.dirname(opts.cooldownFile);
      }
      const extra = opts.cooldowns ?? opts.cooldown ?? opts.cool ?? opts.cooling ?? null;
      if (Array.isArray(extra)) {
        for (const id of extra) if (typeof id === 'string' && id) { fileCooled.add(id); fileCooled.add(bareId(id)); }
      } else if (extra instanceof Set) {
        for (const id of extra) if (typeof id === 'string' && id) { fileCooled.add(id); fileCooled.add(bareId(id)); }
      }
      if (dir) {
        const nowOpt = opts.now ?? opts.nowMs ?? undefined;
        const now = typeof nowOpt === 'number' && Number.isFinite(nowOpt) ? nowOpt : Date.now();
        for (const r of readQuotaCooldowns(dir)) {
          try {
            if (typeof r.model !== 'string' || !r.model) continue;
            const exp = Date.parse(r.cooldown_until);
            if (Number.isFinite(exp) && exp > now) { fileCooled.add(r.model); fileCooled.add(bareId(r.model)); }
          } catch { /* skip row */ }
        }
      }
    } catch { /* fail-open */ }
    const isOverCap = typeof opts.isOverCap === 'function' ? opts.isOverCap
      : (typeof opts.isCapped === 'function' ? opts.isCapped
        : (typeof opts.isCappedOut === 'function' ? opts.isCappedOut : null));
    const usageOpt = Object.prototype.hasOwnProperty.call(opts, 'usage') ? opts.usage : undefined;
    const capOpts = opts && typeof opts.capOpts === 'object' && !Array.isArray(opts.capOpts) ? opts.capOpts
      : (opts && typeof opts.capOptions === 'object' && !Array.isArray(opts.capOptions) ? opts.capOptions : opts);
    for (const entry of pool) {
      const isObj = entry && typeof entry === 'object' && !Array.isArray(entry);
      const id = typeof entry === 'string' ? entry
        : (isObj ? (entry.id ?? entry.model ?? entry.name ?? null) : null);
      if (typeof id !== 'string' || id.trim() === '') continue;
      if (id === failedId || bareId(id) === failedBare) continue;
      let denied;
      try { denied = isDenied(id); } catch { continue; }
      if (denied) continue;
      let secret;
      try { secret = isSecretLikeOpt(id); } catch { continue; }
      if (secret) continue;
      // Capability-driven: live object entries must pass isFreeQuotaCapable.
      // String path unchanged (isSafeQuotaModel delegation preserved).
      if (isObj) {
        let capable = false;
        try { capable = isFreeQuotaCapable(entry, opts.now ?? opts.nowMs ?? undefined); } catch { continue; }
        if (!capable) continue;
      }
      let safe;
      try { safe = isSafe(id); } catch { continue; }
      if (!safe) continue;
      let cooling;
      try { cooling = isCoolingDown(id) || isCoolingDown(bareId(id)); } catch { continue; }
      if (cooling) continue;
      if (fileCooled.has(id) || fileCooled.has(bareId(id))) continue;
      // Per-source cap check (check-before-dispatch, fail-open on unobservable).
      if (typeof isOverCap === 'function') {
        let capped = false;
        try { capped = isOverCap(id, entry); } catch { capped = false; }
        if (capped) continue;
      } else if (usageOpt !== undefined) {
        try {
          let u = null;
          if (usageOpt && typeof usageOpt === 'object' && !Array.isArray(usageOpt)) {
            if (typeof usageOpt.settled === 'number' || typeof usageOpt.used === 'number') {
              const settled = typeof usageOpt.settled === 'number' ? usageOpt.settled
                : (typeof usageOpt.used === 'number' ? usageOpt.used : undefined);
              u = { settled, outstanding: usageOpt.outstanding, next: usageOpt.next };
              if (typeof u.settled !== 'number' || typeof u.outstanding !== 'number' || typeof u.next !== 'number') u = null;
            } else if (Object.prototype.hasOwnProperty.call(usageOpt, id)) {
              u = usageOpt[id];
            }
          }
          if (u && typeof u === 'object' && !Array.isArray(u)) {
            if (!admitsForFreeQuotaModel(id, u, capOpts)) continue;
          }
        } catch { /* fail-open: allow */ }
      }
      return id;
    }
    return null;
  } catch {
    return null;
  }
};
export const resolveNextFreeQuotaLink = resolveNextFreeLink;

const validateQuotaModel = (value, field) => {
  if (typeof value !== 'string' || value.trim() === '') {
    reject('invalid-ledger', `${field} must be a non-empty allowlisted string`);
  }
  if (!isAllowedQuotaModel(value)) {
    reject('invalid-ledger', `${field} is not an allowlisted model`);
  }
  if (SECRET_VALUE_RES.some((re) => re.test(value))) {
    reject('secret-in-handoff', `${field} must not carry secrets`);
  }
  return value;
};

const validateQuotaAccount = (value, field) => {
  if (typeof value !== 'string' || value.trim() === '') {
    reject('invalid-ledger', `${field} must be a non-empty allowlisted string`);
  }
  if (!isAllowedQuotaAccount(value)) {
    reject('invalid-ledger', `${field} is not an allowlisted account`);
  }
  if (SECRET_VALUE_RES.some((re) => re.test(value))) {
    reject('secret-in-handoff', `${field} must not carry secrets`);
  }
  return value;
};

const validateCooldownNote = (note) => {
  if (typeof note !== 'string') return;
  let parsed;
  try {
    parsed = JSON.parse(note);
  } catch {
    return; // not JSONL cooldown record
  }
  if (!isObject(parsed) || parsed.type !== 'cooldown') return;
  validateQuotaModel(parsed.model, 'cooldown.model');
  validateQuotaAccount(parsed.account, 'cooldown.account');
  parseUtc(parsed.cooldown_until, 'cooldown.cooldown_until');
  if (typeof parsed.circuit !== 'string' || !QUOTA_CIRCUIT_STATES.includes(parsed.circuit)) {
    reject('invalid-ledger', 'cooldown.circuit must be CLOSED, OPEN, or HALF-OPEN');
  }
};

/**
 * Advance quota state on a 429/provider-error: reuse the JSONL cooldown row as
 * a checkpoint note (validated by validateCooldownNote). Circuit is forced
 * OPEN; half-open/probe is respected by leaving probe work to the next
 * dispatch (no polling here). Stale free-model discovery must be revalidated
 * (isSafeQuotaModel) before any subsequent dispatch/beginDispatch; this
 * helper never trusts a cached discovery answer.
 * @param {object} ledger
 * @param {any} failedRef attempt id string or dispatch/ref object
 * @param {{now?: any, cooldown_until?: string, cooldownMs?: number,
 *   cooldownMinutes?: number, usage?: object}} [options]
 * @returns {object} the same ledger
 */
export function advanceQuotaOn429(ledger, failedRef, options = {}) {
  assertLedgerLoaded(ledger);
  validateLedger(ledger);
  const opts = isObject(options) ? options : {};
  const ref = typeof failedRef === 'string'
    ? { attemptId: failedRef }
    : (isObject(failedRef) ? failedRef : {});
  const merged = { ...ref, ...opts };

  const clock = resolveNow(merged.now ?? merged.at ?? merged.startedAt
    ?? merged.settledAt ?? merged.reconciledAt);

  let dispatch = null;
  const attemptId = merged.attemptId ?? merged.attempt ?? merged.attempt_id
    ?? merged.dispatchId ?? merged.dispatch_id ?? merged.id;
  if (typeof attemptId === 'string' && attemptId.trim() !== '') {
    const found = locateDispatch(ledger, attemptId);
    if (found) dispatch = found.record;
  }

  const model = merged.model ?? merged.failedModel ?? merged.failed_model
    ?? dispatch?.model;
  const account = merged.account ?? merged.failedAccount ?? merged.failed_account
    ?? dispatch?.account;

  // strict validation (throws invalid-ledger / secret on bad input)
  validateQuotaModel(model, 'cooldown.model');
  validateQuotaAccount(account, 'cooldown.account');

  let cooldownUntil = merged.cooldown_until ?? merged.cooldownUntil
    ?? merged.cooldown_until_utc ?? merged.cooldownUntilUtc;
  if (typeof cooldownUntil !== 'string') {
    let durationMs = merged.cooldownMs ?? merged.cooldown_ms
      ?? merged.cooldownDurationMs ?? merged.cooldown_duration_ms;
    if (typeof merged.cooldownMinutes === 'number') {
      durationMs = merged.cooldownMinutes * 60_000;
    }
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
      durationMs = 5 * 60 * 1000;
    }
    cooldownUntil = new Date(clock.ms + durationMs).toISOString();
  }
  parseUtc(cooldownUntil, 'cooldown.cooldown_until');

  const usage = merged.usage !== undefined ? merged.usage : null;
  const row = {
    type: 'cooldown',
    model,
    account,
    cooldown_until: cooldownUntil,
    circuit: 'OPEN',
  };
  const note = JSON.stringify(row);
  assertNoSecrets(note, 'cooldown.note');
  return recordCheckpoint(ledger, {
    now: clock.ms,
    note,
    usage: usage === null ? undefined : usage,
  });
}

const HANDOFF_KEYS = ['schema', 'generatedAt', 'taskId', 'authorizationRef', 'phaseId', 'phaseStatus', 'deadlineUtc', 'observationAllowanceMs', 'limits', 'usage', 'cumulativeLimits', 'cumulativeUsage', 'completed', 'inFlight', 'uncertain', 'failed', 'reservations', 'nextAction', 'allowedActions', 'forbiddenActions', 'deviations', 'stopReason', 'stopStatus', 'phaseHistory', 'sourceIdentities'];
const BRIEF_KEYS = ['phaseId', 'attemptId', 'actionId', 'description', 'status', 'startedAt', 'settledAt', 'reconciledAt', 'evidence', 'failure', 'retryOf', 'approval', 'model', 'account', 'effort'];
const PHASE_HISTORY_KEYS = ['phaseId', 'authorizationRef', 'status', 'openedAt', 'deadlineUtc', 'usage', 'closeout'];
const PHASE_HISTORY_CLOSEOUT_KEYS = ['status', 'reason', 'at', 'evidence', 'unresolved'];

const validateBrief = (brief, field) => {
  if (!isObject(brief)) reject('invalid-handoff', `${field} entries must be objects`);
  for (const key of Object.keys(brief)) {
    if (!BRIEF_KEYS.includes(key)) reject('invalid-handoff', `${field}.${key} is not a known field`);
  }
  requireString(brief.attemptId, `${field}.attemptId`);
  requireString(brief.actionId, `${field}.actionId`);
  requireString(brief.phaseId, `${field}.phaseId`);
  if (brief.model !== undefined) validateQuotaModel(brief.model, `${field}.model`);
  if (brief.account !== undefined) validateQuotaAccount(brief.account, `${field}.account`);
  if (brief.effort !== undefined) {
    requireString(brief.effort, `${field}.effort`);
    assertNoSecrets(brief.effort, `${field}.effort`);
  }
  if (!DISPATCH_STATUSES.includes(brief.status)) reject('invalid-handoff', `${field}.status is unknown`);
  parseUtc(brief.startedAt, `${field}.startedAt`);
  if (brief.settledAt !== null && brief.settledAt !== undefined) parseUtc(brief.settledAt, `${field}.settledAt`);
  if (brief.reconciledAt !== null && brief.reconciledAt !== undefined) {
    parseUtc(brief.reconciledAt, `${field}.reconciledAt`);
  }
  if (!Array.isArray(brief.evidence) || brief.evidence.some((e) => typeof e !== 'string')) {
    reject('invalid-handoff', `${field}.evidence must be strings`);
  }
  return brief;
};

const validateHandoff = (handoff) => {
  if (!isObject(handoff)) reject('invalid-handoff', 'handoff must be an object');
  for (const key of Object.keys(handoff)) {
    if (!HANDOFF_KEYS.includes(key)) reject('invalid-handoff', `unknown handoff field: ${key}`);
  }
  if (handoff.schema !== HANDOFF_SCHEMA) reject('invalid-handoff', `schema must be ${HANDOFF_SCHEMA}`);
  requireString(handoff.taskId, 'handoff.taskId');
  requireString(handoff.authorizationRef, 'handoff.authorizationRef');
  requireString(handoff.phaseId, 'handoff.phaseId');
  requireString(handoff.nextAction, 'handoff.nextAction');
  parseUtc(handoff.generatedAt, 'handoff.generatedAt');
  parseUtc(handoff.deadlineUtc, 'handoff.deadlineUtc');
  requireNonNegativeInt(handoff.observationAllowanceMs, 'handoff.observationAllowanceMs');
  if (!PHASE_STATUSES.includes(handoff.phaseStatus)) reject('invalid-handoff', 'unknown phaseStatus');
  if (handoff.stopReason !== null && handoff.stopReason !== undefined) {
    requireString(handoff.stopReason, 'handoff.stopReason');
  }
  if (handoff.stopStatus !== null && handoff.stopStatus !== undefined) {
    if (!['completed', 'aborted', 'expired'].includes(handoff.stopStatus)) {
      reject('invalid-handoff', 'unknown stopStatus');
    }
  }
  validateUsage(handoff.usage, 'handoff.usage');
  validateUsage(handoff.cumulativeUsage, 'handoff.cumulativeUsage');
  if (handoff.limits !== null && handoff.limits !== undefined) validateUsage(handoff.limits, 'handoff.limits');
  if (handoff.cumulativeLimits !== null && handoff.cumulativeLimits !== undefined) {
    validateUsage(handoff.cumulativeLimits, 'handoff.cumulativeLimits');
  }
  for (const field of ['completed', 'inFlight', 'uncertain', 'failed']) {
    if (!Array.isArray(handoff[field])) reject('invalid-handoff', `${field} must be an array`);
    handoff[field].forEach((brief) => validateBrief(brief, field));
  }
  if (!Array.isArray(handoff.phaseHistory)) reject('invalid-handoff', 'phaseHistory must be an array');
  for (const entry of handoff.phaseHistory) {
    if (!isObject(entry)) reject('invalid-handoff', 'phaseHistory entries must be objects');
    for (const key of Object.keys(entry)) {
      if (!PHASE_HISTORY_KEYS.includes(key)) reject('invalid-handoff', `unknown phaseHistory field: ${key}`);
    }
    requireString(entry.phaseId, 'phaseHistory.phaseId');
    requireString(entry.authorizationRef, 'phaseHistory.authorizationRef');
    if (!PHASE_STATUSES.includes(entry.status)) reject('invalid-handoff', 'phaseHistory.status is unknown');
    parseUtc(entry.openedAt, 'phaseHistory.openedAt');
    parseUtc(entry.deadlineUtc, 'phaseHistory.deadlineUtc');
    validateUsage(entry.usage, 'phaseHistory.usage');
    if (entry.closeout !== null && entry.closeout !== undefined) {
      if (!isObject(entry.closeout)) reject('invalid-handoff', 'phaseHistory.closeout must be an object');
      for (const key of Object.keys(entry.closeout)) {
        if (!PHASE_HISTORY_CLOSEOUT_KEYS.includes(key)) reject('invalid-handoff', `unknown phaseHistory.closeout field: ${key}`);
      }
      requireString(entry.closeout.reason, 'phaseHistory.closeout.reason');
      parseUtc(entry.closeout.at, 'phaseHistory.closeout.at');
    }
  }
  validateStringArray(handoff.allowedActions, 'handoff.allowedActions');
  validateStringArray(handoff.forbiddenActions, 'handoff.forbiddenActions');
  validateStringArray(handoff.reservations, 'handoff.reservations');
  if (!Array.isArray(handoff.deviations)) reject('invalid-handoff', 'deviations must be an array');
  if (!isObject(handoff.sourceIdentities)) reject('invalid-handoff', 'sourceIdentities must be an object');
  return handoff;
};

/**
 * Build a durable handoff. A summary is never a substitute for ledger
 * reconciliation; this record carries the authoritative identities and limits.
 * @param {object} ledger
 * @param {{nextAction: string, allowedActions?: string[], forbiddenActions?: string[],
 *   deviations?: unknown[], reservations?: string[], sourceIdentities?: object,
 *   now?: Date|number}} input
 * @returns {object} validated handoff record
 */
export function buildHandoff(ledger, input = {}) {
  const allowedInput = ['nextAction', 'allowedActions', 'forbiddenActions', 'deviations', 'reservations', 'sourceIdentities', 'now'];
  for (const key of Object.keys(input)) {
    if (!allowedInput.includes(key)) reject('invalid-handoff', `unknown handoff field: ${key}`);
  }
  const {
    nextAction, allowedActions = [], forbiddenActions = [], deviations = [],
    reservations = [], sourceIdentities = {}, now,
  } = input;
  validateLedger(ledger);
  const clock = resolveNow(now);
  requireString(nextAction, 'nextAction');
  validateStringArray(allowedActions, 'allowedActions');
  validateStringArray(forbiddenActions, 'forbiddenActions');
  validateStringArray(reservations, 'reservations');
  if (!Array.isArray(deviations)) reject('invalid-handoff', 'deviations must be an array');
  if (!isObject(sourceIdentities)) reject('invalid-handoff', 'sourceIdentities must be an object');

  const phase = activePhaseOf(ledger) ?? ledger.phases.at(-1);
  if (!phase) reject('no-phase', 'nothing to hand off');
  const brief = (dispatch, phaseId) => ({
    phaseId,
    attemptId: dispatch.attemptId,
    actionId: dispatch.actionId,
    description: dispatch.description,
    status: dispatch.status,
    startedAt: dispatch.startedAt,
    settledAt: dispatch.settledAt ?? null,
    reconciledAt: dispatch.reconciledAt ?? null,
    evidence: [...(dispatch.evidence ?? [])],
    failure: dispatch.failure ? structuredClone(dispatch.failure) : null,
    retryOf: dispatch.retryOf ?? null,
    approval: dispatch.approval ? structuredClone(dispatch.approval) : null,
    ...(dispatch.model !== undefined ? { model: dispatch.model } : {}),
    ...(dispatch.account !== undefined ? { account: dispatch.account } : {}),
    ...(dispatch.effort !== undefined ? { effort: dispatch.effort } : {}),
  });
  const entries = ledger.phases.flatMap((p) => p.dispatches.map((d) => brief(d, p.phaseId)));

  const handoff = {
    schema: HANDOFF_SCHEMA,
    generatedAt: clock.iso,
    taskId: ledger.taskId,
    authorizationRef: ledger.authorizationRef,
    phaseId: phase.phaseId,
    phaseStatus: phase.status,
    deadlineUtc: phase.deadlineUtc,
    observationAllowanceMs: phase.observationAllowanceMs,
    limits: phase.limits ? { ...phase.limits } : null,
    usage: { ...phase.usage },
    cumulativeLimits: ledger.cumulativeLimits ? { ...ledger.cumulativeLimits } : null,
    cumulativeUsage: { ...ledger.cumulativeUsage },
    completed: entries.filter((d) => d.status === 'completed'),
    inFlight: entries.filter((d) => d.status === 'in-flight'),
    uncertain: entries.filter((d) => d.status === 'uncertain'),
    failed: entries.filter((d) => ['failed', 'launch-failed'].includes(d.status)),
    reservations: [...reservations],
    nextAction,
    allowedActions: [...allowedActions],
    forbiddenActions: [...forbiddenActions],
    deviations: structuredClone(deviations),
    stopReason: phase.closeout?.reason ?? null,
    stopStatus: phase.closeout?.status ?? null,
    phaseHistory: ledger.phases.map((p) => ({
      phaseId: p.phaseId,
      authorizationRef: p.authorizationRef,
      status: p.status,
      openedAt: p.openedAt,
      deadlineUtc: p.deadlineUtc,
      usage: { ...p.usage },
      closeout: p.closeout ? structuredClone(p.closeout) : null,
    })),
    sourceIdentities: structuredClone(sourceIdentities),
  };
  assertNoSecrets(handoff);
  return validateHandoff(handoff);
}

const O_NOFOLLOW = constants.O_NOFOLLOW ?? 0;

const containLedgerPath = async (file, kind) => {
  const errCode = kind === 'handoff' ? 'handoff-unreadable' : 'ledger-unreadable';
  const abs = path.resolve(String(file ?? ''));
  if (!abs) reject(errCode, 'empty path');
  // Walk every existing ancestor of abs via lstat: refuse if any path component
  // is a symlink (TOCTOU hardening: parent-chain lstat witness + O_NOFOLLOW at open/write).
  let cur = abs;
  while (true) {
    let lst = null;
    try {
      lst = await lstat(cur);
    } catch (err) {
      if (err?.code === 'ELOOP') {
        reject(errCode, 'symlink path refused (escape/ELOOP)');
      }
      lst = null;
    }
    if (lst && lst.isSymbolicLink()) {
      reject(errCode, 'symlink path refused (escape/ELOOP)');
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  // Realpath containment: resolve nearest existing ancestor, ensure paths
  // lexically under root do not escape realRoot and external paths (e.g. /tmp
  // in tests) did not redirect away from their lexical location.
  const root = path.resolve(process.cwd());
  let realRoot;
  try { realRoot = await realpath(root); } catch { realRoot = root; }
  let realTarget;
  try {
    realTarget = await realpath(abs);
  } catch {
    let ancestor = abs;
    while (true) {
      try { await lstat(ancestor); break; } catch (e) { if (e?.code !== 'ENOENT') break; }
      const parent = path.dirname(ancestor);
      if (parent === ancestor) break;
      ancestor = parent;
    }
    let realAncestor;
    try { realAncestor = await realpath(ancestor); } catch { realAncestor = ancestor; }
    const remainder = path.relative(ancestor, abs);
    realTarget = remainder ? path.join(realAncestor, remainder) : realAncestor;
  }
  const relLex = path.relative(root, abs);
  const underRootLex = !relLex.startsWith('..') && !path.isAbsolute(relLex);
  if (underRootLex) {
    const relReal = path.relative(realRoot, realTarget);
    if (relReal.startsWith('..') || path.isAbsolute(relReal)) {
      reject(errCode, 'symlink path refused (escape/ELOOP)');
    }
  } else if (realTarget !== abs) {
    reject(errCode, 'symlink path refused (escape/ELOOP)');
  }
  return abs;
};

const atomicWrite = async (file, content, kind = 'ledger') => {
  const abs = await containLedgerPath(file, kind);
  const directory = path.dirname(abs);
  await mkdir(directory, { recursive: true });
  // Refuse if destination is a symlink
  try {
    const dst = await lstat(abs);
    if (dst.isSymbolicLink()) reject(kind === 'handoff' ? 'handoff-unreadable' : 'ledger-unreadable', 'symlink destination refused');
  } catch (err) {
    if (err?.reason) throw err;
    if (err?.code !== 'ENOENT') reject(kind === 'handoff' ? 'handoff-unreadable' : 'ledger-unreadable', err.message);
  }
  const temp = `${abs}.tmp-${process.pid}-${randomUUID()}`;
  // Write temp with O_NOFOLLOW not meaningful for new file; ensure regular
  const fh = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | O_NOFOLLOW, 0o600);
  try {
    const st = await fh.stat();
    if (!st.isFile()) reject(kind === 'handoff' ? 'handoff-unreadable' : 'ledger-unreadable', 'temp not regular file');
    await fh.writeFile(content, 'utf8');
  } finally {
    await fh.close();
  }
  try {
    const dst2 = await lstat(abs);
    if (dst2.isSymbolicLink()) {
      try { await (await import('node:fs/promises')).unlink(temp); } catch {}
      reject(kind === 'handoff' ? 'handoff-unreadable' : 'ledger-unreadable', 'symlink destination refused');
    }
  } catch (err) {
    if (err?.reason) throw err;
    if (err?.code !== 'ENOENT') { try { await (await import('node:fs/promises')).unlink(temp); } catch {} throw err; }
  }
  await rename(temp, abs);
};

/** Read a JSON state file with a size cap; missing/unparsable state fails closed. */
const readJsonState = async (file, { unreadable, invalid }) => {
  const abs = await containLedgerPath(file, unreadable === 'handoff-unreadable' ? 'handoff' : 'ledger');
  let info;
  try {
    info = await lstat(abs);
  } catch (err) {
    reject(unreadable, err.message);
  }
  if (info.isSymbolicLink()) reject(unreadable, 'symlink path refused (escape/ELOOP)');
  if (!info.isFile()) reject(unreadable, 'not a regular file');
  if (info.size > MAX_STATE_BYTES) reject(invalid, `state file exceeds ${MAX_STATE_BYTES} bytes`);
  let fh;
  try {
    fh = await open(abs, constants.O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (err?.code === 'ELOOP') reject(unreadable, 'symlink refused (ELOOP)');
    reject(unreadable, err.message);
  }
  let raw;
  try {
    const st = await fh.stat();
    if (!st.isFile()) reject(unreadable, 'not a regular file');
    if (st.size > MAX_STATE_BYTES) reject(invalid, `state file exceeds ${MAX_STATE_BYTES} bytes`);
    raw = await fh.readFile('utf8');
  } catch (err) {
    if (err?.reason) throw err;
    reject(unreadable, err.message);
  } finally {
    await fh.close();
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    reject(invalid, 'not valid JSON');
  }
};

/**
 * Atomically persist a validated ledger.
 * @param {string} file
 * @param {object} ledger
 * @returns {Promise<object>} the ledger
 */
export async function saveLedger(file, ledger) {
  validateLedger(ledger);
  await atomicWrite(file, `${JSON.stringify(ledger, null, 2)}\n`, 'ledger');
  return ledger;
}

/**
 * Load and validate a ledger. Missing, unparsable, oversized, or malformed
 * state fails closed instead of silently starting fresh.
 * @param {string} file
 * @returns {Promise<object>} validated ledger
 */
export async function loadLedger(file) {
  const parsed = await readJsonState(file, { unreadable: 'ledger-unreadable', invalid: 'invalid-ledger' });
  return validateLedger(parsed);
}

/**
 * Atomically persist a validated handoff.
 * @param {string} file
 * @param {object} handoff
 * @returns {Promise<object>} the handoff
 */
export async function writeHandoff(file, handoff) {
  validateHandoff(handoff);
  assertNoSecrets(handoff);
  await atomicWrite(file, `${JSON.stringify(handoff, null, 2)}\n`, 'handoff');
  return handoff;
}

/**
 * Load and validate a handoff record. Missing, unparsable, oversized, or
 * malformed state fails closed.
 * @param {string} file
 * @returns {Promise<object>} validated handoff
 */
export async function readHandoff(file) {
  const parsed = await readJsonState(file, { unreadable: 'handoff-unreadable', invalid: 'invalid-handoff' });
  assertNoSecrets(parsed);
  return validateHandoff(parsed);
}

// --- SDK live-discovery mirrors (GET-only, hermetic, fail-open) --------------
// Mirror parity with .opencode/plugins/sdlc-lean.js (pure, injected fetchFn,
// never throws: bad input yields [] / fallback object; no key provisioning).
// Quota-named primaries; plain plugin-name aliases for parity. Secret guard
// uses phase SECRET_VALUE_RES (stricter than plugin isSecretLike; patterns
// intentionally differ, best-effort, do not merge). Carried debt replicated
// as-is (no encodeURIComponent on endpoints join, '0'-string price checks,
// fetch default); do NOT fix here. Ledger/dispatch/phase logic untouched.
const _quotaLiveIsZero = (v) => v === 0 || v === '0';

const _quotaLiveIsSecretLike = (value) => {
  try {
    return typeof value === 'string' && SECRET_VALUE_RES.some((re) => re.test(value));
  } catch {
    return false;
  }
};

const _quotaLiveJson = async (fetchFn, url) => {
  if (typeof fetchFn !== 'function') return null;
  const res = await fetchFn(url);
  if (!res || typeof res.json !== 'function') return null;
  return res.json();
};

export const fetchQuotaModelsDev = async (fetchFn = fetch) => {
  try {
    const data = await _quotaLiveJson(fetchFn, 'https://models.dev/api.json');
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      if (!Array.isArray(data)) return [];
    }
    const entries = Array.isArray(data)
      ? data
      : Array.isArray(data.data)
        ? data.data
        : Object.entries(data).map(([id, v]) => ({ id, ...(v && typeof v === 'object' ? v : {}) }));
    const out = [];
    for (const e of entries) {
      try {
        if (!e || typeof e !== 'object') continue;
        const id = e.id ?? e.model ?? e.name;
        if (typeof id !== 'string' || id.trim() === '') continue;
        if (_quotaLiveIsSecretLike(id)) continue;
        const cost = e.cost && typeof e.cost === 'object' ? e.cost : {};
        const rawIn = cost.input ?? cost.prompt ?? e.promptCost ?? e.price;
        const rawOut = cost.output ?? cost.completion ?? e.completionCost;
        const toNum = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : NaN));
        const promptCost = toNum(rawIn);
        const completionCost = toNum(rawOut);
        if (promptCost !== 0 || completionCost !== 0) continue;
        const caps = e.capabilities && typeof e.capabilities === 'object' ? e.capabilities : null;
        const tools = caps ? caps.tools : (e.tools ?? e.hasTools);
        if (tools !== true) continue;
        out.push({ id, promptCost: 0, completionCost: 0, tools: true });
      } catch { /* skip entry */ }
    }
    return out;
  } catch {
    return [];
  }
};
export const fetchModelsDev = fetchQuotaModelsDev;

export const fetchQuotaConsoleModels = async (fetchFn = fetch) => {
  try {
    const data = await _quotaLiveJson(fetchFn, 'https://api.opencode.ai/inference/v1/models');
    const list = data && typeof data === 'object' && Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const e of list) {
      try {
        const id = e && typeof e === 'object' ? (e.id ?? e.model ?? e.name) : null;
        if (typeof id !== 'string' || id.trim() === '') continue;
        if (_quotaLiveIsSecretLike(id)) continue;
        out.push({ id, source: 'console' });
      } catch { /* skip */ }
    }
    return out;
  } catch {
    return [];
  }
};
export const fetchConsoleModels = fetchQuotaConsoleModels;

export const fetchQuotaOpenRouterModels = async (fetchFn = fetch) => {
  try {
    const data = await _quotaLiveJson(fetchFn, 'https://openrouter.ai/api/v1/models');
    const list = data && typeof data === 'object' && Array.isArray(data.data) ? data.data : (Array.isArray(data) ? data : []);
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const e of list) {
      try {
        if (!e || typeof e !== 'object') continue;
        const id = e.id ?? e.model ?? e.name;
        if (typeof id !== 'string' || id.trim() === '') continue;
        if (_quotaLiveIsSecretLike(id)) continue;
        const minP = e.min_price ?? e.minPrice;
        if (minP === -1 || minP === '-1') continue;
        const params = e.supported_parameters ?? e.supportedParameters ?? e.parameters;
        if (!Array.isArray(params) || params.indexOf('tools') === -1) continue;
        const pricing = e.pricing && typeof e.pricing === 'object' ? e.pricing : {};
        const prompt = pricing.prompt ?? pricing.promptPrice ?? e.price ?? e.cost;
        if (!_quotaLiveIsZero(prompt)) continue;
        out.push({ id, source: 'openrouter' });
      } catch { /* skip */ }
    }
    return out;
  } catch {
    return [];
  }
};
export const fetchOpenRouterModels = fetchQuotaOpenRouterModels;

export const fetchQuotaModelEndpoints = async (fetchFn, modelId) => {
  try {
    if (typeof fetchFn !== 'function') return [];
    if (typeof modelId !== 'string' || modelId.trim() === '') return [];
    const data = await _quotaLiveJson(fetchFn, `https://openrouter.ai/api/v1/models/${modelId}/endpoints`);
    if (!data || typeof data !== 'object') return [];
    const container = data.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : data;
    const list = Array.isArray(container.endpoints) ? container.endpoints : (Array.isArray(container) ? container : []);
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const e of list) {
      try {
        if (!e || typeof e !== 'object') continue;
        const endpoint = e.name ?? e.endpoint ?? e.id;
        if (typeof endpoint !== 'string' || endpoint.trim() === '') continue;
        out.push({ endpoint, price: typeof e.price === 'number' ? e.price : (e.price === '0' ? '0' : (e.price ?? 0)) });
      } catch { /* skip */ }
    }
    return out;
  } catch {
    return [];
  }
};
export const fetchModelEndpoints = fetchQuotaModelEndpoints;

export const getQuotaORKeyQuota = async (fetchFn = fetch) => {
  try {
    const data = await _quotaLiveJson(fetchFn, 'https://openrouter.ai/api/v1/key');
    const d = data && typeof data === 'object' && data.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : (data && typeof data === 'object' ? data : null);
    if (!d) return { limit: 0, used: 0, remaining: 0, resetWindow: null };
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
    const limit = num(d.limit ?? d.cap);
    const used = num(d.used ?? d.usage);
    const remaining = num(d.remaining ?? d.left);
    const rw = d.resetWindow ?? d.reset_window ?? d.window ?? null;
    return { limit, used, remaining, resetWindow: typeof rw === 'string' ? rw : null };
  } catch {
    return { limit: 0, used: 0, remaining: 0, resetWindow: null };
  }
};
export const getORKeyQuota = getQuotaORKeyQuota;

export const mapQuotaResponseAccounting = (response) => {
  try {
    const u = response && typeof response === 'object' && !Array.isArray(response) ? response.usage : null;
    if (!u || typeof u !== 'object' || Array.isArray(u)) return { fallback: 'activity-csv' };
    if (u.cost === undefined && u.billing_source === undefined && u.billingSource === undefined && u.allowance === undefined) return { fallback: 'activity-csv' };
    return {
      cost: u.cost ?? 0,
      billingSource: u.billing_source ?? u.billingSource ?? null,
      allowance: u.allowance ?? null,
    };
  } catch {
    return { fallback: 'activity-csv' };
  }
};
export const mapResponseAccounting = mapQuotaResponseAccounting;

export const buildLiveQuotaPool = (input) => {
  try {
    const src = input && typeof input === 'object' && !Array.isArray(input) ? input : null;
    if (!src) return [];
    const lists = [src.modelsDev, src.consoleModels, src.openRouterModels];
    const out = [];
    const seen = new Set();
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const e of list) {
        try {
          const id = typeof e === 'string' ? e : (e && typeof e === 'object' && !Array.isArray(e) ? (e.id ?? e.model ?? e.name) : null);
          if (typeof id !== 'string' || id.trim() === '' || seen.has(id)) continue;
          if (_quotaLiveIsSecretLike(id)) continue;
          seen.add(id);
          out.push(typeof e === 'string' ? { id } : { ...e, id });
        } catch { /* skip */ }
      }
    }
    return out;
  } catch {
    return [];
  }
};
export const buildLivePool = buildLiveQuotaPool;

// --- Cheap probe-gate mirrors (FAIL-closed on unproven cost 0/0, tool_call, or caps) ---
const _quotaProbeCostZero = (entry) => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (entry.paid === true) return false;
  const minP = entry.min_price ?? entry.minPrice;
  if (minP === -1 || minP === '-1') return false;
  let checked = false;
  if (entry.price !== undefined) {
    if (!_quotaLiveIsZero(entry.price)) return false;
    checked = true;
  }
  if (entry.cost !== undefined) {
    if (typeof entry.cost === 'number' || typeof entry.cost === 'string') {
      if (!_quotaLiveIsZero(entry.cost)) return false;
      checked = true;
    } else if (entry.cost && typeof entry.cost === 'object' && !Array.isArray(entry.cost)) {
      const inC = entry.cost.inputCost ?? entry.cost.input ?? entry.cost.prompt;
      const outC = entry.cost.outputCost ?? entry.cost.output ?? entry.cost.completion;
      const totC = entry.cost.total ?? entry.cost.value;
      if (inC !== undefined || outC !== undefined) {
        if (!_quotaLiveIsZero(inC) || !_quotaLiveIsZero(outC)) return false;
        if (totC !== undefined && !_quotaLiveIsZero(totC)) return false;
        checked = true;
      } else if (totC !== undefined) {
        if (!_quotaLiveIsZero(totC)) return false;
        checked = true;
      } else {
        return false;
      }
    } else {
      return false;
    }
  }
  if (entry.pricing && typeof entry.pricing === 'object' && !Array.isArray(entry.pricing)) {
    const p = entry.pricing.prompt ?? entry.pricing.promptPrice ?? entry.pricing.input;
    const c = entry.pricing.completion ?? entry.pricing.completionPrice ?? entry.pricing.output;
    if (!_quotaLiveIsZero(p)) return false;
    if (c !== undefined && !_quotaLiveIsZero(c)) return false;
    checked = true;
  }
  if (entry.promptCost !== undefined || entry.completionCost !== undefined) {
    if (!_quotaLiveIsZero(entry.promptCost) || !_quotaLiveIsZero(entry.completionCost)) return false;
    checked = true;
  }
  if (entry.inputCost !== undefined || entry.outputCost !== undefined) {
    if (!_quotaLiveIsZero(entry.inputCost) || !_quotaLiveIsZero(entry.outputCost)) return false;
    checked = true;
  }
  return checked;
};

const _isQuotaProbeToolToken = (v) => typeof v === 'string' && /^(?:tool[-_\s]?calls?|tool[-_\s]?calling|tools)$/i.test(v.trim());

const _quotaProbeHasToolCall = (entry) => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (entry.tool_call === false || entry.toolCall === false || entry.tools === false) return false;
  if (entry.capabilities && !Array.isArray(entry.capabilities) && typeof entry.capabilities === 'object') {
    if (entry.capabilities.tool_call === false || entry.capabilities.tools === false) return false;
  }
  for (const k of ['tool_call', 'toolCall', 'tool_calls', 'toolCalls', 'toolCalling', 'supportsToolCall', 'tools', 'hasTools', 'supportsTools']) {
    if (entry[k] === true) return true;
  }
  for (const field of [entry.capabilities, entry.caps, entry.tools]) {
    if (Array.isArray(field) && field.some(_isQuotaProbeToolToken)) return true;
    if (field && typeof field === 'object' && !Array.isArray(field)) {
      if (field.tool_call === true || field.toolCall === true || field.tools === true) return true;
    }
  }
  const params = entry.supported_parameters ?? entry.supportedParameters ?? entry.parameters;
  if (Array.isArray(params) && params.some(_isQuotaProbeToolToken)) return true;
  return false;
};

const _quotaProbeHasCaps = (entry) => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
  if (entry.text === false || entry.textOutput === false || entry.outputText === false || entry.supportsText === false) return false;
  if (entry.capabilities && !Array.isArray(entry.capabilities) && entry.capabilities.text === false) return false;
  if (entry.caps && !Array.isArray(entry.caps) && entry.caps.text === false) return false;
  const outMods = entry.architecture?.output_modalities ?? entry.architecture?.outputModalities ?? entry.modalities?.output ?? entry.modalities?.outputModalities;
  if (Array.isArray(outMods) && !outMods.includes('text')) return false;
  if (entry.text === true || entry.textOutput === true || entry.outputText === true || entry.supportsText === true) return true;
  if (Array.isArray(entry.text) && entry.text.includes('text')) return true;
  if (Array.isArray(outMods) && outMods.includes('text')) return true;
  for (const field of [entry.capabilities, entry.caps]) {
    if (Array.isArray(field) && field.length > 0) return true;
    if (field && typeof field === 'object' && !Array.isArray(field) && Object.values(field).some((v) => v === true)) return true;
  }
  return false;
};

const _quotaProbeCheckCompletion = (completion, requireCompletion) => {
  if (completion === undefined || completion === null) {
    return requireCompletion === true ? { ok: false, reason: 'probe-completion-unproven' } : { ok: true };
  }
  if (typeof completion !== 'object' || Array.isArray(completion)) return { ok: false, reason: 'probe-failed' };
  if (completion.paid === true || (typeof completion.cost === 'number' && completion.cost > 0)) {
    return { ok: false, reason: 'probe-paid-forbidden' };
  }
  if (completion.ok === false || completion.status === 429 || completion.error) {
    return { ok: false, reason: 'probe-failed' };
  }
  return { ok: true };
};

const _extractQuotaProbeEntries = (input) => {
  if (Array.isArray(input)) return input;
  if (!input || typeof input !== 'object') return [];
  const out = [];
  if (input.id || input.model || input.name) out.push(input);
  for (const key of ['models', 'data', 'catalog', 'modelsDev', 'openRouterModels', 'consoleModels']) {
    if (Array.isArray(input[key])) out.push(...input[key]);
  }
  return out;
};

export const probeQuotaPinnedModel = (input, opts = {}) => {
  const options = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  const rawTarget = typeof options.targetId === 'string' && options.targetId.trim() !== ''
    ? options.targetId.trim()
    : (typeof options.pinnedId === 'string' && options.pinnedId.trim() !== '' ? options.pinnedId.trim() : QUOTA_POOL[0]);
  const targetBare = String(rawTarget || '').split('#')[0];
  const failProbe = (reason) => ({ ok: false, allowed: false, id: targetBare, reason, costZero: false, toolCall: false, capsProven: false });
  try {
    const allowedTarget = options.allowUnpinned === true
      ? (isSafeQuotaModel(targetBare) && /^(opencode-go\/.+-(free|contributor)|console-openrouter2?\/.*:free)$/.test(targetBare))
      : QUOTA_POOL.includes(targetBare);
    if (!targetBare || _quotaLiveIsSecretLike(targetBare) || isDeniedQuotaModel(targetBare) || !allowedTarget) {
      return failProbe('probe-target-denied');
    }
    const entries = _extractQuotaProbeEntries(input);
    const matches = entries.filter((e) => {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
      const eid = e.id ?? e.model ?? e.name;
      return typeof eid === 'string' && eid.trim().split('#')[0] === targetBare;
    });
    if (!matches.length) return failProbe('probe-model-missing');
    const nowMs = typeof options.now === 'number' && Number.isFinite(options.now) ? options.now : Date.now();
    let bestReason = 'probe-unproven';
    for (const entry of matches) {
      const eid = String(entry.id ?? entry.model ?? entry.name ?? '').trim();
      if (entry.secret === true || _quotaLiveIsSecretLike(eid) || isDeniedQuotaModel(eid)) {
        bestReason = 'probe-model-denied';
        continue;
      }
      if (entry.expired === true) {
        bestReason = 'probe-model-expired';
        continue;
      }
      const exp = entry.expiresAt ?? entry.expires_at ?? entry.expiry;
      if (exp !== undefined && exp !== null && exp !== '' && typeof exp !== 'boolean') {
        const expMs = typeof exp === 'number' ? exp : (exp instanceof Date ? exp.getTime() : Date.parse(String(exp)));
        if (!Number.isFinite(expMs) || expMs <= nowMs) {
          bestReason = 'probe-model-expired';
          continue;
        }
      }
      const costZero = _quotaProbeCostZero(entry);
      if (!costZero) { bestReason = 'probe-cost-unproven'; continue; }
      const toolCall = _quotaProbeHasToolCall(entry);
      if (!toolCall) { bestReason = 'probe-tool_call-unproven'; continue; }
      const capsProven = _quotaProbeHasCaps(entry);
      if (!capsProven) { bestReason = 'probe-caps-unproven'; continue; }
      const comp = _quotaProbeCheckCompletion(options.completion ?? options.probe ?? input?.completion, options.requireCompletion);
      if (!comp.ok) return failProbe(comp.reason);
      return { ok: true, allowed: true, id: targetBare, reason: 'ok', costZero: true, toolCall: true, capsProven: true };
    }
    return failProbe(bestReason);
  } catch {
    return failProbe('probe-error');
  }
};
export const probePinnedModel = probeQuotaPinnedModel;

export const assertQuotaPinnedModelProbe = (input, opts = {}) => {
  const res = probeQuotaPinnedModel(input, opts);
  if (!res.ok) reject('invalid-ledger', `probe gate failed (${res.id || 'unknown'}): ${res.reason}`);
  return res;
};
export const assertPinnedModelProbe = assertQuotaPinnedModelProbe;

export const runQuotaCheapProbeGate = async (fetchFn = fetch, opts = {}) => {
  const options = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
  const targetBare = String(options.targetId ?? options.pinnedId ?? QUOTA_POOL[0]).split('#')[0];
  const failProbe = (reason) => ({ ok: false, allowed: false, id: targetBare, reason, costZero: false, toolCall: false, capsProven: false });
  if (typeof fetchFn !== 'function') return failProbe('probe-fetch-missing');
  try {
    const entries = [];
    const safeJson = async (url) => {
      try { return await _quotaLiveJson(fetchFn, url); } catch { return null; }
    };
    const [md, or] = await Promise.all([
      safeJson('https://models.dev/api.json'),
      safeJson('https://openrouter.ai/api/v1/models'),
    ]);
    if (md && typeof md === 'object') {
      const mdList = Array.isArray(md) ? md : (Array.isArray(md.data) ? md.data : Object.entries(md).map(([id, v]) => ({ id, ...(v && typeof v === 'object' ? v : {}) })));
      for (const e of mdList) if (e && typeof e === 'object') entries.push(e);
    }
    if (or && typeof or === 'object') {
      const orList = Array.isArray(or) ? or : (Array.isArray(or.data) ? or.data : []);
      for (const e of orList) if (e && typeof e === 'object') entries.push(e);
    }
    const catalogRes = probeQuotaPinnedModel(entries, { ...options, completion: undefined, requireCompletion: false });
    if (!catalogRes.ok) return catalogRes;
    if (typeof options.completionProbe === 'function') {
      const compRes = await options.completionProbe({ model: catalogRes.id, max_tokens: 1, paid: false });
      const check = _quotaProbeCheckCompletion(compRes, true);
      if (!check.ok) return failProbe(check.reason);
      return { ...catalogRes, completionChecked: true };
    }
    if (options.requireCompletion === true) return failProbe('probe-completion-unproven');
    return catalogRes;
  } catch {
    return failProbe('probe-error');
  }
};
export const runCheapProbeGate = runQuotaCheapProbeGate;
