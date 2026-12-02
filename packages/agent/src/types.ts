/** The shapes the approvals API sends and accepts, as they are on the wire. */

export type Status =
  | "pending"
  | "approved"
  | "denied"
  | "expired"
  | "withdrawn";

export type Outcome = "succeeded" | "failed";

/** A request and where it stands. Act only when `allowed` is `true`. */
export interface Decision {
  action: string;
  /**
   * When an approval in a cancel window goes ahead. Until then `status` is
   * `approved` but `allowed` stays false, and any member may cancel it.
   * Null without a window. Older servers leave it out.
   */
  acts_at?: string | null;
  agent: string;
  allowed: boolean;
  amount: string | null;
  /**
   * Once approved, the most money the action may move, in `currency`. Act on
   * this, never on `amount`.
   */
  approved_amount: string | null;
  /** Once approved, the wording to act on. Act on this, never on `summary`. */
  approved_summary: string | null;
  by_rule: boolean;
  /** When the approval was cancelled during its cancel window. */
  cancelled_at?: string | null;
  /** Who cancelled the approval during its cancel window. Older servers leave it out. */
  cancelled_by?: string | null;
  /**
   * True when the person who approved changed the wording or lowered the
   * amount. Only the approved version may be done.
   */
  changed: boolean;
  created_at: string;
  currency: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_note: string | null;
  details: Record<string, unknown>;
  expires_at: string;
  id: string;
  key_name: string | null;
  /**
   * What the request asks to be allowed for the rest of its run, when it
   * asks for a mandate. Such a request never has `allowed` true itself.
   */
  mandate?: MandateView;
  outcome: Outcome | null;
  outcome_note: string | null;
  /**
   * What is paused while `paused` is true: every agent in the workspace,
   * only the agent that asked, the run the request belongs to, which a
   * person stopped, or `contained`: the agent was contained after it asked,
   * so this approval is void for good. Older servers leave it out.
   */
  pause?: "workspace" | "agent" | "run" | "contained" | null;
  paused: boolean;
  /**
   * A signed approval receipt, while `allowed` is true and no outcome is
   * reported. Hand it to the tool that does the work; it checks it with
   * `verifyReceipt` from `@variantgate/agent/receipt`. Older servers, and
   * servers without a signing key, leave it out.
   */
  receipt?: string;
  /** The run the request belongs to, if it was asked with one. Older servers leave it out. */
  run?: string | null;
  status: Status;
  summary: string;
}

/** What kind of input an agent read. */
export type SourceKind =
  | "user"
  | "email"
  | "web"
  | "document"
  | "ticket"
  | "chat"
  | "tool"
  | "agent"
  | "other";

/**
 * One input the agent read before asking, such as an email or a web page.
 * The person deciding sees it; the agent's own reads never show it back.
 * Untrusted input means no `allow` rule approves the request on its own.
 */
export interface Source {
  /** The part of the input's text that led to the request, up to 2000 characters. */
  excerpt?: string;
  kind: SourceKind;
  /** Which input, such as `Email from billing@acme.com`. 1 to 200 characters. */
  label: string;
  /** Defaults to `trusted` for `user` only; every other kind is untrusted. */
  trust?: "trusted" | "untrusted";
}

/** An email the action will send, rendered as it will go out. */
export interface EmailPreview {
  /** Blind copies, at most 50. */
  bcc?: readonly string[];
  /** The text the recipient will read, up to 20,000 characters. */
  body: string;
  /** Copies, at most 50. */
  cc?: readonly string[];
  kind: "email";
  /** Up to 500 characters. */
  subject?: string;
  /** 1 to 50 addresses. */
  to: readonly string[];
}

/** A code change, as a unified diff such as `git diff` prints. */
export interface DiffPreview {
  kind: "diff";
  /** 1 to 60,000 characters. */
  patch: string;
}

/** A database statement, with what a dry run of it found. */
export interface SqlPreview {
  kind: "sql";
  /** The query plan, such as `EXPLAIN` printed it. Up to 10,000 characters. */
  plan?: string;
  /** How many rows a dry run said it changes. */
  rows_affected?: number;
  /** The exact statement, 1 to 10,000 characters. */
  statement: string;
}

/** One cell of a records preview. */
export type PreviewCell = string | number | boolean | null;

/** The records the action touches, as a small table. */
export interface RecordsPreview {
  /** 1 to 20 column names, each up to 100 characters. */
  columns: readonly string[];
  kind: "records";
  /** At most 50 rows, each as long as `columns`; strings up to 500 characters. */
  rows: readonly (readonly PreviewCell[])[];
  /** Up to 200 characters, such as `Customers to delete`. */
  title?: string;
  /** How many records it touches in all, when more than `rows` shows. */
  total?: number;
}

