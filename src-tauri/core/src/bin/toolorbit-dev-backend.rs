use std::sync::{atomic::AtomicU64, Arc};
use toolorbit_core::{core::Core, open_data, pipe, run_supervisor, web::WebServer};

fn main() {
    if let Some(code) = run_supervisor() {
        std::process::exit(code);
    }
    if let Err(error) = open_data().and_then(|(core, _data_lock)| run(core)) {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

#[tokio::main]
async fn run(core: Arc<Core>) -> std::io::Result<()> {
    let server = WebServer::default();
    let stop = Arc::new(tokio::sync::Notify::new());
    let signal = stop.clone();
    pipe::start(core.clone(), Arc::new(AtomicU64::new(pipe::timestamp())))?;
    let port = server.start(0, core, |_| None, move || signal.notify_one())?;
    println!("TOOLORBIT_DEV_READY {} {}", std::process::id(), port);
    stop.notified().await;
    server.stop();
    Ok(())
}
