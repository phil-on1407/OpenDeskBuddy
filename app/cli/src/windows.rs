use crate::MAX_EVENT;
use std::{
    io,
    ptr::{null, null_mut},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::*,
    Security::{Authorization::*, *},
    Storage::FileSystem::*,
    System::{Pipes::*, Threading::*},
};
struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn sid(process: HANDLE) -> io::Result<String> {
    unsafe {
        let mut token = null_mut();
        if OpenProcessToken(process, TOKEN_QUERY, &mut token) == 0 {
            return Err(io::Error::last_os_error());
        }
        let token = Handle(token);
        let mut len = 0;
        GetTokenInformation(token.0, TokenUser, null_mut(), 0, &mut len);
        // usize storage keeps TOKEN_USER aligned.
        let mut data = vec![
            0usize;
            (len as usize + std::mem::size_of::<usize>() - 1)
                / std::mem::size_of::<usize>()
        ];
        if GetTokenInformation(token.0, TokenUser, data.as_mut_ptr().cast(), len, &mut len) == 0 {
            return Err(io::Error::last_os_error());
        }
        let user = &*data.as_ptr().cast::<TOKEN_USER>();
        let mut string = null_mut();
        if ConvertSidToStringSidW(user.User.Sid, &mut string) == 0 {
            return Err(io::Error::last_os_error());
        }
        let mut n = 0;
        while *string.add(n) != 0 {
            n += 1;
        }
        let result = String::from_utf16_lossy(std::slice::from_raw_parts(string, n));
        LocalFree(string.cast());
        Ok(result)
    }
}
fn read_frame(handle: HANDLE) -> io::Result<Vec<u8>> {
    unsafe {
        let end = Instant::now() + Duration::from_millis(400);
        let mut bytes = Vec::new();
        loop {
            let mut chunk = [0u8; 1024];
            let mut read = 0;
            if ReadFile(
                handle,
                chunk.as_mut_ptr(),
                chunk.len() as u32,
                &mut read,
                null_mut(),
            ) != 0
            {
                bytes.extend_from_slice(&chunk[..read as usize]);
                if bytes.len() > MAX_EVENT + 1 {
                    return Err(io::Error::other("Event too large"));
                }
                if bytes.last() == Some(&b'\n') {
                    bytes.pop();
                    return Ok(bytes);
                }
            } else if GetLastError() != ERROR_NO_DATA {
                return Err(io::Error::last_os_error());
            }
            if Instant::now() >= end {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "IPC timeout"));
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}
fn write_frame(handle: HANDLE, bytes: &[u8]) -> io::Result<()> {
    unsafe {
        let mut frame = bytes.to_vec();
        frame.push(b'\n');
        let mut written = 0;
        if WriteFile(
            handle,
            frame.as_ptr(),
            frame.len() as u32,
            &mut written,
            null_mut(),
        ) == 0
            || written as usize != frame.len()
        {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}
pub fn send(bytes: &[u8]) -> io::Result<()> {
    unsafe {
        let owner = sid(GetCurrentProcess())?;
        let name = wide(&format!(r"\\.\pipe\DeskBuddy-{owner}"));
        let handle = CreateFileW(
            name.as_ptr(),
            GENERIC_READ | GENERIC_WRITE,
            0,
            null(),
            OPEN_EXISTING,
            SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION,
            null_mut(),
        );
        if handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let pipe = Handle(handle);
        let mut pid = 0;
        if GetNamedPipeServerProcessId(pipe.0, &mut pid) == 0 {
            return Err(io::Error::last_os_error());
        }
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if process.is_null() {
            return Err(io::Error::last_os_error());
        }
        let process = Handle(process);
        if sid(process.0)? != owner {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "Wrong IPC owner",
            ));
        }
        let mode = PIPE_READMODE_BYTE | PIPE_NOWAIT;
        if SetNamedPipeHandleState(pipe.0, &mode, null(), null()) == 0 {
            return Err(io::Error::last_os_error());
        }
        write_frame(pipe.0, bytes)?;
        if read_frame(pipe.0)? != b"1" {
            return Err(io::Error::other("Event disabled, invalid or rate limited"));
        }
        Ok(())
    }
}
pub fn serve(running: &AtomicBool, mut receive: impl FnMut(&[u8]) -> bool) -> io::Result<()> {
    unsafe {
        let owner = sid(GetCurrentProcess())?;
        let name = wide(&format!(r"\\.\pipe\DeskBuddy-{owner}"));
        // Protected DACL grants access ONLY to the current token's user SID. Reject remote pipe clients.
        let sddl = wide(&format!("D:P(A;;GA;;;{owner})"));
        let mut descriptor = null_mut();
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(
            sddl.as_ptr(),
            1,
            &mut descriptor,
            null_mut(),
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let attributes = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        let handle = CreateNamedPipeW(
            name.as_ptr(),
            PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE,
            PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_NOWAIT | PIPE_REJECT_REMOTE_CLIENTS,
            1,
            (MAX_EVENT + 1) as u32,
            (MAX_EVENT + 1) as u32,
            0,
            &attributes,
        );
        LocalFree(descriptor);
        if handle == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let pipe = Handle(handle);
        while running.load(Ordering::Relaxed) {
            let connected =
                ConnectNamedPipe(pipe.0, null_mut()) != 0 || GetLastError() == ERROR_PIPE_CONNECTED;
            if connected {
                let accepted = read_frame(pipe.0).is_ok_and(|bytes| receive(&bytes));
                let _ = write_frame(pipe.0, if accepted { b"1" } else { b"0" });
                // Bounded acknowledgment drain; never FlushFileBuffers on an untrusted client.
                let end = Instant::now() + Duration::from_millis(100);
                while Instant::now() < end {
                    std::thread::sleep(Duration::from_millis(5));
                }
                DisconnectNamedPipe(pipe.0);
            } else {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        Ok(())
    }
}

pub fn local_minute() -> u16 {
    unsafe {
        let mut local: SYSTEMTIME = std::mem::zeroed();
        windows_sys::Win32::System::SystemInformation::GetLocalTime(&mut local);
        local.wHour * 60 + local.wMinute
    }
}