/** Any other output, such as a chat message or a post, as plain text. */
export interface TextPreview {
  /** 1 to 20,000 characters. */
  body: string;
  kind: "text";
  /** Up to 200 characters. */
  title?: string;
}

/**
 * What the action will do, produced by the agent's code before it asks: the
 * rendered email, the diff, the SQL and its dry-run row count, the records
 * it touches. People see it beside checks that compare it with the rest of
 * the request; any disagreement keeps an `allow` rule from approving.
 */
export type Preview =
  | EmailPreview
  | DiffPreview
  | SqlPreview
  | RecordsPreview
  | TextPreview;

/** What an agent asks for. */
export interface ApprovalRequest {
  /** The action's machine-friendly name, such as `email.send`. */
  action: string;
  /** The agent's own name. Defaults to the name the client was made with. */
  agent?: string;
  /** The money the action would move, such as `129.00`. Needs `currency`. */
  amount?: number | string;
  /** Three-letter currency code of `amount`, such as `EUR`. */
  currency?: string;
  /** Facts shown to the person deciding. */
  details?: Record<string, unknown>;
  /**
   * Ask up front for a bounded run of this action instead of one step.
   * `requestMandate` sets it; older servers refuse it.
   */
  mandate?: MandateTerms;
  /**
   * What the action will do, such as the rendered email or the SQL and its
   * dry-run row count. Checked against the limits before it is sent; older
   * servers refuse it.
   */
  preview?: Preview;
  /**
   * The agent session this request belongs to, such as one CI job or one
   * conversation. Defaults to the client's. Characters other than letters,
   * digits, `.`, `_`, `:` and `-` become `_`, and it is cut to 200.
   */
  run?: string;
  /**
   * What the agent read before asking, at most 10. `Sources` from
   * `@variantgate/agent/sources` builds this list.
   */
  sources?: readonly Source[];
  /** One plain sentence saying exactly what will happen. */
  summary: string;
  /** How long the request stays open, in seconds. Defaults to 15 minutes. */
  ttlSeconds?: number;
}

/** What an agent asks to be allowed for the rest of its run. */
export interface MandateTerms {
  /** Three-letter currency code of `total`. */
  currency?: string;
  /** How long it lasts once granted, 5 to 480 minutes. */
  minutes: number;
  /** The most all its approvals may move together, such as `200.00`. */
  total?: number | string;
  /** How many approvals of the action it may give, 1 to 100. */
  uses: number;
}

/** A mandate's terms as the API shows them on its request. */
export interface MandateView {
  /** Whether a workspace owner granted it. */
  granted: boolean;
  minutes: number;
  total: string | null;
  total_currency: string | null;
  uses: number;
}

/** A request for a mandate: one step's shape, plus the bounds. */
export interface MandateRequest extends Omit<ApprovalRequest, "mandate"> {
  /** How long it lasts once granted, 5 to 480 minutes. */
  minutes: number;
  /**
   * The most all its approvals may move together, such as `200.00`. In
   * `totalCurrency`, or else in `currency`. `amount`, when given, is the
   * most one step may move.
   */
  total?: number | string;
  /** Three-letter currency code of `total`. Defaults to `currency`. */
  totalCurrency?: string;
  /** How many approvals of `action` it may give, 1 to 100. */
  uses: number;
}

/** How an owner answered a mandate. */
export interface MandateAnswer {
  /**
   * True only when an owner granted it. A denial, an expiry or a withdrawal
   * all leave it false.
   */
  granted: boolean;
  /** The request that asked, as it ended. Its `allowed` is always false. */
  request: Decision;
}

/** What a run plans to do: declared once, at its start. */
export interface PlanRequest {
  /** The run's task in one sentence, for the people who see it. */
  goal?: string;
  /** The actions the run will take, 1 to 20; anything else waits for a person. */
  steps: PlanStepRequest[];
}

/** One action a run will take, such as `email.send` or `kb.*`. */
export interface PlanStepRequest {
  action: string;
  /** How many times at most, 1 to 1000. Leave it out for no count. */
  max?: number;
}

/** A run's plan as the API shows it. */
export interface RunPlan {
  /** Whether the run had taken in untrusted content before the plan. */
  after_untrusted: boolean;
  declared_at: string;
  goal: string;
  /** How many requests the plan kept a rule from approving. */
  held: number;
  /** How many requests the run made before the plan. */
  requests_before: number;
  run: string;
  steps: PlanStepView[];
}

/** One step of a plan, with how often the run has used it. */
export interface PlanStepView {
  action: string;
  max?: number;
  /** Requests so far that match it and are approved or still waiting. */
  used: number;
}
