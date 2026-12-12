export type ActionType = "command" | "file" | "network";
export type Severity = "error" | "warn" | "info";

export interface Plan {
  title: string;
  expiresAt: string;
  maxActions: number;
  allow: {
    commands: string[];
    files: string[];
    domains: string[];
  };
}

export interface Action {
  id: string;
  type: ActionType;
  target: string;
  method?: string;
  at?: string;
}

export interface Passport {
  version: 1;
  digest: string;
  plan: Plan;
}

export interface Finding {
  rule: string;
  severity: Severity;
  message: string;
  actionId?: string;
}

export interface Report {
  score: number;
  grade: "A" | "B" | "C" | "D" | "F";
  verdict: "pass" | "review" | "fail";
  digest: string;
  title: string;
  actionCount: number;
  allowedActions: number;
  findings: Finding[];
}
