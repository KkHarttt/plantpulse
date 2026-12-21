export type Role = "WORKER" | "OPERATOR" | "MANAGER" | "ADMIN";

export interface AuthUser {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  departmentId?: number | null;
  department?: { id: number; name: string } | null;
}

export interface Session {
  access_token: string;
  user: AuthUser;
}

export interface ChecklistTemplateItem {
  id: number;
  type: "NUMBER" | "PLAN_CHECK";
  label: string;
  unit: string | null;
  required: boolean;
  order: number;
  equipment: {
    id: number;
    name: string;
    code: string;
    departmentId: number;
  } | null;
}

export interface ChecklistTemplate {
  id: number;
  name: string;
  version: number;
  departmentId: number;
  items: ChecklistTemplateItem[];
}

export interface ChecklistValue {
  id: number;
  numberValue: number | null;
  done: boolean | null;
  failReason: string;
  templateItem: {
    id: number;
    label: string;
    unit: string | null;
    type: "NUMBER" | "PLAN_CHECK";
    required: boolean;
  };
}

export interface Checklist {
  id: number;
  templateId: number;
  departmentId: number;
  date: string;
  shift: "MORNING" | "DAY" | "NIGHT";
  status: "DRAFT" | "SUBMITTED" | "LATE";
  comment: string | null;
  template: { name: string };
  values: ChecklistValue[];
}

export interface NormResult {
  checklistValueId: number;
  parameter: string;
  value: number;
  unit: string | null;
  status: "NORMAL" | "WARNING" | "CRITICAL";
  message: string;
  min: number | null;
  max: number | null;
  warnMin: number | null;
  warnMax: number | null;
}

export interface NormCheckResponse {
  checklistId: number;
  checkedCount: number;
  createdIssuesCount: number;
  createdIssues: Array<{ id: number; title: string }>;
  notificationsCreated: number;
  results: NormResult[];
}

export interface ChecklistSubmitResponse {
  checklist: Checklist;
  normCheck: NormCheckResponse;
}

export type IssueStatus = "OPEN" | "AI_CHAT" | "ESCALATED" | "RESOLVED";
export type Severity = "INFO" | "WARNING" | "CRITICAL";

export interface Issue {
  id: number;
  title: string;
  description: string;
  severity: Severity;
  status: IssueStatus;
  resolution: string | null;
  createdAt: string;
  equipment: { name: string; code: string } | null;
  reporter: { fullName: string; login: string };
  operator: { fullName: string; login: string } | null;
}

export interface ChatMessage {
  id: number;
  issueId: number;
  senderId: number | null;
  senderType: "WORKER" | "AI" | "OPERATOR" | "SYSTEM";
  text: string;
  createdAt: string;
  sender: { fullName: string; login: string } | null;
}

export interface Notification {
  id: number;
  issueId: number | null;
  text: string;
  isRead: boolean;
  createdAt: string;
}

export interface AnalyticsDashboard {
  equipment: { total: number; active: number };
  checklists: { total: number; submitted: number };
  issues: {
    total: number;
    open: number;
    resolved: number;
    critical: number;
    warning: number;
  };
}

export interface StatusCount {
  status: IssueStatus;
  count: number;
}

export interface SeverityCount {
  severity: Severity;
  count: number;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(
  path: string,
  token?: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`/backend${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const responseText = await response.text();
  let payload: unknown;

  if (responseText) {
    try {
      payload = JSON.parse(responseText);
    } catch {
      payload = responseText;
    }
  }

  if (!response.ok) {
    const body = payload as { message?: string | string[] } | undefined;
    const message = Array.isArray(body?.message)
      ? body.message.join(", ")
      : body?.message || `Ошибка запроса (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return payload as T;
}

export function login(loginValue: string, password: string) {
  return request<Session>("/auth/login", undefined, {
    method: "POST",
    body: JSON.stringify({ login: loginValue, password }),
  });
}

export function getProfile(token: string) {
  return request<AuthUser>("/auth/profile", token);
}

export function getChecklistTemplates(token: string) {
  return request<ChecklistTemplate[]>("/checklists/templates", token);
}

export function createChecklist(
  token: string,
  input: {
    templateId: number;
    departmentId: number;
    date: string;
    shift: "MORNING" | "DAY" | "NIGHT";
  },
) {
  return request<Checklist>("/checklists", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function submitChecklist(
  token: string,
  id: number,
  values: Array<{
    templateItemId: number;
    numberValue?: number;
    done?: boolean;
    failReason?: string;
  }>,
) {
  return request<ChecklistSubmitResponse>(`/checklists/${id}/submit`, token, {
    method: "POST",
    body: JSON.stringify({ values }),
  });
}

export function saveChecklistValues(
  token: string,
  id: number,
  values: Array<{
    templateItemId: number;
    numberValue?: number;
    done?: boolean;
    failReason?: string;
  }>,
): Promise<{ count: number }> {
  return request<{ count: number }>(`/checklists/${id}/values`, token, {
    method: "POST",
    body: JSON.stringify({ values }),
  });
}

export function getChecklists(token: string) {
  return request<Checklist[]>("/checklists", token);
}

export function getChecklist(token: string, id: number) {
  return request<Checklist>(`/checklists/${id}`, token);
}

export function runNormCheck(token: string, id: number) {
  return request<NormCheckResponse>(`/checklists/${id}/norm-check`, token, {
    method: "POST",
  });
}

export function getIssues(token: string) {
  return request<Issue[]>("/issues", token);
}

export function getIssue(token: string, id: number) {
  return request<Issue>(`/issues/${id}`, token);
}

export function updateIssueStatus(
  token: string,
  id: number,
  status: IssueStatus,
  resolution?: string,
) {
  return request<Issue>(`/issues/${id}/status`, token, {
    method: "PATCH",
    body: JSON.stringify({ status, resolution }),
  });
}

export function getMessages(token: string, issueId: number) {
  return request<ChatMessage[]>(`/chat/${issueId}/messages`, token);
}

export function sendMessage(token: string, issueId: number, text: string) {
  return request<ChatMessage>(`/chat/${issueId}/messages`, token, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
}

export function getNotifications(token: string) {
  return request<Notification[]>("/notifications", token);
}

export function markNotificationRead(token: string, id: number) {
  return request<Notification>(`/notifications/${id}/read`, token, {
    method: "PATCH",
  });
}

export function getAnalyticsDashboard(token: string) {
  return request<AnalyticsDashboard>("/analytics/dashboard", token);
}

export function getIssueStatuses(token: string) {
  return request<StatusCount[]>("/analytics/issues/status", token);
}

export function getIssueSeverities(token: string) {
  return request<SeverityCount[]>("/analytics/issues/severity", token);
}
