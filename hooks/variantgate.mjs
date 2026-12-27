#!/usr/bin/env node
// @variantgate/agent 0.33.0, bundled from packages/agent/src/bin.ts
// by scripts/build-hook-runner.mjs (rolldown 1.2.18). Do not edit:
// change the source and rebuild. MIT licensed (LICENSE in the repository).
import { spawn } from "node:child_process";
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir, hostname } from "node:os";
import { createInterface } from "node:readline";
// \0rolldown/runtime.js
var __defProp = Object.defineProperty;
var __esmMin = (fn, res, err) => () => {
	if (err) throw err[0];
	try {
		return fn && (res = fn(fn = 0)), res;
	} catch (e) {
		throw err = [e], e;
	}
};
var __exportAll = (all, no_symbols) => {
	let target = {};
	for (var name in all) __defProp(target, name, {
		get: all[name],
		enumerable: true
	});
	if (!no_symbols) __defProp(target, Symbol.toStringTag, { value: "Module" });
	return target;
};
// packages/agent/src/cancel-window.ts
/**
* Whether the request is approved but still in its cancel window. Read from
* what the API says, not from this machine's clock: until the API itself
* says `allowed`, the agent must not act.
*/
function inCancelWindow(decision) {
	return decision.status === "approved" && !decision.allowed && !decision.paused && typeof decision.acts_at === "string";
}
/**
* How long a request in its cancel window is worth waiting for. The API's
* answer decides when the window is over, never this machine's clock, so a
* readable window is waited out until the API says so (each check is a long
* poll, and a window lasts a day at most); only the caller's own timeout
* ends it sooner. A time that cannot be read is not waited for.
*/
function windowEnds(decision) {
	const at = Date.parse(decision.acts_at ?? "");
	return Number.isNaN(at) ? 0 : Number.POSITIVE_INFINITY;
}
/** The time it goes ahead, such as `14:32 UTC`. */
function goesAheadAt(decision) {
	const at = new Date(decision.acts_at ?? "");
	if (Number.isNaN(at.getTime())) return "the end of its cancel window";
	return `${at.toISOString().slice(11, 16)} UTC`;
}
/** A request in its cancel window, in a few words. */
function describeWindow(decision) {
	return `approved, but it goes ahead only at ${goesAheadAt(decision)}, after its cancel window, and a person can still cancel it until then`;
}
/**
* A request the agent took back from its cancel window, still saying when
* it would have gone ahead: the API's answer to a withdrawal no longer
* carries `acts_at`, so it is kept from `before`.
*/
function keptWindow(after, before) {
	if (after.status !== "withdrawn" || !inCancelWindow(before)) return after;
	return {
		...after,
		acts_at: after.acts_at ?? before.acts_at
	};
}
/** Whether the agent took this request back from its cancel window. */
function withdrawnFromWindow(decision) {
	return decision.status === "withdrawn" && typeof decision.acts_at === "string";
}
/** A request taken back from its window, in a few words. */
function describeWithdrawn(decision) {
	return `withdrawn: it would have gone ahead only at ${goesAheadAt(decision)}, after its cancel window, and the wait ended first, so it was taken back and nothing goes ahead`;
}
var init_cancel_window = __esmMin((() => {}));
// packages/agent/src/command.ts
var DEFAULT_API_URL, UsageError;
var init_command = __esmMin((() => {
	DEFAULT_API_URL = "https://api.variantgate.com";
	UsageError = class extends Error {};
}));
// packages/agent/src/cli-options.ts
init_cancel_window();
init_command();
const OPTIONS = {
	action: { type: "string" },
	agent: { type: "string" },
	amount: { type: "string" },
	currency: { type: "string" },
	details: { type: "string" },
	file: { type: "string" },
	json: { type: "boolean" },
	"look-only": {
		multiple: true,
		type: "string"
	},
	name: { type: "string" },
	"no-browser": { type: "boolean" },
	note: { type: "string" },
	"pin-tools": { type: "boolean" },
	print: { type: "boolean" },
	run: { type: "string" },
	summary: { type: "string" },
	timeout: { type: "string" },
	undo: { type: "boolean" },
	wait: { type: "string" }
};
const DEFAULT_TIMEOUT_SECONDS$1 = 900;
const MS_PER_SECOND$5 = 1e3;
/** The request the options describe. */
function requestFrom(values) {
	if (!(values.action && values.summary)) throw new UsageError("Give both --action and --summary.");
	return {
		action: values.action,
		amount: values.amount,
		currency: values.currency,
		details: values.details ? detailsFrom(values.details) : void 0,
		summary: values.summary
	};
}
function detailsFrom(text) {
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		throw new UsageError("--details must be a JSON object.", { cause: error });
	}
	if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new UsageError("--details must be a JSON object.");
	return parsed;
}
function seconds(text) {
	if (text === void 0) return DEFAULT_TIMEOUT_SECONDS$1;
	const value = Number(text);
	if (!Number.isInteger(value) || value <= 0) throw new UsageError("--timeout must be a whole number of seconds.");
	return value;
}
// packages/agent/src/errors.ts
/** A short, safe description of anything thrown. */
function errorMessage(error) {
	return error instanceof Error ? error.message : String(error);
}
/** Where a request stands, in a few words. */
function describe(decision) {
	if (decision.pause === "run") return `${decision.status}, but a person stopped this run`;
	if (decision.pause === "contained") return `${decision.status}, but this agent was contained after it asked, so this approval is void for good`;
	if (decision.status === "approved" && decision.paused) return decision.pause === "agent" ? "approved, but this agent is paused" : "approved, but every agent is paused";
	if (inCancelWindow(decision)) return describeWindow(decision);
	if (withdrawnFromWindow(decision)) return describeWithdrawn(decision);
	if (decision.status === "denied" && decision.cancelled_by) return `cancelled by ${decision.cancelled_by} during its cancel window`;
	if (decision.status === "denied" && decision.decision_note) return `denied (${decision.decision_note})`;
	return decision.status;
}
/** The version a person approved: its wording, and its amount if any. */
function approvedVersion(decision) {
	const wording = `"${decision.approved_summary ?? decision.summary}"`;
	return decision.approved_amount && decision.currency ? `${wording}, for at most ${decision.approved_amount} ${decision.currency}` : wording;
}
var ApprovalApiError, OutOfScopeError, RunStoppedError, PlanLockedError, OnBehalfLockedError, RunLinkedError, NotApprovedError, ChangedApprovalError;
var init_errors = __esmMin((() => {
	ApprovalApiError = class extends Error {
		/** The error code the API sent, such as `rate_limited`, or `network`. */
		code;
		/** The HTTP status, or 0 when there was no response. */
		status;
		constructor(message, code, status, options) {
			super(message, options);
			this.name = "ApprovalApiError";
			this.code = code;
			this.status = status;
		}
	};
	OutOfScopeError = class OutOfScopeError extends ApprovalApiError {
		/** The code the API sends for an action outside the key's scope. */
		static CODE = "action_out_of_scope";
		constructor(message, status, options) {
			super(message, OutOfScopeError.CODE, status, options);
			this.name = "OutOfScopeError";
		}
	};
	RunStoppedError = class RunStoppedError extends ApprovalApiError {
		/** The code the API sends for a request in a stopped run. */
		static CODE = "run_stopped";
		constructor(message, status, options) {
			super(message, RunStoppedError.CODE, status, options);
			this.name = "RunStoppedError";
		}
	};
	PlanLockedError = class PlanLockedError extends ApprovalApiError {
		/** The code the API sends for a second, different plan. */
		static CODE = "plan_locked";
		constructor(message, status, options) {
			super(message, PlanLockedError.CODE, status, options);
			this.name = "PlanLockedError";
		}
	};
	OnBehalfLockedError = class OnBehalfLockedError extends ApprovalApiError {
		/** The code the API sends for a second, different lock. */
		static CODE = "on_behalf_locked";
		constructor(message, status, options) {
			super(message, OnBehalfLockedError.CODE, status, options);
			this.name = "OnBehalfLockedError";
		}
	};
	RunLinkedError = class RunLinkedError extends ApprovalApiError {
		/** The code the API sends for a second, different parent. */
		static CODE = "run_linked";
		constructor(message, status, options) {
			super(message, RunLinkedError.CODE, status, options);
			this.name = "RunLinkedError";
		}
	};
	NotApprovedError = class extends Error {
		/** The request as it last stood. */
		decision;
		constructor(decision) {
			const lead = inCancelWindow(decision) ? "Not allowed yet" : "Not approved";
			super(`${lead}: the request is ${describe(decision)}.`);
			this.name = "NotApprovedError";
			this.decision = decision;
		}
	};
	ChangedApprovalError = class extends NotApprovedError {
		constructor(decision) {
			super(decision);
			this.message = `Approved only with changes, so nothing was done: ${approvedVersion(decision)}.`;
			this.name = "ChangedApprovalError";
		}
	};
}));
// packages/agent/src/guard.ts
/** What `ApprovalClient.guard` does; see there. */
async function guardAction(client, request, act, options) {
	const asked = await client.ask(request, HOLD_SECONDS$1);
	const decision = await client.waitForDecision(asked, options);
	if (!decision.allowed) throw new NotApprovedError(decision);
	if (decision.changed && !options.acceptChanges) {
		await client.reportOutcome(decision.id, "failed", NOT_DONE_AS_CHANGED);
		throw new ChangedApprovalError(decision);
	}
	let result;
	try {
		result = await act(decision);
	} catch (error) {
		await client.reportOutcome(decision.id, "failed", errorMessage(error)).catch(() => void 0);
		throw error;
	}
	const note = typeof result === "string" ? result : void 0;
	await client.reportOutcome(decision.id, "succeeded", note);
	return result;
}
var HOLD_SECONDS$1, NOT_DONE_AS_CHANGED;
var init_guard = __esmMin((() => {
	init_errors();
	HOLD_SECONDS$1 = 30;
	NOT_DONE_AS_CHANGED = "not done: the approval changed the request, and this agent can only do what it asked";
}));
// packages/agent/src/http.ts
/** The error for an API that could not be reached at all. */
function unreachable(cause) {
	const message = cause instanceof Error ? cause.message : String(cause);
	return new ApprovalApiError(message, "network", 0, { cause });
}
/** The error for a refusal, from the API's error body and status. */
function refusal$1(json, status) {
	const detail = typeof json === "object" && json !== null ? json.error : void 0;
	const message = detail?.message ?? `the API answered ${status}`;
	const code = detail?.code ?? "unknown";
	if (code === OutOfScopeError.CODE) return new OutOfScopeError(message, status);
	if (code === PlanLockedError.CODE) return new PlanLockedError(message, status);
	if (code === OnBehalfLockedError.CODE) return new OnBehalfLockedError(message, status);
	if (code === RunLinkedError.CODE) return new RunLinkedError(message, status);
	return code === RunStoppedError.CODE ? new RunStoppedError(message, status) : new ApprovalApiError(message, code, status);
}
var init_http = __esmMin((() => {
	init_errors();
}));
// packages/agent/src/mandate.ts
/**
* Asks for a mandate in the request's run (or the client's), and waits
* until it is decided or `timeoutMs` is up. A request still pending then is
* withdrawn. The API refuses a mandate with no run, with a `*` in its
* action, or with a total below one step's amount.
*/
async function askForMandate(client, request, options = {}) {
	const { minutes, total, totalCurrency, uses, ...step } = request;
	const currency = total === void 0 ? void 0 : totalCurrency ?? step.currency;
	const asked = await client.ask({
		...step,
		mandate: {
			currency,
			minutes,
			total,
			uses
		}
	}, HOLD_SECONDS);
	const decided = await client.waitForDecision(asked, options);
	return {
		granted: isGranted(decided),
		request: decided
	};
}
/** Whether a mandate request was granted by an owner. */
function isGranted(decision) {
	return decision.status === "approved" && decision.mandate?.granted === true;
}
var HOLD_SECONDS;
var init_mandate = __esmMin((() => {
	HOLD_SECONDS = 30;
}));
// packages/agent/src/on-behalf.ts
/** The path of `run`'s lock. Throws when there is no run to lock. */
function onBehalfPath(run) {
	if (run === void 0) throw new ApprovalApiError("an on-behalf-of lock belongs to a run: pass a run, or give the client one", "invalid_request", 0);
	return `/v1/runs/${encodeURIComponent(run)}/on-behalf-of`;
}
/** The body the API takes: only the fields it knows. */
function onBehalfBody(lock) {
	return {
		label: lock.label,
		parties: [...lock.parties]
	};
}
var init_on_behalf = __esmMin((() => {
	init_errors();
}));
// packages/agent/src/plan.ts
/** The path of `run`'s plan. Throws when there is no run to plan. */
function planPath(run) {
	if (run === void 0) throw new ApprovalApiError("a plan belongs to a run: pass a run, or give the client one", "invalid_request", 0);
	return `/v1/runs/${encodeURIComponent(run)}/plan`;
}
/** The body the API takes: only the fields it knows. */
function planBody(plan) {
	return {
		goal: plan.goal,
		steps: plan.steps.map(({ action, max }) => ({
			action,
			max
		}))
	};
}
/**
* The plan (or link), or `null` when the API answers 404: the run has none,
* or, when declaring, the server is older than run plans (or links). The run then goes on under
* the workspace's rules alone, which is no less cautious than before.
*/
async function planOrNull(read) {
	try {
		return await read;
	} catch (error) {
		if (error instanceof ApprovalApiError && error.status === NOT_FOUND$1) return null;
		throw error;
	}
}
var NOT_FOUND$1;
var init_plan = __esmMin((() => {
	init_errors();
	NOT_FOUND$1 = 404;
}));
// packages/agent/src/preview-limits.ts
function textProblem(field, text, max, required = false) {
	if (text === void 0) return required ? `\`preview.${field}\` is required` : void 0;
	if (typeof text !== "string") return `\`preview.${field}\` must be text`;
	if (required && text.trim() === "") return `\`preview.${field}\` must not be empty`;
	return length(text) > max ? `\`preview.${field}\` must be at most ${max} characters` : void 0;
}
function listProblem(field, list, required) {
	const items = list ?? [];
	if (required && items.length === 0) return `\`preview.${field}\` must name at least one address`;
	if (items.length > 50) return `\`preview.${field}\` may name at most 50 addresses`;
	for (const item of items) {
		const problem = textProblem(field, item, LIMITS.address, true);
		if (problem) return problem;
	}
}
function countProblem(field, count) {
	if (count === void 0) return;
	return Number.isSafeInteger(count) && count >= 0 ? void 0 : `\`preview.${field}\` must be a whole number, 0 or more`;
}
function cellProblem(cell) {
	if (typeof cell === "string") return textProblem("rows", cell, LIMITS.cell);
	return cell === null || ["number", "boolean"].includes(typeof cell) ? void 0 : "`preview.rows` cells must be text, numbers, true/false or null";
}
function recordsProblem(preview) {
	const { columns, rows, total } = preview;
	if (columns.length === 0 || columns.length > 20) return `\`preview.columns\` must have 1 to 20 names`;
	if (rows.length > 50) return `\`preview.rows\` may show at most 50 rows`;
	const found = [
		...columns.map((name) => textProblem("columns", name, LIMITS.column, true)),
		textProblem("title", preview.title, LIMITS.title),
		countProblem("total", total),
		...rows.map((row) => row.length === columns.length ? row.map(cellProblem).find(Boolean) : "each row in `preview.rows` must have one cell per column")
	].find(Boolean);
	if (found) return found;
	return total !== void 0 && total < rows.length ? "`preview.total` must not be less than the rows shown" : void 0;
}
function kindProblems(preview) {
	switch (preview.kind) {
		case "email": return [
			listProblem("to", preview.to, true),
			listProblem("cc", preview.cc, false),
			listProblem("bcc", preview.bcc, false),
			textProblem("subject", preview.subject, LIMITS.subject),
			textProblem("body", preview.body, LIMITS.body)
		];
		case "diff": return [textProblem("patch", preview.patch, LIMITS.patch, true)];
		case "sql": return [
			textProblem("statement", preview.statement, LIMITS.statement, true),
			textProblem("plan", preview.plan, LIMITS.plan),
			countProblem("rows_affected", preview.rows_affected)
		];
		case "records": return [recordsProblem(preview)];
		case "text": return [textProblem("title", preview.title, LIMITS.title), textProblem("body", preview.body, LIMITS.body, true)];
		default: return ["`preview.kind` must be email, diff, sql, records or text"];
	}
}
/** Why the API would refuse `preview`, or `undefined` when it fits. */
function previewProblem(preview) {
	return kindProblems(preview).find(Boolean);
}
var LIMITS, length;
var init_preview_limits = __esmMin((() => {
	LIMITS = {
		address: 320,
		body: 2e4,
		cell: 500,
		column: 100,
		patch: 6e4,
		plan: 1e4,
		statement: 1e4,
		subject: 500,
		title: 200
	};
	length = (text) => Array.from(text).length;
}));
// packages/agent/src/run.ts
/**
* `value` as a run id the API accepts: each character it does not accept
* becomes `_`, and it is cut to 200. `undefined` when nothing is left.
*/
function runId(value) {
	if (typeof value !== "string") return;
	const id = value.trim().replace(NOT_ALLOWED, "_").slice(0, 200);
	return id === "" ? void 0 : id;
}
/** The run id for `tool`'s session `session`, such as `claude-code:3f2a…`. */
function toolRun(tool, session) {
	if (typeof session !== "string" || session.trim() === "") return;
	return runId(`${tool}:${session}`);
}
var RUN_STOPPED, NOT_ALLOWED;
var init_run = __esmMin((() => {
	RUN_STOPPED = "A person stopped this run in VariantGate. Do not retry; tell the user.";
	NOT_ALLOWED = /[^A-Za-z0-9._:-]/gu;
}));
// packages/agent/src/run-link.ts
/** `value` as a run id, or a refusal naming `what` when nothing is left. */
function checkedRun(value, what) {
	const id = runId(value);
	if (id === void 0) throw new ApprovalApiError(`${what} needs a run id`, "invalid_request", 0);
	return id;
}
/** The path that links `run` below its parent. */
function linkPath(run) {
	return `/v1/runs/${encodeURIComponent(checkedRun(run, "the sub-agent"))}/parent`;
}
/** The body the API takes: the parent's run id. */
function linkBody(parent) {
	return { parent: checkedRun(parent, "the parent") };
}
var init_run_link = __esmMin((() => {
	init_errors();
	init_run();
}));
// packages/agent/src/client.ts
/** A short, safe description of anything thrown. */
function messageOf(error) {
	return errorMessage(error);
}
var TRAILING_SLASHES$2, MS_PER_SECOND$4, ApprovalClient;
var init_client = __esmMin((() => {
	init_cancel_window();
	init_errors();
	init_guard();
	init_http();
	init_mandate();
	init_on_behalf();
	init_plan();
	init_preview_limits();
	init_run();
	init_run_link();
	TRAILING_SLASHES$2 = /\/+$/u;
	MS_PER_SECOND$4 = 1e3;
	ApprovalClient = class {
		apiUrl;
		key;
		agent;
		send;
		now;
		run;
		constructor(options) {
			this.apiUrl = options.apiUrl.replace(TRAILING_SLASHES$2, "");
			this.key = options.key;
			this.agent = options.agent ?? "agent";
			const send = options.fetch;
			this.send = (input, init) => (send ?? fetch)(input, init);
			this.now = options.now ?? Date.now;
			this.run = runId(options.run);
		}
		/**
		* Asks for approval. With `waitSeconds`, waits that long for a decision.
		* Throws `RunStoppedError` when a person stopped the request's run, and
		* an `ApprovalApiError` (`invalid_request`) without calling the API when
		* `preview` does not fit the API's limits.
		*/
		ask(request, waitSeconds = 0) {
			const problem = request.preview && previewProblem(request.preview);
			if (problem) return Promise.reject(new ApprovalApiError(problem, "invalid_request", 422));
			return this.call("POST", "/v1/requests", {
				action: request.action,
				agent: request.agent ?? this.agent,
				amount: request.amount,
				currency: request.currency,
				details: request.details,
				mandate: request.mandate,
				preview: request.preview,
				run: runId(request.run) ?? this.run,
				sources: request.sources,
				summary: request.summary,
				ttl_seconds: request.ttlSeconds,
				wait_seconds: waitSeconds
			});
		}
		/**
		* Asks up front for a bounded run of one action, and waits until an
		* owner decides. See `askForMandate`.
		*/
		requestMandate(request, options = {}) {
			return askForMandate(this, request, options);
		}
		/**
		* Declares what the run (`run`, or the client's) will do, before it reads
		* anything from outside. Throws `PlanLockedError` when it already has a
		* different plan; the same plan again changes nothing.
		*/
		async declarePlan(plan, run) {
			const path = planPath(runId(run) ?? this.run);
			return await planOrNull(this.call("PUT", path, planBody(plan)));
		}
		/** The run's plan with how much of each step is used, or `null`. */
		async getPlan(run) {
			const path = planPath(runId(run) ?? this.run);
			return await planOrNull(this.call("GET", path));
		}
		/**
		* Declares whom the run (`run`, or the client's) works for, before it
		* reads anything from outside. Throws `OnBehalfLockedError` when it
		* already has a different lock. `null` on an older server.
		*/
		async declareOnBehalf(lock, run) {
			const path = onBehalfPath(runId(run) ?? this.run);
			return await planOrNull(this.call("PUT", path, onBehalfBody(lock)));
		}
		/** Whom the run works for, or `null` when it declared nobody. */
		async getOnBehalf(run) {
			const path = onBehalfPath(runId(run) ?? this.run);
			return await planOrNull(this.call("GET", path));
		}
		/**
		* Links sub-agent run `run` below `parent`, so the runs are weighed as one
		* family. Throws `RunLinkedError` when `run` already has another parent;
		* the same parent again changes nothing. `null` on an older server.
		*/
		async linkRun(run, parent) {
			const body = linkBody(parent);
			return await planOrNull(this.call("PUT", linkPath(run), body));
		}
		/**
		* Reports an MCP server's tools exactly as `tools/list` gave them, and
		* answers which ones a person approved. New and changed definitions go
		* into one review request in the inbox.
		*/
		reportTools(server, tools, run) {
			const body = {
				agent: this.agent,
				run: runId(run) ?? this.run,
				server
			};
			return this.call("POST", "/v1/tool-pins", {
				...body,
				tools
			});
		}
		/** Reads a request, waiting up to `waitSeconds` for a decision. */
		check(id, waitSeconds = 0) {
			const query = waitSeconds > 0 ? `?wait_seconds=${waitSeconds}` : "";
			return this.call("GET", `/v1/requests/${encodeURIComponent(id)}${query}`);
		}
		/**
		* Takes back a request nobody has decided yet, or an approval still in
		* its cancel window.
		*/
		withdraw(id) {
			return this.call("POST", `/v1/requests/${encodeURIComponent(id)}/withdraw`);
		}
		/** Says how an approved action went. Once per request. */
		reportOutcome(id, outcome, note) {
			const path = `/v1/requests/${encodeURIComponent(id)}/outcome`;
			return this.call("POST", path, {
				note,
				outcome
			});
		}
		/**
		* Waits until the request is decided, or the time is up. A request still
		* pending at the end is withdrawn, so nobody approves it after the agent
		* has stopped listening. An approval in a cancel window is waited out
		* too, until `allowed` turns true or it is cancelled; one still in its
		* window when `timeoutMs` is up is withdrawn the same way, so it does not
		* go ahead after the agent has stopped waiting for it.
		*/
		waitForDecision(decision, options = {}) {
			const deadline = options.timeoutMs === void 0 ? Number.POSITIVE_INFINITY : this.now() + options.timeoutMs;
			return this.follow(decision, deadline);
		}
		/** Checks again until the request is settled or its wait is over. */
		async follow(latest, deadline) {
			const pending = latest.status === "pending";
			if (!(pending || inCancelWindow(latest))) return latest;
			const until = pending ? Date.parse(latest.expires_at) : windowEnds(latest);
			const left = Math.ceil((Math.min(until, deadline) - this.now()) / MS_PER_SECOND$4);
			if (left <= 0) return this.giveUp(latest);
			const next = await this.check(latest.id, Math.min(left, 30));
			return this.follow(next, deadline);
		}
		/**
		* Asks, waits for the answer, and runs `act` only on an approval, passing
		* it the decision. Reports the outcome afterwards: `succeeded` with what
		* `act` returned when it is a string, or `failed` with the error. Throws
		* `NotApprovedError` when the answer is anything but yes, and
		* `RunStoppedError` without running `act` when a person stopped the run.
		*
		* When the person approved a changed version, `act` runs only with
		* `acceptChanges`; otherwise nothing is done, the outcome is reported as
		* failed, and `ChangedApprovalError` (a `NotApprovedError`) is thrown.
		*
		* When `act` fails, its error is thrown even if reporting the failure did
		* not work. When `act` succeeds but the success cannot be reported, the
		* reporting error is thrown: the action did happen.
		*/
		guard(request, act, options = {}) {
			return guardAction(this, request, act, options);
		}
		/**
		* Takes back a request the agent stops waiting for: one still pending, or
		* an approval still in its cancel window. When it was settled meanwhile,
		* it is read again and returned as it now stands.
		*/
		async giveUp(decision) {
			try {
				return keptWindow(await this.withdraw(decision.id), decision);
			} catch (error) {
				if (error instanceof ApprovalApiError && error.status === 409) return this.check(decision.id);
				throw error;
			}
		}
		async call(method, path, body) {
			let response;
			try {
				response = await this.send(`${this.apiUrl}${path}`, {
					body: body === void 0 ? void 0 : JSON.stringify(body),
					headers: {
						authorization: `Bearer ${this.key}`,
						"content-type": "application/json"
					},
					method
				});
			} catch (error) {
				throw unreachable(error);
			}
			const json = await response.json().catch(() => null);
			if (!response.ok) throw refusal$1(json, response.status);
			return json;
		}
	};
}));
// packages/agent/src/version.ts
var VERSION$1, PACKAGE_SITE, NPX_COMMAND;
var init_version = __esmMin((() => {
	VERSION$1 = "0.33.0";
	PACKAGE_SITE = "https://variantgate.com";
	NPX_COMMAND = `npx -y ${PACKAGE_SITE}/sdk/variantgate-agent-${VERSION$1}.tgz`;
}));
// packages/agent/src/command-name.ts
/** Whether this run came through npx, so `variantgate` is not on the PATH. */
function ranThroughNpx(io) {
	return NPX_FOLDER.test(io.script);
}
/**
* The command to type next: the plugin's own runner when this is one, so
* nothing is downloaded; the npx form when this run came through npx,
* where `variantgate` is not on the PATH, and the API is the hosted one,
* whose website serves the package.
*/
function commandName(io, apiUrl) {
	if (BUNDLED_RUNNER.test(io.script)) return `node "${io.script}"`;
	return ranThroughNpx(io) && apiUrl === "https://api.variantgate.com" ? NPX_COMMAND : "variantgate";
}
/** `text` with `variantgate login` named as the command that works here. */
function withLoginCommand(io, apiUrl, text) {
	return text.replaceAll(PLAIN_LOGIN, `\`${commandName(io, apiUrl)} login\``);
}
var NPX_FOLDER, PLAIN_LOGIN, BUNDLED_RUNNER;
var init_command_name = __esmMin((() => {
	init_command();
	init_version();
	NPX_FOLDER = /[/\\]_npx[/\\]/u;
	PLAIN_LOGIN = "`variantgate login`";
	BUNDLED_RUNNER = /(?:^|[/\\])variantgate\.mjs$/u;
}));
// packages/agent/src/replace-file.ts
/** Writing a file so that a half-written one never takes the place of a good one. */
/**
* Writes `text` to a new file next to `path`, readable only as `mode` says,
* then moves it over `path`. Makes the folder, private, if it is missing.
*/
async function replaceFile(system, path, text, mode) {
	const folder = dirname(path);
	const temporary = join(folder, `.${basename(path)}.${system.now()}.tmp`);
	await system.files.makeDir(folder, PRIVATE_FOLDER);
	await system.files.write(temporary, text, mode);
	try {
		await system.files.rename(temporary, path);
	} catch (error) {
		await system.files.remove(temporary).catch(() => false);
		throw error;
	}
}
var PRIVATE_FOLDER;
var init_replace_file = __esmMin((() => {
	PRIVATE_FOLDER = 448;
}));
// packages/agent/src/credentials.ts
/**
* The agent key `variantgate login` saves, and which key a command uses:
* VARIANTGATE_KEY first, then the saved one, but only for the API it was
* made by. The file is readable only by its owner, and the key is never
* printed.
*/
/** Where the key is saved on this computer. */
function credentialsPath(system) {
	const { env } = system;
	if (env.VARIANTGATE_CONFIG_DIR) return join(env.VARIANTGATE_CONFIG_DIR, FILE_NAME);
	if (env.XDG_CONFIG_HOME) return join(env.XDG_CONFIG_HOME, FOLDER_NAME, FILE_NAME);
	if (system.platform === "win32") {
		const roaming = env.APPDATA ?? join(system.home, "AppData", "Roaming");
		return join(roaming, FOLDER_NAME, FILE_NAME);
	}
	return join(system.home, ".config", FOLDER_NAME, FILE_NAME);
}
/** The API address in effect: VARIANTGATE_API_URL, or the hosted service. */
function apiUrlOf(system) {
	return trimmed(system.env.VARIANTGATE_API_URL || "https://api.variantgate.com");
}
/** The address without a trailing slash, as it is compared and saved. */
function trimmed(url) {
	return url.replace(TRAILING_SLASHES$1, "");
}
/**
* The saved key, or `undefined` when none is saved. Throws a
* `CredentialsError` for a file that cannot be read or is not one we wrote.
*/
async function readCredentials(system) {
	const path = credentialsPath(system);
	let text;
	let parsed;
	try {
		text = await system.files.read(path);
		parsed = text === void 0 ? void 0 : JSON.parse(text);
	} catch (error) {
		throw unusable(path, messageOf(error), error);
	}
	if (text === void 0) return;
	if (!isCredentials(parsed)) throw unusable(path, "it holds no agent key");
	return parsed;
}
function unusable(path, why, cause) {
	return new CredentialsError(`The key saved in ${path} cannot be used (${why}). Run \`variantgate login\` again.`, { cause });
}
function isCredentials(value) {
	if (typeof value !== "object" || value === null) return false;
	const { api_url: apiUrl, key } = value;
	return typeof apiUrl === "string" && typeof key === "string" && key !== "";
}
/**
* Saves the key, readable only by this user: written to a new private file
* next to the old one, then moved over it, so it is never readable by others
* and a half-written file never replaces a good one. Resolves the path.
*/
async function saveCredentials(system, credentials) {
	const path = credentialsPath(system);
	await replaceFile(system, path, `${JSON.stringify(credentials, null, 2)}\n`, PRIVATE_FILE);
	return path;
}
/**
* The key a command uses. VARIANTGATE_KEY wins. A saved key is used only
* for the API that made it. With `lenient`, as for the hooks, a saved key
* that cannot be used counts as none; otherwise it is an error.
*/
async function findKey(system, lenient) {
	const { env } = system;
	if (env.VARIANTGATE_KEY) return {
		apiUrl: apiUrlOf(system),
		key: env.VARIANTGATE_KEY
	};
	const saved = await readCredentials(system).catch((error) => {
		if (lenient) return;
		throw error;
	});
	if (!saved) return { missing: NO_KEY };
	const savedUrl = trimmed(saved.api_url);
	if (env.VARIANTGATE_API_URL && apiUrlOf(system) !== savedUrl) return { missing: `${NO_KEY} The saved key is for ${savedUrl}, not VARIANTGATE_API_URL (${apiUrlOf(system)}).` };
	return {
		apiUrl: savedUrl,
		key: saved.key
	};
}
var FILE_NAME, FOLDER_NAME, PRIVATE_FILE, TRAILING_SLASHES$1, NO_KEY, CredentialsError;
var init_credentials = __esmMin((() => {
	init_client();
	init_command();
	init_replace_file();
	FILE_NAME = "credentials.json";
	FOLDER_NAME = "variantgate";
	PRIVATE_FILE = 384;
	TRAILING_SLASHES$1 = /\/+$/u;
	NO_KEY = "Set VARIANTGATE_KEY to an agent key, or run `variantgate login`.";
	CredentialsError = class extends Error {};
}));
// packages/agent/src/client-for.ts
/**
* The client for VARIANTGATE_KEY, or else the key `variantgate login` saved.
* With `lenient`, a saved key that cannot be read counts as none.
*/
async function clientFor(io, agent, lenient = false) {
	return clientOf(io, await findKey(io, lenient), agent);
}
/** The client for a key found, or the reason none was. */
function clientOf(io, found, agent) {
	if ("missing" in found) throw new Error(withLoginCommand(io, apiUrlOf(io), found.missing));
	const { apiUrl, key } = found;
	const name = agent ?? io.env.VARIANTGATE_AGENT ?? "cli";
	return io.client ? io.client(apiUrl, key, name) : new ApprovalClient({
		agent: name,
		apiUrl,
		key
	});
}
var init_client_for = __esmMin((() => {
	init_client();
	init_command_name();
	init_credentials();
}));
// packages/agent/src/mcp-action.ts
/**
* The action an MCP tool call is asked about as: `mcp.<server>.<tool>`, the
* same shape for every hook client.
*/
/** A name as one part of an action: no dots, no wildcards. */
function escapePart(name) {
	return encodeURIComponent(name).replace(LEFT_AS_IS, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}
/** A short, stable stand-in for `text`, which never reveals it. */
function fingerprint(text) {
	return createHash("sha256").update(text).digest("hex").slice(0, FINGERPRINT_HEX);
}
/**
* The action for a tool from an MCP server, from the client's own record of
* both names. Each part is escaped, dots and stars included, so two pairs
* never share an action and no name reads as a wildcard. A part too long for
* the action is fingerprinted rather than cut, so two tools never merge.
*/
function mcpAction(server, tool) {
	const escaped = escapePart(server);
	const serverPart = escaped.length > MAX_SERVER ? `long-${fingerprint(server)}` : escaped;
	const action = `mcp.${serverPart}.${escapePart(tool)}`;
	return action.length > MAX_ACTION$2 ? `mcp.${serverPart}.long-${fingerprint(tool)}` : action;
}
/**
* `prefix` and the escaped name as one action, or a fingerprint of a name
* too long for an action, so two long names never merge.
*/
function namedAction(prefix, name) {
	const action = `${prefix}.${escapePart(name)}`;
	return action.length > MAX_ACTION$2 ? `${prefix}.long-${fingerprint(name)}` : action;
}
var MAX_SERVER, MAX_ACTION$2, FINGERPRINT_HEX, LEFT_AS_IS;
var init_mcp_action = __esmMin((() => {
	MAX_SERVER = 60;
	MAX_ACTION$2 = 200;
	FINGERPRINT_HEX = 12;
	LEFT_AS_IS = /[.!'()*~]/gu;
}));
// packages/agent/src/hook-amp.ts
function record$2(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function word(value) {
	return typeof value === "string" && value.trim() !== "" ? value : void 0;
}
function shellOf(value) {
	const shell = record$2(value);
	const command = word(shell?.command);
	if (command === void 0) return;
	const dir = word(shell?.dir);
	return dir ? {
		command,
		dir
	} : { command };
}
/** The call as the plugin sent it, or `undefined` if it cannot be read. */
function ampCall(call) {
	const sent = record$2(call.amp);
	const tool = word(sent?.tool);
	if (tool === void 0) return;
	return {
		files: Array.isArray(sent?.files) ? sent.files.filter((file) => word(file) !== void 0) : [],
		input: record$2(sent?.input) ?? {},
		shell: shellOf(sent?.shell),
		thread: word(sent?.thread),
		tool
	};
}
function text$4(input, key) {
	return typeof input[key] === "string" ? input[key] : "";
}
/** The command of a shell call: Amp's reading, else the tool's own field. */
function commandOf(read) {
	return read.shell?.command || text$4(read.input, "command") || text$4(read.input, "cmd");
}
function fileSummary(read, [action, words]) {
	return [action, `${words} ${(read.files.length > 0 ? read.files : [text$4(read.input, "path")]).filter(Boolean).join(", ") || "(Amp named no file)"}`];
}
/** The action and summary for one of Amp's tools. */
function describeAmpTool(read) {
	const { input, tool } = read;
	if (SHELL_TOOLS.has(tool)) {
		const command = commandOf(read);
		return ["shell.run", command ? `Run the command: ${command}` : "Run a command the hook could not read"];
	}
	const file = Object.hasOwn(FILE_TOOLS$1, tool) ? FILE_TOOLS$1[tool] : void 0;
	if (file) return fileSummary(read, file);
	if (tool === "read_web_page") {
		const url = text$4(input, "url");
		return ["web.fetch", url ? `Fetch ${url}` : "Fetch a web page"];
	}
	if (tool === "web_search") {
		const query = text$4(input, "query") || text$4(input, "objective");
		return ["web.search", query ? `Search the web for: ${query}` : "Search"];
	}
	const [prefix, server, ...rest] = tool.split("__");
	const name = rest.join("__");
	if (prefix === "mcp" && server && name) return [mcpAction(server, name), `Use ${name} from the ${server} MCP server`];
	return [namedAction("tool", tool), `Use the ${tool} tool`];
}
/**
* The approval request for an Amp tool call. A shell call's folder and the
* files Amp says a call changes come first, under names no argument has.
*/
function ampRequest(call, bound) {
	const read = ampCall(call) ?? {
		files: [],
		input: {},
		tool: "unknown"
	};
	const [action, summary] = describeAmpTool(read);
	const added = {};
	if (read.shell?.dir) added[freeName(read.input, "cwd")] = read.shell.dir;
	if (read.files.length > 0) added[freeName(read.input, "files")] = read.files;
	return {
		action,
		details: bound({
			...added,
			...read.input
		}),
		summary
	};
}
/** `key`, or `amp_<key>` (and so on) when an argument already has it. */
function freeName(input, key) {
	let name = key;
	while (name in input) name = `amp_${name}`;
	return name;
}
/** The thread a call belongs to, which becomes its run. */
function ampThread(call) {
	return ampCall(call)?.thread;
}
/**
* The answer for a call settled without asking: an allow for the tools that
* only look, a deny for a call the hook cannot read, else `undefined`.
*/
function ampBeforeAsking(call) {
	const read = ampCall(call);
	if (!read) return ["deny", "The hook could not read this call, so it was blocked."];
	return LOOK_ONLY$5.has(read.tool) ? ["allow", "A tool that only looks."] : void 0;
}
var AMP_LOOK_ONLY, LOOK_ONLY$5, SHELL_TOOLS, FILE_TOOLS$1;
var init_hook_amp = __esmMin((() => {
	init_mcp_action();
	AMP_LOOK_ONLY = [
		"Read",
		"Grep",
		"glob",
		"Glob",
		"get_diagnostics",
		"shell_command_status",
		"read_thread",
		"find_thread",
		"ask_context_window",
		"search_amp_documentation"
	];
	LOOK_ONLY$5 = new Set(AMP_LOOK_ONLY);
	SHELL_TOOLS = /* @__PURE__ */ new Set([
		"shell_command",
		"Bash",
		"async_shell_command"
	]);
	FILE_TOOLS$1 = {
		apply_patch: ["file.edit", "Apply a patch to"],
		create_file: ["file.write", "Write or create the file"],
		delete_file: ["file.delete", "Delete the file"],
		edit_file: ["file.edit", "Edit the file"]
	};
}));
// packages/agent/src/hook-cline.ts
function record$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
/** The tool's name and input, or `undefined` if the call cannot be read. */
function clineTool(call) {
	const tool = record$1(call.tool_call);
	const name = tool?.name;
	if (typeof name !== "string" || name.trim() === "") return;
	const input = tool?.input;
	return [name, record$1(input) ?? (input === void 0 ? {} : { input })];
}
/** An argument as a person should read it: quoted when it would split. */
function shellWord(arg) {
	return NEEDS_QUOTES.test(arg) ? JSON.stringify(arg) : arg;
}
/** The commands a `run_commands` call runs, as Cline reads its input. */
function clineCommands(input) {
	const listed = input.commands ?? input.command ?? input.cmd ?? input.input;
	return (Array.isArray(listed) ? listed : [listed]).filter((item) => item !== void 0 && item !== null).map((item) => {
		if (typeof item === "string") return item;
		const shape = record$1(item);
		const args = Array.isArray(shape?.args) ? shape.args.map((arg) => shellWord(String(arg))) : [];
		return [String(shape?.command ?? JSON.stringify(item)), ...args].join(" ");
	});
}
function shellSummary(commands) {
	if (commands.length === 0) return "Run a command the hook could not read";
	const shown = commands.slice(0, MAX_SUMMARY_COMMANDS).join("; ");
	const more = commands.length - MAX_SUMMARY_COMMANDS;
	const rest = more > 0 ? ` (and ${more} more)` : "";
	return commands.length === 1 ? `Run the command: ${shown}` : `Run ${commands.length} commands: ${shown}${rest}`;
}
/** The action and summary for one of Cline's tools. */
function describeClineTool(name, input) {
	const field = (key) => typeof input[key] === "string" ? input[key] : "";
	if (name === "run_commands") return ["shell.run", shellSummary(clineCommands(input))];
	if (name === "editor") {
		const inserts = input.insert_line !== void 0 && input.insert_line !== null;
		return input.old_text === void 0 && !inserts ? ["file.write", `Write or create the file ${field("path")}`] : ["file.edit", `Edit the file ${field("path")}`];
	}
	if (name === "apply_patch") return ["file.edit", "Apply a patch to the files"];
	if (name === "fetch_web_content") {
		const urls = (Array.isArray(input.requests) ? input.requests : [input]).map((item) => record$1(item)?.url).filter((url) => typeof url === "string" && url !== "");
		return ["web.fetch", urls.length > 0 ? `Fetch ${urls.join(", ")}` : "Fetch an address the hook could not read"];
	}
	const parts = name.split("__");
	const clean = parts.every((part) => part && !EDGE_UNDERSCORE.test(part));
	const [server = "", tool = ""] = parts;
	if (parts.length === 2 && clean) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	if (parts.length > 1) return [namedAction("mcp", name), `Use the MCP tool ${name}`];
	return [namedAction("tool", name), `Use the ${name} tool`];
}
/** The approval request for a Cline tool call, with its workspace folder. */
function clineRequest(call, bound) {
	const [name, input] = clineTool(call) ?? ["unknown", {}];
	const [action, summary] = describeClineTool(name, input);
	const roots = Array.isArray(call.workspaceRoots) ? call.workspaceRoots : [];
	const folder = typeof roots[0] === "string" ? roots[0] : void 0;
	return {
		action,
		details: bound(folder && !("folder" in input) ? {
			folder,
			...input
		} : input),
		summary
	};
}
/**
* The answer for a call settled without asking: an allow for the tools that
* only look, a deny for a call the hook cannot read, else `undefined`.
*/
function clineBeforeAsking(call) {
	const tool = clineTool(call);
	if (!tool) return ["deny", "The hook could not read this call, so it was blocked."];
	return CLINE_LOOK_ONLY.has(tool[0]) ? ["allow", "A tool that only looks."] : void 0;
}
/**
* The JSON Cline reads from a `PreToolUse` hook. A no stops the task, with
* the reason Cline keeps as the task's last error.
*/
function clineAnswer(permission, reason) {
	return permission === "allow" ? { cancel: false } : {
		cancel: true,
		errorMessage: reason
	};
}
var CLINE_LOOK_ONLY, MAX_SUMMARY_COMMANDS, EDGE_UNDERSCORE, NEEDS_QUOTES;
var init_hook_cline = __esmMin((() => {
	init_mcp_action();
	CLINE_LOOK_ONLY = /* @__PURE__ */ new Set([
		"read_files",
		"search_codebase",
		"ask_question",
		"submit_and_exit"
	]);
	MAX_SUMMARY_COMMANDS = 5;
	EDGE_UNDERSCORE = /^_|_$/u;
	NEEDS_QUOTES = /[\s'"$`\\;|&<>()*?#~{}[\]]|^$/u;
}));
// packages/agent/src/hook-copilot.ts
function text$3(value) {
	return typeof value === "string" ? value : "";
}
/** The tool's arguments as an object, whatever shape they came in. */
function copilotArgs(input) {
	if (typeof input === "object" && input !== null && !Array.isArray(input)) return input;
	if (typeof input !== "string") return input === void 0 ? {} : { arguments: input };
	try {
		const parsed = JSON.parse(input);
		if (typeof parsed === "object" && parsed !== null) return Array.isArray(parsed) ? { arguments: parsed } : parsed;
	} catch {}
	return { arguments: input };
}
/**
* `prefix` and the name, escaped, or a fingerprint of a name too long for
* an action, so two long names never share one.
*/
function named(prefix, name) {
	const action = `${prefix}.${escapePart(name)}`;
	return action.length > MAX_ACTION$1 ? `${prefix}.long-${fingerprint(name)}` : action;
}
/** The action and summary for one of Copilot's tools. */
function describeCopilotTool(name, args) {
	const field = (key) => text$3(args[key]);
	if (name === "bash" || name === "powershell") return ["shell.run", `Run the command: ${field("command")}`];
	if (name === "create") return ["file.write", `Write the file ${field("path")}`];
	if (name === "edit" || name === "str_replace_editor") return ["file.edit", `Edit the file ${field("path")}`];
	if (name === "apply_patch") return ["file.edit", "Apply a patch to the files"];
	if (name === "web_fetch") return ["web.fetch", `Fetch ${field("url")}`];
	if (name.includes("-")) return [named("mcp", name), `Use the MCP tool ${name}`];
	return [named("tool", name), `Use the ${name} tool`];
}
/** Whether the hook can tell which tool this is. */
function readsAsCopilot(call) {
	return typeof call.toolName === "string" && call.toolName.trim() !== "";
}
/**
* The JSON Copilot CLI reads from a `preToolUse` hook, or `null` for an
* approved call, which is left to Copilot's own permissions.
*/
function copilotAnswer(permission, reason) {
	return permission === "allow" ? null : {
		permissionDecision: permission,
		permissionDecisionReason: reason
	};
}
var LOOK_ONLY_TOOLS$1, COPILOT_MATCHER, MAX_ACTION$1;
var init_hook_copilot = __esmMin((() => {
	init_mcp_action();
	LOOK_ONLY_TOOLS$1 = [
		"view",
		"grep",
		"glob",
		"rg",
		"read_bash",
		"list_bash",
		"stop_bash",
		"ask_user",
		"report_intent",
		"fetch_copilot_cli_documentation",
		"skill",
		"sql",
		"session_store_sql",
		"read_agent",
		"list_agents",
		"update_todo",
		"think"
	];
	COPILOT_MATCHER = `(?!(?:${LOOK_ONLY_TOOLS$1.join("|")})$).*`;
	MAX_ACTION$1 = 200;
}));
// packages/agent/src/hook-crush.ts
/**
* The action and summary for one of Crush's tools. The action names are the
* ones the Claude Code hook uses, so one set of rules covers both.
*/
function describeCrushTool(name, text) {
	const known = CRUSH_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	if (name.startsWith(MCP_PREFIX)) {
		const parts = name.slice(5).split(MCP_JOIN$1);
		const [server = "", tool = ""] = parts;
		if (parts.length === 2 && server !== "" && tool !== "" && !server.endsWith("_") && !tool.startsWith("_")) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
		return [namedAction("mcp", name), `Use the MCP tool ${name}`];
	}
	return [namedAction("tool", name), `Use the ${name} tool`];
}
/**
* What Crush reads back: nothing on a yes, so its own permissions still
* apply, and a deny with the reason otherwise.
*/
function crushAnswer(permission, reason) {
	return permission === "allow" ? null : {
		decision: "deny",
		reason
	};
}
/**
* Crush's answer before anyone is asked: a block for a call that names no
* tool, nothing (a yes) for a tool that only looks, `undefined` to ask.
*/
function crushBeforeAsking(call) {
	const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
	if (name === "") return ["deny", "The hook could not read this call, so it was blocked."];
	return LOOK_ONLY$4.has(name) ? null : void 0;
}
var CRUSH_LOOK_ONLY, LOOK_ONLY$4, UNCHECKED, CRUSH_TOOLS, MCP_PREFIX, MCP_JOIN$1;
var init_hook_crush = __esmMin((() => {
	init_mcp_action();
	CRUSH_LOOK_ONLY = [
		"view",
		"ls",
		"glob",
		"grep",
		"todos",
		"job_list",
		"job_output",
		"crush_info",
		"crush_logs",
		"lsp_call_hierarchy",
		"lsp_definition",
		"lsp_diagnostics",
		"lsp_references",
		"lsp_symbols",
		"lsp_restart"
	];
	LOOK_ONLY$4 = new Set(CRUSH_LOOK_ONLY);
	UNCHECKED = "its own tool calls are not checked";
	CRUSH_TOOLS = /* @__PURE__ */ new Map([
		["bash", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["write", ["file.write", (t) => `Write the file ${t("file_path")}`]],
		["edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
		["multiedit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
		["lsp_rename", ["file.edit", (t) => `Rename ${t("symbol")} to ${t("new_name")}`]],
		["lsp_replace_symbol", ["file.edit", (t) => `Change ${t("symbol")} in ${t("file_path")}`]],
		["fetch", ["web.fetch", (t) => `Fetch ${t("url")}`]],
		["download", ["web.fetch", (t) => `Download ${t("url")} to ${t("file_path")}`]],
		["agentic_fetch", ["web.fetch", (t) => `Let a subagent (${UNCHECKED}) fetch: ${t("url") || t("prompt")}`]],
		["sourcegraph", ["web.search", (t) => `Search Sourcegraph for: ${t("query")}`]],
		["agent", ["tool.delegate", (t) => `Hand a task to a subagent (${UNCHECKED}): ${t("prompt")}`]],
		["job_kill", ["shell.run", (t) => `Stop the background job ${t("shell_id")}`]]
	]);
	MCP_PREFIX = "mcp__";
	MCP_JOIN$1 = "__";
}));
// packages/agent/src/hook-cursor.ts
function text$2(value) {
	return typeof value === "string" ? value : "";
}
/** The MCP tool's arguments: Cursor sends them as a JSON string. */
function argumentsOf(input) {
	if (typeof input === "object" && input !== null && !Array.isArray(input)) return input;
	try {
		const parsed = JSON.parse(text$2(input));
		if (typeof parsed === "object" && parsed !== null) return Array.isArray(parsed) ? { arguments: parsed } : parsed;
	} catch {}
	return { arguments: text$2(input) };
}
/**
* The server's name in mcp.json. Without one, a fingerprint of its address
* or launch command, which tells servers apart without sending either (they
* can hold a password or token).
*/
function serverName(call) {
	const name = text$2(call.mcp_server_name);
	if (name) return name;
	const address = text$2(call.mcp_server_url) || text$2(call.url) || text$2(call.command);
	return address ? `unnamed-${fingerprint(address)}` : "unnamed";
}
/**
* The request for a shell command or MCP call, or `undefined` for another
* event (such as preToolUse), which is read as an ordinary tool call. Only
* the command, its folder and the tool's arguments are sent, never the rest
* of what Cursor passes (such as the user's email).
*/
function describeCursorCall(call) {
	const event = call.hook_event_name;
	if (event === SHELL_EVENT) {
		const command = text$2(call.command);
		const cwd = text$2(call.cwd);
		return {
			action: "shell.run",
			details: cwd ? {
				command,
				cwd
			} : { command },
			summary: `Run the command: ${command}`
		};
	}
	if (event === MCP_EVENT) {
		const tool = text$2(call.tool_name) || "unknown";
		const server = serverName(call);
		return {
			action: mcpAction(server, tool),
			details: argumentsOf(call.tool_input),
			summary: `Use ${tool} from the ${server} MCP server`
		};
	}
}
/**
* Whether the hook can tell what this call is: a shell command, an MCP call,
* or another event's named tool.
*/
function readsAs(call) {
	const event = call.hook_event_name;
	if (event === SHELL_EVENT) return typeof call.command === "string" && call.command.trim() !== "";
	if (event === MCP_EVENT) return typeof call.tool_name === "string" && call.tool_name !== "";
	return typeof call.tool_name === "string" && call.tool_name !== "";
}
/**
* Whether this is a call to the VariantGate MCP server this hook asks
* through: asking about asking would never end. Cursor's own record of the
* server's address is compared, never a name the model or a config chose.
*/
function asksThroughUs(call, apiUrl) {
	if (call.hook_event_name !== MCP_EVENT) return false;
	return (text$2(call.mcp_server_url) || text$2(call.url)).replace(TRAILING_SLASHES, "") === `${apiUrl.replace(TRAILING_SLASHES, "")}/mcp` && APPROVAL_TOOLS.has(text$2(call.tool_name));
}
/** The JSON Cursor reads from a permission hook. */
function cursorAnswer(permission, reason) {
	return permission === "allow" ? {
		permission,
		user_message: reason
	} : {
		agent_message: reason,
		permission,
		user_message: reason
	};
}
var TRAILING_SLASHES, SHELL_EVENT, MCP_EVENT, APPROVAL_TOOLS;
var init_hook_cursor = __esmMin((() => {
	init_mcp_action();
	TRAILING_SLASHES = /\/+$/u;
	SHELL_EVENT = "beforeShellExecution";
	MCP_EVENT = "beforeMCPExecution";
	APPROVAL_TOOLS = /* @__PURE__ */ new Set([
		"request_approval",
		"check_approval",
		"withdraw_request",
		"report_outcome"
	]);
}));
// packages/agent/src/hook-droid.ts
/**
* The action and summary for one of Droid's tools. The action names are the
* ones the Claude Code hook uses, so one set of rules covers both.
*/
function describeDroidTool(name, text) {
	const known = DROID_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	const parts = name.split(MCP_JOIN);
	const [server = "", tool = ""] = parts;
	if (parts.length === 2 && server !== "" && tool !== "" && !server.endsWith("_") && !tool.startsWith("_")) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	if (name.includes(MCP_JOIN)) return [namedAction("mcp", name), `Use the MCP tool ${name}`];
	return [namedAction("tool", name), `Use the ${name} tool`];
}
/**
* What Droid reads back: nothing on a yes, so its own permissions still
* apply, and Claude Code's deny otherwise.
*/
function droidAnswer(permission, reason) {
	return permission === "allow" ? null : { hookSpecificOutput: {
		hookEventName: "PreToolUse",
		permissionDecision: permission,
		permissionDecisionReason: reason
	} };
}
var DROID_LOOK_ONLY, DROID_MATCHER, DROID_TOOLS, MCP_JOIN;
var init_hook_droid = __esmMin((() => {
	init_mcp_action();
	DROID_LOOK_ONLY = [
		"Read",
		"LS",
		"Grep",
		"Glob",
		"ToolSearch",
		"TaskOutput",
		"TodoWrite",
		"ExitSpecMode",
		"ListAutomations",
		"ListAutomationTemplates",
		"ReadAutomation",
		"computer_list",
		"computer_service_accounts_list",
		"loop_list"
	];
	DROID_MATCHER = `^(?!(?:${DROID_LOOK_ONLY.join("|")})$).*$`;
	DROID_TOOLS = /* @__PURE__ */ new Map([
		["Execute", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["Create", ["file.write", (t) => `Write the file ${t("file_path")}`]],
		["Edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
		["FetchUrl", ["web.fetch", (t) => `Fetch ${t("url")}`]],
		["WebSearch", ["web.search", (t) => `Search the web for: ${t("query")}`]]
	]);
	MCP_JOIN = "___";
}));
// packages/agent/src/hook-gemini.ts
/** The JSON Gemini CLI reads from a `BeforeTool` hook. */
function geminiAnswer(permission, reason) {
	return permission === "allow" ? {
		decision: permission,
		systemMessage: reason
	} : {
		decision: permission,
		reason
	};
}
/**
* The action and summary for one of Gemini CLI's tools. The action names are
* the ones the Claude Code hook uses, so one set of rules covers both.
*/
function describeGeminiTool(name, text, mcp) {
	const server = mcp?.server_name;
	const tool = mcp?.tool_name;
	if (server && tool) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	const known = GEMINI_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	return [`tool.${name.toLowerCase()}`, `Use the ${name} tool`];
}
var GEMINI_TOOLS;
var init_hook_gemini = __esmMin((() => {
	init_mcp_action();
	GEMINI_TOOLS = /* @__PURE__ */ new Map([
		["run_shell_command", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["write_file", ["file.write", (t) => `Write the file ${t("file_path")}`]],
		["replace", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
		["web_fetch", ["web.fetch", (t) => `Fetch: ${t("prompt")}`]],
		["google_web_search", ["web.search", (t) => `Search the web for: ${t("query")}`]]
	]);
}));
// packages/agent/src/hook-goose.ts
/**
* Whether the call only looks: one of the tools above, or `read_image` on a
* local file. An image fetched from the web can carry data out in its
* address, so that one waits for a yes.
*/
function gooseOnlyLooks(name, input) {
	if (name === "read_image") return !WEB_ADDRESS.test(String(input.source ?? "").trim());
	return GOOSE_LOOK_ONLY.has(name);
}
/**
* The action and summary for one of goose's tools. The action names are the
* ones the Claude Code hook uses, so one set of rules covers both. An
* extension's tool arrives as `<extension>__<tool>`.
*/
function describeGooseTool(name, text) {
	const known = GOOSE_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	const parts = name.split(EXTENSION_JOIN);
	const [extension = "", tool = ""] = parts;
	if (parts.length === 2 && extension !== "" && tool !== "" && !extension.endsWith("_") && !tool.startsWith("_")) return [mcpAction(extension, tool), `Use ${tool} from the ${extension} extension`];
	return [namedAction("tool", name), `Use the ${name} tool`];
}
/**
* What goose reads back: nothing on a yes, so the call runs, and a block
* with the reason otherwise.
*/
function gooseAnswer(permission, reason) {
	return permission === "allow" ? null : {
		decision: "block",
		reason
	};
}
/**
* goose's answer before anyone is asked: a block for a call that names no
* tool, nothing (a yes) for a tool that only looks, `undefined` to ask.
*/
function gooseBeforeAsking(call) {
	const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
	if (name === "") return ["deny", "The hook could not read this call, so it was blocked."];
	const input = call.tool_input;
	return gooseOnlyLooks(name, typeof input === "object" && input !== null && !Array.isArray(input) ? input : {}) ? null : void 0;
}
var GOOSE_LOOK_ONLY, WEB_ADDRESS, GOOSE_TOOLS, EXTENSION_JOIN;
var init_hook_goose = __esmMin((() => {
	init_mcp_action();
	GOOSE_LOOK_ONLY = /* @__PURE__ */ new Set([
		"tree",
		"analyze",
		"load",
		"load_skill",
		"apps__list_apps",
		"extensionmanager__list_resources",
		"extensionmanager__read_resource",
		"extensionmanager__search_available_extensions"
	]);
	WEB_ADDRESS = /^https?:/iu;
	GOOSE_TOOLS = /* @__PURE__ */ new Map([
		["shell", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["write", ["file.write", (t) => `Write the file ${t("path")}`]],
		["edit", ["file.edit", (t) => `Edit the file ${t("path")}`]],
		["read_image", ["web.fetch", (t) => `Fetch ${t("source")}`]],
		["delegate", ["tool.delegate", (t) => `Hand a task to a subagent: ${t("instructions") || t("source")}`]]
	]);
	EXTENSION_JOIN = "__";
}));
// packages/agent/src/hook-opencode.ts
function record(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
/** The call as the plugin sent it, or `undefined` if it cannot be read. */
function opencodeCall(call) {
	const sent = record(call.opencode);
	const tool = sent?.tool;
	if (typeof tool !== "string" || tool.trim() === "") return;
	const args = record(sent?.args) ?? {};
	const listed = sent?.mcpServers;
	const servers = Array.isArray(listed) ? listed.filter((name) => typeof name === "string" && name !== "") : null;
	return {
		args,
		directory: typeof sent?.directory === "string" ? sent.directory : void 0,
		servers,
		tool
	};
}
/**
* A server's name as OpenCode puts it in front of its tools' names. OpenCode
* replaces each UTF-16 unit, so a character such as an emoji becomes two.
*/
function sanitized(name) {
	return name.split("").map((unit) => KEPT.test(unit) ? unit : "_").join("");
}
/**
* The configured server a tool's name belongs to and the tool's own name,
* `"several"` when more than one server's name fits (`aws` and `aws_admin`
* both fit `aws_admin_list`), or `undefined` when none does.
*/
function serverOf(tool, servers) {
	const fits = servers.filter((name) => tool.startsWith(`${sanitized(name)}_`));
	const [only] = fits;
	if (only === void 0) return;
	return fits.length > 1 ? "several" : [only, tool.slice(sanitized(only).length + 1)];
}
function text$1(args, key) {
	return typeof args[key] === "string" ? args[key] : "";
}
/** Whether `tool` is the name of one of OpenCode's own tools. */
function ownName(tool) {
	return OWN_TOOLS.has(tool) || Object.hasOwn(FILE_TOOLS, tool);
}
/**
* Whether `tool` is surely one of OpenCode's own: its name is theirs, and no
* MCP server's name could make it (`apply` and `patch` make `apply_patch`).
*/
function surelyOwn(tool, servers) {
	if (!ownName(tool)) return false;
	return servers === null ? !tool.includes("_") : serverOf(tool, servers) === void 0;
}
/**
* Whether an MCP tool could carry this name: always when the servers are
* unknown and the name has an underscore, else when a server's name fits.
*/
function couldBeMcp(tool, servers) {
	if (servers === null) return tool.includes("_");
	return serverOf(tool, servers) !== void 0;
}
/** The action and summary for one of OpenCode's tools. */
function describeOpencodeTool(tool, args, servers) {
	if (ownName(tool) && !surelyOwn(tool, servers)) return [namedAction("mcp", tool), `Use the tool ${tool}`];
	if (tool === "bash") {
		const command = text$1(args, "command");
		return ["shell.run", command ? `Run the command: ${command}` : "Run a command the hook could not read"];
	}
	const file = Object.hasOwn(FILE_TOOLS, tool) ? FILE_TOOLS[tool] : void 0;
	if (file) {
		const path = text$1(args, "filePath");
		return [file[0], path ? `${file[1]} ${path}` : file[1]];
	}
	if (tool === "webfetch") {
		const url = text$1(args, "url");
		return ["web.fetch", url ? `Fetch ${url}` : "Fetch an address the hook could not read"];
	}
	if (tool === "websearch" || tool === "codesearch") {
		const query = text$1(args, "query");
		return ["web.search", query ? `Search the web for: ${query}` : "Search for something the hook could not read"];
	}
	const mcp = serverOf(tool, servers ?? []);
	if (mcp === "several") return [namedAction("mcp", tool), `Use the MCP tool ${tool}`];
	if (mcp) return [mcpAction(...mcp), `Use ${mcp[1]} from the ${mcp[0]} MCP server`];
	return [namedAction("tool", tool), `Use the ${tool} tool`];
}
/** The approval request for an OpenCode tool call, with its folder. */
function opencodeRequest(call, bound) {
	const read = opencodeCall(call) ?? {
		args: {},
		servers: [],
		tool: "unknown"
	};
	const [action, summary] = describeOpencodeTool(read.tool, read.args, read.servers);
	const { args, directory } = read;
	let key = "folder";
	while (key in args) key = `opencode_${key}`;
	return {
		action,
		details: bound(directory ? {
			[key]: directory,
			...args
		} : args),
		summary
	};
}
/**
* The answer for a call settled without asking: an allow for the tools that
* only look, a deny for a call the hook cannot read, else `undefined`.
*/
function opencodeBeforeAsking(call, lookOnly = LOOK_ONLY$3, name = "OpenCode") {
	const read = opencodeCall(call);
	if (!read) return ["deny", "The hook could not read this call, so it was blocked."];
	if (lookOnly.has(read.tool) && !couldBeMcp(read.tool, read.servers)) return ["allow", "A tool that only looks."];
	if (read.servers === null && !surelyOwn(read.tool, null)) return ["deny", `The plugin could not read ${name}'s MCP servers, so it cannot tell which server this tool belongs to. It was blocked; try again in half a minute.`];
}
/** What the plugin reads back: anything but an allow blocks the call. */
function opencodeAnswer(permission, reason) {
	return permission === "allow" ? { decision: "allow" } : {
		decision: "deny",
		reason
	};
}
var OPENCODE_MAX_WAIT_SECONDS, OPENCODE_LOOK_ONLY, LOOK_ONLY$3, KEPT, OWN_TOOLS, FILE_TOOLS;
var init_hook_opencode = __esmMin((() => {
	init_mcp_action();
	OPENCODE_MAX_WAIT_SECONDS = 86400;
	OPENCODE_LOOK_ONLY = [
		"read",
		"glob",
		"grep",
		"list",
		"lsp",
		"todoread",
		"todowrite",
		"question",
		"task",
		"invalid"
	];
	LOOK_ONLY$3 = new Set(OPENCODE_LOOK_ONLY);
	KEPT = /^[a-zA-Z0-9_-]$/u;
	OWN_TOOLS = /* @__PURE__ */ new Set([
		"bash",
		"webfetch",
		"websearch",
		"codesearch",
		"skill"
	]);
	FILE_TOOLS = {
		apply_patch: ["file.edit", "Apply a patch to the files"],
		edit: ["file.edit", "Edit the file"],
		multiedit: ["file.edit", "Edit the file"],
		patch: ["file.edit", "Apply a patch to the files"],
		write: ["file.write", "Write or create the file"]
	};
}));
// packages/agent/src/hook-pi.ts
/**
* The action and summary for one of Pi's tools. The action names are the
* ones the Claude Code hook uses, so one set of rules covers both.
*/
function describePiTool(name, text) {
	const known = PI_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	const [prefix, server, ...rest] = name.split("__");
	const tool = rest.join("__");
	if (prefix === "mcp" && server && tool) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	return [namedAction("tool", name), `Use the ${name} tool`];
}
/**
* Pi's answer before anyone is asked: a block for a call that names no
* tool, an allow for a tool that only looks, `undefined` to ask.
*/
function piBeforeAsking(call) {
	const name = typeof call.tool_name === "string" ? call.tool_name.trim() : "";
	if (name === "") return ["deny", "The hook could not read this call, so it was blocked."];
	return LOOK_ONLY$2.has(name) ? ["allow", "A tool that only looks."] : void 0;
}
var PI_LOOK_ONLY, LOOK_ONLY$2, PI_TOOLS;
var init_hook_pi = __esmMin((() => {
	init_mcp_action();
	PI_LOOK_ONLY = [
		"read",
		"grep",
		"find",
		"ls",
		"tool_search"
	];
	LOOK_ONLY$2 = new Set(PI_LOOK_ONLY);
	PI_TOOLS = /* @__PURE__ */ new Map([
		["bash", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["powershell", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["write", ["file.write", (t) => `Write the file ${t("path")}`]],
		["edit", ["file.edit", (t) => `Edit the file ${t("path")}`]],
		["codemode", ["tool.codemode", () => "Run a script that calls Pi's other tools"]]
	]);
}));
// packages/agent/src/hook-qwen.ts
/**
* The action and summary for one of Qwen Code's tools. The action names are
* the ones the Claude Code hook uses, so one set of rules covers both.
*/
function describeQwenTool(name, text) {
	const known = QWEN_TOOLS.get(name);
	if (known) {
		const [action, describe] = known;
		return [action, describe(text)];
	}
	const [prefix, server, ...rest] = name.split("__");
	const tool = rest.join("__");
	if (prefix === "mcp" && server && tool) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	return [namedAction("tool", name), `Use the ${name} tool`];
}
var LOOK_ONLY_TOOLS, QWEN_MATCHER, QWEN_TOOLS;
var init_hook_qwen = __esmMin((() => {
	init_mcp_action();
	LOOK_ONLY_TOOLS = [
		"read_file",
		"zoom_image",
		"grep_search",
		"glob",
		"list_directory",
		"lsp",
		"todo_write",
		"search_memory",
		"ask_user_question",
		"enter_plan_mode",
		"exit_plan_mode",
		"agent",
		"list_agents",
		"task_list",
		"tool_search",
		"structured_output",
		"get_goal",
		"display_image"
	];
	QWEN_MATCHER = `^(?!(?:${LOOK_ONLY_TOOLS.join("|")})$).*$`;
	QWEN_TOOLS = /* @__PURE__ */ new Map([
		["run_shell_command", ["shell.run", (t) => `Run the command: ${t("command")}`]],
		["write_file", ["file.write", (t) => `Write the file ${t("file_path")}`]],
		["edit", ["file.edit", (t) => `Edit the file ${t("file_path")}`]],
		["notebook_edit", ["file.edit", (t) => `Edit the notebook ${t("notebook_path")}`]],
		["web_fetch", ["web.fetch", (t) => `Fetch ${t("url")}`]],
		["web_search", ["web.search", (t) => `Search the web for: ${t("query")}`]]
	]);
}));
// packages/agent/src/hook-answer.ts
/** What to print for this client and event, or `null` for nothing. */
function printable(kind, onRequest, permission, reason) {
	if (onRequest) return permissionAnswer(permission, reason);
	const plain = permission === "allow" ? "allow" : "deny";
	if (kind === "gemini") return geminiAnswer(plain, reason);
	if (kind === "cursor") return cursorAnswer(plain, reason);
	if (kind === "copilot") return copilotAnswer(plain, reason);
	if (kind === "cline") return clineAnswer(plain, reason);
	if (kind === "codex") return codexAnswer(plain, reason);
	if (kind === "droid") return droidAnswer(plain, reason);
	if (kind === "goose") return gooseAnswer(plain, reason);
	if (kind === "crush") return crushAnswer(plain, reason);
	if (PLUGINS.has(kind)) return opencodeAnswer(plain, reason);
	return answer(kind === "qwen-code" ? plain : permission, reason);
}
/**
* The JSON Claude Code reads from a `PermissionRequest` hook, or `null` to
* leave the decision to Claude Code's own prompt. That event has no "ask".
*/
function permissionAnswer(permission, reason) {
	if (permission === "ask") return null;
	return { hookSpecificOutput: {
		decision: permission === "allow" ? { behavior: permission } : {
			behavior: permission,
			message: reason
		},
		hookEventName: PERMISSION_REQUEST
	} };
}
/** The JSON Claude Code and Codex read from a `PreToolUse` hook. */
function answer(permission, reason) {
	return { hookSpecificOutput: {
		hookEventName: "PreToolUse",
		permissionDecision: permission,
		permissionDecisionReason: reason
	} };
}
/**
* The JSON Codex reads from a `PreToolUse` hook. A deny blocks the call with
* the reason. Codex takes `permissionDecision: "allow"` only with an
* `updatedInput` and otherwise marks the hook as failed (and runs the call),
* so an approval carries no decision, only who approved, for the model.
*/
function codexAnswer(permission, reason) {
	if (permission === "deny") return answer(permission, reason);
	return { hookSpecificOutput: {
		additionalContext: reason,
		hookEventName: "PreToolUse"
	} };
}
/**
* The wait in seconds. Gemini CLI, Cursor, Copilot CLI, Cline and OpenCode read their own variables, so a
* longer wait exported for Claude Code never outlives their hook timeout.
*/
function waitSeconds(env, kind) {
	const [name, fallback] = WAITS[kind];
	const value = Number(env[name]);
	const wait = Number.isInteger(value) && value > 0 ? value : fallback;
	if (kind === "cline") return Math.min(wait, 90);
	if (kind === "qwen-code") return Math.min(wait, 35);
	if (kind === "droid") return Math.min(wait, 110);
	if (kind === "crush") return Math.min(wait, 110);
	if (kind === "goose") return Math.min(wait, 130);
	return PLUGINS.has(kind) ? Math.min(wait, OPENCODE_MAX_WAIT_SECONDS) : wait;
}
var PLUGINS, PERMISSION_REQUEST, WAITS;
var init_hook_answer = __esmMin((() => {
	init_hook_amp();
	init_hook_cline();
	init_hook_copilot();
	init_hook_crush();
	init_hook_cursor();
	init_hook_droid();
	init_hook_gemini();
	init_hook_goose();
	init_hook_opencode();
	init_hook_pi();
	init_hook_qwen();
	PLUGINS = /* @__PURE__ */ new Set([
		"opencode",
		"kilo",
		"amp",
		"pi"
	]);
	PERMISSION_REQUEST = "PermissionRequest";
	WAITS = {
		amp: ["VARIANTGATE_AMP_HOOK_WAIT", 120],
		"claude-code": ["VARIANTGATE_HOOK_WAIT", 120],
		cline: ["VARIANTGATE_CLINE_HOOK_WAIT", 75],
		codex: ["VARIANTGATE_HOOK_WAIT", 120],
		copilot: ["VARIANTGATE_COPILOT_HOOK_WAIT", 10],
		crush: ["VARIANTGATE_CRUSH_HOOK_WAIT", 100],
		cursor: ["VARIANTGATE_CURSOR_HOOK_WAIT", 40],
		droid: ["VARIANTGATE_DROID_HOOK_WAIT", 100],
		gemini: ["VARIANTGATE_GEMINI_HOOK_WAIT", 40],
		goose: ["VARIANTGATE_GOOSE_HOOK_WAIT", 120],
		kilo: ["VARIANTGATE_KILO_HOOK_WAIT", 300],
		opencode: ["VARIANTGATE_OPENCODE_HOOK_WAIT", 300],
		pi: ["VARIANTGATE_PI_HOOK_WAIT", 120],
		"qwen-code": ["VARIANTGATE_QWEN_HOOK_WAIT", 30]
	};
}));
// packages/agent/src/hook-no-key.ts
init_client_for();
init_hook_answer();
init_command();
init_command_name();
init_credentials();
init_version();
/** The key for a `kind` hook; a saved key that cannot be read counts as none. */
async function hookKey(io, kind) {
	const found = await findKey(io, true);
	if (!("missing" in found) || apiUrlOf(io) !== "https://api.variantgate.com") return found;
	return { missing: hostedReason(io, kind, found.missing) };
}
function hostedReason(io, kind, missing) {
	const how = `run \`${`${commandName(io, DEFAULT_API_URL)} login`}\` in a terminal: it opens the browser to sign in or make a free account, then saves a key here. Or sign up at ${`${PACKAGE_SITE}/login?from=hook-${kind}`}, make a key on the Agents page and set VARIANTGATE_KEY to it.`;
	return `${missing === "Set VARIANTGATE_KEY to an agent key, or run `variantgate login`." ? "No VariantGate agent key on this computer, so this call was not run." : `This call was not run: ${missing.startsWith("Set VARIANTGATE_KEY to an agent key, or run `variantgate login`.") ? missing.slice(NO_KEY.length).trim() : missing}`} To add a key, the user can ${how}`;
}
// packages/agent/src/patch-files.ts
/**
* The words of `text` that look like paths: a dot or a slash, no flag, no
* web address.
*/
function pathWords(text) {
	return text.split(WORD_BREAK).filter((word) => word.length > 0 && word.length <= MAX_PATH && !word.startsWith("-") && (word.includes(".") || word.includes("/")) && !(word.includes("://") && !word.toLowerCase().startsWith("file://")));
}
/**
* The files a cut argument names, at most 50, each once: the files a patch
* in it changes, then every word that looks like a path.
*/
function cutPaths(text) {
	return [.../* @__PURE__ */ new Set([...patchedFiles(text), ...pathWords(text)])].slice(0, MAX_FILES);
}
/** The files `text` names as a patch, at most 50, each once. */
function patchedFiles(text) {
	const files = /* @__PURE__ */ new Set();
	for (const line of text.split("\n")) for (const header of HEADERS) {
		const groups = header.exec(line.trim())?.groups ?? {};
		for (const path of [groups.from, groups.path]) {
			const file = path?.trim().slice(0, MAX_PATH);
			if (file && file !== "/dev/null" && files.size < MAX_FILES) files.add(file);
		}
	}
	return [...files];
}
var MAX_FILES, MAX_PATH, HEADERS, WORD_BREAK;
var init_patch_files = __esmMin((() => {
	MAX_FILES = 50;
	MAX_PATH = 300;
	HEADERS = [
		/^\*\*\* (?:Add|Update|Delete) File: (?<path>.+)$/iu,
		/^\*\*\* Move to: (?<path>.+)$/iu,
		/^(?:\+\+\+|---) (?:[ab]\/)?(?<path>.+?)(?:\t.*)?$/u,
		/^diff --git a\/(?<from>.+?) b\/(?<path>.+)$/u
	];
	WORD_BREAK = /[\s'";|&<>()`=]+/u;
}));
// packages/agent/src/setup-opencode.ts
/**
* Adding the approval hook to OpenCode: a plugin file of its own,
* `~/.config/opencode/plugins/variantgate.js` (under `$XDG_CONFIG_HOME` when
* that is set). OpenCode loads every `.js` file there when it starts. Before
* each tool call the plugin runs `variantgate hook opencode` and throws,
* which blocks the call, on anything but a yes (see `hook-opencode.ts`).
*
* OpenCode skips a plugin that fails to load and runs every call without
* it, so the file is plain JavaScript with nothing to install, and nothing
* in it runs until a call is made.
*/
/** Whether `text` runs this flavor's hook. */
function runsOwnHook(text, { tool }) {
	return new RegExp(`\\bhook ${tool}\\b`, "u").test(text);
}
/** The lines every plugin `setup` writes start with. */
function header({ name, tool }) {
	return `// VariantGate: a person approves each command, file change, web fetch and
// MCP tool call ${name} makes. Added by \`variantgate setup ${tool}\`;`;
}
/** Why setup leaves a plugin of the same name alone. */
function otherPlugin({ file = "variantgate.js" }) {
	return `it is another plugin. Save the VariantGate plugin beside it under another name, such as ${file.replace("variantgate.", "variantgate-approvals.")}`;
}
/** The plugin's text. */
function pluginScript({ command, npx }, flavor) {
	const own = flavor.tool === "amp" || flavor.tool === "pi";
	const look = flavor.lookOnly.filter((name) => own || !name.includes("_")).map((name) => JSON.stringify(name));
	const wait = flavor.waitVariable;
	return `${header(flavor)}
// delete this file to stop asking. Anything but a yes blocks the call.
import { spawn } from "node:child_process";

const PLUGIN_VERSION = ${PLUGIN_VERSION};
const HOOK = ${JSON.stringify(command)};
const SET_WAIT = Number(process.env.${wait});
const WAIT =
  Number.isInteger(SET_WAIT) && SET_WAIT > 0
    ? Math.min(SET_WAIT, ${OPENCODE_MAX_WAIT_SECONDS})
    : ${flavor.wait ?? 300};
const MARGIN = ${npx ? NPX_MARGIN : MARGIN};
const LOOK_ONLY = new Set([${look.join(", ")}]);
const NO_ANSWER = "the approval hook gave no answer, so the call was blocked.";

${flavor.tail && !flavor.freeze ? "" : FREEZE}function ask(call) {
  return new Promise((resolve) => {
    const no = () => resolve({ decision: "deny", reason: NO_ANSWER });
    let out = "";
    let child;
    try {
      child = spawn(HOOK, {
        env: { ...process.env, ${wait}: String(WAIT) },
        // Its own process group, so a hook that hangs is stopped whole.
        detached: process.platform !== "win32",
        shell: true,
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch {
      no();
      return;
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill();
      }
      no();
    }, (WAIT + MARGIN) * 1000);
    child.on("error", no);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stdin.on("error", () => undefined);
    child.on("close", () => {
      clearTimeout(timer);
      try {
        resolve(JSON.parse(out.trim().split("\\n").pop()) ?? {});
      } catch {
        no();
      }
    });
    child.stdin.end(JSON.stringify(${sent(flavor)}));
  });
}

${(flavor.tail ?? opencodeTail)()}`;
}
/** What the plugin writes to the hook's stdin, as code. */
function sent({ bare, payload = "opencode" }) {
	return bare ? "call" : `{ ${payload}: call }`;
}
/** OpenCode's and Kilo's export: the plugin function and its hook. */
function opencodeTail() {
	return `// The MCP servers in OpenCode's config, or null when it cannot be read: the
// hook then blocks a tool it cannot tell from an MCP tool.
export const VariantGate = async ({ client, directory }) => {
  let servers;
  let failedAt = 0;
  const mcpServers = async () => {
    if (servers === undefined && Date.now() - failedAt > 30_000) {
      const late = new Promise((resolve) => setTimeout(resolve, 5000));
      const read = Promise.resolve()
        .then(() => client.config.get())
        .then((config) => {
          if (!config?.data) {
            throw new Error("no config");
          }
          return Object.keys(config.data.mcp ?? {});
        });
      servers = await Promise.race([read, late]).catch(() => undefined);
      failedAt = servers === undefined ? Date.now() : 0;
    }
    return servers ?? null;
  };
  return {
    "tool.execute.before": async (input, output) => {
      if (LOOK_ONLY.has(input.tool)) {
        return;
      }
      const answer = await ask({
        args: output.args,
        directory,
        mcpServers: await mcpServers(),
        sessionID: input.sessionID,
        tool: input.tool,
      });
      if (answer?.decision !== "allow") {
        throw new Error(\`VariantGate: \${answer?.reason ?? "not approved."}\`);
      }
      freeze(output.args);
    },
  };
};
`;
}
/** Whether `text` is a plugin setup wrote, unchanged since, for any command. */
function unedited(text, spec, flavor) {
	const hook = text.match(HOOK_LINE)?.groups?.hook;
	if (hook === void 0) return false;
	try {
		const command = JSON.parse(hook);
		return typeof command === "string" && [true, false].some((npx) => pluginScript({
			...spec,
			command,
			npx
		}, flavor) === text);
	} catch {
		return false;
	}
}
/**
* The plugin file, unless this one is there already. A plugin of an older
* version, or one setup wrote and nobody changed since, is replaced, since
* the file holds the plugin's logic and its command; an edited one of this
* version is left alone.
*/
function addPlugin(text, spec, flavor = OPENCODE$1) {
	const script = pluginScript(spec, flavor);
	if (text === void 0 || text.trim() === "") return { text: script };
	const normal = text.replaceAll("\r\n", "\n");
	if (!(normal.startsWith(header(flavor)) && runsOwnHook(text, flavor))) return { refused: otherPlugin(flavor) };
	if (text === script) return { present: true };
	return Number(text.match(VERSION_LINE)?.groups?.version ?? 0) < PLUGIN_VERSION || unedited(normal, spec, flavor) ? { text: script } : { present: true };
}
function pluginEntry(spec, flavor = OPENCODE$1) {
	return pluginScript(spec, flavor).trimEnd();
}
/** Its own folder: `$XDG_CONFIG_HOME/<folder>`, else `~/.config/<folder>`. */
function configHome({ env, home }, { folder }) {
	return join(env.XDG_CONFIG_HOME || join(home, ".config"), folder);
}
function pluginPath(system, flavor = OPENCODE$1) {
	return join(configHome(system, flavor), "plugins", flavor.file ?? "variantgate.js");
}
/** A warning about a second VariantGate plugin it also loads. */
async function pluginWarning(system, flavor = OPENCODE$1) {
	const other = join(configHome(system, flavor), "plugin", "variantgate.js");
	const text = await system.files.read(other).catch(() => void 0);
	return text !== void 0 && runsOwnHook(text, flavor) ? `${flavor.name} also loads another VariantGate plugin (plugin/variantgate.js in the same folder), so each call would be asked about twice. Delete one of them.` : void 0;
}
var MARGIN, NPX_MARGIN, OPENCODE$1, PLUGIN_VERSION, VERSION_LINE, HOOK_LINE, FREEZE;
var init_setup_opencode = __esmMin((() => {
	init_hook_opencode();
	MARGIN = 60;
	NPX_MARGIN = 300;
	OPENCODE$1 = {
		folder: "opencode",
		lookOnly: OPENCODE_LOOK_ONLY,
		name: "OpenCode",
		tool: "opencode",
		waitVariable: "VARIANTGATE_OPENCODE_HOOK_WAIT"
	};
	PLUGIN_VERSION = 2;
	VERSION_LINE = /^const PLUGIN_VERSION = (?<version>\d+);$/mu;
	HOOK_LINE = /^const HOOK = (?<hook>".*");$/mu;
	FREEZE = `// An approved call's arguments, frozen so that no plugin after this one can
// change what runs: a change then throws, which blocks the call.
function freeze(value) {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) {
      freeze(inner);
    }
  }
}

`;
}));
// packages/agent/src/setup-amp.ts
/** Amp's plugin export: the `tool.call` handler. */
function ampTail() {
	return `// Amp's own helpers read a shell call's command and the files a call
// changes, so the person sees what Amp itself would name.
function shellOf(amp, event) {
  try {
    return amp.helpers.shellCommandFromToolCall(event) ?? null;
  } catch {
    return null;
  }
}

function filesOf(amp, event) {
  try {
    const changed = amp.helpers.filesModifiedByToolCall(event) ?? [];
    return changed.map((uri) => amp.helpers.filePathFromURI(uri));
  } catch {
    return [];
  }
}

export const description =
  "VariantGate: a person approves each command, file change, web fetch and MCP tool call. Anything but a yes blocks it.";

export default function (amp) {
  amp.on("tool.call", async (event) => {
    if (LOOK_ONLY.has(event.tool)) {
      return { action: "allow" };
    }
    let answer;
    try {
      answer = await ask({
        files: filesOf(amp, event),
        input: event.input,
        shell: shellOf(amp, event),
        thread: event.thread?.id,
        tool: event.tool,
      });
    } catch {
      answer = undefined;
    }
    if (answer?.decision === "allow") {
      return { action: "allow" };
    }
    return {
      action: "reject-and-continue",
      message: \`VariantGate: \${answer?.reason ?? NO_ANSWER}\`,
    };
  });
}
`;
}
function addAmpPlugin(text, spec) {
	return addPlugin(text, spec, AMP);
}
function ampEntry(spec) {
	return pluginEntry(spec, AMP);
}
function ampPath(system) {
	return pluginPath(system, AMP);
}
var AMP;
var init_setup_amp = __esmMin((() => {
	init_hook_amp();
	init_setup_opencode();
	AMP = {
		file: "variantgate.ts",
		folder: "amp",
		lookOnly: AMP_LOOK_ONLY,
		name: "Amp",
		payload: "amp",
		tail: ampTail,
		tool: "amp",
		wait: 120,
		waitVariable: "VARIANTGATE_AMP_HOOK_WAIT"
	};
}));
// packages/agent/src/setup-cline.ts
/**
* Adding the approval hook to Cline: a hook file of its own,
* `~/.cline/hooks/PreToolUse` (`$CLINE_DIR/hooks` when that is set). Cline
* runs it with bash before every tool call, and lets the call run when a
* hook takes longer than 120 seconds or fails, so the file sets a wait that
* ends well inside that.
*/
/** The hook file's text: a bash script that runs the hook. */
function clineScript({ command, npx }) {
	return [
		"#!/bin/bash",
		"# VariantGate: a person approves each command, file change, web fetch and",
		"# MCP tool call Cline makes. Added by `variantgate setup cline`; delete",
		"# this file to stop asking.",
		`export ${WAIT_NAME$2}="\${${WAIT_NAME$2}:-${npx ? CLINE_NPX_WAIT : CLINE_WAIT}}"`,
		`if answer=$(${command}) && [[ "$answer" == '{"cancel":false}' ]]; then
  printf '%s\\n' "$answer"
else
  printf '%s\\n' '{"cancel":true,"errorMessage":"VariantGate: no approval. Check the inbox and hook installation."}'
fi`,
		""
	].join("\n");
}
/** The hook file, unless one is there already. */
function addClineHook(text, spec) {
	if (spec.windows) return { refused: NO_BASH };
	if (text === void 0 || text.trim() === "") return { text: clineScript(spec) };
	if (!CLINE_HOOK.test(text)) return { refused: OTHER_HOOK };
	if (!text.includes("if answer=$(")) return {
		note: "This older Cline hook can let calls run if the command fails to start. Compare it with variantgate setup cline --print and update the file.",
		present: true
	};
	return { present: true };
}
function clineEntry(spec) {
	return clineScript(spec).trimEnd();
}
/** Cline's folder: `$CLINE_DIR`, else `~/.cline`. */
function clineHome({ env, home }) {
	return env.CLINE_DIR || join(home, ".cline");
}
function clinePath(system) {
	return join(clineHome(system), "hooks", "PreToolUse");
}
/** A warning about a second VariantGate hook Cline also runs. */
async function clineWarning(system) {
	const documents = join(system.home, "Documents", "Cline", "Hooks");
	const own = dirname(clinePath(system));
	const paths = [
		...[
			"PreToolUse",
			"PreToolUse.sh",
			"PreToolUse.bash"
		].map((name) => join(documents, name)),
		join(own, "PreToolUse.sh"),
		join(own, "PreToolUse.bash")
	];
	return (await Promise.all(paths.map((path) => system.files.read(path).catch(() => void 0)))).some((text) => text !== void 0 && CLINE_HOOK.test(text)) ? TWICE$1 : void 0;
}
var CLINE_WAIT, CLINE_NPX_WAIT, WAIT_NAME$2, CLINE_HOOK, NO_BASH, OTHER_HOOK, TWICE$1;
var init_setup_cline = __esmMin((() => {
	CLINE_WAIT = 90;
	CLINE_NPX_WAIT = 75;
	WAIT_NAME$2 = "VARIANTGATE_CLINE_HOOK_WAIT";
	CLINE_HOOK = /^\s*(?:exec\s|if answer=\$\().*\bhook cline(?=\s|\)|$)/mu;
	NO_BASH = "Cline runs a hook file with bash, which Windows does not have by default; the Cline guide shows how to add it there by hand";
	OTHER_HOOK = "it is another PreToolUse hook. Cline runs every PreToolUse file in the folder, so save the VariantGate one beside it as PreToolUse.sh";
	TWICE$1 = "Cline also runs another VariantGate PreToolUse hook (in ~/Documents/Cline/Hooks, or a PreToolUse.sh beside this one), so each call would be asked about twice. Delete one of them.";
}));
// packages/agent/src/setup-json.ts
function isObject$1(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** The settings as an object, or why they cannot be read as one. */
function settingsOf(text) {
	if (text === void 0 || text.trim() === "") return {};
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch {
		return "it is not plain JSON (it may hold comments)";
	}
	return isObject$1(parsed) ? parsed : "it does not hold a JSON object";
}
/**
* Whether a hook `matcher` picks calls to `tool`: none, "*" and "" pick all.
* With `exact`, as Claude Code reads them, names joined by | are compared
* whole and any other pattern must match the whole name; otherwise, as
* Codex and Gemini CLI read them, a pattern may match any part of it.
*/
function picks(matcher, tool, exact = false) {
	if (matcher === void 0 || matcher === "" || matcher === "*") return true;
	if (typeof matcher !== "string") return false;
	if (exact && NAMES_ONLY.test(matcher)) return matcher.split("|").includes(tool);
	try {
		return new RegExp(exact ? `^(?:${matcher})$` : matcher, "u").test(tool);
	} catch {
		return false;
	}
}
function runs(group, command) {
	const { hooks } = group;
	return Array.isArray(hooks) && hooks.some((hook) => isObject$1(hook) && typeof hook.command === "string" && command.test(hook.command));
}
/** Whether any group under `hooks.<event>` runs `command`, whatever it matches. */
function runsAnywhere(hooks, event, command) {
	const groups = hooks[event];
	return Array.isArray(groups) && groups.some((group) => isObject$1(group) && runs(group, command));
}
/** Whether a group under `hooks.<event>` runs `command` for calls to `tool`. */
function gates(hooks, event, tool, command, exact = false) {
	const groups = hooks[event];
	return Array.isArray(groups) && groups.some((group) => isObject$1(group) && picks(group.matcher, tool, exact) && runs(group, command));
}
/**
* Adds `group` under `hooks.<event>` in a JSON settings file, unless
* `present` finds the hook there already. A file it cannot read safely is
* refused, never rewritten.
*/
function addJsonHook(text, event, group, present) {
	const settings = settingsOf(text);
	if (typeof settings === "string") return { refused: settings };
	const hooks = settings.hooks ?? {};
	if (!isObject$1(hooks)) return { refused: "its \"hooks\" is not an object" };
	const found = present(hooks);
	if (found) return found;
	const groups = hooks[event] ?? [];
	if (!Array.isArray(groups)) return { refused: `its "hooks.${event}" is not a list` };
	const added = {
		...settings,
		hooks: {
			...hooks,
			[event]: [...groups, group]
		}
	};
	return { text: `${JSON.stringify(added, null, 2)}\n` };
}
var NAMES_ONLY;
var init_setup_json = __esmMin((() => {
	NAMES_ONLY = /^[\w|]+$/u;
}));
// packages/agent/src/setup-copilot.ts
/**
* Adding the approval hook to GitHub Copilot CLI: its own file,
* `~/.copilot/hooks/variantgate.json`, with one `preToolUse` entry for
* every tool but the ones that only look. Copilot lets a call run when a
* hook runs out of time, so the entry gives the hook 150 seconds and the
* hook answers inside its wait.
*/
/** One hook entry, as Copilot CLI reads it. */
function copilotHook({ command, npx }) {
	const seconds = npx ? COPILOT_NPX_WAIT : COPILOT_WAIT;
	return {
		command,
		env: { [WAIT_NAME$1]: String(seconds) },
		matcher: COPILOT_MATCHER,
		timeoutSec: COPILOT_TIMEOUT_SECONDS,
		type: "command"
	};
}
/** The commands an entry runs: Copilot copies `command` to the others. */
function commandsOf(entry) {
	return [
		entry.command,
		entry.bash,
		entry.powershell
	].filter((value) => typeof value === "string");
}
/** The entries under `preToolUse` that run this hook. */
function ours$1(hooks) {
	const entries = hooks[EVENT$2];
	if (!Array.isArray(entries)) return [];
	return entries.filter((entry) => isObject$1(entry) && (entry.type === void 0 || entry.type === "command") && commandsOf(entry).some((command) => COPILOT_HOOK.test(command)));
}
/** The seconds an entry gives the hook, and the seconds the hook waits. */
function timesOf$1(entry) {
	const timeout = Number(entry.timeoutSec ?? entry.timeout);
	const env = isObject$1(entry.env) ? entry.env : {};
	const wait = Number(env[WAIT_NAME$1]);
	return [Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_SECONDS, Number.isInteger(wait) && wait > 0 ? wait : 10];
}
/** What to say about hook entries already there that ask less than ours. */
function noteOn$3(found) {
	const narrow = found.some((entry) => MUST_PICK$2.some((tool) => !picks(entry.matcher, tool, true)));
	const short = found.some((entry) => {
		const [timeout, wait] = timesOf$1(entry);
		return wait + AFTER_WAIT_SECONDS$2 > timeout;
	});
	const notes = [narrow && SOME_ONLY$3, short && TOO_SHORT$2].filter((note) => typeof note === "string");
	return notes.length > 0 ? notes.join(" ") : void 0;
}
/** The hooks file with the hook added, unless it runs the hook already. */
function addCopilotHook(text, spec) {
	const settings = settingsOf(text);
	if (typeof settings === "string") return { refused: settings };
	const version = settings.version ?? 1;
	if (version !== 1) return { refused: `its "version" is ${JSON.stringify(version)}, not 1` };
	const hooks = settings.hooks ?? {};
	if (!isObject$1(hooks)) return { refused: "its \"hooks\" is not an object" };
	const entries = hooks[EVENT$2] ?? [];
	if (!Array.isArray(entries)) return { refused: `its "hooks.${EVENT$2}" is not a list` };
	const found = ours$1(hooks);
	if (found.length > 0) {
		const note = noteOn$3(found);
		return note ? {
			note,
			present: true
		} : { present: true };
	}
	const file = {
		...settings,
		hooks: {
			...hooks,
			[EVENT$2]: [...entries, copilotHook(spec)]
		},
		version: 1
	};
	return { text: `${JSON.stringify(file, null, 2)}\n` };
}
/** The whole file to write when there is none, or to copy the entry from. */
function copilotEntry(spec) {
	const file = {
		hooks: { [EVENT$2]: [copilotHook(spec)] },
		version: 1
	};
	return JSON.stringify(file, null, 2);
}
/** Copilot's folder: `$COPILOT_HOME`, else `~/.copilot`. */
function copilotHome({ env, home }) {
	return env.COPILOT_HOME || join(home, ".copilot");
}
/** `~/.copilot/hooks/variantgate.json`: hooks for every folder. */
function copilotPath(system) {
	return join(copilotHome(system), "hooks", "variantgate.json");
}
/** A warning about Copilot's own settings.json, if it needs one. */
async function copilotWarning(system) {
	const path = join(copilotHome(system), "settings.json");
	const settings = settingsOf(await system.files.read(path).catch(() => ""));
	if (typeof settings === "string") return;
	if (settings.disableAllHooks === true) return ALL_OFF$1;
	return isObject$1(settings.hooks) && ours$1(settings.hooks).length > 0 ? TWICE : void 0;
}
var EVENT$2, COPILOT_TIMEOUT_SECONDS, DEFAULT_TIMEOUT_SECONDS, COPILOT_WAIT, COPILOT_NPX_WAIT, AFTER_WAIT_SECONDS$2, WAIT_NAME$1, COPILOT_HOOK, MUST_PICK$2, SOME_ONLY$3, TOO_SHORT$2, ALL_OFF$1, TWICE;
var init_setup_copilot = __esmMin((() => {
	init_hook_copilot();
	init_setup_json();
	EVENT$2 = "preToolUse";
	COPILOT_TIMEOUT_SECONDS = 150;
	DEFAULT_TIMEOUT_SECONDS = 30;
	COPILOT_WAIT = 120;
	COPILOT_NPX_WAIT = 100;
	AFTER_WAIT_SECONDS$2 = 20;
	WAIT_NAME$1 = "VARIANTGATE_COPILOT_HOOK_WAIT";
	COPILOT_HOOK = /\bhook copilot(?=\s|$)/u;
	MUST_PICK$2 = [
		"bash",
		"powershell",
		"create",
		"edit",
		"shop-refund"
	];
	SOME_ONLY$3 = "A VariantGate hook in Copilot's hooks has a matcher that leaves out shell commands, file changes or MCP tools, so those run without a yes. Use the matcher from the Copilot CLI guide; setup adds no second entry, which would ask twice.";
	TOO_SHORT$2 = "A VariantGate hook in Copilot's hooks can wait longer than its timeoutSec allows, and Copilot lets a call run when a hook runs out of time. Keep its timeoutSec at least 20 seconds longer than VARIANTGATE_COPILOT_HOOK_WAIT, such as 150 and 120.";
	ALL_OFF$1 = "Copilot's settings.json has \"disableAllHooks\": true, so Copilot runs no hook, this one included, and no call waits for a yes. Remove that line to turn hooks back on.";
	TWICE = "Copilot's settings.json runs the VariantGate hook too, so each call would be asked about twice. Remove the preToolUse entry from settings.json, or delete hooks/variantgate.json.";
}));
// packages/agent/src/setup-crush.ts
/**
* Adding the approval hook to Crush: a plugin file of its own,
* `~/.config/crush/plugins/variantgate.sh` (under `$CRUSH_GLOBAL_CONFIG` or
* `$XDG_CONFIG_HOME/crush` when one is set), which Crush runs on start like
* a `crushrc`. Its one `hook add PreToolUse` line runs `variantgate hook
* crush` for every tool but the ones that only look.
*
* Crush lets a call run when a hook cannot start, exits with an unexpected
* code or outlives its timeout (checked with Crush 1.0.0). So the command
* blocks the call itself (exit 2) when Node.js is missing, the hook gets 150
* seconds and answers inside them (`hook-crush.ts`).
*/
/** Text inside a single-quoted shell word. */
function singleQuoted(text) {
	return `'${text.replaceAll("'", "'\\''")}'`;
}
/**
* The shell command Crush runs: tools that only look end here, before
* Node.js starts; without Node.js the call is blocked, never let through.
*/
function crushCommand(command) {
	return [
		`case "$CRUSH_TOOL_NAME" in ${CRUSH_LOOK_ONLY.join("|")}) exit 0 ;; esac`,
		`command -v node >/dev/null 2>&1 || { echo "${NO_NODE}" >&2; exit 2; }`,
		command
	].join("; ");
}
/** The whole plugin file. */
function crushScript({ command }) {
	return `${HEADER$1}: a person approves each shell command, file change,
# web fetch, subagent and MCP tool call. Anything but a yes blocks it.
# Written by \`variantgate setup crush\`. To undo, delete this file.
hook add PreToolUse \\
  --name variantgate \\
  --timeout 150 \\
  --command ${singleQuoted(crushCommand(command))}
`;
}
/** The plugin file, unless one of ours is there already. */
function addCrushPlugin(text, spec) {
	const script = crushScript(spec);
	if (text === void 0 || text.trim() === "") return { text: script };
	const normal = text.replaceAll("\r\n", "\n");
	if (!(normal.startsWith(HEADER$1) && CRUSH_HOOK.test(normal))) return { refused: OTHER_FILE };
	return normal === script ? { present: true } : {
		note: EDITED,
		present: true
	};
}
function crushEntry(spec) {
	return crushScript(spec).trimEnd();
}
/**
* Crush's own folder: `$CRUSH_GLOBAL_CONFIG`, else `$XDG_CONFIG_HOME/crush`,
* else `~/.config/crush` (on Windows too).
*/
function crushHome({ env, home }) {
	if (env.CRUSH_GLOBAL_CONFIG) return env.CRUSH_GLOBAL_CONFIG;
	return join(env.XDG_CONFIG_HOME || join(home, ".config"), "crush");
}
function crushPath(system) {
	return join(crushHome(system), "plugins", "variantgate.sh");
}
var HEADER$1, CRUSH_HOOK, NO_NODE, OTHER_FILE, EDITED, CRUSH_TARGET;
var init_setup_crush = __esmMin((() => {
	init_hook_crush();
	HEADER$1 = "# VariantGate for Crush";
	CRUSH_HOOK = /\bhook crush(?=\s|'|$)/u;
	NO_NODE = "VariantGate: Node.js was not found, so this call was blocked. Install Node.js 20 or later.";
	OTHER_FILE = "it is a plugin VariantGate did not write; Crush runs every .sh file in that folder";
	EDITED = "The VariantGate plugin there differs from what setup writes, so it was left as it is. To replace it, delete it and run setup again.";
	CRUSH_TARGET = {
		add: addCrushPlugin,
		entry: crushEntry,
		name: "Crush",
		next: "Start Crush again. Every shell command, file change, web fetch, subagent and MCP tool call it makes now waits for a yes, with --yolo, -yy and crush run too; a no blocks that call and tells the model why. A subagent's own tool calls are not checked by Crush hooks, so approve a subagent only for a task you would let it do alone.",
		ownFile: true,
		path: crushPath
	};
}));
// packages/agent/src/setup-cursor.ts
/**
* Adding the approval hook to Cursor's `~/.cursor/hooks.json`: one entry
* before every shell command and one before every MCP tool call, each with
* `failClosed`, so a hook that cannot start or answer in time blocks the
* call instead of letting it run, as Cursor would by default.
*/
/** One hook entry, as Cursor reads it. */
function cursorHook({ command, npx, windows }) {
	return {
		command: `${windows ? "" : `VARIANTGATE_CURSOR_HOOK_WAIT=${npx ? CURSOR_NPX_WAIT : CURSOR_WAIT} `}${command}`,
		failClosed: true,
		timeout: CURSOR_TIMEOUT_SECONDS
	};
}
/** The entries under `event` that run this hook, for some calls or all. */
function ours(hooks, event) {
	const entries = hooks[event];
	if (!Array.isArray(entries)) return [];
	return entries.filter((entry) => isObject$1(entry) && typeof entry.command === "string" && CURSOR_HOOK.test(entry.command) && entry.type !== "prompt");
}
/** What to say about hook entries already there that ask less than ours. */
function noteOn$2(found) {
	const notes = [found.some((entry) => entry.failClosed !== true) && NO_FAIL_CLOSED, found.some((entry) => !EVERYTHING.has(entry.matcher)) && SOME_ONLY$2].filter((note) => typeof note === "string");
	return notes.length > 0 ? notes.join(" ") : void 0;
}
/** The hooks file with the hook added to each event that lacks it. */
function addCursorHook(text, spec) {
	const settings = settingsOf(text);
	if (typeof settings === "string") return { refused: settings };
	const version = settings.version ?? 1;
	if (version !== 1) return { refused: `its "version" is ${JSON.stringify(version)}, not 1` };
	const hooks = settings.hooks ?? {};
	if (!isObject$1(hooks)) return { refused: "its \"hooks\" is not an object" };
	const added = { ...hooks };
	const found = [];
	for (const event of EVENTS) {
		const entries = hooks[event] ?? [];
		if (!Array.isArray(entries)) return { refused: `its "hooks.${event}" is not a list` };
		const present = ours(hooks, event);
		if (present.length === 0) added[event] = [...entries, cursorHook(spec)];
		found.push(...present);
	}
	const note = noteOn$2(found);
	if (!EVENTS.some((event) => ours(hooks, event).length === 0)) return note ? {
		note,
		present: true
	} : { present: true };
	const file = {
		...settings,
		hooks: added,
		version: 1
	};
	const written = `${JSON.stringify(file, null, 2)}\n`;
	return note ? {
		note,
		text: written
	} : { text: written };
}
/** The whole file to write when there is none, or to copy entries from. */
function cursorEntry(spec) {
	const hook = cursorHook(spec);
	const hooks = Object.fromEntries(EVENTS.map((event) => [event, [hook]]));
	return JSON.stringify({
		hooks,
		version: 1
	}, null, 2);
}
/** `~/.cursor/hooks.json`: the hooks for every project on this computer. */
function cursorPath({ home }) {
	return join(home, ".cursor", "hooks.json");
}
/** Whether Cursor's hooks file runs the VariantGate hook for any event. */
function cursorRunsHook(text) {
	const settings = settingsOf(text);
	if (typeof settings === "string" || !isObject$1(settings.hooks)) return false;
	const { hooks } = settings;
	return EVENTS.some((event) => ours(hooks, event).length > 0);
}
var EVENTS, CURSOR_TIMEOUT_SECONDS, CURSOR_WAIT, CURSOR_NPX_WAIT, CURSOR_HOOK, EVERYTHING, NO_FAIL_CLOSED, SOME_ONLY$2, CLAUDE_ALSO_ASKS, CURSOR_ALSO_ASKS;
var init_setup_cursor = __esmMin((() => {
	init_setup_json();
	EVENTS = ["beforeShellExecution", "beforeMCPExecution"];
	CURSOR_TIMEOUT_SECONDS = 150;
	CURSOR_WAIT = 120;
	CURSOR_NPX_WAIT = 100;
	CURSOR_HOOK = /\bhook cursor(?=\s|$)/u;
	EVERYTHING = /* @__PURE__ */ new Set([
		void 0,
		"",
		"*",
		".*"
	]);
	NO_FAIL_CLOSED = "A VariantGate hook in hooks.json has no \"failClosed\": true, so when it cannot start or answer in time the call runs. Add \"failClosed\": true to its entries.";
	SOME_ONLY$2 = "A VariantGate hook in hooks.json has a matcher, so only the commands it picks wait for a yes. Remove the matcher to ask about every one; setup adds no second entry, which would ask twice.";
	CLAUDE_ALSO_ASKS = "Your Claude Code settings run the VariantGate hook too, and Cursor runs Claude Code's hooks as well, so each shell command and MCP call would be asked about twice. In Cursor, turn off Settings > Agents > Third-Party Imports, or remove that hook if you no longer use Claude Code.";
	CURSOR_ALSO_ASKS = "Cursor's hooks.json runs the VariantGate hook too, and Cursor runs Claude Code's hooks as well, so in Cursor each shell command would be asked about twice. In Cursor, turn off Settings > Agents > Third-Party Imports.";
}));
// packages/agent/src/setup-droid.ts
/**
* Adding the approval hook to Factory Droid: one `PreToolUse` group in
* `~/.factory/settings.json` for every tool but the ones that only look.
* Droid lets a call run when a hook runs out of time (about a minute unless
* its `timeout` says more), so the group gets 150 seconds and the hook
* answers inside them.
*/
/** The group setup adds, as Droid reads it. */
function droidGroup({ command }) {
	return {
		hooks: [{
			command,
			timeout: DROID_TIMEOUT_SECONDS,
			type: "command"
		}],
		matcher: DROID_MATCHER
	};
}
/** The hooks in a group that run this one, with the group's matcher. */
function oursIn$1(group) {
	if (!(isObject$1(group) && Array.isArray(group.hooks))) return [];
	return group.hooks.filter((hook) => isObject$1(hook) && hook.type === "command" && typeof hook.command === "string" && DROID_HOOK.test(hook.command)).map((hook) => [group.matcher, hook]);
}
/**
* Whether the hook's timeout leaves room for the longest wait. A missing
* one is about 60 seconds, and one that is not a number counts as missing.
*/
function tooShort(hook) {
	const { timeout } = hook;
	const given = typeof timeout === "number" && timeout > 0 ? timeout : 60;
	return 110 + AFTER_WAIT_SECONDS$1 > given;
}
/** What to say about hooks already there that ask less than ours. */
function noteOn$1(found) {
	const narrow = found.some(([matcher]) => MUST_PICK$1.some((tool) => !picks(matcher, tool, true)));
	const short = found.some(([, hook]) => tooShort(hook));
	const notes = [narrow && SOME_ONLY$1, short && TOO_SHORT$1].filter((note) => typeof note === "string");
	return notes.length > 0 ? notes.join(" ") : void 0;
}
/** The settings with the hook added, unless they run the hook already. */
function addDroidHook(text, spec) {
	return addJsonHook(text, EVENT$1, droidGroup(spec), (hooks) => {
		const groups = hooks[EVENT$1];
		const found = Array.isArray(groups) ? groups.flatMap(oursIn$1) : [];
		if (found.length === 0) return;
		const note = noteOn$1(found);
		return note ? {
			note,
			present: true
		} : { present: true };
	});
}
/** The group to add, inside the settings it goes in. */
function droidEntry(spec) {
	return JSON.stringify({ hooks: { [EVENT$1]: [droidGroup(spec)] } }, null, 2);
}
/** `~/.factory/settings.json`, where Droid keeps its hooks. */
function droidPath({ home }) {
	return join(home, ".factory", "settings.json");
}
var EVENT$1, DROID_TIMEOUT_SECONDS, AFTER_WAIT_SECONDS$1, DROID_HOOK, MUST_PICK$1, SOME_ONLY$1, TOO_SHORT$1;
var init_setup_droid = __esmMin((() => {
	init_hook_droid();
	init_setup_json();
	EVENT$1 = "PreToolUse";
	DROID_TIMEOUT_SECONDS = 150;
	AFTER_WAIT_SECONDS$1 = 40;
	DROID_HOOK = /\bhook droid(?=\s|$)/u;
	MUST_PICK$1 = [
		"Execute",
		"Create",
		"Edit",
		"FetchUrl",
		"my-shop___refund_order"
	];
	SOME_ONLY$1 = "A VariantGate hook in Droid's settings has a matcher that leaves out shell commands, file changes, web fetches or MCP tools, so those run without a yes. Use the matcher from the Factory Droid guide; setup adds no second entry, which would ask twice.";
	TOO_SHORT$1 = `A VariantGate hook in Droid's settings has a timeout shorter than its wait, and Droid lets a call run when a hook runs out of time. Set its timeout to ${DROID_TIMEOUT_SECONDS}.`;
}));
// packages/agent/src/hook-kilo.ts
/** The answer for a Kilo call settled without asking, else `undefined`. */
function kiloBeforeAsking(call) {
	return opencodeBeforeAsking(call, LOOK_ONLY$1, "Kilo");
}
var KILO_LOOK_ONLY, LOOK_ONLY$1;
var init_hook_kilo = __esmMin((() => {
	init_hook_opencode();
	KILO_LOOK_ONLY = [
		...OPENCODE_LOOK_ONLY,
		"agent_manager_models",
		"board_read",
		"cron_list",
		"kilo_local_recall"
	];
	LOOK_ONLY$1 = new Set(KILO_LOOK_ONLY);
}));
// packages/agent/src/setup-kilo.ts
function addKiloPlugin(text, spec) {
	return addPlugin(text, spec, KILO);
}
function kiloEntry(spec) {
	return pluginEntry(spec, KILO);
}
function kiloPath(system) {
	return pluginPath(system, KILO);
}
function kiloWarning(system) {
	return pluginWarning(system, KILO);
}
var KILO;
var init_setup_kilo = __esmMin((() => {
	init_hook_kilo();
	init_setup_opencode();
	KILO = {
		folder: "kilo",
		lookOnly: KILO_LOOK_ONLY,
		name: "Kilo",
		tool: "kilo",
		waitVariable: "VARIANTGATE_KILO_HOOK_WAIT"
	};
}));
// packages/agent/src/setup-pi.ts
/**
* Adding the approval hook to Pi: an extension file of its own,
* `~/.pi/agent/extensions/variantgate.js` (under `$PI_CODING_AGENT_DIR` when
* that is set), which Pi loads with its other global extensions. Its
* `tool_call` handler runs `variantgate hook pi` for every tool that does
* more than look and lets the call run only on a yes; anything else, a hook
* that cannot start or answer included, blocks the call with the reason
* (see `hook-pi.ts`). It shares how it starts and reads the hook with the
* OpenCode plugin (`setup-opencode.ts`); only its export differs.
*/
/** Pi's extension export: the `tool_call` handler. */
function piTail() {
	return `// Pi's id for the session, when it has one.
function sessionOf(ctx) {
  try {
    return ctx.sessionManager?.getSessionId?.() ?? undefined;
  } catch {
    return undefined;
  }
}

export default function (pi) {
  pi.on("tool_call", async (event, ctx) => {
    if (LOOK_ONLY.has(event.toolName)) {
      return undefined;
    }
    let answer;
    try {
      answer = await ask({
        cwd: ctx.cwd,
        hook_event_name: "PreToolUse",
        session_id: sessionOf(ctx),
        tool_input: event.input,
        tool_name: event.toolName,
      });
    } catch {
      answer = undefined;
    }
    if (answer?.decision === "allow") {
      freeze(event.input);
      return undefined;
    }
    return {
      block: true,
      reason: \`VariantGate: \${answer?.reason ?? NO_ANSWER}\`,
    };
  });
}
`;
}
function addPiExtension(text, spec) {
	return addPlugin(text, spec, PI);
}
function piEntry(spec) {
	return pluginEntry(spec, PI);
}
/** Pi's own folder: `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`. */
function piPath({ env, home }) {
	const agent = env.PI_CODING_AGENT_DIR || join(home, ".pi", "agent");
	return join(agent, "extensions", "variantgate.js");
}
var PI, PI_TARGET;
var init_setup_pi = __esmMin((() => {
	init_hook_pi();
	init_setup_opencode();
	PI = {
		bare: true,
		file: "variantgate.js",
		folder: "pi",
		freeze: true,
		lookOnly: PI_LOOK_ONLY,
		name: "Pi",
		tail: piTail,
		tool: "pi",
		wait: 120,
		waitVariable: "VARIANTGATE_PI_HOOK_WAIT"
	};
	PI_TARGET = {
		add: addPiExtension,
		entry: piEntry,
		failsClosed: true,
		name: "Pi",
		next: "Restart Pi, or run /reload in a running session. Every shell command, file change, codemode script and MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
		ownFile: true,
		path: piPath
	};
}));
// packages/agent/src/setup-qwen.ts
/**
* Adding the approval hook to Qwen Code: one `PreToolUse` group in
* `~/.qwen/settings.json` (`$QWEN_HOME/settings.json`) for every tool but
* the ones that only look. Qwen Code lets a call run when a hook has not
* answered after 60 seconds, whatever the hook's `timeout` says, so the hook
* answers inside 60 seconds.
*/
/** The group setup adds, as Qwen Code reads it. */
function qwenGroup({ command, npx }) {
	const seconds = npx ? QWEN_NPX_WAIT : QWEN_WAIT;
	return {
		hooks: [{
			command,
			env: { [WAIT_NAME]: String(seconds) },
			name: "variantgate",
			timeout: QWEN_TIMEOUT_SECONDS,
			type: "command"
		}],
		matcher: QWEN_MATCHER
	};
}
/** Whether `matcher` picks `tool`, by its own id or the Claude Code name. */
function picksQwen(matcher, [tool, alias]) {
	if (matcher === ".*" || picks(matcher, tool)) return true;
	return alias !== void 0 && typeof matcher === "string" && matcher.split("|").some((entry) => entry.trim() === alias);
}
/** The hooks in a group that run this one, with the group's matcher. */
function oursIn(group) {
	if (!(isObject$1(group) && Array.isArray(group.hooks))) return [];
	return group.hooks.filter((hook) => isObject$1(hook) && hook.type === "command" && typeof hook.command === "string" && QWEN_HOOK.test(hook.command)).map((hook) => [group.matcher, hook]);
}
/**
* The seconds a hook gets, never more than the 60 Qwen Code waits, and the
* seconds it waits, never more than the hook's own cap.
*/
function timesOf(hook) {
	const given = Number(hook.timeout);
	const valid = Number.isFinite(given) && given > 0;
	const timeout = given >= MILLISECONDS_FROM ? given / MS_PER_SECOND$3 : given;
	const env = isObject$1(hook.env) ? hook.env : {};
	const wait = Number(env[WAIT_NAME]);
	return [valid ? Math.min(timeout, QWEN_TIMEOUT_SECONDS) : QWEN_TIMEOUT_SECONDS, Number.isInteger(wait) && wait > 0 ? Math.min(wait, 35) : 30];
}
/** What to say about hooks already there that ask less than ours. */
function noteOn(found) {
	const narrow = found.some(([matcher]) => MUST_PICK.some((tool) => !picksQwen(matcher, tool)));
	const short = found.some(([, hook]) => {
		const [timeout, wait] = timesOf(hook);
		return wait + AFTER_WAIT_SECONDS > timeout;
	});
	const notes = [narrow && SOME_ONLY, short && TOO_SHORT].filter((note) => typeof note === "string");
	return notes.length > 0 ? notes.join(" ") : void 0;
}
/** The settings with the hook added, unless they run the hook already. */
function addQwenHook(text, spec) {
	const added = addJsonHook(text, EVENT, qwenGroup(spec), (hooks) => {
		const groups = hooks[EVENT];
		const found = Array.isArray(groups) ? groups.flatMap(oursIn) : [];
		if (found.length === 0) return;
		const note = noteOn(found);
		return note ? {
			note,
			present: true
		} : { present: true };
	});
	const settings = settingsOf(text);
	if (!(typeof settings !== "string" && settings.disableAllHooks === true) || "refused" in added) return added;
	return {
		...added,
		note: [added.note, ALL_OFF].filter(Boolean).join(" ")
	};
}
/** The group to add, inside the settings it goes in. */
function qwenEntry(spec) {
	return JSON.stringify({ hooks: { [EVENT]: [qwenGroup(spec)] } }, null, 2);
}
/**
* `settings.json` in Qwen Code's folder: `$QWEN_HOME` (a leading `~` is the
* home folder), else `~/.qwen`. Qwen Code reads a relative `$QWEN_HOME`
* from the folder it starts in; setup reads it from the folder setup runs
* in, so run it from there.
*/
function qwenPath({ env, home }) {
	const set = env.QWEN_HOME ?? "";
	if (set === "") return join(home, ".qwen", "settings.json");
	if (set === "~" || set.startsWith("~/")) return join(home, set.slice(1), "settings.json");
	return join(isAbsolute(set) ? set : resolve(set), "settings.json");
}
var EVENT, QWEN_TIMEOUT_SECONDS, MILLISECONDS_FROM, MS_PER_SECOND$3, QWEN_WAIT, QWEN_NPX_WAIT, AFTER_WAIT_SECONDS, WAIT_NAME, QWEN_HOOK, MUST_PICK, SOME_ONLY, TOO_SHORT, ALL_OFF;
var init_setup_qwen = __esmMin((() => {
	init_hook_qwen();
	init_setup_json();
	EVENT = "PreToolUse";
	QWEN_TIMEOUT_SECONDS = 60;
	MILLISECONDS_FROM = 1e3;
	MS_PER_SECOND$3 = 1e3;
	QWEN_WAIT = 30;
	QWEN_NPX_WAIT = 25;
	AFTER_WAIT_SECONDS = 25;
	WAIT_NAME = "VARIANTGATE_QWEN_HOOK_WAIT";
	QWEN_HOOK = /\bhook qwen-code(?=\s|$)/u;
	MUST_PICK = [
		["run_shell_command", "Bash"],
		["write_file", "Write"],
		["edit", "Edit"],
		["notebook_edit", "NotebookEdit"],
		["web_fetch", "WebFetch"],
		["mcp__shop__refund_order", void 0]
	];
	SOME_ONLY = "A VariantGate hook in Qwen Code's settings has a matcher that leaves out shell commands, file changes, web fetches or MCP tools, so those run without a yes. Use the matcher from the Qwen Code guide; setup adds no second entry, which would ask twice.";
	TOO_SHORT = `A VariantGate hook in Qwen Code's settings can wait longer than its timeout allows, and Qwen Code lets a call run when a hook runs out of time, after 60 seconds at most. Set its timeout to 60 and ${WAIT_NAME} to 30 or less.`;
	ALL_OFF = "These settings have \"disableAllHooks\": true, so Qwen Code runs no hook, this one included, and no call waits for a yes. Remove that line to turn hooks back on.";
}));
// packages/agent/src/toml-hooks.ts
/** How many more `[` than `]` a line opens, leaving out quoted text. */
function depth(line) {
	const bare = line.replace(QUOTED, "").replace(COMMENT, "");
	return (bare.match(/\[/gu)?.length ?? 0) - (bare.match(/\]/gu)?.length ?? 0);
}
/**
* The file cut at each table header; lines before the first belong to "".
* Lines inside a value's multi-line array are never headers. Header names
* are read without quotes or spaces, so `hooks."PreToolUse"` is the same.
*/
function sections(text) {
	const found = [{
		lines: [],
		name: ""
	}];
	let open = 0;
	for (const line of text.split("\n")) {
		const name = open > 0 ? void 0 : HEADER.exec(line)?.groups?.name;
		if (name === void 0) {
			open = Math.max(0, open + depth(line));
			found.at(-1)?.lines.push(line);
		} else found.push({
			lines: [],
			name: name.replace(KEY_NOISE, "")
		});
	}
	return found;
}
/** The plain `key = "value"` values for `key` in a section. */
function values(section, key) {
	return section.lines.flatMap((line) => {
		const value = VALUE.exec(line)?.groups;
		return value?.key === key ? [value.value ?? ""] : [];
	});
}
/** The PreToolUse entries, each with its matcher and its hooks' commands. */
function entries(text) {
	const found = [];
	let current;
	for (const section of sections(text)) if (section.name === ENTRY) {
		current = {
			commands: [],
			matcher: values(section, "matcher")[0]
		};
		found.push(current);
	} else if (section.name === ITS_HOOKS && current) current.commands.push(...values(section, "command"));
	else current = void 0;
	return found;
}
/** Whether an entry for shell commands (Bash) runs `command`. */
function tomlGates(text, command) {
	return entries(text).some((entry) => picks(entry.matcher, "Bash") && entry.commands.some((line) => command.test(line)));
}
var HEADER, VALUE, QUOTED, COMMENT, KEY_NOISE, ENTRY, ITS_HOOKS;
var init_toml_hooks = __esmMin((() => {
	init_setup_json();
	HEADER = /^\s*\[\[?\s*(?<name>[^\]]+?)\s*\]\]?\s*(?:#.*)?$/u;
	VALUE = /^\s*(?<key>matcher|command)\s*=\s*(?<quote>["'])(?<value>.*)\k<quote>\s*(?:#.*)?$/u;
	QUOTED = /"(?:[^"\\]|\\.)*"|'[^']*'/gu;
	COMMENT = /#.*$/u;
	KEY_NOISE = /["'\s]/gu;
	ENTRY = "hooks.PreToolUse";
	ITS_HOOKS = "hooks.PreToolUse.hooks";
}));
// packages/agent/src/setup-toml.ts
/** The hook entry for `command`, as Codex reads it. */
function tomlEntry({ command, timeout }) {
	return `[[hooks.PreToolUse]]
matcher = "^Bash$"
[[hooks.PreToolUse.hooks]]
type = "command"
command = ${JSON.stringify(command)}
timeout = ${timeout}
onFailure = "block"
`;
}
/** The config with the hook appended, unless one is there or it would clash. */
function addTomlHook(text, spec) {
	const before = text ?? "";
	if (tomlGates(before, CODEX_HOOK)) return {
		note: "Check the existing VariantGate command in [[hooks.PreToolUse.hooks]]. Set onFailure = \"block\" next to command so a startup failure stops the shell command. Review and trust the hook under /hooks.",
		present: true
	};
	if (CLASHES.some((clash) => clash.test(before))) return { refused: "it already sets \"hooks\" in a way a new entry would clash with" };
	return { text: `${before}${before === "" || before.endsWith("\n") ? "" : "\n"}${before === "" ? "" : "\n"}# Added by variantgate setup: shell commands wait for a yes.\n${tomlEntry(spec)}` };
}
var CODEX_HOOK, CLASHES;
var init_setup_toml = __esmMin((() => {
	init_toml_hooks();
	CODEX_HOOK = /\bhook codex(?=\s|$)/u;
	CLASHES = [
		/^\s*["']?hooks["']?\s*[.=]/mu,
		/^\s*["']?PreToolUse["']?\s*=/mu,
		/^\s*\[\s*["']?hooks["']?\s*\.\s*["']?PreToolUse["']?\s*\]/mu
	];
}));
// packages/agent/src/setup-targets.ts
/**
* Where each coding agent keeps its hooks, and how `variantgate setup` adds
* the approval hook there: the same settings the guides on the website show.
*/
function claudeGroup({ command, timeout }) {
	return {
		hooks: [{
			command,
			timeout,
			type: "command"
		}],
		matcher: "Bash"
	};
}
/**
* The hook before every Bash call, or the one on Claude Code's own
* questions, beside which a second hook would ask twice.
*/
function claudePresent(hooks) {
	if (gates(hooks, "PreToolUse", "Bash", CLAUDE_HOOK, true)) return { present: true };
	if (gates(hooks, "PermissionRequest", "Bash", CLAUDE_HOOK, true)) return {
		note: QUESTIONS_ONLY,
		present: true
	};
}
function geminiGroup({ command, npx, windows }) {
	return {
		hooks: [{
			command: `${windows ? "" : `VARIANTGATE_GEMINI_HOOK_WAIT=${npx ? GEMINI_NPX_WAIT : GEMINI_WAIT} `}${command}`,
			name: "variantgate",
			timeout: GEMINI_TIMEOUT_MS,
			type: "command"
		}],
		matcher: "^(run_shell_command|write_file|replace)$"
	};
}
function jsonEntry(event, group) {
	return JSON.stringify({ hooks: { [event]: [group] } }, null, 2);
}
function isTool(value) {
	return TOOLS.includes(value);
}
var TOOLS, GEMINI_TIMEOUT_MS, GEMINI_WAIT, GEMINI_NPX_WAIT, CLAUDE_HOOK, GEMINI_HOOK, QUESTIONS_ONLY, CLAUDE, CODEX, GEMINI, CURSOR, COPILOT, CLINE, OPENCODE, KILO_TARGET, QWEN, DROID, AMP_TARGET, TARGETS;
var init_setup_targets = __esmMin((() => {
	init_setup_amp();
	init_setup_cline();
	init_setup_copilot();
	init_setup_crush();
	init_setup_cursor();
	init_setup_droid();
	init_setup_json();
	init_setup_kilo();
	init_setup_opencode();
	init_setup_pi();
	init_setup_qwen();
	init_setup_toml();
	TOOLS = [
		"claude-code",
		"codex",
		"gemini",
		"cursor",
		"copilot",
		"cline",
		"opencode",
		"qwen-code",
		"kilo",
		"droid",
		"amp",
		"crush",
		"pi"
	];
	GEMINI_TIMEOUT_MS = 15e4;
	GEMINI_WAIT = 120;
	GEMINI_NPX_WAIT = 100;
	CLAUDE_HOOK = /\bhook claude-code(?=\s|$)/u;
	GEMINI_HOOK = /\bhook gemini(?=\s|$)/u;
	QUESTIONS_ONLY = "It sends only the questions Claude Code would ask to the inbox (PermissionRequest), so commands your allow rules permit run without asking. For every shell command, replace it with the PreToolUse entry from the Claude Code guide; keeping both would ask twice.";
	CLAUDE = {
		add: (text, spec) => addJsonHook(text, "PreToolUse", claudeGroup(spec), claudePresent),
		entry: (spec) => jsonEntry("PreToolUse", claudeGroup(spec)),
		name: "Claude Code",
		next: "Restart Claude Code. Every shell command it runs now waits for a yes.",
		path: ({ env, home }) => join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "settings.json"),
		warning: async (system) => {
			const own = join(system.home, ".claude");
			const dir = system.env.CLAUDE_CONFIG_DIR;
			if (dir && dir !== own) return;
			return cursorRunsHook(await system.files.read(cursorPath(system)).catch(() => "")) ? CURSOR_ALSO_ASKS : void 0;
		}
	};
	CODEX = {
		add: addTomlHook,
		entry: tomlEntry,
		failsClosed: true,
		name: "Codex",
		next: "Start Codex and trust the new hook under /hooks: Codex runs no hook until you do. Then every shell command waits for a yes.",
		path: ({ env, home }) => join(env.CODEX_HOME || join(home, ".codex"), "config.toml")
	};
	GEMINI = {
		add: (text, spec) => addJsonHook(text, "BeforeTool", geminiGroup(spec), (hooks) => gates(hooks, "BeforeTool", "run_shell_command", GEMINI_HOOK) ? { present: true } : void 0),
		entry: (spec) => jsonEntry("BeforeTool", geminiGroup(spec)),
		name: "Gemini CLI",
		next: "Restart Gemini CLI. Shell commands, file writes and edits now wait for a yes.",
		path: ({ home }) => join(home, ".gemini", "settings.json")
	};
	CURSOR = {
		add: addCursorHook,
		entry: cursorEntry,
		failsClosed: true,
		name: "Cursor",
		next: "Cursor reloads hooks.json by itself (check the Hooks tab under Customize, or restart it). Every shell command and MCP tool call its agent makes now waits for a yes.",
		path: cursorPath,
		warning: async (system) => {
			const claude = join(system.home, ".claude", "settings.json");
			const settings = settingsOf(await system.files.read(claude).catch(() => ""));
			const hooks = typeof settings === "string" ? void 0 : settings.hooks;
			return isObject$1(hooks) && runsAnywhere(hooks, "PreToolUse", CLAUDE_HOOK) ? CLAUDE_ALSO_ASKS : void 0;
		}
	};
	COPILOT = {
		add: addCopilotHook,
		entry: copilotEntry,
		failsClosed: true,
		name: "Copilot CLI",
		next: "Start a new Copilot CLI session. Every shell command, file change, web fetch and MCP tool call its agent makes now waits for a yes.",
		path: copilotPath,
		warning: copilotWarning
	};
	CLINE = {
		add: addClineHook,
		entry: clineEntry,
		failsClosed: true,
		name: "Cline",
		next: "Start a new Cline task. Every shell command, file change, web fetch and MCP tool call it makes now waits for a yes; a no stops the task.",
		ownFile: true,
		path: clinePath,
		warning: clineWarning
	};
	OPENCODE = {
		add: (text, spec) => addPlugin(text, spec),
		entry: (spec) => pluginEntry(spec),
		failsClosed: true,
		name: "OpenCode",
		next: "Restart OpenCode. Every shell command, file change, web fetch and MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
		ownFile: true,
		path: (system) => pluginPath(system),
		warning: (system) => pluginWarning(system)
	};
	KILO_TARGET = {
		add: addKiloPlugin,
		entry: kiloEntry,
		failsClosed: true,
		name: "Kilo",
		next: "Restart Kilo. Every shell command, file change, web fetch and MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
		ownFile: true,
		path: kiloPath,
		warning: kiloWarning
	};
	QWEN = {
		add: addQwenHook,
		entry: qwenEntry,
		name: "Qwen Code",
		next: "Restart Qwen Code, or open /hooks once in a running session. Every shell command, file change, web fetch and MCP tool call it makes now waits for a yes, with --yolo too.",
		path: qwenPath
	};
	DROID = {
		add: addDroidHook,
		entry: droidEntry,
		name: "Factory Droid",
		next: "Start a new Droid session. Every shell command, file change, web fetch, subagent and MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
		path: droidPath
	};
	AMP_TARGET = {
		add: addAmpPlugin,
		entry: ampEntry,
		failsClosed: true,
		name: "Amp",
		next: "Run \"plugins: reload\" from Amp's command palette, or restart Amp. Every shell command, file change, web fetch and local MCP tool call it makes now waits for a yes; a no blocks that call and tells the model why.",
		ownFile: true,
		path: ampPath
	};
	TARGETS = {
		amp: AMP_TARGET,
		"claude-code": CLAUDE,
		cline: CLINE,
		codex: CODEX,
		copilot: COPILOT,
		crush: CRUSH_TARGET,
		cursor: CURSOR,
		droid: DROID,
		gemini: GEMINI,
		kilo: KILO_TARGET,
		opencode: OPENCODE,
		pi: PI_TARGET,
		"qwen-code": QWEN
	};
}));
// packages/agent/src/hook-request.ts
function isHookClient(value) {
	return HOOK_CLIENTS.includes(value);
}
/** The approval request a tool call stands for. */
function requestFor(received, kind = "claude-code") {
	if (kind === "copilot") return copilotRequest(received);
	if (PLUGIN_SHAPED.has(kind)) {
		const request = pluginRequest(kind, received);
		return {
			...request,
			action: request.action.slice(0, MAX_ACTION),
			summary: request.summary.slice(0, MAX_SUMMARY)
		};
	}
	const cursor = kind === "cursor" ? describeCursorCall(received) : void 0;
	if (cursor) return {
		action: cursor.action.slice(0, MAX_ACTION),
		details: boundDetails(cursor.details),
		summary: cursor.summary.slice(0, MAX_SUMMARY)
	};
	const call = received;
	const name = typeof call.tool_name === "string" ? call.tool_name : "unknown";
	const input = isRecord(call.tool_input) ? call.tool_input : {};
	const cwd = call.cwd ?? call.working_dir;
	const details = boundDetails(cwd ? {
		...input,
		cwd
	} : input);
	const text = (field) => String(input[field] ?? "");
	const [action, summary] = describeFor(kind, call, name, text);
	return {
		action: action.slice(0, MAX_ACTION),
		details,
		summary: summary.slice(0, MAX_SUMMARY)
	};
}
function pluginRequest(kind, call) {
	if (kind === "cline") return clineRequest(call, boundDetails);
	return kind === "amp" ? ampRequest(call, boundDetails) : opencodeRequest(call, boundDetails);
}
/** The action and summary for a call in Claude Code's shape. */
function describeFor(kind, call, name, text) {
	if (kind === "gemini") return describeGeminiTool(name, text, call.mcp_context);
	if (kind === "qwen-code") return describeQwenTool(name, text);
	if (kind === "droid") return describeDroidTool(name, text);
	if (kind === "crush") return describeCrushTool(name, text);
	if (kind === "goose") return describeGooseTool(name, text);
	if (kind === "pi") return describePiTool(name, text);
	return describeTool(name, text, kind === "cursor" || call.cursor_version !== void 0);
}
/**
* The run a tool call belongs to: the session the client named, as
* `<client>:<id>`, such as `claude-code:3f2a…`. `undefined` when it sent none.
*/
function runOf(call, client) {
	return toolRun(client, [
		isRecord(call.opencode) ? call.opencode.sessionID : void 0,
		ampThread(call),
		call.conversation_id,
		call.session_id,
		call.sessionId,
		call.taskId,
		call.generation_id
	].find((id) => typeof id === "string" && id.trim() !== ""));
}
/**
* The request for a Copilot CLI tool call: its arguments and folder, never
* the rest of what Copilot passes (such as its session id).
*/
function copilotRequest(call) {
	const name = typeof call.toolName === "string" ? call.toolName : "unknown";
	const args = copilotArgs(call.toolArgs);
	const cwd = typeof call.cwd === "string" ? call.cwd : "";
	const [action, summary] = describeCopilotTool(name, args);
	return {
		action: action.slice(0, MAX_ACTION),
		details: boundDetails(cwd && !("cwd" in args) ? {
			cwd,
			...args
		} : args),
		summary: summary.slice(0, MAX_SUMMARY)
	};
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function describeTool(name, text, cursor) {
	if (name === "Bash" || cursor && name === "Shell") return ["shell.run", `Run the command: ${text("command")}`];
	if (name === "Write") return ["file.write", `Write the file ${text("file_path")}`];
	if (name === "Edit" || name === "MultiEdit") return ["file.edit", `Edit the file ${text("file_path")}`];
	if (name === "NotebookEdit") return ["file.edit", `Edit the notebook ${text("notebook_path")}`];
	if (name === "WebFetch") return ["web.fetch", `Fetch ${text("url")}`];
	const [prefix, server, ...rest] = name.split("__");
	const tool = rest.join("__");
	if (prefix === "mcp" && server && tool) return [mcpAction(server, tool), `Use ${tool} from the ${server} MCP server`];
	return [`tool.${name.toLowerCase()}`, `Use the ${name} tool`];
}
/**
* Tool arguments, cut to a size a person can read and the API accepts. A
* file being written can be megabytes; the person sees its start and how
* much more there is. Every file a cut argument names (a patch's files, a
* long command's paths), and a one-word path among the arguments left out,
* is listed in `cut_paths` first, so a change to an agent's own setup late
* in a long call is still seen.
*/
function boundDetails(details) {
	const all = Object.entries(details);
	const named = /* @__PURE__ */ new Set();
	for (const [, value] of all.slice(20)) if (typeof value === "string" && !SPACE.test(value.trim())) for (const word of pathWords(value)) named.add(word);
	const bounded = Object.fromEntries(all.slice(0, 20).map(([name, value]) => {
		const text = typeof value === "string" ? value : JSON.stringify(value);
		if (text === void 0 || text.length <= MAX_DETAIL) return [name, value];
		for (const file of cutPaths(text)) named.add(file);
		const more = text.length - MAX_DETAIL;
		return [name, `${text.slice(0, MAX_DETAIL)}… (${more} more characters)`];
	}));
	return named.size > 0 ? {
		...bounded,
		cut_paths: [...named].slice(0, MAX_CUT_PATHS)
	} : bounded;
}
var MAX_SUMMARY, MAX_DETAIL, SPACE, MAX_CUT_PATHS, MAX_ACTION, HOOK_CLIENTS, PLUGIN_SHAPED;
var init_hook_request = __esmMin((() => {
	init_hook_amp();
	init_hook_cline();
	init_hook_copilot();
	init_hook_crush();
	init_hook_cursor();
	init_hook_droid();
	init_hook_gemini();
	init_hook_goose();
	init_hook_opencode();
	init_hook_pi();
	init_hook_qwen();
	init_mcp_action();
	init_patch_files();
	init_run();
	init_setup_targets();
	MAX_SUMMARY = 2e3;
	MAX_DETAIL = 1e3;
	SPACE = /\s/u;
	MAX_CUT_PATHS = 50;
	MAX_ACTION = 200;
	HOOK_CLIENTS = [...TOOLS, "goose"];
	PLUGIN_SHAPED = /* @__PURE__ */ new Set([
		"cline",
		"opencode",
		"kilo",
		"amp"
	]);
}));
// packages/agent/src/usage.ts
init_hook_request();
/** What `variantgate` prints when it is called wrongly. */
const USAGE = `Usage:
  variantgate login [--name NAME] [--no-browser]
  variantgate demo
  variantgate ask --action ACTION --summary TEXT [options]
  variantgate run --action ACTION --summary TEXT [options] -- COMMAND [ARGS...]
  variantgate withdraw REQUEST_ID
  variantgate outcome REQUEST_ID succeeded|failed [--note TEXT]
  variantgate hook claude-code|codex|gemini|cursor|copilot|cline|opencode|qwen-code|kilo|droid|amp|crush|pi|goose
  variantgate setup claude-code|codex|gemini|cursor|copilot|cline|opencode|qwen-code|kilo|droid|amp|crush|pi [--print] [--name NAME] [--no-browser]
  variantgate setup claude-desktop|vscode|mcp [--file PATH] [--print] [--undo]
  variantgate logout
  variantgate mcp-proxy --name NAME [--look-only TOOLS] [--wait SECONDS] -- COMMAND [ARGS...]

demo sends one real request. Approve within two minutes to print a greeting
in this terminal. Deny it to see the command stop with exit code 1.

Options for ask and run:
  --amount N --currency EUR   the money the action would move
  --details JSON              facts for the person deciding, as a JSON object
  --agent NAME                defaults to $VARIANTGATE_AGENT or "cli"
  --run ID                    the run (one job or session) it belongs to;
                              defaults to $VARIANTGATE_RUN. A person can stop
                              a run: then nothing in it is approved
  --timeout SECONDS           stop waiting after this long (default: 15 minutes)
  --json                      print the request as JSON on stdout

setup logs in if needed, then adds the approval hook to that agent's own
settings (~/.claude/settings.json, ~/.codex/config.toml,
~/.gemini/settings.json, ~/.cursor/hooks.json,
~/.copilot/hooks/variantgate.json, ~/.cline/hooks/PreToolUse or
~/.config/opencode/plugins/variantgate.js,
~/.qwen/settings.json, ~/.config/kilo/plugins/variantgate.js,
~/.factory/settings.json or ~/.config/amp/plugins/variantgate.ts), keeping
the old file beside it.
--print only prints the entry to add.

setup claude-desktop, setup vscode and setup mcp --file PATH put every
stdio MCP server in that client's settings file behind mcp-proxy, keeping
the old file beside it. Servers variantgate.com has sorted tool by tool let
their read-only tools through; every other call asks. --undo puts each
server back on its own command.

login connects this computer to a workspace in the browser and saves an
agent key in ~/.config/variantgate/credentials.json ($VARIANTGATE_CONFIG_DIR
changes the folder). The other commands use VARIANTGATE_KEY if it is set,
else the saved key. logout deletes the saved key; revoke it on the Agents page.

mcp-proxy starts the stdio MCP server COMMAND and stands between it and the
MCP client: tools named in --look-only (comma-separated) run at once, every
other tool call is asked as mcp.NAME.TOOL and reaches the server only once
approved. A call unanswered after --wait seconds (default 45) tells the model
to call again; the same call then waits on the same request (--timeout,
default 15 minutes).

The hooks send the agent's session as the run (such as claude-code:ID), and
mcp-proxy one run per process; VARIANTGATE_RUN sets it instead.

Reads VARIANTGATE_KEY, and VARIANTGATE_API_URL (default https://api.variantgate.com).
Exit codes: 0 approved, 1 not approved, 2 mistake or unreachable API,
3 approved only with changes: do only the approved version it prints.
run never runs COMMAND on a changed approval.
login and setup: 0 connected, 1 denied in the browser, 2 expired or refused.`;
// packages/agent/src/mcp-gate.ts
/**
* The request once it is settled, or as it stands after `waitSeconds`. The
* API holds each check open for up to 30 seconds, so the wait is counted in
* checks rather than read off a clock.
*/
async function settle(client, start, waitSeconds) {
	const latest = typeof start === "string" ? await client.check(start, 0) : start;
	if (!(latest.status === "pending" || inCancelWindow(latest)) || waitSeconds <= 0) return latest;
	const now = Math.min(waitSeconds, 30);
	return settle(client, await client.check(latest.id, now), waitSeconds - now);
}
/** What `promise` gives, or `undefined` if it fails or there is none. */
async function settledValue(promise) {
	const [result] = await Promise.allSettled([promise]);
	return result?.status === "fulfilled" ? result.value : void 0;
}
function stillWaiting(decision) {
	return `Waiting for a person to approve this call (request ${decision.id}). Nothing was done yet. Call this tool again with exactly the same arguments in a minute or two: it runs once approved, and is refused if denied.`;
}
function windowTooLong(decision) {
	return `Not run: the request ${decision.id} was ${describeWithdrawn(decision)}. Nothing was done. Its cancel window is longer than this proxy waits for one call; try again later, and if it keeps happening, a workspace owner can shorten the window.`;
}
/** Why a call was not run when asking failed. Every failure refuses. */
function failure$1(error) {
	if (error instanceof OutOfScopeError) return `Not allowed: ${error.message}. Only a workspace owner can change that. Do not try another way to do this.`;
	return `Not run: could not ask for approval (${messageOf(error)}).`;
}
/** One string per distinct call: the tool, and its arguments in key order. */
function callKey(tool, args) {
	return `${tool}\n${stableJson(args)}`;
}
function stableJson(value) {
	if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
	if (typeof value === "object" && value !== null) return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : Number(a > b)).map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
	return value === void 0 ? "null" : JSON.stringify(value);
}
var LOOK_ONLY, STOPPED, MS, Gate;
var init_mcp_gate = __esmMin((() => {
	init_cancel_window();
	init_client();
	init_errors();
	init_mcp_action();
	init_run();
	LOOK_ONLY = { pass: true };
	STOPPED = {
		pass: false,
		text: `Not run: ${RUN_STOPPED}`
	};
	MS = 1e3;
	Gate = class {
		agent = "mcp-proxy";
		client;
		/** Requests still open, by the call they stand for. */
		open = /* @__PURE__ */ new Map();
		/** Approvals already used: each runs one call. */
		used = /* @__PURE__ */ new Set();
		options;
		connect;
		/** Set once a person stopped this proxy's run: it then asks no more. */
		stopped;
		constructor(options, connect) {
			this.options = options;
			this.connect = connect;
		}
		/** Names the agent the requests come from, until the first request. */
		nameAgent(name) {
			this.agent = name;
		}
		/**
		* Whether the call of `tool` with `args` may run. `wanted` says whether
		* the client still waits for it: an approval that arrives after the client
		* gave up is kept for the next identical call instead.
		*/
		async rule(tool, args, wanted = () => true) {
			if (this.options.lookOnly.has(tool)) return LOOK_ONLY;
			if (this.stopped) return STOPPED;
			if (Object.keys(args).length > 20) return {
				pass: false,
				text: `Not run: this call has more than 20 arguments, more than the person deciding can be shown.`
			};
			try {
				const call = callKey(tool, args);
				const client = await this.clientNow();
				const answered = await this.answer(client, call, tool, args);
				const decision = inCancelWindow(answered) ? await client.giveUp(answered) : answered;
				return this.verdict(call, decision, wanted);
			} catch (error) {
				if (error instanceof RunStoppedError) {
					this.stopped = error;
					return STOPPED;
				}
				return {
					pass: false,
					text: failure$1(error)
				};
			}
		}
		/** Says how an approved call went, on the request it used. Best effort. */
		async report(requestId, failed) {
			const client = await settledValue(this.client);
			const note = failed ? "the MCP server answered with an error" : void 0;
			const outcome = failed ? "failed" : "succeeded";
			await Promise.allSettled([client?.reportOutcome(requestId, outcome, note)]);
		}
		/** Takes back every request still open, such as when the proxy stops. */
		async withdrawAll() {
			const ids = await Promise.allSettled(this.open.values());
			this.open.clear();
			const client = await settledValue(this.client);
			await Promise.allSettled(ids.map((id) => id.status === "fulfilled" ? client?.withdraw(id.value) : void 0));
		}
		clientNow() {
			this.client ??= this.connect(this.agent);
			return this.client;
		}
		/** The decision on `call`, asking first if no request is open for it. */
		async answer(client, call, tool, args) {
			const known = this.open.get(call);
			if (known) return settle(client, await known, this.options.waitSeconds);
			const opened = client.ask({
				action: mcpAction(this.options.server, tool),
				details: boundDetails(args),
				run: this.options.run,
				summary: `Use ${tool} from the ${this.options.server} MCP server`,
				ttlSeconds: this.options.ttlSeconds
			}).catch((error) => {
				this.open.delete(call);
				throw error;
			});
			const id = opened.then((asked) => asked.id);
			id.catch(() => void 0);
			this.open.set(call, id);
			return settle(client, await opened, this.options.waitSeconds);
		}
		verdict(call, decision, wanted) {
			if (withdrawnFromWindow(decision)) {
				this.open.delete(call);
				return {
					pass: false,
					text: windowTooLong(decision)
				};
			}
			if (decision.status === "pending" || !wanted()) return {
				pass: false,
				text: stillWaiting(decision)
			};
			this.open.delete(call);
			const refused = this.refusal(decision);
			if (refused) return {
				pass: false,
				text: refused
			};
			this.used.add(decision.id);
			return {
				pass: true,
				requestId: decision.id
			};
		}
		/** Why a settled request does not let the call run, if it does not. */
		refusal(decision) {
			if (!decision.allowed) return `Not approved: ${describe(decision)}. Nothing was done. Do not try another way to do this.`;
			if (decision.changed) return `Approved only with changes by ${decision.decided_by ?? "a person"}: ${approvedVersion(decision)}. Nothing was done. Do only the approved version, which will be asked about again.`;
			if (this.used.has(decision.id)) return "This approval was already used by the same call. Nothing was done this time.";
			const decided = Date.parse(decision.acts_at ?? decision.decided_at ?? "");
			if (this.options.now() - decided > this.options.ttlSeconds * MS) return "This approval is too old to use. Nothing was done. Call the tool again to ask anew.";
		}
	};
}));
// packages/agent/src/tool-pins.ts
/** Whether `value` is a tool with a usable name. */
function isNamedTool(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const { name } = value;
	return typeof name === "string" && name !== "" && [...name].length <= 200;
}
function sizeOf(tool) {
	return encoder.encode(JSON.stringify(tool)).length;
}
/**
* The tools the API can be asked about, split into reports that fit its
* limits, and the names it cannot be asked about: too large, unnamed or
* listed twice. Those stay hidden.
*/
function batches(tools) {
	const named = tools.filter(isNamedTool);
	const counts = /* @__PURE__ */ new Map();
	for (const tool of named) counts.set(tool.name, (counts.get(tool.name) ?? 0) + 1);
	const refused = /* @__PURE__ */ new Set();
	const out = [];
	let current = [];
	let bytes = 0;
	for (const tool of named) {
		const size = sizeOf(tool);
		if ((counts.get(tool.name) ?? 0) > 1 || size > 31744) {
			refused.add(tool.name);
			continue;
		}
		if (current.length >= 300 || bytes + size > 921600) {
			out.push(current);
			current = [];
			bytes = 0;
		}
		current.push(tool);
		bytes += size;
	}
	if (current.length > 0) out.push(current);
	return {
		batches: out,
		refused: [...refused]
	};
}
var encoder;
var init_tool_pins = __esmMin((() => {
	encoder = new TextEncoder();
}));
// packages/agent/src/mcp-pins.ts
/** The review cannot be read any more: the key or the request is gone. */
function gone(error) {
	return error instanceof ApprovalApiError && GONE.has(error.status);
}
var GONE, Pins;
var init_mcp_pins = __esmMin((() => {
	init_client();
	init_errors();
	init_tool_pins();
	GONE = /* @__PURE__ */ new Set([
		401,
		403,
		404
	]);
	Pins = class {
		agent = "mcp-proxy";
		/** Tools of the last list that a person approved. */
		shown = /* @__PURE__ */ new Set();
		/** Reviews being watched for a decision. */
		watched = /* @__PURE__ */ new Set();
		stopped = false;
		options;
		connect;
		constructor(options, connect) {
			this.options = options;
			this.connect = connect;
		}
		/** Names the agent reviews are asked for. */
		nameAgent(name) {
			this.agent = name;
		}
		allows(tool) {
			return this.shown.has(tool);
		}
		forget() {
			this.shown.clear();
		}
		async filter(tools) {
			const split = batches(tools);
			const answers = await this.ask(split.batches);
			const kept = [];
			const hidden = [...split.refused];
			for (const batch of split.batches) for (const tool of batch) {
				const pin = answers.get(tool.name);
				if (pin?.state === "approved") {
					this.shown.add(tool.name);
					kept.push(tool);
					continue;
				}
				this.shown.delete(tool.name);
				hidden.push(tool.name);
				if (pin?.state === "waiting" && pin.request_id) this.watch(pin.request_id);
			}
			for (const name of split.refused) this.shown.delete(name);
			if (hidden.length > 0) this.options.stderr(`variantgate mcp-proxy: ${hidden.length} tool(s) of ${this.options.server} are hidden until a person approves their definition in VariantGate: ${hidden.slice(0, 10).join(", ")}`);
			return kept;
		}
		/** Stops watching reviews. */
		stop() {
			this.stopped = true;
		}
		async ask(reports) {
			const answers = /* @__PURE__ */ new Map();
			if (reports.length === 0) return answers;
			try {
				const client = await this.connect(this.agent);
				const replies = await Promise.all(reports.map((tools) => client.reportTools(this.options.server, tools, this.options.run)));
				for (const pin of replies.flatMap((reply) => reply.tools)) answers.set(pin.name, pin);
			} catch (error) {
				answers.clear();
				this.options.stderr(`variantgate mcp-proxy: could not check tool definitions (${messageOf(error)}); tools not yet approved stay hidden.`);
			}
			return answers;
		}
		/** Watches review `id`, and says so once a person approved it. */
		watch(id) {
			if (this.watched.has(id)) return;
			this.watched.add(id);
			this.follow(id).finally(() => this.watched.delete(id));
		}
		async follow(id) {
			let client;
			try {
				client = await this.connect(this.agent);
			} catch {
				return;
			}
			await this.look(client, id);
		}
		/** Looks at review `id` after a while, again until it is decided. */
		async look(client, id) {
			await this.options.wait(this.options.pollMs);
			if (this.isStopped()) return;
			const status = await client.check(id).then((decision) => decision.status, (error) => gone(error) ? "gone" : "pending");
			if (status === "pending") {
				await this.look(client, id);
				return;
			}
			if (status === "approved" && !this.isStopped()) this.options.onApproved();
		}
		isStopped() {
			return this.stopped;
		}
	};
}));
// packages/agent/src/mcp-list.ts
/** Remembers the client's requests whose answers `pinned` changes. */
function noteAsked(message, asked) {
	const { id } = message;
	if (id === void 0 || id === null) return;
	const key = JSON.stringify(id);
	if (message.method === "tools/list") asked.listing.add(key);
	else if (message.method === "initialize") asked.initializing.add(key);
}
/** `line` from the server, changed as the module comment says. */
async function pinned(line, asked, pins) {
	let parsed;
	try {
		parsed = JSON.parse(line);
	} catch {
		return line;
	}
	if (!isObject(parsed)) return line;
	if (parsed.method === "notifications/tools/list_changed") {
		pins.forget();
		return line;
	}
	const id = JSON.stringify(parsed.id);
	const { result } = parsed;
	if ("method" in parsed || !isObject(result)) return line;
	if (asked.initializing.delete(id)) return JSON.stringify({
		...parsed,
		result: listChanging(result)
	});
	if (asked.listing.delete(id) && Array.isArray(result.tools)) {
		const tools = await pins.filter(result.tools);
		return JSON.stringify({
			...parsed,
			result: {
				...result,
				tools
			}
		});
	}
	return line;
}
/** An `initialize` result that says its tool list can change. */
function listChanging(result) {
	const capabilities = isObject(result.capabilities) ? result.capabilities : {};
	const tools = isObject(capabilities.tools) ? capabilities.tools : {};
	return {
		...result,
		capabilities: {
			...capabilities,
			tools: {
				...tools,
				listChanged: true
			}
		}
	};
}
function isObject(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
var NOT_SHOWN;
var init_mcp_list = __esmMin((() => {
	NOT_SHOWN = "Not run: this tool is new or its definition changed since a person approved it. It stays hidden until someone in the VariantGate workspace approves the new definition in the inbox.";
}));
// packages/agent/src/mcp-proxy.ts
/** Relays both ways until the server stops, and resolves its exit code. */
async function relay(input, parts, stopAfterInputMs, wait) {
	const { server } = parts;
	const state = new State();
	const fromServer = (async () => {
		for await (const raw of server.lines) {
			const line = parts.pins ? await pinned(raw, state, parts.pins) : raw;
			noteResponse(line, state, parts.report);
			parts.send(line);
		}
	})();
	for await (const line of until(input, server.exited)) fromClient(line, parts, state);
	server.end();
	wait(stopAfterInputMs).then(() => server.stop());
	const code = await server.exited;
	await Promise.allSettled([fromServer]);
	return code;
}
/** The lines of `input` until it ends or `stopped` settles. */
function until(input, stopped) {
	const lines = input[Symbol.asyncIterator]();
	const end = stopped.then(() => ({
		done: true,
		value: void 0
	}));
	return { [Symbol.asyncIterator]: () => ({ next: () => Promise.race([lines.next(), end]) }) };
}
function fromClient(line, parts, state) {
	if (line.trim() === "") return;
	let parsed;
	try {
		parsed = JSON.parse(line);
	} catch {
		parts.send(error(null, PARSE_ERROR, "Parse error"));
		return;
	}
	if (Array.isArray(parsed)) {
		parts.send(error(null, INVALID_REQUEST, "Batches are not supported"));
		return;
	}
	if (!isMessage(parsed) || tooDeep(parsed)) {
		parts.send(error(null, INVALID_REQUEST, "Not a JSON-RPC message the proxy reads"));
		return;
	}
	passOn(parsed, parts, state);
}
function passOn(message, parts, state) {
	if (isCall(message)) {
		hold(message, parts, state);
		return;
	}
	if (parts.pins) noteAsked(message, state);
	if (message.method === "initialize") {
		const name = clientName(message);
		if (name) parts.gate.nameAgent(name);
	}
	if (message.method === "notifications/cancelled") {
		const target = idKey(paramsOf(message).requestId);
		if (state.held.has(target)) {
			state.cancelled.add(target);
			return;
		}
	}
	parts.server.write(JSON.stringify(message));
}
/** Asks the gate about one call, then sends it on or answers it. */
async function hold(message, parts, state) {
	if (message.id === void 0 || message.id === null) return;
	const { arguments: args = {}, name } = paramsOf(message);
	if (typeof name !== "string" || !isMessage(args)) {
		parts.send(error(message.id, INVALID_PARAMS, "Invalid tools/call params"));
		return;
	}
	if (parts.pins && !parts.pins.allows(name)) {
		parts.send(refusal(message.id, NOT_SHOWN));
		return;
	}
	const id = idKey(message.id);
	if (state.held.has(id)) {
		parts.send(error(message.id, INVALID_REQUEST, "A call with this id is still waiting"));
		return;
	}
	state.held.add(id);
	const ruling = await parts.gate.rule(name, args, () => !state.cancelled.has(id));
	state.held.delete(id);
	if (state.cancelled.delete(id)) return;
	if (!ruling.pass) {
		parts.send(refusal(message.id, ruling.text));
		return;
	}
	if (ruling.requestId) state.passed.set(id, ruling.requestId);
	parts.server.write(JSON.stringify(message));
}
/** Reports the outcome when the answer to an approved call comes back. */
function noteResponse(line, state, report) {
	if (state.passed.size === 0) return;
	try {
		const parsed = JSON.parse(line);
		if (!isMessage(parsed) || "method" in parsed) return;
		const id = idKey(parsed.id);
		const requestId = state.passed.get(id);
		if (requestId) {
			state.passed.delete(id);
			const result = isMessage(parsed.result) ? parsed.result : {};
			report(requestId, "error" in parsed || result.isError === true);
		}
	} catch {}
}
/** Whether `value` nests deeper than MAX_DEPTH, counted without recursion. */
function tooDeep(value) {
	let level = [value];
	for (let depth = 0; level.length > 0; depth += 1) {
		if (depth > MAX_DEPTH) return true;
		level = level.flatMap((item) => typeof item === "object" && item !== null ? Object.values(item) : []);
	}
	return false;
}
function isMessage(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isCall(value) {
	return isMessage(value) && value.method === "tools/call";
}
function paramsOf(message) {
	return isMessage(message.params) ? message.params : {};
}
function clientName(message) {
	const info = paramsOf(message).clientInfo;
	const name = isMessage(info) ? info.name : void 0;
	return typeof name === "string" && name.trim() ? name.slice(0, 100) : void 0;
}
/** 1 and "1" are different JSON-RPC ids. */
function idKey(id) {
	return id === void 0 ? "" : JSON.stringify(id);
}
function error(id, code, message) {
	return JSON.stringify({
		error: {
			code,
			message
		},
		id,
		jsonrpc: "2.0"
	});
}
/** A tool error, which the model reads, rather than a protocol error. */
function refusal(id, text) {
	return JSON.stringify({
		id,
		jsonrpc: "2.0",
		result: {
			content: [{
				text,
				type: "text"
			}],
			isError: true
		}
	});
}
var PARSE_ERROR, INVALID_REQUEST, INVALID_PARAMS, MAX_DEPTH, State;
var init_mcp_proxy = __esmMin((() => {
	init_mcp_list();
	PARSE_ERROR = -32700;
	INVALID_REQUEST = -32600;
	INVALID_PARAMS = -32602;
	MAX_DEPTH = 64;
	State = class {
		/** Held calls the client cancelled. */
		cancelled = /* @__PURE__ */ new Set();
		held = /* @__PURE__ */ new Set();
		/** `initialize` and `tools/list` requests the client is waiting on. */
		initializing = /* @__PURE__ */ new Set();
		listing = /* @__PURE__ */ new Set();
		/** Calls let through after an approval: the request each one used. */
		passed = /* @__PURE__ */ new Map();
	};
}));
// packages/agent/src/mcp-proxy-command.ts
var mcp_proxy_command_exports = /* @__PURE__ */ __exportAll({
	lookOnlyOf: () => lookOnlyOf,
	mcpProxy: () => mcpProxy
});
/** Runs the proxy and resolves the server's exit code. */
async function mcpProxy(io, values, command) {
	const server = values.name ?? "";
	if (!SERVER_NAME.test(server)) throw new UsageError("Give the server a short name with --name, such as --name github (letters, digits, - and _).");
	const [program, ...args] = command;
	if (!program) throw new UsageError("Give the MCP server's command after --.");
	const settings = {
		lookOnly: lookOnlyOf(values["look-only"] ?? []),
		run: runId(io.env.VARIANTGATE_RUN) ?? `mcp-proxy:${crypto.randomUUID()}`,
		server,
		ttlSeconds: whole(values.timeout, DEFAULT_TTL_SECONDS, MAX_TTL_SECONDS, "--timeout"),
		waitSeconds: whole(values.wait, DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS, "--wait")
	};
	if (!io.mcp) throw new Error("mcp-proxy needs to run with its own stdin and stdout");
	const found = await findKey(io, true);
	if ("missing" in found) io.stderr(`variantgate mcp-proxy: ${withLoginCommand(io, apiUrlOf(io), found.missing)} Until then every tool but the look-only ones is refused.`);
	const named = values.agent ?? io.env.VARIANTGATE_AGENT;
	const connect = async (agent) => clientOf(io, found, named ?? agent);
	const gate = new Gate({
		...settings,
		now: io.now
	}, connect);
	const pins = values["pin-tools"] ? new Pins({
		onApproved: io.stdout.bind(void 0, LIST_CHANGED),
		pollMs: PIN_POLL_MS,
		run: settings.run,
		server,
		stderr: io.stderr,
		wait: io.wait
	}, connect) : void 0;
	io.onInterrupt?.(() => gate.withdrawAll());
	const running = io.mcp.start(program, args);
	const code = await relay(io.mcp.input(), {
		gate: {
			nameAgent: (name) => {
				gate.nameAgent(name);
				pins?.nameAgent(name);
			},
			rule: (tool, input, wanted) => gate.rule(tool, input, wanted)
		},
		pins,
		report: (id, failed) => {
			gate.report(id, failed);
		},
		send: io.stdout,
		server: running
	}, STOP_AFTER_MS, io.wait);
	pins?.stop();
	await Promise.race([gate.withdrawAll(), io.wait(WITHDRAW_MS)]);
	return code;
}
/** `--look-only a,b --look-only c` as one set of tool names. */
function lookOnlyOf(given) {
	return new Set(given.flatMap((list) => list.split(",")).map((name) => name.trim()).filter((name) => name !== ""));
}
function whole(text, fallback, most, option) {
	if (text === void 0) return fallback;
	const value = Number(text);
	if (!Number.isInteger(value) || value <= 0 || value > most) throw new UsageError(`${option} must be a whole number of seconds, at most ${most}.`);
	return value;
}
var DEFAULT_WAIT_SECONDS, MAX_WAIT_SECONDS, DEFAULT_TTL_SECONDS, MAX_TTL_SECONDS, STOP_AFTER_MS, WITHDRAW_MS, SERVER_NAME, PIN_POLL_MS, LIST_CHANGED;
var init_mcp_proxy_command = __esmMin((() => {
	init_command();
	init_command_name();
	init_credentials();
	init_mcp_gate();
	init_mcp_pins();
	init_mcp_proxy();
	init_run();
	DEFAULT_WAIT_SECONDS = 45;
	MAX_WAIT_SECONDS = 3600;
	DEFAULT_TTL_SECONDS = 900;
	MAX_TTL_SECONDS = 86400;
	STOP_AFTER_MS = 5e3;
	WITHDRAW_MS = 3e3;
	SERVER_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/u;
	PIN_POLL_MS = 15e3;
	LIST_CHANGED = JSON.stringify({
		jsonrpc: "2.0",
		method: "notifications/tools/list_changed"
	});
}));
// packages/agent/src/setup-program.ts
/**
* What the hook that `variantgate setup` writes runs: the installed
* `variantgate`, by its absolute path so the agent's own PATH does not
* matter, when the shell would run this package's; else the same pinned
* version through npx, which needs nothing installed.
*/
/**
* The `variantgate` the shell would run, by its absolute path, when it is
* the very file running now (so the hook is this version, which reads the
* saved key) and sits in a lasting folder; otherwise `undefined`. On
* Windows the running file is never the `.cmd` shim, so it is npx there.
*/
async function installed(io) {
	if (io.platform === "win32") return;
	const paths = (io.env.PATH ?? "").split(":").filter((folder) => isAbsolute(folder) && !PASSING.test(folder)).map((folder) => join(folder, "variantgate"));
	const first = paths[(await Promise.all(paths.map((candidate) => io.files.read(candidate).catch(() => void 0)))).findIndex((text) => text !== void 0)];
	return first === io.script ? first : void 0;
}
/** `text` as one word for a POSIX shell. */
function quoted(text) {
	return `'${text.replaceAll("'", "'\\''")}'`;
}
/** The hook to add for `tool`. */
async function hookSpec(io, tool) {
	const path = ranThroughNpx(io) ? void 0 : await installed(io);
	const wait = Number(io.env.VARIANTGATE_HOOK_WAIT);
	const margin = path ? TIMEOUT_MARGIN_SECONDS : NPX_MARGIN_SECONDS;
	const needed = Number.isInteger(wait) && wait > 0 ? wait + margin : 0;
	return {
		command: `${path ? quoted(path) : NPX_COMMAND} hook ${tool}`,
		npx: !path,
		timeout: Math.max(180, needed),
		windows: io.platform === "win32"
	};
}
var TIMEOUT_MARGIN_SECONDS, NPX_MARGIN_SECONDS, PASSING;
var init_setup_program = __esmMin((() => {
	init_command_name();
	init_version();
	TIMEOUT_MARGIN_SECONDS = 15;
	NPX_MARGIN_SECONDS = 45;
	PASSING = /node_modules|[/\\]_npx[/\\]|bunx/u;
}));
// packages/agent/src/mcp-clients.ts
/**
* The MCP clients whose settings file `variantgate setup` can rewrite, so
* each server they start runs behind `variantgate mcp-proxy`.
*/
/** The folder desktop apps keep their settings in, on macOS and Linux. */
function appFolder({ env, home, platform }) {
	if (platform === "darwin") return join(home, "Library", "Application Support");
	return env.XDG_CONFIG_HOME || join(home, ".config");
}
function isMcpClient(value) {
	return MCP_CLIENTS.includes(value);
}
/**
* What the client starts in the server's place: the installed `variantgate`
* by its absolute path when this is it, else this exact version through npx.
*/
async function proxyCommand(io) {
	const path = ranThroughNpx(io) ? void 0 : await installed(io);
	if (path) return {
		command: path,
		prefix: []
	};
	return {
		command: "npx",
		prefix: ["-y", `${PACKAGE_SITE}/sdk/variantgate-agent-${VERSION$1}.tgz`]
	};
}
var MCP_CLIENTS, MCP_CLIENT_INFO;
var init_mcp_clients = __esmMin((() => {
	init_command_name();
	init_setup_program();
	init_version();
	MCP_CLIENTS = [
		"claude-desktop",
		"vscode",
		"mcp"
	];
	MCP_CLIENT_INFO = {
		"claude-desktop": {
			key: "mcpServers",
			name: "Claude Desktop",
			next: "Quit Claude Desktop completely (not only its window) and open it again.",
			path: (system) => join(appFolder(system), "Claude", "claude_desktop_config.json")
		},
		mcp: {
			name: "your MCP client",
			next: "Restart your MCP client, or its MCP servers."
		},
		vscode: {
			key: "servers",
			name: "VS Code",
			next: "In VS Code, restart each server from the MCP: List Servers command, or reload the window.",
			path: (system) => join(appFolder(system), "Code", "User", "mcp.json")
		}
	};
}));
// packages/agent/src/mcp-catalog.ts
/**
* The first word after the runner's options, and the values they gave; or
* `undefined` for an option the grammar does not know, since it may take a
* value that would be read as the package.
*/
function afterOptions(args, { flags, takes }) {
	const values = [];
	for (let at = 0; at < args.length; at += 1) {
		const word = args[at] ?? "";
		if (!word.startsWith("-")) return {
			values,
			word
		};
		const split = word.indexOf("=");
		const name = split === -1 ? word : word.slice(0, split);
		if (split === -1 && flags.has(name)) continue;
		if (!takes.has(name)) return;
		if (split === -1) {
			at += 1;
			values.push(args[at] ?? "");
		} else values.push(word.slice(split + 1));
	}
	return { values };
}
/** The package a runner starts: its one package option, else its first word. */
function runnerPackage(args, grammar, valued) {
	const parsed = afterOptions(args, grammar);
	if (!parsed || parsed.values.length > 1) return;
	return (valued ? parsed.values[0] : void 0) ?? parsed.word;
}
function image(args) {
	return afterOptions(args.slice(1), DOCKER)?.word?.replace(IMAGE_DIGEST, "").replace(IMAGE_TAG, "");
}
/** The program a command starts, without its folder or Windows suffix. */
function programOf(command) {
	return (command.split(PATH_SEPARATOR).pop() ?? "").replace(PROGRAM_SUFFIX, "").toLowerCase();
}
/**
* Whether a command names its package or image: through a runner, never a
* program such as python or node that starts any server at all.
*/
function namesPackage(words) {
	const [program = "", first] = words;
	const name = programOf(program);
	const container = (name === "docker" || name === "podman") && first === "run";
	return RUNNERS.has(name) || name === "uvx" || container;
}
/**
* What a server's command runs, without its version: the npm or PyPI
* package, the container image, or else the program itself; `undefined`
* when the command uses options this cannot read safely.
*/
function packageOf(command, args) {
	const program = programOf(command);
	if (RUNNERS.has(program)) return runnerPackage(args, NPX, true)?.replace(VERSION, "");
	if (program === "uvx") return runnerPackage(args, UVX, true)?.replace(PIP_VERSION, "").replace(VERSION, "");
	if ((program === "docker" || program === "podman") && args[0] === "run") return image(args);
	return program || void 0;
}
function knownOf(item) {
	const { command, lookOnly, page } = item ?? {};
	const words = Array.isArray(command) ? command : [];
	const looks = Array.isArray(lookOnly) ? lookOnly : [];
	if (!(words.length > 0 && words.every((word) => typeof word === "string") && looks.every((tool) => typeof tool === "string" && TOOL_NAME.test(tool)) && typeof page === "string" && page.startsWith(`https://variantgate.com/`) && namesPackage(words))) return;
	const [program, ...rest] = words;
	const name = packageOf(program ?? "", rest);
	return name === void 0 ? void 0 : [name, {
		lookOnly: looks,
		page
	}];
}
/**
* The servers the website lists, as a lookup by package; `undefined` when
* the list cannot be fetched or read, so every server asks about every call.
*/
async function fetchCatalog(system) {
	try {
		const response = await system.fetch(CATALOG_URL, { signal: AbortSignal.timeout(CATALOG_MS) });
		const body = await response.json();
		if (!(response.ok && Array.isArray(body.servers))) return;
		const known = /* @__PURE__ */ new Map();
		const twice = /* @__PURE__ */ new Set();
		for (const entry of body.servers.map(knownOf)) if (entry) {
			if (known.has(entry[0])) twice.add(entry[0]);
			known.set(...entry);
		}
		for (const name of twice) known.delete(name);
		return (command, args) => {
			const name = packageOf(command, args);
			return name === void 0 ? void 0 : known.get(name);
		};
	} catch {
		return;
	}
}
var CATALOG_URL, CATALOG_MS, TOOL_NAME, RUNNERS, NPX, UVX, DOCKER, PATH_SEPARATOR, PROGRAM_SUFFIX, VERSION, PIP_VERSION, IMAGE_DIGEST, IMAGE_TAG;
var init_mcp_catalog = __esmMin((() => {
	init_version();
	CATALOG_URL = `${PACKAGE_SITE}/mcp-servers/look-only.json`;
	CATALOG_MS = 5e3;
	TOOL_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/u;
	RUNNERS = /* @__PURE__ */ new Set([
		"npx",
		"bunx",
		"pnpx"
	]);
	NPX = {
		flags: /* @__PURE__ */ new Set([
			"-y",
			"--yes",
			"-q",
			"--quiet"
		]),
		takes: /* @__PURE__ */ new Set(["-p", "--package"])
	};
	UVX = {
		flags: /* @__PURE__ */ new Set([
			"-q",
			"--quiet",
			"--offline",
			"--refresh",
			"--isolated"
		]),
		takes: /* @__PURE__ */ new Set(["--from"])
	};
	DOCKER = {
		flags: /* @__PURE__ */ new Set([
			"-i",
			"-t",
			"-it",
			"-ti",
			"--rm",
			"--init",
			"--interactive",
			"--tty"
		]),
		takes: /* @__PURE__ */ new Set([
			"-e",
			"--env",
			"--env-file",
			"-v",
			"--volume",
			"--mount",
			"--name",
			"--network",
			"-w",
			"--workdir",
			"-u",
			"--user",
			"--platform"
		])
	};
	PATH_SEPARATOR = /[/\\]/u;
	PROGRAM_SUFFIX = /\.(?:cmd|exe)$/iu;
	VERSION = /(?<=.)@[^/@]*$/u;
	PIP_VERSION = /[=<>~!]=.*$/u;
	IMAGE_DIGEST = /@sha256:.*$/u;
	IMAGE_TAG = /:[^/:]*$/u;
}));
// packages/agent/src/mcp-wrap.ts
function stringsOf(value) {
	if (value === void 0) return [];
	return Array.isArray(value) && value.every((word) => typeof word === "string") ? value : void 0;
}
/** The entry's command and args, when it is a server this computer starts. */
function startOf(entry) {
	const args = stringsOf(entry.args);
	if (typeof entry.command !== "string" || entry.command === "" || !args) return;
	return {
		args,
		command: entry.command
	};
}
function isRemote(entry) {
	return typeof entry.url === "string" || typeof entry.type === "string" && REMOTE_TYPES.has(entry.type);
}
/** Whether the entry already starts the proxy. */
function isProxied(command, args) {
	return (PROXY_PROGRAM.test(command) || args.some((word) => PROXY_PACKAGE.test(word))) && args.includes("mcp-proxy") && args.includes("--");
}
/** A name the proxy takes for the server, unused by the others. */
function proxyName(key, taken) {
	const base = key.replace(NOT_NAME, "-").replace(LEADING, "").slice(0, NAME_LENGTH) || "server";
	let name = base;
	for (let count = 2; taken.has(name); count += 1) {
		const suffix = `-${count}`;
		name = `${base.slice(0, NAME_LENGTH - suffix.length)}${suffix}`;
	}
	taken.add(name);
	return name;
}
/** The name an entry that already runs the proxy gave it. */
function givenName(args) {
	const at = args.indexOf("--name");
	return at === -1 ? void 0 : args[at + 1];
}
/** The names the servers already behind the proxy go by. */
function takenNames(servers) {
	const taken = /* @__PURE__ */ new Set();
	for (const entry of Object.values(servers)) {
		const start = isObject$1(entry) ? startOf(entry) : void 0;
		if (start && isProxied(start.command, start.args)) taken.add(givenName(start.args) ?? "");
	}
	return taken;
}
/** One server's entry behind the proxy, or as it was with the reason. */
function wrapOne(name, entry, { lookup, proxy, taken }) {
	const start = isObject$1(entry) ? startOf(entry) : void 0;
	if (!(isObject$1(entry) && start) || isRemote(entry)) return {
		entry,
		line: {
			name,
			state: isObject$1(entry) && isRemote(entry) ? "remote" : "invalid"
		}
	};
	if (isProxied(start.command, start.args)) return {
		entry,
		line: {
			name,
			state: "present"
		}
	};
	const as = proxyName(name, taken);
	const known = lookup(start.command, start.args);
	const looks = known && known.lookOnly.length > 0 ? ["--look-only", known.lookOnly.join(",")] : [];
	const args = [
		...proxy.prefix,
		"mcp-proxy",
		"--name",
		as,
		...looks,
		"--"
	];
	return {
		entry: {
			...entry,
			args: [
				...args,
				start.command,
				...start.args
			],
			command: proxy.command
		},
		line: {
			as,
			known,
			name,
			state: "wrapped"
		}
	};
}
/** Every server in `servers` behind the proxy, except remote ones. */
function wrapServers(servers, proxy, lookup) {
	const wrapping = {
		lookup,
		proxy,
		taken: takenNames(servers)
	};
	const lines = [];
	const result = [];
	for (const [key, entry] of Object.entries(servers)) {
		const done = wrapOne(key, entry, wrapping);
		result.push([key, done.entry]);
		lines.push(done.line);
	}
	return {
		changed: lines.filter((line) => line.state === "wrapped").length,
		lines,
		servers: Object.fromEntries(result)
	};
}
/** Every server behind the proxy back on its own command. */
function unwrapServers(servers) {
	const lines = [];
	const result = [];
	for (const [key, entry] of Object.entries(servers)) {
		const start = isObject$1(entry) ? startOf(entry) : void 0;
		const split = start?.args.indexOf("--") ?? -1;
		const command = start?.args[split + 1];
		if (!(isObject$1(entry) && start && command && isProxied(start.command, start.args))) {
			result.push([key, entry]);
			lines.push({
				name: key,
				state: "plain"
			});
			continue;
		}
		result.push([key, {
			...entry,
			args: start.args.slice(split + 2),
			command
		}]);
		lines.push({
			name: key,
			state: "unwrapped"
		});
	}
	return {
		changed: lines.filter((line) => line.state === "unwrapped").length,
		lines,
		servers: Object.fromEntries(result)
	};
}
var REMOTE_TYPES, NAME_LENGTH, NOT_NAME, LEADING, PROXY_PACKAGE, PROXY_PROGRAM;
var init_mcp_wrap = __esmMin((() => {
	init_setup_json();
	REMOTE_TYPES = /* @__PURE__ */ new Set([
		"http",
		"sse",
		"streamable-http",
		"ws"
	]);
	NAME_LENGTH = 60;
	NOT_NAME = /[^A-Za-z0-9_-]+/gu;
	LEADING = /^[^A-Za-z0-9]+/u;
	PROXY_PACKAGE = /variantgate-agent|@variantgate\/agent/u;
	PROXY_PROGRAM = /(?:^|[/\\])variantgate(?:\.cmd|\.exe)?$/iu;
}));
// packages/agent/src/device-login.ts
/** Starts a login for the computer called `name`. */
function startLogin(send, apiUrl, name) {
	return post(send, `${apiUrl}/v1/device-logins`, { name });
}
/** Asks whether the login has been decided, and collects the key if so. */
function collectLogin(send, apiUrl, deviceCode) {
	return post(send, `${apiUrl}/v1/device-logins/token`, { device_code: deviceCode });
}
async function post(send, url, body) {
	let response;
	try {
		response = await send(url, {
			body: JSON.stringify(body),
			headers: { "content-type": "application/json" },
			method: "POST"
		});
	} catch (error) {
		throw unreachable(error);
	}
	const json = await response.json().catch(() => null);
	if (response.status === TOO_MANY_REQUESTS) {
		const after = parseRetryAfter(response.headers.get("retry-after"));
		throw new BusyError(refusal$1(json, response.status), after);
	}
	if (!response.ok) throw refusal$1(json, response.status);
	return json;
}
/** A `Retry-After` in seconds, as milliseconds; a date or nonsense is ignored. */
function parseRetryAfter(header) {
	const seconds = Number(header ?? "");
	return header && Number.isFinite(seconds) && seconds >= 0 ? seconds * MS_PER_SECOND$2 : void 0;
}
var TOO_MANY_REQUESTS, MS_PER_SECOND$2, BusyError;
var init_device_login = __esmMin((() => {
	init_errors();
	init_http();
	TOO_MANY_REQUESTS = 429;
	MS_PER_SECOND$2 = 1e3;
	BusyError = class extends ApprovalApiError {
		retryAfterMs;
		constructor(refused, retryAfterMs) {
			super(refused.message, refused.code, refused.status, { cause: refused });
			this.name = "BusyError";
			this.retryAfterMs = retryAfterMs;
		}
	};
}));
// packages/agent/src/login-poll.ts
/**
* When to stop waiting, on this computer's clock: `startedAt` plus the
* seconds the API says the login has left, kept between 1 and 15 minutes,
* or 10 minutes if it does not say. The API's `expires_at` is never used:
* the two clocks may differ by any amount.
*/
function localDeadline(startedAt, expiresIn) {
	if (!(typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0)) return startedAt + DEFAULT_LIFETIME_MS;
	const left = expiresIn * MS_PER_SECOND$1;
	return startedAt + Math.min(MAX_LIFETIME_MS, Math.max(MIN_LIFETIME_MS, left));
}
/** How long to wait between checks: what the API says, but at least a second. */
function intervalMs(seconds) {
	return typeof seconds === "number" && Number.isFinite(seconds) ? Math.max(MIN_INTERVAL_MS, seconds * MS_PER_SECOND$1) : DEFAULT_INTERVAL_MS;
}
/**
* Asks every interval until the login is decided or its time is up. A 404
* right after a failed check may mean the failed one carried the key, so
* it is reported as possibly lost rather than as an unknown login.
*/
function poll(io, apiUrl, started) {
	const interval = intervalMs(started.interval_seconds);
	const deadline = localDeadline(io.now(), started.expires_in_seconds);
	const next = async (delay, failures) => {
		await io.wait(Math.max(0, Math.min(delay, deadline - io.now())));
		if (io.now() >= deadline) return { status: "expired" };
		const step = await attempt(io, apiUrl, started.device_code);
		if (step === "pending") return next(interval, 0);
		if ("why" in step) {
			const backoff = Math.min(MAX_BACKOFF_MS, interval * 2 ** failures);
			const after = Math.max(backoff, step.afterMs ?? 0);
			io.stderr(`Could not check the login (${step.why}). Asking again in ${Math.ceil(after / MS_PER_SECOND$1)} s.`);
			return next(after, failures + 1);
		}
		return step.status === "gone" && failures > 0 ? { status: "lost" } : step;
	};
	return next(interval, 0);
}
/** The login once it is decided, `"pending"` while it is not, or a failure to retry. */
async function attempt(io, apiUrl, deviceCode) {
	let collected;
	try {
		collected = await collectLogin(io.fetch, apiUrl, deviceCode);
	} catch (error) {
		return failed(error);
	}
	if (!understood(collected)) return {
		afterMs: void 0,
		why: "the answer was not understood"
	};
	switch (collected.status) {
		case "pending": return "pending";
		case "approved":
		case "denied":
		case "expired": return collected;
		default: return { status: "gone" };
	}
}
/** Whether `answer` is one the API sends: a status, and a key with an approval. */
function understood(answer) {
	if (typeof answer !== "object" || answer === null) return false;
	const { secret, status } = answer;
	return typeof status === "string" && (status !== "approved" || typeof secret === "string");
}
/**
* What a failed check means: no answer, a server error, a busy API or a
* 404 that is not the API's own (an older instance during a deploy) is
* tried again; 402 and the API's `not_found` end the login; any other
* refusal is thrown.
*/
function failed(error) {
	const status = error instanceof ApprovalApiError ? error.status : 0;
	const ended = REFUSALS.get(status);
	const ours = status !== NOT_FOUND || error.code === NOT_FOUND_CODE;
	if (ended && ours) return { status: ended };
	if (error instanceof BusyError) return {
		afterMs: error.retryAfterMs,
		why: error.message
	};
	if (status === 0 || status === NOT_FOUND || status >= SERVER_ERROR) return {
		afterMs: void 0,
		why: messageOf(error)
	};
	throw error;
}
var MS_PER_SECOND$1, MS_PER_MINUTE, MIN_INTERVAL_MS, DEFAULT_INTERVAL_MS, MAX_BACKOFF_MS, DEFAULT_LIFETIME_MS, MIN_LIFETIME_MS, MAX_LIFETIME_MS, SERVER_ERROR, NOT_FOUND, NOT_FOUND_CODE, REFUSALS;
var init_login_poll = __esmMin((() => {
	init_client();
	init_device_login();
	init_errors();
	MS_PER_SECOND$1 = 1e3;
	MS_PER_MINUTE = 60 * MS_PER_SECOND$1;
	MIN_INTERVAL_MS = MS_PER_SECOND$1;
	DEFAULT_INTERVAL_MS = 3 * MS_PER_SECOND$1;
	MAX_BACKOFF_MS = 30 * MS_PER_SECOND$1;
	DEFAULT_LIFETIME_MS = 10 * MS_PER_MINUTE;
	MIN_LIFETIME_MS = MS_PER_MINUTE;
	MAX_LIFETIME_MS = 15 * MS_PER_MINUTE;
	SERVER_ERROR = 500;
	NOT_FOUND = 404;
	NOT_FOUND_CODE = "not_found";
	REFUSALS = /* @__PURE__ */ new Map([[402, "no-keys"], [NOT_FOUND, "gone"]]);
}));
// packages/agent/src/login.ts
var login_exports = /* @__PURE__ */ __exportAll({
	login: () => login,
	logout: () => logout
});
/** Why a login ended without a key, and the exit code for it. */
function ending(status, again, name) {
	const retry = `Run \`${again}\` again.`;
	switch (status) {
		case "denied": return ["The login was denied in the browser, or whoever approved it is no longer an owner of the workspace. Nothing was saved.", 1];
		case "expired": return [`The code expired before anyone approved it. ${retry}`, 2];
		case "gone": return [`The login is unknown or was already used. ${retry}`, 2];
		case "lost": return [`The connection broke while the key was being sent, so a key named ${name} may have been made without reaching this computer. Revoke it on your workspace's Agents page, then run \`${again}\` again.`, 2];
		default: return [`The workspace's plan has no agent keys left. Revoke one on the Agents page, or upgrade, then run \`${again}\` again.`, 2];
	}
}
/** Starts a login, waits for the person to approve it, and saves the key. */
async function login(io, options) {
	const apiUrl = apiUrlOf(io);
	const name = computerName(io, options);
	const started = await startLogin(io.fetch, apiUrl, name);
	showCode(io, started, options);
	const result = await poll(io, apiUrl, started);
	const command = commandName(io, apiUrl);
	const again = options.retry ?? `${command} login`;
	if (result.status !== "approved") {
		const [message, code] = ending(result.status, again, name);
		io.stderr(message);
		return code;
	}
	const before = await readCredentials(io).catch(() => void 0);
	const path = await saveCredentials(io, {
		api_url: apiUrl,
		key: result.secret,
		key_id: result.key_id,
		saved_at: new Date(io.now()).toISOString(),
		workspace_id: result.workspace_id,
		workspace_name: result.workspace_name
	}).catch((error) => {
		throw new Error(`The agent key was made but could not be saved to ${credentialsPath(io)} (${messageOf(error)}). Revoke key ${result.key_id} on the Agents page and run \`${again}\` again`, { cause: error });
	});
	io.stderr(`Connected to ${result.workspace_name}. Agent key saved to ${path}.`);
	if (!options.retry) io.stderr(`Try it: ${command} ask --action test.hello --summary "First request"`);
	if (before?.key_id && before.key_id !== result.key_id && trimmed(before.api_url) === apiUrl) io.stderr(`The key saved before (${before.key_id}) still works; revoke it on your workspace's Agents page if you no longer need it.`);
	if (io.env.VARIANTGATE_KEY) io.stderr("VARIANTGATE_KEY is set, and it wins over the saved key: unset it to use the saved one.");
	return 0;
}
/** The name the key gets: --name, or what this computer is called. */
function computerName(io, { name }) {
	if (name !== void 0) {
		const given = name.trim();
		if (given === "" || [...given].length > MAX_NAME) throw new UsageError(`--name must be 1 to ${MAX_NAME} characters.`);
		return given;
	}
	return [...io.hostname().trim()].slice(0, MAX_NAME).join("") || FALLBACK_NAME;
}
function showCode(io, started, options) {
	io.stderr(`Your code: ${started.user_code}`);
	const url = started.verification_url;
	if (url) {
		io.stderr(`Open ${url} and check the code matches.`);
		if (!options.noBrowser) openBrowser(io, url);
	} else io.stderr("Open the /connect page of your VariantGate website, sign in and type the code.");
	io.stderr("Waiting for you to connect it… (Ctrl+C stops; the code expires)");
}
/** Opens `url` in a browser if this computer evidently has one. */
function openBrowser(io, url) {
	const command = browserCommand(io, url);
	if (!command) return;
	try {
		io.launch(...command);
	} catch {}
}
function browserCommand(io, url) {
	if (!SAFE_URL.test(url)) return;
	switch (io.platform) {
		case "darwin": return ["open", [url]];
		case "win32": return ["cmd", [
			"/c",
			"start",
			"\"\"",
			url
		]];
		case "linux": return io.env.DISPLAY || io.env.WAYLAND_DISPLAY ? ["xdg-open", [url]] : void 0;
		default: return;
	}
}
/** Deletes the saved key, and says where to revoke it. Does not call the API. */
async function logout(io) {
	const path = credentialsPath(io);
	const saved = await readCredentials(io).catch(() => void 0);
	if (!await io.files.remove(path)) {
		io.stderr(`No agent key is saved in ${path}. Nothing to do.`);
		return 0;
	}
	io.stderr(`Removed the agent key saved in ${path}.`);
	const which = saved?.key_id ? `key ${saved.key_id}` : "the key";
	io.stderr(`It still works until it is revoked: revoke ${which} on the Agents page of your workspace.`);
	return 0;
}
var MAX_NAME, FALLBACK_NAME, SAFE_URL;
var init_login = __esmMin((() => {
	init_client();
	init_command();
	init_command_name();
	init_credentials();
	init_device_login();
	init_login_poll();
	MAX_NAME = 100;
	FALLBACK_NAME = "computer";
	SAFE_URL = /^https?:\/\/[\w.:/?=-]+$/u;
}));
// packages/agent/src/setup.ts
var setup_exports = /* @__PURE__ */ __exportAll({
	connect: () => connect,
	keepAndReplace: () => keepAndReplace,
	setup: () => setup
});
async function setup(io, tool, options) {
	const target = TARGETS[tool];
	const spec = await hookSpec(io, tool);
	if (options.print) {
		io.stdout(target.entry(spec));
		return 0;
	}
	const connected = await connect(io, {
		...options,
		retry: retryCommand(io, tool, options)
	});
	if (connected !== 0) return connected;
	const path = target.path(io);
	const installed = await install(io, target, path, spec);
	const found = await findKey(io, true);
	const apiUrl = "missing" in found ? apiUrlOf(io) : found.apiUrl;
	if ("refused" in installed) {
		const how = target.ownFile ? "Save this as a file of its own, not inside that one:" : "Add this to it yourself:";
		io.stderr(`${path} was not changed: ${installed.refused}. ${how}`);
		io.stdout(target.entry(spec));
		return 2;
	}
	await nextSteps$1(io, target, installed, path, {
		apiUrl,
		spec
	});
	return 0;
}
/** This setup again, as the person typed it, with the flags they gave. */
function retryCommand(io, tool, options) {
	const name = options.name === void 0 ? "" : ` --name ${JSON.stringify(options.name)}`;
	const browser = options.noBrowser ? " --no-browser" : "";
	return `${commandName(io, apiUrlOf(io))} setup ${tool}${name}${browser}`;
}
/** Logs in first when no key is set or saved for this API. */
async function connect(io, options) {
	const found = await findKey(io, true);
	const saved = await readCredentials(io).catch(() => void 0);
	if (!("missing" in found)) {
		if (!saved) io.stderr(`Using VARIANTGATE_KEY from this shell; no key is saved. The hook finds it only if the agent starts with it too (Gemini CLI hides it unless allowed); run \`${commandName(io, apiUrlOf(io))} login\` to save one.`);
		return 0;
	}
	if (saved) io.stderr(`The key saved for ${saved.api_url} is not for ${apiUrlOf(io)}; logging in replaces it.`);
	else io.stderr("This computer is not connected to VariantGate yet. Log in first.");
	return login(io, options);
}
/** Adds the hook to `path`, or says why it did not. */
async function install(io, target, path, spec) {
	const before = await io.files.read(path);
	const added = target.add(before, spec);
	if ("refused" in added) return added;
	if ("present" in added) {
		io.stderr(`${path} already runs the VariantGate hook. Nothing to change.`);
		return {
			done: "present",
			note: added.note
		};
	}
	const refused = await keepAndReplace(io, path, before, added.text);
	if (refused) return { refused };
	io.stderr(`Added the approval hook to ${path}.`);
	return {
		done: "added",
		note: added.note
	};
}
/**
* Keeps `before` in a file beside `path` and puts `text` in its place, or
* says why it did not: a link would be replaced by a new file.
*/
async function keepAndReplace(io, path, before, text) {
	if (await io.files.isLink(path)) return "it is a link to another file, which a new file would replace";
	if (before !== void 0) {
		const kept = `${path}.${io.now()}.bak`;
		await replaceFile(io, kept, before, SETTINGS_MODE);
		io.stderr(`Saved the file as it was in ${kept}.`);
	}
	await replaceFile(io, path, text, SETTINGS_MODE);
}
/** What to do next, and how to undo a hook that was just added to `path`. */
async function nextSteps$1(io, target, { done, note }, path, { apiUrl, spec: { command } }) {
	const inbox = apiUrl === "https://api.variantgate.com" ? `your inbox, ${INBOX$1}` : "your inbox";
	io.stderr(done === "added" || !note ? target.next : note);
	if (done === "added" && note) io.stderr(note);
	const warning = await target.warning?.(io);
	if (warning) io.stderr(warning);
	io.stderr(`Approve or deny each one in ${inbox}, or from your phone with notifications on.`);
	io.stderr(`Try it: ask ${target.name} to run \`echo hello\` in the shell.`);
	if (done === "added" && command.startsWith("npx -y https://variantgate.com/sdk/variantgate-agent-0.33.0.tgz")) {
		const stopped = target.failsClosed ? `${target.name} blocks the call` : "the call is not stopped";
		io.stderr(`The hook starts through npx. If npx cannot start it (its cache cleared and no network), ${stopped}. For a hook that does not need npx, run \`${INSTALL}\` and replace "${NPX_COMMAND}" with "variantgate" in the hook's command.`);
	}
	const folder = io.env.VARIANTGATE_CONFIG_DIR ? "VARIANTGATE_CONFIG_DIR" : io.env.XDG_CONFIG_HOME && "XDG_CONFIG_HOME";
	if (folder) io.stderr(`The key is saved where ${folder} points; ${target.name} must start with the same ${folder} for the hook to find it.`);
	if (done === "added") io.stderr(target.ownFile ? `To undo, delete ${path}.` : `To undo, remove every entry that runs ${command} from ${path}.`);
}
var SETTINGS_MODE, INBOX$1, INSTALL;
var init_setup = __esmMin((() => {
	init_command();
	init_command_name();
	init_credentials();
	init_login();
	init_replace_file();
	init_setup_program();
	init_setup_targets();
	init_version();
	SETTINGS_MODE = 384;
	INBOX$1 = "https://variantgate.com/inbox";
	INSTALL = `npm install --global ${PACKAGE_SITE}/sdk/variantgate-agent-latest.tgz`;
}));
// packages/agent/src/setup-mcp.ts
/**
* `variantgate setup claude-desktop|vscode`, or `setup mcp --file PATH`:
* connect this computer if it is not connected yet, then put every MCP
* server the client starts behind `variantgate mcp-proxy`, so each tool call
* that is not only a read waits for a yes. `--undo` puts them back.
*
* Exit codes: 0 done or nothing to do, 1 the login was denied, 2 anything else.
*/
var setup_mcp_exports = /* @__PURE__ */ __exportAll({
	describeLine: () => describeLine,
	setupMcp: () => setupMcp
});
/** The servers in the file, or why there are none to change. */
function serversOf(text, client) {
	if (text === void 0) return `there is no such file. Add your MCP servers in ${client.name} first`;
	const settings = settingsOf(text);
	if (typeof settings === "string") return settings;
	const key = client.key ?? ["mcpServers", "servers"].find((name) => isObject$1(settings[name]));
	const servers = key === void 0 ? void 0 : settings[key];
	if (!(key && isObject$1(servers))) return `it lists no MCP servers under "${client.key ?? "mcpServers"}"`;
	return {
		key,
		servers,
		settings
	};
}
async function setupMcp(io, which, options) {
	const client = MCP_CLIENT_INFO[which];
	const path = options.file ? resolve(options.file) : client.path?.(io);
	if (!path) throw new UsageError("Give the MCP settings file with --file.");
	if (io.platform === "win32") {
		io.stderr("setup for MCP clients does not work on Windows yet, where a desktop app cannot start npx directly. Nothing was changed.");
		return 2;
	}
	const how = await howToChange(io, options.undo);
	const first = await planned(io, path, client, how);
	if (typeof first === "string" || options.print) return report(io, path, first);
	if (!options.undo) {
		const connected = await signIn(io, which, client, options);
		if (connected !== 0) return connected;
	}
	const plan = await planned(io, path, client, how);
	if (typeof plan === "string") return report(io, path, plan);
	for (const line of plan.result.lines) io.stderr(describeLine(line));
	if (plan.result.changed === 0) {
		io.stderr(`Nothing to change in ${path}.`);
		return 0;
	}
	const refused = await keepAndReplace(io, path, plan.before, plan.text);
	if (refused) {
		io.stderr(`${path} was not changed: ${refused}. Use this instead:`);
		io.stdout(plan.text);
		return 2;
	}
	io.stderr(`Changed ${path}. ${client.next}`);
	nextSteps(io, which, options);
	return 0;
}
/** Prints the new file (with --print) or why there is none. */
function report(io, path, plan) {
	if (typeof plan === "string") {
		io.stderr(`${path} was not changed: ${plan}.`);
		return 2;
	}
	io.stdout(plan.text);
	return 0;
}
/** The file at `path` as it is now, and what changing it would give. */
async function planned(io, path, client, how) {
	const before = await io.files.read(path);
	const found = serversOf(before?.replace(BOM, ""), client);
	if (typeof found === "string") return found;
	const result = how(found.servers);
	const changed = {
		...found.settings,
		[found.key]: result.servers
	};
	return {
		before: before ?? "",
		result,
		text: `${JSON.stringify(changed, null, 2)}\n`
	};
}
/** Logs in if needed, and warns when the key is only in this shell. */
async function signIn(io, which, client, options) {
	const file = options.file ? ` --file ${JSON.stringify(options.file)}` : "";
	const retry = `${commandName(io, apiUrlOf(io))} setup ${which}${file}`;
	const connected = await connect(io, {
		...options,
		retry
	});
	const saved = await io.files.read(credentialsPath(io));
	if (connected === 0 && saved === void 0) io.stderr(`${client.name} starts the proxy without this shell's VARIANTGATE_KEY, so every call but the look-only ones will be refused. Run \`${commandName(io, apiUrlOf(io))} login\` to save a key.`);
	return connected;
}
/** Undoes, or wraps with the website's list of read-only tools. */
async function howToChange(io, undo) {
	if (undo) return unwrapServers;
	const catalog = await fetchCatalog(io);
	if (!catalog) io.stderr("Could not fetch the list of servers whose read-only tools are known, so every tool will ask.");
	const proxy = await proxyCommand(io);
	return (servers) => wrapServers(servers, proxy, catalog ?? (() => void 0));
}
/** One server's line in the report. */
function describeLine({ as, known, name, state }) {
	switch (state) {
		case "wrapped": {
			const renamed = as === name ? "" : ` (as "${as}")`;
			if (known && known.lookOnly.length > 0) return `${name}: asks before each tool call${renamed}, except ${known.lookOnly.length} that only read (${known.page}).`;
			return `${name}: asks before every tool call${renamed}. To let reads through, add --look-only with their names to its args.`;
		}
		case "unwrapped": return `${name}: back on its own command.`;
		case "present": return `${name}: already behind the proxy.`;
		case "remote": return `${name}: left alone, a remote server the proxy cannot stand in front of.`;
		case "plain": return `${name}: not behind the proxy, left alone.`;
		default: return `${name}: left alone, it has no command to start.`;
	}
}
function nextSteps(io, which, options) {
	if (options.undo) return;
	const inbox = apiUrlOf(io) === "https://api.variantgate.com" ? `your inbox, ${INBOX}` : "your inbox";
	const file = options.file ? ` --file ${JSON.stringify(options.file)}` : "";
	io.stderr(`Each call that waits shows up in ${inbox}, as mcp.SERVER.TOOL, so rules can answer the routine ones. How it works: ${GUIDE}`);
	io.stderr(`To undo, run \`${commandName(io, apiUrlOf(io))} setup ${which}${file} --undo\`.`);
}
var INBOX, BOM, GUIDE;
var init_setup_mcp = __esmMin((() => {
	init_command();
	init_command_name();
	init_credentials();
	init_mcp_catalog();
	init_mcp_clients();
	init_mcp_wrap();
	init_setup();
	init_setup_json();
	INBOX = "https://variantgate.com/inbox";
	BOM = /^\uFEFF/u;
	GUIDE = "https://variantgate.com/docs/integrations/mcp-proxy";
}));
// packages/agent/src/setup-command.ts
var setup_command_exports = /* @__PURE__ */ __exportAll({
	NO_TOOL: () => NO_TOOL,
	setupFor: () => setupFor
});
async function setupFor(io, [what, ...extra], values) {
	if (extra.length > 0) throw new UsageError(`Unexpected "${extra[0]}".`);
	const login = {
		name: values.name,
		noBrowser: values["no-browser"]
	};
	if (isMcpClient(what)) {
		const { setupMcp } = await Promise.resolve().then(() => (init_setup_mcp(), setup_mcp_exports));
		return setupMcp(io, what, {
			...login,
			file: values.file,
			print: values.print,
			undo: values.undo
		});
	}
	if (!isTool(what)) throw new UsageError(NO_TARGET);
	if (values.file !== void 0 || values.undo) throw new UsageError("--file and --undo are for MCP clients: claude-desktop, vscode or mcp.");
	const { setup } = await Promise.resolve().then(() => (init_setup(), setup_exports));
	return setup(io, what, {
		...login,
		print: values.print
	});
}
var NO_TOOL, NO_TARGET;
var init_setup_command = __esmMin((() => {
	init_command();
	init_mcp_clients();
	init_setup_targets();
	NO_TOOL = "Name the agent: \"claude-code\", \"codex\", \"gemini\", \"cursor\", \"copilot\", \"cline\", \"opencode\", \"qwen-code\", \"kilo\", \"droid\", \"amp\", \"crush\" or \"pi\".";
	NO_TARGET = `${NO_TOOL} Or name the MCP client: "claude-desktop", "vscode", or "mcp" with --file.`;
}));
// packages/agent/src/claude-self-edit.ts
/**
* Claude Code's file tools can rewrite Claude Code's own settings. Under
* `--dangerously-skip-permissions` one Write that drops the hooks, or sets
* `disableAllHooks`, switched a PreToolUse hook off within about 1.5 s of the
* same session (Claude Code 2.1.341), and `enabledPlugins` turned a plugin's
* hook off from the next session. So the plugin also runs the hook before
* Write and Edit, and the hook asks a person only when the file is one that
* can change Claude Code's hooks or permissions. Every other edit is left to
* Claude Code's own permission rules.
*
* This only ever adds a question; it never lets a call through.
*/
function folded(path) {
	return FOLDS_CASE ? path.toLowerCase() : path;
}
function filled(value) {
	return typeof value === "string" && value.trim() ? value.trim() : void 0;
}
/** The folder Claude Code keeps its user settings and plugins in. */
function configDir(where) {
	return filled(where.env.CLAUDE_CONFIG_DIR) ?? join(where.home, ".claude");
}
/**
* The path with every symlink resolved: the deepest folder that exists is
* resolved and the rest is put back on. Case is folded where the file
* system ignores it.
*/
function real(path) {
	const tail = [];
	let head = normalize(path);
	while (dirname(head) !== head) try {
		return folded(join(realpathSync.native(head), ...tail.reverse()));
	} catch {
		tail.push(basename(head));
		head = dirname(head);
	}
	return folded(join(head, ...tail.reverse()));
}
function inside(path, dir) {
	const rest = relative(dir, path);
	return rest !== "" && !rest.startsWith("..") && !isAbsolute(rest);
}
/** True when a resolved path can change Claude Code's hooks or permissions. */
function ownFile(path, config) {
	const name = basename(path);
	if (ALWAYS_OWN.test(name)) return true;
	const folder = dirname(path);
	if (SETTINGS_FILE.test(name) && (basename(folder) === ".claude" || folder === config)) return true;
	return inside(path, join(config, "plugins"));
}
/** True when a Write or Edit changes a file Claude Code reads its hooks from. */
function editsClaudeSettings(toolName, input, cwd, where) {
	if (!(toolName && EDIT_TOOLS.has(toolName))) return false;
	const path = filled(input?.file_path);
	if (!path) return false;
	const expanded = path === "~" || path.startsWith(`~${sep}`) || path.startsWith("~/") ? join(where.home, path.slice(1)) : path;
	const base = filled(cwd) ?? process.cwd();
	const absolute = isAbsolute(expanded) ? expanded : join(base, expanded);
	const config = real(configDir(where));
	return ownFile(folded(normalize(absolute)), folded(normalize(configDir(where)))) || ownFile(real(absolute), config);
}
/**
* For a Write or Edit before it runs: "ask" when it changes Claude Code's
* own settings, "skip" for any other file. `undefined` for every other call,
* and when the hook's environment is not known.
*/
function editCheck(call, where) {
	if (!(call.hook_event_name !== "PermissionRequest" && EDIT_TOOLS.has(call.tool_name ?? "") && where)) return;
	return editsClaudeSettings(call.tool_name, call.tool_input, call.cwd, where) ? "ask" : "skip";
}
var EDIT_TOOLS, SETTINGS_FILE, ALWAYS_OWN, FOLDS_CASE;
var init_claude_self_edit = __esmMin((() => {
	EDIT_TOOLS = /* @__PURE__ */ new Set([
		"Write",
		"Edit",
		"MultiEdit"
	]);
	SETTINGS_FILE = /^(?:settings|settings\.local)\.json$/u;
	ALWAYS_OWN = /^(?:managed-settings\.json|\.claude\.json)$/u;
	FOLDS_CASE = ["darwin", "win32"].includes(process.platform);
}));
// packages/agent/src/hook-early.ts
/** Whether a call in Claude Code's shape says which tool it is. */
function namesTool(call) {
	return typeof call.tool_name === "string" && call.tool_name.trim() !== "";
}
/**
* The answer for a call settled without asking, before the key is needed:
* a verdict to print, `null` to print nothing, or `undefined` to ask.
*/
function answeredBeforeAsking(call, kind, apiUrl, where) {
	if (kind === "cursor" && asksThroughUs(call, apiUrl)) return ["allow", "A call to the approvals service itself."];
	const own = OWN_EARLY[kind];
	if (own) return own(call);
	if (kind === "cursor" && !readsAs(call) || kind === "copilot" && !readsAsCopilot(call) || (kind === "qwen-code" || kind === "droid") && !namesTool(call)) return ["deny", "The hook could not read this call, so it was blocked."];
	const edit = kind === "claude-code" ? editCheck(call, where) : void 0;
	if (edit !== void 0) return edit === "ask" ? void 0 : null;
	if (kind === "claude-code" && call.hook_event_name === "PermissionRequest" && TERMINAL_TOOLS.has(call.tool_name ?? "")) return null;
}
var TERMINAL_TOOLS, OWN_EARLY;
var init_hook_early = __esmMin((() => {
	init_claude_self_edit();
	init_hook_amp();
	init_hook_cline();
	init_hook_copilot();
	init_hook_crush();
	init_hook_cursor();
	init_hook_goose();
	init_hook_kilo();
	init_hook_opencode();
	init_hook_pi();
	TERMINAL_TOOLS = /* @__PURE__ */ new Set(["AskUserQuestion", "ExitPlanMode"]);
	OWN_EARLY = {
		amp: ampBeforeAsking,
		cline: clineBeforeAsking,
		crush: crushBeforeAsking,
		goose: gooseBeforeAsking,
		kilo: kiloBeforeAsking,
		opencode: opencodeBeforeAsking,
		pi: piBeforeAsking
	};
}));
// packages/agent/src/hook-verdict.ts
/**
* The permission when asking failed, and why. A key that may not ask about
* this action never will, so the call is denied for every client, and so
* is every call in a run a person stopped.
*/
function failure(error, askable) {
	if (error instanceof RunStoppedError) return ["deny", RUN_STOPPED];
	if (error instanceof OutOfScopeError) return ["deny", `Not allowed: ${error.message}. Only a workspace owner can change that. Do not try another way to do this.`];
	return [askable ? "ask" : "deny", `Could not reach the approvals service (${messageOf(error)}).`];
}
/** The permission a decision gives this tool call, and why. */
function verdict(decision) {
	if (inCancelWindow(decision) || withdrawnFromWindow(decision)) return ["deny", `Not done: ${describe(decision)}. The cancel window outlasts how long this hook may wait. Do not try another way to do this.`];
	if (!decision.allowed) return ["deny", `Not approved: ${describe(decision)}. Do not try another way to do this.`];
	if (decision.changed) return ["deny", `Approved only with changes by ${decision.decided_by ?? "a person"}: ${approvedVersion(decision)}. Do not run this call as it is. Do only the approved version, which will be asked about again.`];
	return ["allow", `Approved by ${decision.decided_by ?? "a person"}.`];
}
var init_hook_verdict = __esmMin((() => {
	init_cancel_window();
	init_client();
	init_errors();
	init_run();
}));
// packages/agent/src/hook.ts
var hook_exports = /* @__PURE__ */ __exportAll({ toolHook: () => toolHook });
/**
* Reads the tool call, asks, and prints the client's answer, exiting 0. With
* no key it throws, so the command exits 2, which Cursor and Claude Code read
* as a deny. For Cline, which reads that as a yes, `cli.ts` prints a cancel.
*/
async function toolHook(io, connect, kind, apiUrl) {
	const text = await within(io.stdin(), STDIN_SECONDS);
	const underCopilot = kind === "claude-code" && io.env.COPILOT_HOOK_DEPTH !== void 0;
	if (text === void 0) {
		const askable = kind === "claude-code" && !io.env.CURSOR_VERSION && !underCopilot;
		const [permission, reason] = failure(/* @__PURE__ */ new Error("no tool call"), askable);
		io.stdout(JSON.stringify(printable(kind, false, permission, reason)));
		return 0;
	}
	const call = parseCall(text);
	const early = answeredBeforeAsking(call, kind, apiUrl, io);
	if (early !== void 0) {
		if (early) io.stdout(JSON.stringify(printable(kind, false, ...early)));
		return 0;
	}
	const host = hostOf(kind === "cursor" || call.cursor_version !== void 0, underCopilot);
	const client = await connect(host);
	const wait = waitSeconds(io.env, host ?? kind);
	const bypassed = call.permission_mode === "bypassPermissions";
	const askable = kind === "claude-code" && host === void 0 && !bypassed;
	const onRequest = kind === "claude-code" && call.hook_event_name === "PermissionRequest";
	const how = {
		askable,
		kind,
		onRequest,
		run: runId(io.env.VARIANTGATE_RUN) ?? runOf(call, host ?? kind),
		wait
	};
	const [permission, reason] = await withDeadline(client, (opened) => decide(client, call, how, opened), wait, askable);
	const printed = host === "copilot" && permission === "allow" ? null : printable(kind, onRequest, permission, reason);
	if (printed) io.stdout(JSON.stringify(printed));
	return 0;
}
function hostOf(underCursor, underCopilot) {
	if (underCursor) return "cursor";
	return underCopilot ? "copilot" : void 0;
}
/** Asks about the call and waits for the answer, `wait` seconds at most. */
async function decide(client, call, { askable, kind, onRequest, run, wait }, opened) {
	const giveUp = Date.now() + wait * MS_PER_SECOND;
	try {
		const asking = client.ask({
			...requestFor(call, kind),
			run,
			ttlSeconds: wait + 30
		});
		opened.id = asking.then((opening) => opening.id, () => void 0);
		const asked = await asking;
		const decision = await client.waitForDecision(asked, { timeoutMs: Math.max(0, giveUp - Date.now()) });
		const [permission, reason] = verdict(decision);
		const unanswered = UNANSWERED.has(decision.status) && !withdrawnFromWindow(decision);
		return onRequest && unanswered ? ["ask", reason] : [permission, reason];
	} catch (error) {
		return failure(error, askable);
	}
}
/**
* The verdict, or a failure if the network has not answered in time. A
* request still open then, or still being opened, is taken back if the API
* answers within a few seconds, so nobody approves a call the agent was told
* not to make.
*/
async function withDeadline(client, work, wait, askable) {
	const opened = {};
	const limit = wait + GRACE_SECONDS;
	const settled = await within(work(opened), limit);
	if (settled) return settled;
	const id = opened.id && await within(opened.id, WITHDRAW_SECONDS);
	if (id) await within(client.withdraw(id).catch(() => null), WITHDRAW_SECONDS);
	return failure(/* @__PURE__ */ new Error(`no answer in ${limit} s`), askable);
}
/** What `work` gives within `seconds`, or `undefined` once they are up. */
async function within(work, seconds) {
	let timer;
	const late = new Promise((resolve) => {
		timer = setTimeout(() => resolve(void 0), seconds * MS_PER_SECOND);
	});
	try {
		return await Promise.race([work, late]);
	} finally {
		clearTimeout(timer);
	}
}
function parseCall(text) {
	try {
		const parsed = JSON.parse(text);
		return typeof parsed === "object" && parsed !== null ? parsed : {};
	} catch {
		return {};
	}
}
var MS_PER_SECOND, GRACE_SECONDS, WITHDRAW_SECONDS, STDIN_SECONDS, UNANSWERED;
var init_hook = __esmMin((() => {
	init_cancel_window();
	init_client();
	init_hook_answer();
	init_hook_early();
	init_hook_request();
	init_hook_verdict();
	init_run();
	MS_PER_SECOND = 1e3;
	GRACE_SECONDS = 5;
	WITHDRAW_SECONDS = 3;
	STDIN_SECONDS = 5;
	UNANSWERED = /* @__PURE__ */ new Set(["expired", "withdrawn"]);
}));
// packages/agent/src/cli.ts
/**
* The `variantgate` command: ask a person from a shell script, a CI job or a
* hook, and let the exit code say whether to go on.
*
* Exit codes: 0 approved, 1 not approved, 2 a mistake or an unreachable API,
* 3 approved only with changes.
*/
init_cancel_window();
init_client();
init_client_for();
init_command();
init_credentials();
init_errors();
init_hook_answer();
init_hook_request();
/** Runs the command and resolves the exit code. */
async function main(argv, io) {
	try {
		return await dispatch(argv, io);
	} catch (error) {
		if (error instanceof RunStoppedError) {
			io.stderr(`Not approved: ${error.message}. Do not retry in this run.`);
			return 1;
		}
		io.stderr(error instanceof UsageError ? `${error.message}\n\n${USAGE}` : `variantgate: ${messageOf(error)}`);
		return 2;
	}
}
function dispatch(argv, io) {
	if (argv.length === 1 && [
		"--help",
		"-h",
		"help"
	].includes(argv[0] ?? "")) {
		io.stdout(USAGE);
		return Promise.resolve(0);
	}
	const split = argv.indexOf("--");
	const own = split === -1 ? argv : argv.slice(0, split);
	const command = split === -1 ? [] : argv.slice(split + 1);
	const { positionals, values } = parseArgs({
		allowPositionals: true,
		args: own,
		options: OPTIONS
	});
	const [verb, ...rest] = positionals;
	switch (verb) {
		case "demo":
			if (argv.length !== 1) throw new UsageError("demo takes no arguments.");
			return ask(io, {
				action: "demo.node.greet",
				summary: "Print Hello from VariantGate! in this terminal",
				timeout: "120"
			}, "demo");
		case "ask": return ask(io, values, null);
		case "run": return ask(io, values, command);
		case "withdraw": return withdraw(io, rest);
		case "outcome": return outcome(io, rest, values.note);
		case "hook": return hook(io, rest);
		case "mcp-proxy": return Promise.resolve().then(() => (init_mcp_proxy_command(), mcp_proxy_command_exports)).then(({ mcpProxy }) => mcpProxy(io, values, command));
		case "setup": return Promise.resolve().then(() => (init_setup_command(), setup_command_exports)).then(({ setupFor }) => setupFor(io, rest, values));
		case "login":
		case "logout": return account(io, verb, rest, values);
		default: throw new UsageError(verb ? `Unknown command "${verb}".` : "No command given.");
	}
}
/** Asks, waits, and either reports the answer or runs `command` on a yes. */
async function ask(io, values, command) {
	if (command?.length === 0) throw new UsageError("Give the command to run after --.");
	const run = values.run ?? io.env.VARIANTGATE_RUN;
	const request = {
		...requestFrom(values),
		run
	};
	const timeoutMs = seconds(values.timeout) * MS_PER_SECOND$5;
	const client = await clientFor(io, values.agent);
	const asked = await client.ask(request);
	io.stderr(`Asked for approval (request ${asked.id}). Waiting for a person…`);
	io.onInterrupt?.(() => client.withdraw(asked.id).catch(() => void 0));
	const decision = await client.waitForDecision(asked, { timeoutMs });
	if (values.json) io.stdout(JSON.stringify(decision));
	if (!decision.allowed) {
		const lead = inCancelWindow(decision) ? "Not allowed yet" : "Not approved";
		io.stderr(`${lead}: ${describe(decision)}.`);
		return 1;
	}
	const by = decision.decided_by ?? "a person";
	if (decision.changed) return approvedWithChanges(io, client, decision, by, command);
	io.stderr(`Approved by ${by}.`);
	return command ? runApproved(io, client, decision, command) : 0;
}
/**
* Says what was approved instead of what was asked. A command stands for
* what was asked, so it is never run; the record shows it was not done.
*/
async function approvedWithChanges(io, client, decision, by, command) {
	io.stderr(`Approved with changes by ${by}. Do only this, not what was asked: ${approvedVersion(decision)}.`);
	if (command) {
		io.stderr("The command was not run, because it is what was asked.");
		await client.reportOutcome(decision.id, "failed", "not run: the approval changed the request");
	}
	return 3;
}
/** Runs the approved command and reports how it went. */
async function runApproved(io, client, decision, command) {
	if (command === "demo") {
		io.stdout("Hello from VariantGate!");
		await client.reportOutcome(decision.id, "succeeded", "Printed the greeting");
		return 0;
	}
	const [program, ...args] = command;
	const code = await io.run(program ?? "", args);
	const result = code === 0 ? "succeeded" : "failed";
	await client.reportOutcome(decision.id, result, `exit code ${code}`);
	return code;
}
async function withdraw(io, [id]) {
	if (!id) throw new UsageError("Give the id of the request to withdraw.");
	const decision = await (await clientFor(io)).withdraw(id);
	io.stderr(`Request ${decision.id} is ${decision.status}.`);
	return 0;
}
async function outcome(io, [id, result], note) {
	if (!(id && (result === "succeeded" || result === "failed"))) throw new UsageError("Give the request id and succeeded or failed.");
	await (await clientFor(io)).reportOutcome(id, result, note);
	io.stderr(`Reported that request ${id} ${result}.`);
	return 0;
}
async function hook(io, [kind]) {
	if (!isHookClient(kind)) {
		const { NO_TOOL } = await Promise.resolve().then(() => (init_setup_command(), setup_command_exports));
		throw new UsageError(NO_TOOL);
	}
	const { toolHook } = await Promise.resolve().then(() => (init_hook(), hook_exports));
	const agent = io.env.VARIANTGATE_AGENT ?? kind;
	const found = await hookKey(io, kind);
	const apiUrl = "missing" in found ? apiUrlOf(io) : found.apiUrl;
	const connect = async (host) => clientOf(io, found, host ? io.env.VARIANTGATE_AGENT ?? host : agent);
	if (![
		"cline",
		"opencode",
		"kilo",
		"amp",
		"pi",
		"copilot"
	].includes(kind)) return toolHook(io, connect, kind, apiUrl);
	return toolHook(io, connect, kind, apiUrl).catch((error) => {
		io.stdout(JSON.stringify(printable(kind, false, "deny", messageOf(error))));
		return 0;
	});
}
async function account(io, verb, extra, values) {
	if (extra.length > 0) throw new UsageError(`Unexpected "${extra[0]}". Quote a name with spaces.`);
	const { login, logout } = await Promise.resolve().then(() => (init_login(), login_exports));
	return verb === "logout" ? logout(io) : login(io, {
		name: values.name,
		noBrowser: values["no-browser"]
	});
}
// packages/agent/src/node-io.ts
/** The real computer, for `bin.ts`: Node's file system, network and clock. */
function isMissing(error) {
	return error?.code === "ENOENT";
}
const files = {
	isLink: async (path) => {
		try {
			return (await lstat(path)).isSymbolicLink();
		} catch (error) {
			if (isMissing(error)) return false;
			throw error;
		}
	},
	makeDir: async (path, mode) => {
		await mkdir(path, {
			mode,
			recursive: true
		});
	},
	read: async (path) => {
		try {
			return await readFile(path, "utf8");
		} catch (error) {
			if (isMissing(error)) return;
			throw error;
		}
	},
	remove: async (path) => {
		try {
			await rm(path);
			return true;
		} catch (error) {
			if (isMissing(error)) return false;
			throw error;
		}
	},
	rename,
	write: (path, text, mode) => writeFile(path, text, {
		flag: "wx",
		mode
	})
};
/** Starts `command` on its own, so the CLI neither waits for it nor fails with it. */
function launch(command, args) {
	try {
		const child = spawn(command, args, {
			detached: true,
			stdio: "ignore",
			windowsVerbatimArguments: process.platform === "win32"
		});
		child.on("error", () => void 0);
		child.unref();
	} catch {}
}
/** This computer, with `env` as the process sees it. */
function nodeSystem() {
	return {
		env: process.env,
		fetch: (input, init) => fetch(input, init),
		files,
		home: homedir(),
		hostname,
		launch,
		now: Date.now,
		platform: process.platform,
		script: process.argv[1] ?? "",
		wait: (ms) => new Promise((resolve) => {
			setTimeout(resolve, ms);
		})
	};
}
// packages/agent/src/node-mcp.ts
/** The real pipes for `variantgate mcp-proxy`: this process's stdin and a child server. */
/** Exit code for a server that could not be started, as a shell gives it. */
const NOT_STARTED = 127;
/** How long a server has to stop after SIGTERM before it is killed. */
const KILL_AFTER_MS = 3e3;
/** This process's environment without the agent key, which the server must not get. */
function serverEnv() {
	const { VARIANTGATE_KEY: _key, ...rest } = process.env;
	return rest;
}
function start(command, args) {
	const child = spawn(command, args, {
		env: serverEnv(),
		stdio: [
			"pipe",
			"pipe",
			"inherit"
		]
	});
	const exited = new Promise((resolve) => {
		child.on("error", (error) => {
			process.stderr.write(`variantgate mcp-proxy: ${error.message}\n`);
			resolve(NOT_STARTED);
		});
		child.on("close", (code) => resolve(code ?? 1));
	});
	child.stdin.on("error", () => void 0);
	return {
		end: () => child.stdin.end(),
		exited,
		lines: createInterface({
			crlfDelay: Number.POSITIVE_INFINITY,
			input: child.stdout
		}),
		stop: () => {
			child.kill();
			setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS).unref();
		},
		write: (line) => {
			child.stdin.write(`${line}\n`);
		}
	};
}
const nodeMcp = {
	input: () => createInterface({
		crlfDelay: Number.POSITIVE_INFINITY,
		input: process.stdin
	}),
	start
};
// packages/agent/src/bin.ts
/** The shell's exit codes for a process ended by each signal. */
const SIGNAL_EXITS = [["SIGINT", 130], ["SIGTERM", 143]];
/** How long withdrawing may take once the command is told to stop. */
const CLEAN_UP_MS = 5e3;
const wait = (ms) => new Promise((resolve) => {
	setTimeout(resolve, ms);
});
process.stdout.on("error", () => void 0);
const code = await main(process.argv.slice(2), {
	...nodeSystem(),
	mcp: nodeMcp,
	onInterrupt: (cleanUp) => {
		for (const [signal, exit] of SIGNAL_EXITS) process.once(signal, async () => {
			await Promise.race([cleanUp(), wait(CLEAN_UP_MS)]);
			process.exit(exit);
		});
	},
	run: (command, args) => new Promise((resolve) => {
		const child = spawn(command, args, { stdio: "inherit" });
		child.on("error", () => resolve(127));
		child.on("close", (exit) => resolve(exit ?? 1));
	}),
	stderr: (line) => process.stderr.write(`${line}\n`),
	stdin: () => text(process.stdin),
	stdout: (line) => process.stdout.write(`${line}\n`)
});
process.exitCode = code;
const given = process.argv.slice(2);
const end = given.indexOf("--");
const words = end === -1 ? given : given.slice(0, end);
if (words.includes("hook") || words.includes("mcp-proxy")) process.stderr.write("", () => process.stdout.write("", () => process.exit(code)));
export {};
