import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import { EmptyState, Field, Icon, Modal } from "../components/ui";
import { readCore, type WorkspaceRecord } from "../workspace/types";
import { useWorkspace } from "../workspace/useWorkspace";
import {
  clock, formatCN, makeId, num, rows, str, todayISO, TASK_STATUS_LABELS,
  appendRecord, updateRecord, type PageProps,
} from "./shared";

type ViewMode = "day" | "week" | "month" | "year";

function shiftDate(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function weekDays(anchor: string): string[] {
  const date = new Date(`${anchor}T12:00:00`);
  const day = (date.getDay() + 6) % 7;
  const monday = shiftDate(anchor, -day);
  return Array.from({ length: 7 }, (_, index) => shiftDate(monday, index));
}

interface Draft {
  title: string;
  note: string;
  estimate: number;
  priority: string;
  date: string;
  start: string;
  category: string;
}

const EMPTY_DRAFT: Draft = {
  title: "", note: "", estimate: 45, priority: "medium", date: todayISO(),
  start: "09:00", category: "memo",
};

export default function HomePage({ notify, quickAction, clearQuickAction }: PageProps) {
  const { snapshot, update, saving } = useWorkspace();
  const core = readCore(snapshot);
  const [view, setView] = useState<ViewMode>("day");
  const [anchor, setAnchor] = useState(todayISO());
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [createType, setCreateType] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);

  const openType = quickAction && ["capture", "task", "goal", "event"].includes(quickAction) ? quickAction : createType;
  const tasks = useMemo(() => rows(core, "tasks").filter((task) => !task.done && !task.deletedAt), [core]);
  const plans = useMemo(() => rows(core, "plans"), [core]);
  const habits = useMemo(() => rows(core, "habits"), [core]);
  const candidates = useMemo(() => rows(core, "candidates"), [core]);
  const goals = useMemo(() => rows(core, "goals"), [core]);

  const pool = tasks.filter((task) => {
    const title = str(task.title).toLowerCase();
    if (query && !title.includes(query.toLowerCase()) && !str(task.note).includes(query)) return false;
    if (filter === "high" && str(task.priority) !== "high") return false;
    if (filter === "unplanned" && plans.some((plan) => plan.taskId === task.id)) return false;
    return true;
  });

  const dayPlans = plans.filter((plan) => str(plan.date) === anchor);
  const week = weekDays(anchor);
  const monthPrefix = anchor.slice(0, 7);
  const monthPlans = plans.filter((plan) => str(plan.date).startsWith(monthPrefix));

  async function createPlanFor(taskId: string, date: string, startMinutes: number) {
    const task = tasks.find((item) => item.id === taskId);
    if (!task) return;
    const conflict = plans.some((plan) => str(plan.date) === date &&
      startMinutes < num(plan.start) + num(plan.duration, 30) && num(plan.start) < startMinutes + num(task.estimate, 45));
    if (conflict && !window.confirm("这个时间段已有安排。仍然保留时间冲突吗？")) return;
    const ok = await update((data) => {
      appendRecord(data, "plans", {
        id: makeId("p"), taskId, title: str(task.title), date,
        start: startMinutes, duration: num(task.estimate, 45), type: "task", done: false, meta: "",
      });
    });
    notify(ok ? "已创建 Plan；Task 本身未复制。" : "创建计划失败。");
  }

  function onDrop(event: DragEvent, date: string, minutes: number) {
    event.preventDefault();
    const taskId = event.dataTransfer.getData("text/plain");
    if (taskId) void createPlanFor(taskId, date, minutes);
  }

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    if (!draft.title.trim() || !openType) return;
    const type = openType === "capture" ? "candidate" : openType;
    const ok = await update((data) => {
      if (type === "candidate") {
        appendRecord(data, "candidates", {
          id: makeId("c"), title: draft.title.trim(), category: draft.category, context: draft.note,
          tags: [], status: "待整理", createdAt: new Date().toISOString(), materials: [], checklist: [],
        });
      } else if (type === "task") {
        appendRecord(data, "tasks", {
          id: makeId("t"), title: draft.title.trim(), estimate: draft.estimate, priority: draft.priority,
          goal: "", deadline: "", note: draft.note, tags: [], collection: "", status: "not_started",
          subtasks: [], materials: [], executionSessions: [], thoughts: [], createdAt: new Date().toISOString(),
        });
      } else if (type === "goal") {
        appendRecord(data, "goals", {
          id: makeId("g"), title: draft.title.trim(), context: draft.note, dueDate: "",
          status: "draft", stages: [], tags: [], createdAt: new Date().toISOString(),
        });
      } else if (type === "event") {
        const [hours, minutes] = draft.start.split(":").map(Number);
        appendRecord(data, "plans", {
          id: makeId("e"), taskId: "", title: draft.title.trim(), date: draft.date,
          start: (hours || 0) * 60 + (minutes || 0), duration: 60, type: "event", done: false, meta: draft.note,
        });
      }
    });
    if (ok) {
      notify(type === "candidate" ? "已保存候选事项。" : type === "task" ? "任务已创建。" : type === "goal" ? "目标已创建。" : "事件已创建。");
      setDraft(EMPTY_DRAFT);
      setCreateType(null);
      clearQuickAction();
    }
  }

  function renderTimeline() {
    if (view === "day") {
      return (
        <div className="day-canvas">
          <div className="time-rail">
            {Array.from({ length: 25 }, (_, hour) => (
              <span key={hour} className="time-label" style={{ top: hour * 36 }}>{String(hour).padStart(2, "0")}:00</span>
            ))}
          </div>
          <div className="timeline-track" onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => onDrop(event, anchor, Math.round(event.nativeEvent.offsetY / 36) * 30)}>
            <div className="drop-hint" />
            {Array.from({ length: 24 }, (_, hour) => (
              <div key={hour} style={{ position: "absolute", left: 0, right: 0, top: hour * 36, height: 36, borderTop: "1px solid rgba(0,0,0,.02)" }} />
            ))}
            {dayPlans.map((plan) => {
              const start = num(plan.start);
              const duration = Math.max(num(plan.duration, 30), 20);
              const task = tasks.find((item) => item.id === plan.taskId);
              return (
                <button key={str(plan.id)} className={`timeline-event ${str(plan.type) === "event" ? "event" : ""} ${plan.done ? "done" : ""}`}
                  style={{ top: start / 60 * 36 + 1, height: Math.max(duration / 60 * 36 - 2, 22) }}
                  onClick={() => {
                    if (!window.confirm(`将「${str(plan.title)}」标记为${plan.done ? "未完成" : "已完成"}？`)) return;
                    void update((data) => updateRecord(data, "plans", str(plan.id), { done: !plan.done }));
                  }}>
                  <div className="event-time">{clock(start)} – {clock(start + duration)}</div>
                  <div className="event-title">{str(plan.title) || str(task?.title)}</div>
                  {duration >= 45 && <div className="event-meta">{str(plan.meta) || str(task?.priority)}</div>}
                </button>
              );
            })}
          </div>
        </div>
      );
    }
    if (view === "week") {
      return (
        <div className="week-grid">
          {week.map((date) => {
            const items = plans.filter((plan) => str(plan.date) === date);
            return (
              <div key={date} className={`week-day ${date === todayISO() ? "today" : ""}`}
                onDragOver={(event) => event.preventDefault()} onDrop={(event) => onDrop(event, date, 540)}>
                <div className="week-day-head">
                  <div className="week-day-name">{"日一二三四五六"[new Date(`${date}T12:00:00`).getDay()]}</div>
                  <div className="week-day-num">{Number(date.slice(8))}</div>
                </div>
                {items.length ? items.map((plan) => (
                  <div key={str(plan.id)} className={`week-event ${str(plan.type) === "event" ? "event" : ""} ${plan.done ? "done" : ""}`}>
                    <small>{clock(num(plan.start))}</small>{str(plan.title)}
                  </div>
                )) : <div className="week-drop-note">拖入任务安排</div>}
              </div>
            );
          })}
        </div>
      );
    }
    if (view === "month") {
      const first = new Date(`${monthPrefix}-01T12:00:00`);
      const offset = (first.getDay() + 6) % 7;
      const days = Array.from({ length: 42 }, (_, index) => shiftDate(`${monthPrefix}-01`, index - offset));
      return (
        <div className="month-grid">
          {"一二三四五六日".split("").map((day) => <div key={day} className="month-weekday">{day}</div>)}
          {days.map((date) => {
            const items = plans.filter((plan) => str(plan.date) === date);
            return (
              <div key={date} className={`month-cell ${date.slice(0, 7) !== monthPrefix ? "muted" : ""} ${date === anchor ? "selected" : ""}`}
                onClick={() => { setAnchor(date); setView("day"); }}>
                <div className="month-day-number">{Number(date.slice(8))}</div>
                {items.slice(0, 3).map((plan) => (
                  <span key={str(plan.id)} className={`month-chip ${str(plan.type) === "event" ? "event" : ""}`}>{str(plan.title)}</span>
                ))}
              </div>
            );
          })}
        </div>
      );
    }
    const quarters = Array.from({ length: 4 }, (_, index) => index + 1);
    return (
      <div className="year-grid">
        {quarters.map((quarter) => {
          const items = plans.filter((plan) => Number(str(plan.date).slice(5, 7)) >= (quarter - 1) * 3 + 1 && Number(str(plan.date).slice(5, 7)) <= quarter * 3);
          return (
            <div key={quarter} className="quarter-card">
              <div className="quarter-top"><span className="quarter-title">第 {quarter} 季度</span><span className="quarter-caption">{items.length} 项安排</span></div>
              <div className="quarter-line"><div style={{ height: "100%", width: `${Math.min(items.length * 8, 100)}%`, background: "#426b58" }} /></div>
              {items.slice(0, 4).map((plan) => <div key={str(plan.id)} className="month-chip">{formatCN(plan.date)} · {str(plan.title)}</div>)}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <>
      <div className="page-heading">
        <div><div className="eyebrow">WORKSPACE</div><h1>可视化调度</h1><div className="page-subtitle">把想法、任务与时间安排放在同一张工作台上。</div></div>
        <div className="heading-date"><Icon name="calendar" />{new Date(`${anchor}T12:00:00`).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</div>
      </div>

      <div className="quick-actions">
        <span className="quick-label">快速创建</span>
        <button className="quick-action" onClick={() => setCreateType("capture")}><span className="qa-icon qa-capture">✦</span>快速捕捉</button>
        <button className="quick-action" onClick={() => setCreateType("task")}><span className="qa-icon qa-task">✓</span>新建任务</button>
        <button className="quick-action" onClick={() => setCreateType("goal")}><span className="qa-icon qa-goal">◎</span>新建目标</button>
        <button className="quick-action" onClick={() => setCreateType("habit")}><span className="qa-icon qa-habit">↻</span>新建习惯</button>
        <button className="quick-action" onClick={() => setCreateType("event")}><span className="qa-icon qa-event">◷</span>新建日历事件</button>
      </div>

      <div className="stats-row">
        <div className="stat-card"><div className="stat-icon green">✓</div><div><div className="stat-label">有效任务</div><div className="stat-value">{tasks.length}</div><div className="stat-meta">未完成任务</div></div></div>
        <div className="stat-card"><div className="stat-icon blue">◷</div><div><div className="stat-label">今日安排</div><div className="stat-value">{dayPlans.length}</div><div className="stat-meta">Plan 与事件</div></div></div>
        <div className="stat-card"><div className="stat-icon amber">↻</div><div><div className="stat-label">习惯</div><div className="stat-value">{habits.length}</div><div className="stat-meta">持续行为</div></div></div>
        <div className="stat-card"><div className="stat-icon coral">✦</div><div><div className="stat-label">候选事项</div><div className="stat-value">{candidates.length}</div><div className="stat-meta">待整理与保留</div></div></div>
      </div>

      <div className="workspace-grid">
        <section className="panel">
          <div className="panel-header">
            <div><div className="panel-title">时间轴</div><div className="panel-description">点击安排可切换完成状态</div></div>
            <div className="panel-header-spacer" />
            <div className="view-switch" role="tablist">
              {(["day", "week", "month", "year"] as ViewMode[]).map((mode) => (
                <button key={mode} role="tab" aria-selected={view === mode} className={view === mode ? "active" : ""} onClick={() => setView(mode)}>
                  {{ day: "日", week: "周", month: "月", year: "年" }[mode]}
                </button>
              ))}
            </div>
            <div className="date-controls">
              <button onClick={() => setAnchor(shiftDate(anchor, view === "week" ? -7 : view === "month" ? -30 : view === "year" ? -90 : -1))} aria-label="上一个"><Icon name="chevronLeft" /></button>
              <button className="today" onClick={() => setAnchor(todayISO())}>今天</button>
              <button onClick={() => setAnchor(shiftDate(anchor, view === "week" ? 7 : view === "month" ? 30 : view === "year" ? 90 : 1))} aria-label="下一个"><Icon name="chevronRight" /></button>
            </div>
          </div>
          <div className="timeline-body">
            <div className="timeline-legend">
              <span className="legend-item"><i className="legend-dot" />任务计划</span>
              <span className="legend-item"><i className="legend-dot event" />日历事件</span>
              <span className="legend-item"><i className="legend-dot habit" />习惯</span>
              <span className="legend-item"><i className="legend-dot done" />已完成</span>
            </div>
            {renderTimeline()}
          </div>
        </section>

        <section className="panel pool-panel">
          <div className="panel-header">
            <div><div className="panel-title">任务池</div><div className="panel-description">拖入左侧时间轴即可创建 Plan</div></div>
            <div className="panel-header-spacer" /><span className="count-badge">{pool.length}</span>
          </div>
          <div className="pool-tools">
            <div className="pool-search"><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索任务…" aria-label="搜索任务" /></div>
            <button className="filter-button" onClick={() => setFilter(filter === "all" ? "high" : "all")}>{filter === "all" ? "全部" : "高优先级"}</button>
            <button className="filter-button" onClick={() => setFilter(filter === "unplanned" ? "all" : "unplanned")}>未排期</button>
          </div>
          <div className="pool-list">
            {pool.length ? pool.map((task) => (
              <article key={str(task.id)} className="task-card" draggable
                onDragStart={(event) => { event.dataTransfer.setData("text/plain", str(task.id)); }}>
                <div className="task-top">
                  <span className="drag-grip">⠿</span>
                  <span className="task-name">{str(task.title)}</span>
                  <span className={`priority ${str(task.priority)}`}>{str(task.priority) === "high" ? "高" : str(task.priority) === "low" ? "低" : "中"}</span>
                </div>
                <div className="task-meta">
                  <span>◷ {formatMinutes(task.estimate)}</span>
                  <span>{TASK_STATUS_LABELS[str(task.status)] ?? str(task.status, "未开始")}</span>
                  <span>{formatCN(task.deadline)}</span>
                </div>
                <div className="task-bottom">
                  <span className="task-goal">{str(task.goal) || goals.find((goal) => goal.id === task.goalId)?.title || "无关联目标"}</span>
                  <button className="arrange-button" onClick={() => void createPlanFor(str(task.id), anchor, 540)}>安排</button>
                </div>
              </article>
            )) : <EmptyState>还没有符合条件的任务。</EmptyState>}
          </div>
          <div className="pool-footer"><span>共 <strong>{pool.length}</strong> 项待处理</span><span>{saving ? "正在保存…" : "已保存"}</span></div>
        </section>
      </div>

      {openType && (
        <Modal title={{ capture: "快速捕捉", task: "新建任务", goal: "新建目标", event: "新建日历事件", habit: "新建习惯" }[openType] ?? "新建"}
          onClose={() => { setCreateType(null); clearQuickAction(); }}
          footer={<button className="primary-button" form="rings-create-form" type="submit">保存</button>}>
          <form id="rings-create-form" className="create-form" onSubmit={(event) => void submitCreate(event)}>
            <Field label={openType === "capture" ? "记录内容" : "名称"}>
              <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} required autoFocus maxLength={160} />
            </Field>
            {openType === "capture" && <Field label="分类">
              <select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
                <option value="memo">备忘</option><option value="resource">资料</option><option value="idea">想法</option>
                <option value="wish">愿望</option><option value="lead">线索</option><option value="question">问题</option>
                <option value="decision">决策</option><option value="commitment">承诺</option><option value="event">事件</option><option value="waiting">等待</option>
              </select>
            </Field>}
            {openType === "task" && <>
              <Field label="预计时长（分钟）"><input type="number" min={1} value={draft.estimate} onChange={(event) => setDraft({ ...draft, estimate: Number(event.target.value) })} /></Field>
              <Field label="优先级"><select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}><option value="high">高</option><option value="medium">中</option><option value="low">低</option></select></Field>
            </>}
            {openType === "event" && <>
              <Field label="日期"><input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} required /></Field>
              <Field label="开始时间"><input type="time" value={draft.start} onChange={(event) => setDraft({ ...draft, start: event.target.value })} required /></Field>
            </>}
            <Field label="补充说明"><textarea rows={3} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} /></Field>
          </form>
        </Modal>
      )}
    </>
  );
}
