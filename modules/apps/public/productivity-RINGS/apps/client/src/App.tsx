import { useMemo, useState } from "react";
import { Icon, Modal, Toast } from "./components/ui";
import CandidatePage from "./modules/CandidatePage";
import ExecutionPage from "./modules/ExecutionPage";
import HomePage from "./modules/HomePage";
import PlanningPage from "./modules/PlanningPage";
import ReviewPage from "./modules/ReviewPage";
import SettingsPage from "./modules/SettingsPage";
import TrashPage from "./modules/TrashPage";
import { readCore } from "./workspace/types";
import { emptyWorkspaceData, useWorkspace } from "./workspace/useWorkspace";

interface NavItemConfig {
  id: string;
  label: string;
  visible?: boolean;
  icon?: string;
}

const DEFAULT_SIDEBAR: NavItemConfig[] = [
  { id: "home", label: "调度首页", icon: "home", visible: true },
  { id: "candidate", label: "候选事项", icon: "candidate", visible: true },
  { id: "planning", label: "规划", icon: "planning", visible: true },
  { id: "execution", label: "执行管理", icon: "execution", visible: true },
  { id: "review", label: "复盘与统计", icon: "review", visible: true },
  { id: "settings", label: "设置", icon: "settings", visible: true },
  { id: "trash", label: "回收站", icon: "trash", visible: true },
];

const DEFAULT_TOP: NavItemConfig[] = [
  { id: "capture", label: "快速捕捉", icon: "plus", visible: true },
  { id: "task", label: "新建任务", icon: "execution", visible: true },
  { id: "goal", label: "新建目标", icon: "target", visible: true },
  { id: "help", label: "帮助", icon: "help", visible: true },
];

function readNav(items: unknown, fallback: NavItemConfig[]): NavItemConfig[] {
  if (!Array.isArray(items)) return fallback;
  const valid = items.filter((item): item is NavItemConfig =>
    item !== null && typeof item === "object" && typeof (item as NavItemConfig).id === "string" &&
    typeof (item as NavItemConfig).label === "string");
  return valid.length ? valid : fallback;
}

export default function App() {
  const workspace = useWorkspace();
  const [page, setPage] = useState("home");
  const [toast, setToast] = useState("");
  const [quickAction, setQuickAction] = useState<string | null>(null);
  const [initOpen, setInitOpen] = useState(false);

  const { snapshot, needsInit, loading, error, saving } = workspace;
  const data = snapshot?.data;
  const prefs = (data?.["rings-app-preferences-v10"] ?? {}) as Record<string, unknown>;
  const workspaceName = typeof prefs.workspaceName === "string" ? prefs.workspaceName : "RINGS";
  const workspaceSubtitle = typeof prefs.workspaceSubtitle === "string" ? prefs.workspaceSubtitle : "年轮 · Personal OS";

  const navConfig = data?.["rings-nav-config-v08"] as { sidebar?: unknown; top?: unknown } | undefined;
  const sidebar = useMemo(() => readNav(navConfig?.sidebar, DEFAULT_SIDEBAR).filter((item) => item.visible !== false), [navConfig]);
  const topActions = useMemo(() => readNav(navConfig?.top, DEFAULT_TOP).filter((item) => item.visible !== false), [navConfig]);

  const core = readCore(snapshot);
  const activeCounts = useMemo(() => {
    if (!core) return { tasks: 0, candidates: 0, goals: 0 };
    const count = (key: string) => {
      const rows = core[key];
      return Array.isArray(rows) ? rows.filter((row) => !(row as { deletedAt?: unknown }).deletedAt).length : 0;
    };
    return { tasks: count("tasks"), candidates: count("candidates"), goals: count("goals") };
  }, [core]);

  function notify(message: string) { setToast(message); }
  function runQuickAction(id: string) {
    if (["capture", "task", "goal", "event"].includes(id)) {
      setQuickAction(id);
    } else if (["home", "candidate", "planning", "execution", "review", "settings", "trash"].includes(id)) {
      setPage(id);
    } else {
      notify("该快捷操作暂未接入。");
    }
  }

  const pageProps = { page, setPage, notify, quickAction, clearQuickAction: () => setQuickAction(null) };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Icon name="home" size={23} /></div>
          <div><div className="brand-name">{workspaceName}</div><div className="brand-sub">{workspaceSubtitle}</div></div>
        </div>
        <div className="workspace-label">工作区</div>
        <nav className="nav">
          {sidebar.map((item, index) => (
            <span key={item.id}>
              {index === 4 && <div className="nav-separator" />}
              <button className={`nav-item ${page === item.id ? "active" : ""}`} onClick={() => setPage(item.id)}>
                <Icon name={item.icon ?? item.id} />
                <span>{item.label}</span>
                {item.id === "candidate" && <em className="nav-count">{activeCounts.candidates}</em>}
                {item.id === "execution" && <em className="nav-count">{activeCounts.tasks}</em>}
              </button>
            </span>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <div className="note-top"><span className="note-dot" />本机工作台</div>
            <p>数据保存在本机数据库。{saving ? "正在写入…" : "修改会自动保存。"}</p>
          </div>
          <div className="profile">
            <div className="avatar">R</div>
            <div><div className="profile-name">本地空间</div><div className="profile-caption">RINGS v1.7.1</div></div>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">工作台 / <strong>{sidebar.find((item) => item.id === page)?.label ?? "调度首页"}</strong></div>
          <div className="top-spacer" />
          <div className="searchbox"><Icon name="search" /><input placeholder="搜索任务、目标与候选事项…" aria-label="搜索" /><kbd>⌘ K</kbd></div>
          {topActions.map((item) => (
            <button key={item.id} className="icon-button" title={item.label} onClick={() => runQuickAction(item.id)}>
              <Icon name={item.icon ?? "plus"} />
            </button>
          ))}
        </header>

        {error && <div className="alert" role="alert" style={{ margin: "14px 30px 0" }}>{error}</div>}

        <div className="content">
          {loading ? (
            <div className="empty-state">正在载入本机工作台…</div>
          ) : (
            <>
              {page === "home" && <HomePage {...pageProps} />}
              {page === "candidate" && <CandidatePage {...pageProps} />}
              {page === "planning" && <PlanningPage {...pageProps} />}
              {page === "execution" && <ExecutionPage {...pageProps} />}
              {page === "review" && <ReviewPage {...pageProps} />}
              {page === "settings" && <SettingsPage {...pageProps} />}
              {page === "trash" && <TrashPage {...pageProps} />}
            </>
          )}
        </div>
      </main>

      {needsInit && !initOpen && <Modal title="建立本机工作台" onClose={() => setInitOpen(true)}
        footer={<button className="primary-button" onClick={() => { void workspace.initialize(emptyWorkspaceData()).then((ok) => { if (ok) notify("已建立空白工作台。"); }); }}>建立空白工作台</button>}>
        <p>之后的记录会保存到本机数据库。你也可以从旧浏览器记录或备份文件导入。</p>
      </Modal>}
      {toast && <Toast message={toast} onDone={() => setToast("")} />}
    </div>
  );
}
