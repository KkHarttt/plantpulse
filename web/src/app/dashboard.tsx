"use client";

import {
  FormEvent,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import {
  AnalyticsDashboard,
  ApiError,
  AuthUser,
  ChatMessage,
  Checklist,
  ChecklistTemplate,
  Issue,
  IssueStatus,
  Notification,
  NormCheckResponse,
  Session,
  SeverityCount,
  StatusCount,
  getAnalyticsDashboard,
  getChecklists,
  getChecklistTemplates,
  getProfile,
  getIssue,
  getIssueSeverities,
  getIssueStatuses,
  getIssues,
  getMessages,
  getNotifications,
  getChecklist,
  createChecklist,
  login,
  markNotificationRead,
  runNormCheck,
  saveChecklistValues,
  sendMessage,
  submitChecklist,
  updateIssueStatus,
} from "@/lib/api";

type Page =
  | "overview"
  | "checklists"
  | "checklist-detail"
  | "assistant"
  | "issues"
  | "issue-detail"
  | "analytics"
  | "notifications";

const SESSION_KEY = "plantpulse.session";
const SESSION_EVENT = "plantpulse-session-change";
let cachedSessionRaw: string | null | undefined;
let cachedSession: Session | null = null;

function readSessionSnapshot(): Session | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(SESSION_KEY);
  if (raw === cachedSessionRaw) return cachedSession;

  cachedSessionRaw = raw;
  if (!raw) {
    cachedSession = null;
    return cachedSession;
  }

  try {
    const parsed = JSON.parse(raw) as Session;
    const validRole = ["WORKER", "OPERATOR", "MANAGER", "ADMIN"].includes(
      parsed.user?.role,
    );
    cachedSession =
      parsed.access_token && parsed.user?.id && validRole ? parsed : null;
  } catch {
    cachedSession = null;
  }
  return cachedSession;
}

function subscribeToSession(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(SESSION_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(SESSION_EVENT, onChange);
  };
}

function getServerSessionSnapshot() {
  return null;
}

function notifySessionChanged() {
  cachedSessionRaw = undefined;
  window.dispatchEvent(new Event(SESSION_EVENT));
}

const roleLabels: Record<AuthUser["role"], string> = {
  WORKER: "Работник",
  OPERATOR: "Оператор",
  MANAGER: "Руководитель",
  ADMIN: "Администратор",
};
const statusLabels: Record<IssueStatus, string> = {
  OPEN: "Открыто",
  AI_CHAT: "Чат",
  ESCALATED: "Передано оператору",
  RESOLVED: "Решено",
};
const severityLabels: Record<Issue["severity"], string> = {
  INFO: "Информация",
  WARNING: "Предупреждение",
  CRITICAL: "Критично",
};
const pageTitles: Record<Page, string> = {
  overview: "Обзор",
  checklists: "Мои чек-листы",
  "checklist-detail": "Чек-лист",
  assistant: "ИИ-помощник",
  issues: "Обращения",
  "issue-detail": "Обращение и чат",
  analytics: "Аналитика",
  notifications: "Уведомления",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getErrorMessage(error: unknown) {
  if (error instanceof ApiError && error.status === 401) {
    return "Сессия истекла или пользователь деактивирован. Войдите снова.";
  }
  return error instanceof Error ? error.message : "Не удалось выполнить запрос";
}

function ErrorNotice({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="notice notice-error" role="alert">
      <span className="notice-icon">!</span>
      <span>{message}</span>
    </div>
  );
}

function LoadingState() {
  return (
    <div className="loading-state" role="status">
      <span className="spinner" />
      Загружаем данные…
    </div>
  );
}

function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="empty-state">
      <span className="empty-icon">—</span>
      <h3>{title}</h3>
      <p>{description}</p>
    </div>
  );
}

