use std::process::Command;
#[test]
fn child_exit_and_arguments_survive_notification_failure() {
    #[cfg(unix)]
    {
        for code in [0, 7] {
            let output = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
                .args([
                    "run",
                    "--",
                    "/usr/bin/python3",
                    "-c",
                    "import sys; print(sys.argv[1]); sys.exit(int(sys.argv[2]))",
                    "a path with spaces; $(no shell)",
                    &code.to_string(),
                ])
                .output()
                .unwrap();
            assert_eq!(output.status.code(), Some(code));
            assert_eq!(
                String::from_utf8(output.stdout).unwrap().trim(),
                "a path with spaces; $(no shell)"
            );
        }
    }
}
#[test]
fn malformed_report_preserves_child_exit() {
    #[cfg(unix)]
    {
        let output = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
            .args([
                "run",
                "--vitest-report",
                "/dev/null",
                "--",
                "/usr/bin/false",
            ])
            .output()
            .unwrap();
        assert_eq!(output.status.code(), Some(1));
        assert!(String::from_utf8_lossy(&output.stderr).contains("using exit status"));
    }
}
#[test]
fn invalid_notify_rejected() {
    use std::io::Write;
    let mut child = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
        .arg("notify")
        .stdin(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(b"{\"command\":\"execute\"}")
        .unwrap();
    assert_eq!(child.wait().unwrap().code(), Some(1));
}

#[cfg(unix)]
#[test]
fn executable_path_with_spaces() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("deskbuddy CLI path {}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("child program");
    std::fs::write(
        &script,
        b"#!/usr/bin/python3\nimport sys\nassert sys.argv[1] == 'literal argument'\nsys.exit(9)\n",
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let result = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
        .args(["run", "--"])
        .arg(&script)
        .arg("literal argument")
        .output()
        .unwrap();
    assert_eq!(result.status.code(), Some(9));
    std::fs::remove_file(script).unwrap();
    std::fs::remove_dir(dir).unwrap();
}

#[cfg(unix)]
#[test]
fn stale_report_is_not_reused() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../examples/dev-events/demo-vitest.json");
    let output = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
        .args(["run", "--vitest-report"])
        .arg(path)
        .args(["--", "/usr/bin/false"])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("not refreshed"));
}

#[cfg(unix)]
#[test]
fn child_termination_signal_is_preserved() {
    use std::os::unix::process::ExitStatusExt;
    let output = Command::new(env!("CARGO_BIN_EXE_deskbuddy"))
        .args([
            "run",
            "--",
            "/usr/bin/python3",
            "-c",
            "import os, signal; os.kill(os.getpid(), signal.SIGTERM)",
        ])
        .output()
        .unwrap();
    assert_eq!(output.status.signal(), Some(libc::SIGTERM));
}
