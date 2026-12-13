use deskbuddy_events::{decode, read_bounded, transport, vitest, Event, MAX_EVENT};
use std::{
    ffi::OsString,
    io,
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};
fn notify(event: &Event) {
    let bytes = serde_json::to_vec(event).expect("event serialization");
    if let Err(e) = decode(&bytes)
        .map_err(io::Error::other)
        .and_then(|_| transport::send(&bytes))
    {
        eprintln!("deskbuddy: notification unavailable ({e})");
    }
}
fn main() {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    match args.first().and_then(|s| s.to_str()) {
        Some("notify") if args.len() == 1 => {
            let result = read_bounded(io::stdin().lock(), MAX_EVENT)
                .map_err(|e| e.to_string())
                .and_then(|bytes| {
                    let event = decode(&bytes)?;
                    let compact = serde_json::to_vec(&event).map_err(|e| e.to_string())?;
                    transport::send(&compact).map_err(|e| e.to_string())
                });
            if let Err(e) = result {
                eprintln!("deskbuddy: {e}");
                std::process::exit(1)
            }
        }
        Some("run") => {
            let (report, separator) = if args.get(1).is_some_and(|s| s == "--vitest-report") {
                (args.get(2).cloned(), 3)
            } else {
                (None, 1)
            };
            if args.get(separator).is_none_or(|s| s != "--") || args.len() <= separator + 1 {
                usage()
            }
            let previous_report = report
                .as_ref()
                .and_then(|p| std::fs::metadata(p).ok())
                .and_then(|m| m.modified().ok());
            // Never invoke a shell; preserve every OS argument and inherit all three stdio streams.
            let status = match Command::new(&args[separator + 1])
                .args(&args[separator + 2..])
                .stdin(Stdio::inherit())
                .stdout(Stdio::inherit())
                .stderr(Stdio::inherit())
                .status()
            {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("deskbuddy: cannot start program ({e})");
                    std::process::exit(127)
                }
            };
            let success = status.success();
            let mut event = Event {
                run_id: format!(
                    "{}-{}",
                    std::process::id(),
                    SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos()
                ),
                summary: if success {
                    "Command succeeded"
                } else {
                    "Command failed"
                }
                .into(),
                success,
                counts: None,
                failures: vec![],
            };
            if let Some(path) = report {
                let result = std::fs::File::open(path)
                    .and_then(|f| {
                        if f.metadata()?.modified().ok() == previous_report {
                            return Err(io::Error::other("Report was not refreshed by this run"));
                        }
                        read_bounded(f, 8 * 1024 * 1024)
                    })
                    .map_err(|e| e.to_string())
                    .and_then(|bytes| vitest(&bytes));
                match result {
                    Ok((counts, failures)) if !success || counts.failed == 0 => {
                        event.summary = if counts.failed > 0 {
                            format!("{} tests failed. Take a look?", counts.failed)
                        } else if success {
                            format!("{} tests passed.", counts.passed)
                        } else {
                            "Command failed after test reporting".into()
                        };
                        event.counts = Some(counts);
                        event.failures = failures;
                    }
                    Ok(_) => {
                        eprintln!("deskbuddy: report disagrees with exit status; using exit status")
                    }
                    Err(e) => eprintln!("deskbuddy: {e}; using exit status"),
                }
            }
            notify(&event);
            #[cfg(unix)]
            {
                use std::os::unix::process::ExitStatusExt;
                if let Some(signal) = status.signal() {
                    unsafe {
                        libc::signal(signal, libc::SIG_DFL);
                        libc::raise(signal);
                    }
                    std::process::exit(128 + signal);
                }
            }
            std::process::exit(status.code().unwrap_or(1));
        }
        _ => usage(),
    }
}
fn usage() -> ! {
    eprintln!("Usage: deskbuddy notify < event.json\n       deskbuddy run [--vitest-report report.json] -- <program> [args...]");
    std::process::exit(2)
}
