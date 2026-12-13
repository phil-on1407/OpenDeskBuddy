use crate::MAX_EVENT;
use std::{
    fs,
    io::{self, Read, Write},
    os::unix::{
        fs::{DirBuilderExt, MetadataExt, PermissionsExt},
        io::AsRawFd,
        net::{UnixListener, UnixStream},
    },
    path::PathBuf,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};
fn endpoint() -> io::Result<PathBuf> {
    let uid = unsafe { libc::geteuid() };
    let dir = PathBuf::from(format!("/tmp/deskbuddy-{uid}"));
    match fs::DirBuilder::new().mode(0o700).create(&dir) {
        Ok(()) => {}
        Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {}
        Err(e) => return Err(e),
    }
    let metadata = fs::symlink_metadata(&dir)?;
    if !metadata.is_dir() || metadata.uid() != uid || metadata.mode() & 0o777 != 0o700 {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Unsafe IPC directory",
        ));
    }
    #[cfg(debug_assertions)]
    if std::env::var("DESKBUDDY_SMOKE").as_deref() == Ok("1") {
        return Ok(dir.join(format!("smoke-{}.sock", std::process::id())));
    }
    Ok(dir.join("events.sock"))
}
fn same_user(stream: &UnixStream) -> bool {
    #[cfg(target_os = "macos")]
    unsafe {
        let mut uid = 0;
        let mut gid = 0;
        libc::getpeereid(stream.as_raw_fd(), &mut uid, &mut gid) == 0 && uid == libc::geteuid()
    }
    #[cfg(not(target_os = "macos"))]
    unsafe {
        let mut cred: libc::ucred = std::mem::zeroed();
        let mut len = std::mem::size_of_val(&cred) as libc::socklen_t;
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_SOCKET,
            libc::SO_PEERCRED,
            &mut cred as *mut _ as *mut _,
            &mut len,
        ) == 0
            && cred.uid == libc::geteuid()
    }
}
pub fn send(bytes: &[u8]) -> io::Result<()> {
    send_at(endpoint()?, bytes)
}
fn send_at(path: PathBuf, bytes: &[u8]) -> io::Result<()> {
    let mut stream = UnixStream::connect(path)?;
    if !same_user(&stream) {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "Wrong IPC owner",
        ));
    }
    stream.set_read_timeout(Some(Duration::from_millis(500)))?;
    stream.set_write_timeout(Some(Duration::from_millis(500)))?;
    stream.write_all(bytes)?;
    stream.shutdown(std::net::Shutdown::Write)?;
    let mut ack = [0];
    stream.read_exact(&mut ack)?;
    if ack[0] != 1 {
        return Err(io::Error::other("Event disabled, invalid or rate limited"));
    }
    Ok(())
}
pub fn serve(running: &AtomicBool, mut receive: impl FnMut(&[u8]) -> bool) -> io::Result<()> {
    serve_at(endpoint()?, running, &mut receive)
}
fn serve_at(
    path: PathBuf,
    running: &AtomicBool,
    receive: &mut impl FnMut(&[u8]) -> bool,
) -> io::Result<()> {
    if path.exists() {
        if UnixStream::connect(&path).is_ok() {
            return Err(io::Error::new(
                io::ErrorKind::AddrInUse,
                "Event listener already active",
            ));
        }
        fs::remove_file(&path)?;
    }
    let listener = UnixListener::bind(&path)?;
    fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
    listener.set_nonblocking(true)?;
    while running.load(Ordering::Relaxed) {
        match listener.accept() {
            Ok((mut stream, _)) => {
                if !same_user(&stream) {
                    continue;
                }
                // The peer may disconnect as soon as it checks for a live listener.
                if stream.set_nonblocking(true).is_err() {
                    continue;
                }
                let accepted =
                    read_frame(&mut stream).is_ok_and(|bytes| !bytes.is_empty() && receive(&bytes));
                let _ = stream.write_all(&[u8::from(accepted)]);
            }
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(20))
            }
            Err(e) => return Err(e),
        }
    }
    drop(listener);
    let _ = fs::remove_file(path);
    Ok(())
}

fn read_frame(stream: &mut UnixStream) -> io::Result<Vec<u8>> {
    let end = std::time::Instant::now() + Duration::from_millis(400);
    let mut bytes = Vec::new();
    while std::time::Instant::now() < end {
        let mut chunk = [0; 1024];
        match stream.read(&mut chunk) {
            Ok(0) => return Ok(bytes),
            Ok(n) => {
                bytes.extend_from_slice(&chunk[..n]);
                if bytes.len() > MAX_EVENT {
                    return Err(io::Error::other("Event too large"));
                }
            }
            Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(2))
            }
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(io::ErrorKind::TimedOut, "IPC timeout"))
}
pub fn local_minute() -> u16 {
    unsafe {
        let now = libc::time(std::ptr::null_mut());
        let mut local: libc::tm = std::mem::zeroed();
        libc::localtime_r(&now, &mut local);
        (local.tm_hour * 60 + local.tm_min) as u16
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn actual_socket_and_burst() {
        let dir = std::env::temp_dir().join(format!("deskbuddy-ipc-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("events.sock");
        let running = std::sync::Arc::new(AtomicBool::new(true));
        let worker_running = running.clone();
        let worker_path = path.clone();
        let worker = std::thread::spawn(move || {
            let mut rate = crate::RateLimit::default();
            serve_at(worker_path, &worker_running, &mut |bytes| {
                rate.allow() && crate::decode(bytes).is_ok()
            })
            .unwrap()
        });
        for _ in 0..100 {
            if path.exists() {
                break;
            }
            std::thread::sleep(Duration::from_millis(5));
        }
        // Another instance probes the socket and closes immediately. That
        // connection must not stop delivery or use one of the ten event slots.
        drop(UnixStream::connect(&path).unwrap());
        std::thread::sleep(Duration::from_millis(60));
        let bytes = br#"{"runId":"test","summary":"<b>safe text</b>","success":true}"#;
        assert_eq!(
            (0..100)
                .filter(|_| send_at(path.clone(), bytes).is_ok())
                .count(),
            10
        );
        assert!(send_at(path.clone(), &vec![b'x'; MAX_EVENT + 1]).is_err());
        running.store(false, Ordering::Relaxed);
        worker.join().unwrap();
        assert!(!path.exists());
        fs::remove_dir(dir).unwrap();
    }
    #[test]
    fn same_user_pair() {
        let (a, b) = UnixStream::pair().unwrap();
        assert!(same_user(&a) && same_user(&b));
    }
}
