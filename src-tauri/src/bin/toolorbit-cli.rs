use toolorbit_core::pipe_protocol;

use clap::{Parser, Subcommand};
use pipe_protocol::{Reply, Request};
use serde_json::{json, Value};
use std::{
    fs::{File, OpenOptions},
    io::{self, IsTerminal, Read, Write},
    process::ExitCode,
    thread,
    time::{Duration, Instant},
};

#[derive(Parser)]
#[command(name = "toolorbit-cli", version, about = "查询与操作本机ToolOrbit资源")]
struct Args {
    /// 返回固定的机器可读 JSON。
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    command: Action,
}

#[derive(Subcommand)]
enum Action {
    /// 检查本机核心、管道与资源索引。
    Doctor,
    /// 列出软件、项目和文件夹。
    Resources {
        /// 按名称、路径或分类过滤。
        #[arg(long)]
        query: Option<String>,
    },
    /// 查看启动配置及运行实例。
    Status,
    /// 读取运行实例的日志，也可使用 baidu-pan-transfers。
    Logs { id: String },
    /// 预览登记资源或配置的启动命令。
    Inspect { id: String },
    /// 启动已登记资源或配置。
    Start {
        id: String,
        /// 确认执行已核验的启动命令。
        #[arg(long)]
        yes: bool,
    },
    /// 停止运行实例，或停止指定登记 ID 的活动实例。
    Stop {
        id: String,
        /// 在优雅停止超时后请求强制结束。
        #[arg(long)]
        force: bool,
        /// 确认强制停止。
        #[arg(long)]
        yes: bool,
    },
}

fn connect() -> Result<File, String> {
    let sid = pipe_protocol::current_sid().map_err(|error| error.to_string())?;
    let name = pipe_protocol::pipe_name(&sid);
    let open = || OpenOptions::new().read(true).write(true).open(&name);
    match open() {
        Ok(pipe) => return Ok(pipe),
        Err(error) if error.raw_os_error() == Some(2) => {
            let app = std::env::current_exe()
                .map_err(|error| error.to_string())?
                .with_file_name("toolorbit.exe");
            pipe_protocol::start_detached(&app, "--core")
                .map_err(|error| format!("无法启动ToolOrbit核心：{error}"))?;
        }
        Err(error) if error.raw_os_error() == Some(231) => {}
        Err(error) => return Err(error.to_string()),
    }
    let deadline = Instant::now() + Duration::from_secs(8);
    loop {
        match open() {
            Ok(pipe) => return Ok(pipe),
            Err(error)
                if Instant::now() < deadline && matches!(error.raw_os_error(), Some(2 | 231)) =>
            {
                thread::sleep(Duration::from_millis(120))
            }
            Err(error) => return Err(format!("无法连接ToolOrbit核心：{error}")),
        }
    }
}

fn send(request: Request) -> Result<Value, String> {
    let mut pipe = connect()?;
    let bytes = serde_json::to_vec(&request).map_err(|error| error.to_string())?;
    if bytes.len() > pipe_protocol::REQUEST_LIMIT {
        return Err("请求过长".into());
    }
    pipe.write_all(&(bytes.len() as u32).to_le_bytes())
        .and_then(|_| pipe.write_all(&bytes))
        .map_err(|error| error.to_string())?;
    let mut size = [0_u8; 4];
    pipe.read_exact(&mut size)
        .map_err(|error| error.to_string())?;
    let size = u32::from_le_bytes(size) as usize;
    if size > pipe_protocol::RESPONSE_LIMIT {
        return Err("核心响应过长".into());
    }
    let mut body = vec![0; size];
    pipe.read_exact(&mut body)
        .map_err(|error| error.to_string())?;
    let reply: Reply = serde_json::from_slice(&body).map_err(|error| error.to_string())?;
    if reply.ok {
        Ok(reply.data.unwrap_or(Value::Null))
    } else {
        Err(reply.error.unwrap_or_else(|| "核心调用失败".into()))
    }
}

fn confirmation(yes: bool, json: bool, preview: &Value) -> Result<(), String> {
    if yes {
        return Ok(());
    }
    if json || !io::stdin().is_terminal() {
        return Err(format!("请先核对预览，再用 --yes 确认。{preview}"));
    }
    eprintln!(
        "{}\n请输入 y 确认。",
        serde_json::to_string_pretty(preview).unwrap_or_default()
    );
    let mut answer = String::new();
    io::stdin()
        .read_line(&mut answer)
        .map_err(|error| error.to_string())?;
    if answer.trim().eq_ignore_ascii_case("y") {
        Ok(())
    } else {
        Err("操作已取消".into())
    }
}

fn run(args: Args) -> Result<Value, String> {
    match args.command {
        Action::Doctor => send(Request::Doctor),
        Action::Resources { query } => {
            let mut result = send(Request::Resources)?;
            if let Some(query) = query {
                let query = query.to_lowercase();
                if let Some(entries) = result["entries"].as_array_mut() {
                    entries.retain(|entry| {
                        ["name", "category", "location"].into_iter().any(|field| {
                            entry[field]
                                .as_str()
                                .is_some_and(|value| value.to_lowercase().contains(&query))
                        })
                    });
                }
            }
            Ok(result)
        }
        Action::Status => send(Request::Status),
        Action::Logs { id } => send(Request::Logs { id }),
        Action::Inspect { id } => send(Request::Inspect { id }),
        Action::Start { id, yes } => {
            let confirmed = send(Request::Inspect { id: id.clone() })?;
            confirmation(yes, args.json, &confirmed)?;
            send(Request::Start { id, confirmed })
        }
        Action::Stop { id, force, yes } => {
            if force {
                confirmation(yes, args.json, &json!({ "forceStop": id }))?;
            }
            send(Request::Stop { id, force })
        }
    }
}

fn main() -> ExitCode {
    let machine = std::env::args_os().any(|arg| arg == "--json");
    let args = match Args::try_parse() {
        Ok(args) => args,
        Err(error) if error.exit_code() == 0 => {
            let _ = error.print();
            return ExitCode::SUCCESS;
        }
        Err(error) => {
            if machine {
                println!("{}", json!({ "ok": false, "error": error.to_string() }));
            } else {
                let _ = error.print();
            }
            return ExitCode::from(2);
        }
    };
    match run(args) {
        Ok(data) => {
            if machine {
                println!("{}", json!({ "ok": true, "data": data }));
            } else {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&data).unwrap_or_default()
                );
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            if machine {
                println!("{}", json!({ "ok": false, "error": error }));
            } else {
                eprintln!("{error}");
            }
            ExitCode::FAILURE
        }
    }
}