function StatCard({
  label,
  value,
  note,
  accent = "green",
}: {
  label: string;
  value: number | string;
  note: string;
  accent?: "green" | "amber" | "red" | "blue";
}) {
  return (
    <article className={`stat-card accent-${accent}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value}</strong>
      <span className="stat-note">{note}</span>
    </article>
  );
}

function LoginScreen({
  onLogin,
}: {
  onLogin: (loginValue: string, password: string) => Promise<void>;
}) {
  const [loginValue, setLoginValue] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onLogin(loginValue.trim(), password);
      setPassword("");
    } catch (loginError) {
      setError(getErrorMessage(loginError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="brand-lockup">
          <div className="brand-mark">P</div>
          <div>
            <span className="brand-name">PlantPulse</span>
            <span className="brand-caption">Контроль производства</span>
          </div>
        </div>
        <div className="login-intro">
          <span className="eyebrow">Рабочее пространство</span>
          <h1>Добро пожаловать</h1>
          <p>Войдите, чтобы продолжить работу с производственными данными.</p>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label>
            Логин
            <input
              autoComplete="username"
              name="login"
              onChange={(event) => setLoginValue(event.target.value)}
              placeholder="Введите логин"
              required
              value={loginValue}
            />
          </label>
          <label>
            Пароль
            <input
              autoComplete="current-password"
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Введите пароль"
              required
              type="password"
              value={password}
            />
          </label>
          <ErrorNotice message={error} />
          <button
            className="button button-primary button-wide"
            disabled={submitting}
          >
            {submitting ? "Входим…" : "Войти"}
          </button>
        </form>
        <p className="login-footnote">
          Доступ предоставляется согласно роли и подразделению пользователя.
        </p>
      </section>
      <aside className="login-aside">
        <div className="aside-glow" />
        <span className="eyebrow eyebrow-light">Единая картина смены</span>
        <h2>Производственные данные. В одном месте.</h2>
        <p>
          Чек-листы, отклонения и обращения команды — в едином рабочем
          пространстве.
        </p>
        <div className="aside-metric">
          <span className="pulse-dot" />
          <span>Система контроля производства</span>
        </div>
      </aside>
    </main>
  );
}

function Overview({
  user,
  analytics,
  checklists,
  issues,
  onNavigate,
}: {
  user: AuthUser;
  analytics: AnalyticsDashboard | null;
  checklists: Checklist[];
  issues: Issue[];
  onNavigate: (page: Page) => void;
}) {
  const displayName = user.fullName || user.login;

  return (
    <>
      <section className="welcome-panel">
        <div>
          <span className="eyebrow">Ваш рабочий обзор</span>
          <h2>Здравствуйте, {displayName.split(" ")[0]}</h2>
          <p>Здесь собраны данные, доступные вашей роли.</p>
        </div>
        <div className="role-pill">
          <span className="role-indicator" />
          {roleLabels[user.role]}
        </div>
      </section>

      {user.role === "WORKER" && (
        <>
          <div className="section-heading">
            <div>
              <span className="eyebrow">Смена</span>
              <h3>Мои чек-листы</h3>
            </div>
            <button
              className="button button-secondary"
              onClick={() => onNavigate("checklists")}
            >
              Открыть список
            </button>
          </div>
          <div className="stat-grid stat-grid-worker">
            <StatCard
              label="Доступно чек-листов"
              value={checklists.length}
              note="Ваши записи"
              accent="blue"
            />
            <StatCard
              label="Черновики"
              value={
                checklists.filter((item) => item.status === "DRAFT").length
              }
              note="Можно продолжить просмотр"
              accent="amber"
            />
            <StatCard
              label="Отправлено"
              value={
                checklists.filter((item) => item.status === "SUBMITTED").length
              }
              note="Завершённые записи"
            />
          </div>
        </>
      )}

      {user.role === "OPERATOR" && (
        <>
          <div className="stat-grid">
            <StatCard
              label="Доступные обращения"
              value={issues.length}
              note="Назначенные вам"
              accent="blue"
            />
            <StatCard
              label="Открытые"
              value={
                issues.filter((issue) => issue.status !== "RESOLVED").length
              }
              note="Требуют внимания"
              accent="amber"
            />
            <StatCard
              label="Критические"
              value={
                issues.filter((issue) => issue.severity === "CRITICAL").length
              }
              note="По доступным обращениям"
              accent="red"
            />
          </div>
          <div className="notice notice-info">
            <span className="notice-icon">i</span>
            <span>
              Список обращений зависит от актуального назначения и
              подразделения. Если записей нет, обратитесь к руководителю.
            </span>
          </div>
        </>
      )}

      {(user.role === "MANAGER" || user.role === "ADMIN") && (
        <>
          {analytics ? (
            <div className="stat-grid">
              <StatCard
                label="Оборудование"
                value={analytics.equipment.total}
                note={`${analytics.equipment.active} активно`}
                accent="blue"
              />
              <StatCard
                label="Чек-листы"
                value={analytics.checklists.total}
                note={`${analytics.checklists.submitted} отправлено`}
              />
              <StatCard
                label="Открытые обращения"
                value={analytics.issues.open}
                note={`${analytics.issues.total} всего`}
                accent="amber"
              />
              <StatCard
                label="Критические"
                value={analytics.issues.critical}
                note={`${analytics.issues.warning} предупреждений`}
                accent="red"
              />
            </div>
          ) : (
            <EmptyState
              title="Сводка пока недоступна"
              description="Откройте аналитику, чтобы повторить загрузку данных."
            />
          )}
          <div className="section-heading">
            <div>
              <span className="eyebrow">Инструменты</span>
              <h3>Рабочие разделы</h3>
            </div>
          </div>
          <div className="quick-links">
            <button
              className="quick-link"
              onClick={() => onNavigate("analytics")}
            >
              <span className="quick-link-icon">↗</span>
              <span>
                <strong>Аналитика</strong>
                <small>Показатели доступных данных</small>
              </span>
            </button>
            <button className="quick-link" onClick={() => onNavigate("issues")}>
              <span className="quick-link-icon quick-link-amber">!</span>
              <span>
                <strong>Обращения</strong>
                <small>Просмотр доступных проблем</small>
              </span>
            </button>
          </div>
        </>
      )}
    </>
  );
}

function ChecklistsPage({
  checklists,
  templates,
  busy,
  onOpen,
  onCreate,
}: {
  checklists: Checklist[];
  templates: ChecklistTemplate[];
  busy: boolean;
  onOpen: (checklist: Checklist) => void;
  onCreate: (input: {
    templateId: number;
    departmentId: number;
    date: string;
    shift: "MORNING" | "DAY" | "NIGHT";
  }) => Promise<void>;
}) {
  const [templateId, setTemplateId] = useState("");
  const [date, setDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const [shift, setShift] = useState<"MORNING" | "DAY" | "NIGHT">("DAY");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  async function submitNewChecklist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selected = templates.find((item) => item.id === Number(templateId));
    if (!selected) return;
    setCreateError("");
    setCreating(true);
    try {
      await onCreate({
        templateId: selected.id,
        departmentId: selected.departmentId,
        date,
        shift,
      });
    } catch (error) {
      setCreateError(getErrorMessage(error));
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="content-card">
      <div className="section-heading section-heading-card">
        <div>
          <span className="eyebrow">Работник</span>
          <h2>Мои чек-листы</h2>
        </div>
        <span className="count-pill">{checklists.length} записей</span>
      </div>
      <form className="checklist-create-form" onSubmit={submitNewChecklist}>
        <label>
          Шаблон
          <select
            onChange={(event) => setTemplateId(event.target.value)}
            required
            value={templateId}
          >
            <option value="">Выберите шаблон</option>
            {templates.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Дата смены
          <input
            onChange={(event) => setDate(event.target.value)}
            required
            type="date"
            value={date}
          />
        </label>
        <label>
          Смена
          <select
            onChange={(event) =>
              setShift(event.target.value as "MORNING" | "DAY" | "NIGHT")
            }
            value={shift}
          >
            <option value="MORNING">Утренняя</option>
            <option value="DAY">Дневная</option>
            <option value="NIGHT">Ночная</option>
          </select>
        </label>
        <ErrorNotice message={createError} />
        <button
          className="button button-primary"
          disabled={creating || templates.length === 0}
        >
          {creating ? "Создаём…" : "Создать чек-лист"}
        </button>
      </form>
      {busy ? (
        <LoadingState />
      ) : checklists.length === 0 && templates.length === 0 ? (
        <EmptyState
          title="Нет доступных шаблонов"
          description="Для вашего подразделения пока не опубликованы шаблоны чек-листов."
        />
      ) : checklists.length > 0 ? (
        <div className="record-list">
          {checklists.map((checklist) => (
            <button
              className="record-row"
              key={checklist.id}
              onClick={() => onOpen(checklist)}
            >
              <span className="record-symbol">✓</span>
              <span className="record-main">
                <strong>
                  {checklist.template?.name ?? `Чек-лист #${checklist.id}`}
                </strong>
                <small>
                  {new Intl.DateTimeFormat("ru-RU", {
                    dateStyle: "medium",
                  }).format(new Date(checklist.date))}{" "}
                  · {checklist.shift}
                </small>
              </span>
              <span
                className={`status-chip status-${checklist.status.toLowerCase()}`}
              >
                {checklist.status === "DRAFT"
                  ? "Черновик"
                  : checklist.status === "SUBMITTED"
                    ? "Отправлен"
                    : "Просрочен"}
              </span>
              <span className="row-chevron">›</span>
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function ChecklistDetail({
  checklist,
  template,
  busy,
  normResult,
  onRunNorms,
  onBack,
  onSaveDraft,
  onSubmit,
}: {
  checklist: Checklist | null;
  template: ChecklistTemplate | null;
  busy: boolean;
  normResult: NormCheckResponse | null;
  onRunNorms: () => void;
  onBack: () => void;
  onSaveDraft: (
    values: Array<{
      templateItemId: number;
      numberValue?: number;
      done?: boolean;
      failReason?: string;
    }>,
  ) => Promise<void>;
  onSubmit: (
    values: Array<{
      templateItemId: number;
      numberValue?: number;
      done?: boolean;
      failReason?: string;
    }>,
  ) => Promise<void>;
}) {
  const [numberValues, setNumberValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      (checklist?.values ?? [])
        .filter((value) => value.numberValue !== null)
        .map((value) => [value.templateItem.id, String(value.numberValue)]),
    ),
  );
  const [planValues, setPlanValues] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      (checklist?.values ?? [])
        .filter((value) => value.done !== null)
        .map((value) => [value.templateItem.id, String(value.done)]),
    ),
  );
  const [failReasons, setFailReasons] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      (checklist?.values ?? [])
        .filter((value) => value.failReason)
        .map((value) => [value.templateItem.id, value.failReason]),
    ),
  );
  const [submitError, setSubmitError] = useState("");
  const [savingOperation, setSavingOperation] = useState<
    "draft" | "submit" | null
  >(null);

  if (busy) return <LoadingState />;
  if (!checklist) {
    return (
      <EmptyState
        title="Чек-лист не найден"
        description="Он может быть недоступен или удалён."
      />
    );
  }

  function collectValues() {
    if (!template) return [];
    const values: Array<{
      templateItemId: number;
      numberValue?: number;
      done?: boolean;
      failReason?: string;
    }> = [];
    template.items.forEach((item) => {
      if (item.type === "NUMBER") {
        const value = numberValues[item.id];
        if (value !== undefined && value.trim() !== "") {
          values.push({
            templateItemId: item.id,
            numberValue: Number(value),
          });
        }
        return;
      }
      const value = planValues[item.id];
      if (value === "true" || value === "false") {
        values.push({
          templateItemId: item.id,
          done: value === "true",
          ...(value === "false"
            ? { failReason: failReasons[item.id] ?? "" }
            : {}),
        });
      }
    });
    return values;
  }

  async function saveDraft() {
    if (!template) return;
    setSubmitError("");
    setSavingOperation("draft");
    try {
      await onSaveDraft(collectValues());
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setSavingOperation(null);
    }
  }

  async function submitValues(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!template) return;
    setSubmitError("");
    setSavingOperation("submit");
    try {
      await onSubmit(collectValues());
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setSavingOperation(null);
    }
  }

  return (
    <section className="content-card">
      <button className="back-button" onClick={onBack}>
        ← К списку чек-листов
      </button>
      <div className="detail-heading">
        <div>
          <span className="eyebrow">Чек-лист #{checklist.id}</span>
          <h2>{checklist.template?.name ?? "Чек-лист смены"}</h2>
          <p>
            {new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" }).format(
              new Date(checklist.date),
            )}{" "}
            · {checklist.shift}
          </p>
        </div>
        {checklist.status !== "DRAFT" && (
          <button className="button button-primary" onClick={onRunNorms}>
            Проверить нормативы
          </button>
        )}
      </div>
      {checklist.status === "DRAFT" && template && (
        <form className="checklist-values-form" onSubmit={submitValues}>
          <div className="section-heading">
            <div>
              <span className="eyebrow">Заполнение</span>
              <h3>Пункты чек-листа</h3>
            </div>
          </div>
          {template.items.map((item) => (
            <div className="checklist-input-row" key={item.id}>
              <label>
                <span>
                  {item.label}
                  {item.unit ? ` (${item.unit})` : ""}
                  {item.required ? " *" : ""}
                </span>
                {item.type === "NUMBER" ? (
                  <input
                    max={1_000_000_000}
                    min={-1_000_000_000}
                    onChange={(event) =>
                      setNumberValues((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                    required={item.required}
                    step="any"
                    type="number"
                    value={numberValues[item.id] ?? ""}
                  />
                ) : (
                  <select
                    onChange={(event) =>
                      setPlanValues((current) => ({
                        ...current,
                        [item.id]: event.target.value,
                      }))
                    }
                    required={item.required}
                    value={planValues[item.id] ?? ""}
                  >
                    <option value="">Выберите результат</option>
                    <option value="true">Выполнено</option>
                    <option value="false">Не выполнено</option>
                  </select>
                )}
              </label>
              {item.type === "PLAN_CHECK" &&
                planValues[item.id] === "false" && (
                  <label>
                    Причина невыполнения
                    <input
                      onChange={(event) =>
                        setFailReasons((current) => ({
                          ...current,
                          [item.id]: event.target.value,
                        }))
                      }
                      required
                      value={failReasons[item.id] ?? ""}
                    />
                  </label>
                )}
              {item.equipment && (
                <small className="muted-copy">
                  Оборудование: {item.equipment.name}
                </small>
              )}
            </div>
          ))}
          <ErrorNotice message={submitError} />
          <button
            className="button button-secondary"
            disabled={savingOperation !== null}
            onClick={() => void saveDraft()}
            type="button"
          >
            {savingOperation === "draft"
              ? "Сохраняем…"
              : "Сохранить черновик"}
          </button>
          <button
            className="button button-primary"
            disabled={savingOperation !== null}
          >
            {savingOperation === "submit"
              ? "Отправляем…"
              : "Отправить чек-лист"}
          </button>
        </form>
      )}
      <div className="value-list">
        {checklist.values.length === 0 ? (
          <EmptyState
            title="Значения не заполнены"
            description={
              checklist.status === "DRAFT" && !template
                ? "Каталог шаблонов для этого чек-листа недоступен."
                : "Значения появятся после заполнения и отправки."
            }
          />
        ) : (
          checklist.values.map((value) => (
            <article className="value-row" key={value.id}>
              <div>
                <strong>{value.templateItem.label}</strong>
                <small>
                  {value.templateItem.type === "NUMBER"
                    ? "Числовой показатель"
                    : "Пункт плана"}
                  {value.templateItem.required ? " · обязательно" : ""}
                </small>
              </div>
              <span className="value-result">
                {value.numberValue !== null
                  ? `${value.numberValue}${value.templateItem.unit ? ` ${value.templateItem.unit}` : ""}`
                  : value.done === null
                    ? "—"
                    : value.done
                      ? "Выполнено"
                      : `Не выполнено${value.failReason ? `: ${value.failReason}` : ""}`}
              </span>
            </article>
          ))
        )}
      </div>
      {normResult && (
        <section className="results-panel">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Проверка нормативов</span>
              <h3>{normResult.checkedCount} показателей проверено</h3>
            </div>
            <span className="count-pill">
              {normResult.createdIssuesCount} обращений создано
            </span>
          </div>
          {normResult.results.length === 0 ? (
            <p className="muted-copy">Числовых показателей для проверки нет.</p>
          ) : (
            normResult.results.map((result) => (
              <div className="result-row" key={result.checklistValueId}>
                <span
                  className={`severity-dot severity-${result.status.toLowerCase()}`}
                />
                <div>
                  <strong>{result.parameter}</strong>
                  <small>
                    {result.value} {result.unit ?? ""}
                    {result.min !== null || result.max !== null
                      ? ` · норма ${result.min ?? "—"}–${result.max ?? "—"}`
                      : ""}
                  </small>
                </div>
                <span
                  className={`status-chip status-${result.status.toLowerCase()}`}
                >
                  {result.status === "NORMAL"
                    ? "Норма"
                    : result.status === "WARNING"
                      ? "Предупреждение"
                      : "Критично"}
                </span>
              </div>
            ))
          )}
          {normResult.createdIssues.length > 0 && (
            <div className="created-issues">
              <strong>Созданные обращения</strong>
              {normResult.createdIssues.map((issue) => (
                <p key={issue.id}>
                  #{issue.id} · {issue.title}
                </p>
              ))}
            </div>
          )}
        </section>
      )}
    </section>
  );
}

function IssuesPage({
  issues,
  busy,
  onOpen,
  title = "Обращения",
}: {
  issues: Issue[];
  busy: boolean;
  onOpen: (issue: Issue) => void;
  title?: string;
}) {
  if (busy) return <LoadingState />;
  if (issues.length === 0) {
    return (
      <EmptyState
        title="Доступных обращений нет"
        description="Обращения отображаются только если доступны текущей роли и подразделению."
      />
    );
  }

  return (
    <section className="content-card">
      <div className="section-heading section-heading-card">
        <div>
          <span className="eyebrow">Производственные проблемы</span>
          <h2>{title}</h2>
        </div>
        <span className="count-pill">{issues.length} всего</span>
      </div>
      <div className="record-list">
        {issues.map((issue) => (
          <button
            className="record-row issue-record"
            key={issue.id}
            onClick={() => onOpen(issue)}
          >
            <span
              className={`severity-mark severity-${issue.severity.toLowerCase()}`}
            />
            <span className="record-main">
              <strong>{issue.title}</strong>
              <small>
                #{issue.id} · {issue.equipment?.name ?? "Без оборудования"} ·{" "}
                {formatDate(issue.createdAt)}
              </small>
            </span>
            <span
              className={`status-chip status-${issue.status.toLowerCase()}`}
            >
              {statusLabels[issue.status]}
            </span>
            <span className="row-chevron">›</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function IssueDetail({
  issue,
  messages,
  busy,
  sending,
  onBack,
  onSend,
  onUpdateStatus,
}: {
  issue: Issue | null;
  messages: ChatMessage[];
  busy: boolean;
  sending: boolean;
  onBack: () => void;
  onSend: (text: string) => Promise<void>;
  onUpdateStatus: (status: IssueStatus, resolution: string) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<IssueStatus>(issue?.status ?? "OPEN");
  const [resolution, setResolution] = useState(issue?.resolution ?? "");
  const [updating, setUpdating] = useState(false);
  const [actionError, setActionError] = useState("");

  if (busy) return <LoadingState />;
  if (!issue) {
    return (
      <EmptyState
        title="Обращение не найдено"
        description="Проверьте доступ или вернитесь к списку."
      />
    );
  }

  async function submitMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!text.trim()) return;
    setActionError("");
    try {
      await onSend(text.trim());
      setText("");
    } catch (error) {
      setActionError(getErrorMessage(error));
    }
  }

  async function submitStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError("");
    setUpdating(true);
    try {
      await onUpdateStatus(status, resolution.trim());
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setUpdating(false);
    }
  }

  return (
    <section className="issue-detail-layout">
      <div className="content-card issue-summary">
        <button className="back-button" onClick={onBack}>
          ← К обращениям
        </button>
        <span className="eyebrow">Обращение #{issue.id}</span>
        <h2>{issue.title}</h2>
        <div className="issue-meta">
          <span
            className={`severity-tag severity-${issue.severity.toLowerCase()}`}
          >
            {severityLabels[issue.severity]}
          </span>
          <span className={`status-chip status-${status.toLowerCase()}`}>
            {statusLabels[status]}
          </span>
        </div>
        <p className="issue-description">{issue.description}</p>
        <dl className="issue-facts">
          <div>
            <dt>Оборудование</dt>
            <dd>{issue.equipment?.name ?? "Не указано"}</dd>
          </div>
          <div>
            <dt>Автор</dt>
            <dd>{issue.reporter.fullName}</dd>
          </div>
          <div>
            <dt>Оператор</dt>
            <dd>{issue.operator?.fullName ?? "Не назначен"}</dd>
          </div>
        </dl>
        <form className="status-form" onSubmit={submitStatus}>
          <label>
            Статус
            <select
              onChange={(event) => setStatus(event.target.value as IssueStatus)}
              value={status}
            >
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {status === "RESOLVED" && (
            <label>
              Итоговое решение
              <textarea
                onChange={(event) => setResolution(event.target.value)}
                placeholder="Опишите выполненные действия"
                rows={3}
                value={resolution}
              />
            </label>
          )}
          <ErrorNotice message={actionError} />
          <button className="button button-secondary" disabled={updating}>
            {updating ? "Сохраняем…" : "Сохранить статус"}
          </button>
        </form>
      </div>

      <div className="content-card chat-card">
        <div className="chat-heading">
          <div>
            <span className="eyebrow">Обращение #{issue.id}</span>
            <h3>Переписка</h3>
          </div>
          <span className="live-label">
            <span className="pulse-dot" />
            История сообщений
          </span>
        </div>
        <div className="chat-messages" aria-live="polite">
          {messages.length === 0 ? (
            <EmptyState
              title="Сообщений пока нет"
              description="Отправьте первое сообщение по обращению."
            />
          ) : (
            messages.map((message) => (
              <article
                className={`chat-message ${message.senderType === "WORKER" ? "chat-message-own" : ""}`}
                key={message.id}
              >
                <div className="message-meta">
                  <strong>
                    {message.sender?.fullName ??
                      (message.senderType === "AI"
                        ? "ИИ-ассистент"
                        : message.senderType === "SYSTEM"
                          ? "Система"
                          : "Участник")}
                  </strong>
                  <time>{formatDate(message.createdAt)}</time>
                </div>
                <p>{message.text}</p>
              </article>
            ))
          )}
        </div>
        <form className="chat-compose" onSubmit={submitMessage}>
          <label className="sr-only" htmlFor="chat-message">
            Сообщение
          </label>
          <textarea
            id="chat-message"
            onChange={(event) => setText(event.target.value)}
            placeholder="Напишите сообщение…"
            rows={2}
            value={text}
          />
          <button
            className="button button-primary"
            disabled={sending || !text.trim()}
          >
            {sending ? "Отправка…" : "Отправить"}
          </button>
        </form>
        <p className="chat-disclaimer">
          Ответы ИИ на сообщения работника и сообщения оператора сохраняются в
          общей истории обращения.
        </p>
      </div>
    </section>
  );
}

function AnalyticsPage({
  dashboard,
  statuses,
  severities,
  busy,
}: {
  dashboard: AnalyticsDashboard | null;
  statuses: StatusCount[];
  severities: SeverityCount[];
  busy: boolean;
}) {
  if (busy && !dashboard) return <LoadingState />;
  if (!dashboard) {
    return (
      <EmptyState
        title="Аналитика не загружена"
        description="Повторите запрос или проверьте доступность API."
      />
    );
  }

  const maxStatus = Math.max(1, ...statuses.map((item) => item.count));
  const maxSeverity = Math.max(1, ...severities.map((item) => item.count));
  const statusLabelsShort: Record<IssueStatus, string> = statusLabels;

  return (
    <>
      <div className="stat-grid">
        <StatCard
          label="Оборудование"
          value={dashboard.equipment.total}
          note={`${dashboard.equipment.active} активных`}
          accent="blue"
        />
        <StatCard
          label="Чек-листы"
          value={dashboard.checklists.total}
          note={`${dashboard.checklists.submitted} отправлено`}
        />
        <StatCard
          label="Открытые обращения"
          value={dashboard.issues.open}
          note={`${dashboard.issues.total} всего`}
          accent="amber"
        />
        <StatCard
          label="Критические"
          value={dashboard.issues.critical}
          note={`${dashboard.issues.warning} предупреждений`}
          accent="red"
        />
      </div>
      <div className="chart-grid">
        <section className="content-card chart-card">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Текущий доступный набор</span>
              <h3>Обращения по статусу</h3>
            </div>
          </div>
          {statuses.map((item) => (
            <div className="bar-row" key={item.status}>
              <span>{statusLabelsShort[item.status]}</span>
              <div className="bar-track">
                <span
                  className="bar-fill bar-green"
                  style={{ width: `${(item.count / maxStatus) * 100}%` }}
                />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))}
        </section>
        <section className="content-card chart-card">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Серьёзность</span>
              <h3>Уровни отклонений</h3>
            </div>
          </div>
          {severities.map((item) => (
            <div className="bar-row" key={item.severity}>
              <span>{severityLabels[item.severity]}</span>
              <div className="bar-track">
                <span
                  className={`bar-fill bar-${item.severity.toLowerCase()}`}
                  style={{ width: `${(item.count / maxSeverity) * 100}%` }}
                />
              </div>
              <strong>{item.count}</strong>
            </div>
          ))}
        </section>
      </div>
      <div className="notice notice-info">
        <span className="notice-icon">i</span>
        <span>
          Backend предоставляет счётчики и распределения. Периоды, фильтры,
          производственные тренды и экспорт пока недоступны.
        </span>
      </div>
    </>
  );
}

function NotificationsPage({
  notifications,
  busy,
  onMarkRead,
}: {
  notifications: Notification[];
  busy: boolean;
  onMarkRead: (notification: Notification) => void;
}) {
  if (busy) return <LoadingState />;
  if (notifications.length === 0) {
    return (
      <EmptyState
        title="Уведомлений нет"
        description="Новые уведомления появятся здесь."
      />
    );
  }

  return (
    <section className="content-card">
      <div className="section-heading section-heading-card">
        <div>
          <span className="eyebrow">События</span>
          <h2>Уведомления</h2>
        </div>
        <span className="count-pill">
          {notifications.filter((notification) => !notification.isRead).length}{" "}
          непрочитано
        </span>
      </div>
      <div className="record-list">
        {notifications.map((notification) => (
          <article
            className={`notification-row ${notification.isRead ? "notification-read" : ""}`}
            key={notification.id}
          >
            <span className="notification-dot" />
            <div className="record-main">
              <strong>{notification.text}</strong>
              <small>
                {formatDate(notification.createdAt)}
                {notification.issueId
                  ? ` · Обращение #${notification.issueId}`
                  : ""}
              </small>
            </div>
            {!notification.isRead && (
              <button
                className="text-button"
                onClick={() => onMarkRead(notification)}
              >
                Отметить прочитанным
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

export default function Dashboard() {
  const session = useSyncExternalStore(
    subscribeToSession,
    readSessionSnapshot,
    getServerSessionSnapshot,
  );
  const [activePage, setActivePage] = useState<Page>("overview");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [checklists, setChecklists] = useState<Checklist[]>([]);
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
  const [selectedChecklist, setSelectedChecklist] = useState<Checklist | null>(
    null,
  );
  const [normResult, setNormResult] = useState<NormCheckResponse | null>(null);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [selectedIssue, setSelectedIssue] = useState<Issue | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsDashboard | null>(null);
  const [statuses, setStatuses] = useState<StatusCount[]>([]);
  const [severities, setSeverities] = useState<SeverityCount[]>([]);

  const role = session?.user.role;
  const selectedChecklistId = selectedChecklist?.id;
  const selectedIssueId = selectedIssue?.id;
  const navigation = useMemo(() => {
    if (role === "WORKER") {
      return [
        { id: "overview" as const, label: "Обзор", icon: "⌂" },
        { id: "checklists" as const, label: "Чек-листы", icon: "☷" },
        { id: "assistant" as const, label: "ИИ-помощник", icon: "✦" },
        { id: "notifications" as const, label: "Уведомления", icon: "◉" },
      ];
    }
    if (role === "OPERATOR") {
      return [
        { id: "overview" as const, label: "Обзор", icon: "⌂" },
        { id: "issues" as const, label: "Обращения", icon: "!" },
        { id: "notifications" as const, label: "Уведомления", icon: "◉" },
      ];
    }
    if (role === "MANAGER" || role === "ADMIN") {
      return [
        { id: "overview" as const, label: "Обзор", icon: "⌂" },
        { id: "analytics" as const, label: "Аналитика", icon: "▥" },
        { id: "issues" as const, label: "Обращения", icon: "!" },
        { id: "notifications" as const, label: "Уведомления", icon: "◉" },
      ];
    }
    return [];
  }, [role]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const token = session.access_token;
    const userRole = session.user.role;

    async function loadPage() {
      setBusy(true);
      setError("");
      try {
        if (activePage === "overview") {
          if (userRole === "WORKER") {
            const [checklistData, notificationData] = await Promise.all([
              getChecklists(token),
              getNotifications(token),
            ]);
            if (!cancelled) {
              setChecklists(checklistData);
              setNotifications(notificationData);
            }
          } else if (userRole === "OPERATOR") {
            const [issueData, notificationData] = await Promise.all([
              getIssues(token),
              getNotifications(token),
            ]);
            if (!cancelled) {
              setIssues(issueData);
              setNotifications(notificationData);
            }
          } else {
            const data = await getAnalyticsDashboard(token);
            if (!cancelled) setAnalytics(data);
          }
        } else if (activePage === "checklists") {
          const [data, templateData] = await Promise.all([
            getChecklists(token),
            getChecklistTemplates(token),
          ]);
          if (!cancelled) {
            setChecklists(data);
            setTemplates(templateData);
          }
        } else if (
          activePage === "checklist-detail" &&
          selectedChecklistId !== undefined
        ) {
          const data = await getChecklist(token, selectedChecklistId);
          if (!cancelled) setSelectedChecklist(data);
        } else if (activePage === "issues" || activePage === "assistant") {
          const data = await getIssues(token);
          if (!cancelled) setIssues(data);
        } else if (
          activePage === "issue-detail" &&
          selectedIssueId !== undefined
        ) {
          const [issueData, messageData] = await Promise.all([
            getIssue(token, selectedIssueId),
            getMessages(token, selectedIssueId),
          ]);
          if (!cancelled) {
            setSelectedIssue(issueData);
            setMessages(messageData);
          }
        } else if (activePage === "analytics") {
          const [dashboardData, statusData, severityData] = await Promise.all([
            getAnalyticsDashboard(token),
            getIssueStatuses(token),
            getIssueSeverities(token),
          ]);
          if (!cancelled) {
            setAnalytics(dashboardData);
            setStatuses(statusData);
            setSeverities(severityData);
          }
        } else if (activePage === "notifications") {
          const data = await getNotifications(token);
          if (!cancelled) setNotifications(data);
        }
      } catch (loadError) {
        if (!cancelled) setError(getErrorMessage(loadError));
      } finally {
        if (!cancelled) setBusy(false);
      }
    }

    void loadPage();
    return () => {
      cancelled = true;
    };
  }, [activePage, selectedChecklistId, selectedIssueId, session]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    getProfile(session.access_token)
      .then((profile) => {
        if (
          cancelled ||
          JSON.stringify(profile) === JSON.stringify(session.user)
        ) {
          return;
        }
        const updatedSession = { ...session, user: profile };
        window.localStorage.setItem(
          SESSION_KEY,
          JSON.stringify(updatedSession),
        );
        notifySessionChanged();
      })
      .catch((profileError: unknown) => {
        if (cancelled) return;
        if (profileError instanceof ApiError && profileError.status === 401) {
          window.localStorage.removeItem(SESSION_KEY);
          notifySessionChanged();
        }
        setError(getErrorMessage(profileError));
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  async function handleLogin(loginValue: string, password: string) {
    const result = await login(loginValue, password);
    const profile = await getProfile(result.access_token);
    window.localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({ ...result, user: profile }),
    );
    notifySessionChanged();
    setActivePage("overview");
    setError("");
  }

  function signOut() {
    window.localStorage.removeItem(SESSION_KEY);
    notifySessionChanged();
    setChecklists([]);
    setTemplates([]);
    setIssues([]);
    setNotifications([]);
    setSelectedChecklist(null);
    setSelectedIssue(null);
  }

  async function handleCreateChecklist(input: {
    templateId: number;
    departmentId: number;
    date: string;
    shift: "MORNING" | "DAY" | "NIGHT";
  }) {
    if (!session) return;
    const created = await createChecklist(session.access_token, input);
    const checklist = { ...created, values: [] };
    setChecklists((current) => [checklist, ...current]);
    setSelectedChecklist(checklist);
    setNormResult(null);
    setActivePage("checklist-detail");
  }

  async function handleSubmitChecklist(
    values: Array<{
      templateItemId: number;
      numberValue?: number;
      done?: boolean;
      failReason?: string;
    }>,
  ) {
    if (!session || !selectedChecklist) return;
    const result = await submitChecklist(
      session.access_token,
      selectedChecklist.id,
      values,
    );
    setSelectedChecklist(result.checklist);
    setChecklists((current) =>
      current.map((item) =>
        item.id === result.checklist.id ? result.checklist : item,
      ),
    );
    setNormResult(result.normCheck);
    setIssues(await getIssues(session.access_token));
  }

  async function handleSaveChecklistDraft(
    values: Array<{
      templateItemId: number;
      numberValue?: number;
      done?: boolean;
      failReason?: string;
    }>,
  ) {
    if (!session || !selectedChecklist) return;
    await saveChecklistValues(
      session.access_token,
      selectedChecklist.id,
      values,
    );
    const updatedChecklist = await getChecklist(
      session.access_token,
      selectedChecklist.id,
    );
    setSelectedChecklist(updatedChecklist);
    setChecklists((current) =>
      current.map((item) =>
        item.id === updatedChecklist.id ? updatedChecklist : item,
      ),
    );
  }

  function openChecklist(checklist: Checklist) {
    setSelectedChecklist(checklist);
    setNormResult(null);
    setActivePage("checklist-detail");
  }

  function openIssue(issue: Issue) {
    setSelectedIssue(issue);
    setActivePage("issue-detail");
  }

  async function handleRunNorms() {
    if (!session || !selectedChecklist) return;
    setBusy(true);
    setError("");
    try {
      const result = await runNormCheck(
        session.access_token,
        selectedChecklist.id,
      );
      setNormResult(result);
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function handleSendMessage(text: string) {
    if (!session || !selectedIssue) return;
    setSending(true);
    try {
      await sendMessage(session.access_token, selectedIssue.id, text);
      setMessages(await getMessages(session.access_token, selectedIssue.id));
    } catch (sendError) {
      try {
        setMessages(await getMessages(session.access_token, selectedIssue.id));
      } catch (historyError) {
        throw new Error(
          `${getErrorMessage(sendError)}. Не удалось обновить историю: ${getErrorMessage(historyError)}`,
        );
      }
      throw sendError;
    } finally {
      setSending(false);
    }
  }

  async function handleStatusUpdate(status: IssueStatus, resolution: string) {
    if (!session || !selectedIssue) return;
    const updated = await updateIssueStatus(
      session.access_token,
      selectedIssue.id,
      status,
      resolution || undefined,
    );
    setSelectedIssue({ ...selectedIssue, ...updated });
    setIssues((current) =>
      current.map((issue) =>
        issue.id === updated.id ? { ...issue, ...updated } : issue,
      ),
    );
  }

  async function handleMarkRead(notification: Notification) {
    if (!session) return;
    setError("");
    try {
      const updated = await markNotificationRead(
        session.access_token,
        notification.id,
      );
      setNotifications((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  }

  if (!session) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  const pageTitle =
    activePage === "checklist-detail" && selectedChecklist
      ? `Чек-лист #${selectedChecklist.id}`
      : activePage === "issue-detail" && selectedIssue
        ? `Обращение #${selectedIssue.id}`
        : pageTitles[activePage];
  const unreadCount = notifications.filter((item) => !item.isRead).length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Link
          className="brand-lockup sidebar-brand"
          href="/"
          aria-label="PlantPulse"
        >
          <div className="brand-mark">P</div>
          <div>
            <span className="brand-name">PlantPulse</span>
            <span className="brand-caption">Производство</span>
          </div>
        </Link>
        <div className="nav-caption">РАБОЧЕЕ ПРОСТРАНСТВО</div>
        <nav className="side-nav" aria-label="Основная навигация">
          {navigation.map((item) => (
            <button
              className={`nav-item ${activePage === item.id || ((item.id === "issues" || item.id === "assistant") && activePage === "issue-detail") || (item.id === "checklists" && activePage === "checklist-detail") ? "nav-item-active" : ""}`}
              key={item.id}
              onClick={() => setActivePage(item.id)}
            >
              <span className="nav-icon">{item.icon}</span>
              {item.label}
              {item.id === "notifications" && unreadCount > 0 && (
                <span className="nav-count">{unreadCount}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="connection-card">
            <span className="connection-indicator" />
            <div>
              <strong>Подключение активно</strong>
              <small>Доступ к API проверяется при запросе</small>
            </div>
          </div>
          <button className="profile-button" onClick={signOut}>
            <span className="avatar">
              {session.user.fullName.slice(0, 1).toUpperCase()}
            </span>
            <span className="profile-copy">
              <strong>{session.user.fullName}</strong>
              <small>{roleLabels[session.user.role]}</small>
            </span>
            <span className="signout-icon" aria-hidden="true">
              ↗
            </span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>PlantPulse</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{pageTitle}</strong>
          </div>
          <div className="topbar-user">
            <span className="role-pill">
              <span className="role-indicator" />
              {roleLabels[session.user.role]}
            </span>
            <span className="topbar-date">
              {new Intl.DateTimeFormat("ru-RU", {
                weekday: "short",
                day: "numeric",
                month: "short",
              }).format(new Date())}
            </span>
          </div>
        </header>

        <div className="mobile-nav">
          {navigation.map((item) => (
            <button
              className={activePage === item.id ? "mobile-nav-active" : ""}
              key={item.id}
              onClick={() => setActivePage(item.id)}
            >
              <span>{item.icon}</span>
              {item.label}
            </button>
          ))}
        </div>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <span className="eyebrow">
                PlantPulse · {roleLabels[session.user.role]}
              </span>
              <h1>{pageTitle}</h1>
            </div>
            {activePage === "issues" && (
              <span className="updated-note">Данные загружаются из API</span>
            )}
          </div>
          <ErrorNotice message={error} />

          {activePage === "overview" && (
            <Overview
              analytics={analytics}
              checklists={checklists}
              issues={issues}
              onNavigate={setActivePage}
              user={session.user}
            />
          )}
          {activePage === "checklists" && (
            <ChecklistsPage
              busy={busy}
              checklists={checklists}
              templates={templates}
              onOpen={openChecklist}
              onCreate={handleCreateChecklist}
            />
          )}
          {activePage === "checklist-detail" && (
            <ChecklistDetail
              key={selectedChecklist?.id}
              busy={busy}
              checklist={selectedChecklist}
              template={
                templates.find(
                  (item) => item.id === selectedChecklist?.templateId,
                ) ?? null
              }
              normResult={normResult}
              onBack={() => setActivePage("checklists")}
              onSaveDraft={handleSaveChecklistDraft}
              onRunNorms={handleRunNorms}
              onSubmit={handleSubmitChecklist}
            />
          )}
          {activePage === "issues" && (
            <IssuesPage busy={busy} issues={issues} onOpen={openIssue} />
          )}
          {activePage === "assistant" && (
            <IssuesPage
              busy={busy}
              issues={issues}
              onOpen={openIssue}
              title="Выберите обращение для помощи ИИ"
            />
          )}
          {activePage === "issue-detail" && (
            <IssueDetail
              key={selectedIssue?.id}
              busy={busy}
              issue={selectedIssue}
              messages={messages}
              onBack={() =>
                setActivePage(role === "WORKER" ? "assistant" : "issues")
              }
              onSend={handleSendMessage}
              onUpdateStatus={handleStatusUpdate}
              sending={sending}
            />
          )}
          {activePage === "analytics" && (
            <AnalyticsPage
              busy={busy}
              dashboard={analytics}
              severities={severities}
              statuses={statuses}
            />
          )}
          {activePage === "notifications" && (
            <NotificationsPage
              busy={busy}
              notifications={notifications}
              onMarkRead={handleMarkRead}
            />
          )}
        </div>
        <footer className="app-footer">
          <span>PlantPulse</span>
          <span>Производственные процессы под контролем</span>
        </footer>
      </main>
    </div>
  );
}
