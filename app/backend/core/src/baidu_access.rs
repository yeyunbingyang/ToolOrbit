use crate::{assets, core::{Core, Result}, privacy};
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Action {
    Status,
    Git,
    Inspect,
    Start {
        approved: bool,
        install: bool,
        project: String,
        #[serde(default, rename = "plannedPort")]
        planned_port: Option<u16>,
    },
    OpenBrowser,
    Logs,
    Stop,
    Restart,
    ForceStop,
    OpenLocation { target: String },
}

pub fn dispatch(core: &Core, action: Action, token: Option<&str>) -> Result<Value> {
    privacy::require_access(core.data_path(), token, assets::BUILTIN_ID)?;
    match action {
        Action::Status => core.status().map(|value| json!(value)),
        Action::Git => core.git().map(|value| json!(value)),
        Action::Inspect => core.inspect().map(|value| json!(value)),
        Action::Start { approved, install, project, planned_port } => core.start_with_port(approved, install, &project, planned_port).map(|_| Value::Null),
        Action::OpenBrowser => core.open_browser().map(|_| Value::Null),
        Action::Logs => core.plugin_logs().map(|value| json!(value)),
        Action::Stop => core.stop().map(|_| Value::Null),
        Action::Restart => core.restart().map(|_| Value::Null),
        Action::ForceStop => core.force_stop().map(|_| Value::Null),
        Action::OpenLocation { target } => core.open_location(&target).map(|_| Value::Null),
    }
}
