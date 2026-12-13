use serde::{Deserialize, Serialize};
use std::io::{self, Read};
pub const MAX_EVENT: usize = 16 * 1024;
#[cfg(unix)]
#[path = "unix.rs"]
pub mod transport;
#[cfg(windows)]
#[path = "windows.rs"]
pub mod transport;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Counts {
    pub passed: u32,
    pub failed: u32,
    pub skipped: u32,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Event {
    pub run_id: String,
    pub summary: String,
    pub success: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub counts: Option<Counts>,
    #[serde(default)]
    pub failures: Vec<String>,
}
fn valid_text(s: &str, limit: usize) -> bool {
    !s.trim().is_empty() && s.len() <= limit && !s.chars().any(char::is_control)
}
pub fn decode(bytes: &[u8]) -> Result<Event, String> {
    if bytes.len() > MAX_EVENT {
        return Err("Event exceeds 16 KiB".into());
    }
    let event: Event = serde_json::from_slice(bytes).map_err(|_| "Invalid event JSON")?;
    if !valid_text(&event.run_id, 80)
        || !valid_text(&event.summary, 240)
        || event.failures.len() > 25
        || event.failures.iter().any(|s| !valid_text(s, 240))
        || event.counts.as_ref().is_some_and(|c| {
            c.passed > 1_000_000
                || c.failed > 1_000_000
                || c.skipped > 1_000_000
                || (event.success && c.failed > 0)
                || event.failures.len() > c.failed as usize
        })
        || (event.success && !event.failures.is_empty())
    {
        return Err("Invalid event fields".into());
    }
    Ok(event)
}
pub fn read_bounded(reader: impl Read, max: usize) -> io::Result<Vec<u8>> {
    let mut bytes = Vec::new();
    reader.take(max as u64 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > max {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Input too large",
        ));
    }
    Ok(bytes)
}
// Deliberately select only assertion names. No paths, logs, stack traces or environment leave the CLI.
pub fn vitest(bytes: &[u8]) -> Result<(Counts, Vec<String>), String> {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Report {
        num_passed_tests: u32,
        num_failed_tests: u32,
        num_pending_tests: u32,
        num_todo_tests: u32,
        test_results: Vec<Suite>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Suite {
        assertion_results: Vec<Assertion>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Assertion {
        full_name: String,
        status: String,
    }
    let report: Report = serde_json::from_slice(bytes).map_err(|_| "Invalid Vitest JSON report")?;
    let mut counts = Counts {
        passed: 0,
        failed: 0,
        skipped: 0,
    };
    let mut failures = Vec::new();
    for a in report
        .test_results
        .into_iter()
        .flat_map(|s| s.assertion_results)
    {
        match a.status.as_str() {
            "passed" => counts.passed += 1,
            "failed" => {
                counts.failed += 1;
                if failures.len() < 25 {
                    let name: String = a
                        .full_name
                        .chars()
                        .filter(|c| !c.is_control())
                        .take(60)
                        .collect();
                    failures.push(if name.trim().is_empty() {
                        "Unnamed test".into()
                    } else {
                        name
                    });
                }
            }
            "pending" | "todo" | "skipped" => counts.skipped += 1,
            _ => return Err("Unsupported assertion status".into()),
        }
    }
    if counts.passed != report.num_passed_tests
        || counts.failed != report.num_failed_tests
        || Some(counts.skipped) != report.num_pending_tests.checked_add(report.num_todo_tests)
    {
        return Err("Inconsistent Vitest counts".into());
    }
    Ok((counts, failures))
}
pub struct RateLimit {
    start: std::time::Instant,
    count: u32,
}
impl Default for RateLimit {
    fn default() -> Self {
        Self {
            start: std::time::Instant::now(),
            count: 0,
        }
    }
}
impl RateLimit {
    pub fn allow(&mut self) -> bool {
        if self.start.elapsed().as_secs() >= 60 {
            self.start = std::time::Instant::now();
            self.count = 0;
        }
        self.count = self.count.saturating_add(1);
        self.count <= 10
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_event_and_html_as_text() {
        assert!(decode(br#"{"runId":"1","summary":"<script>alert(1)</script>","success":false,"failures":["<img src=x>"]}"#).is_ok());
        assert!(decode(br#"{"runId":"1","summary":"x","success":true,"command":"sh"}"#).is_err());
        assert!(decode(&vec![b' '; MAX_EVENT + 1]).is_err());
        assert!(decode(br#"{"runId":"1","summary":"x","success":true,"counts":{"passed":0,"failed":1,"skipped":0}}"#).is_err());
    }
    #[test]
    fn burst_is_bounded() {
        let mut limit = RateLimit::default();
        assert_eq!((0..100).filter(|_| limit.allow()).count(), 10);
    }
    #[test]
    fn exhausted_rate_limit_cannot_wrap() {
        let mut limit = RateLimit {
            count: u32::MAX,
            ..Default::default()
        };
        assert!(!limit.allow());
    }
    #[test]
    fn report_parser() {
        let bytes = include_bytes!("../../../examples/dev-events/demo-vitest.json");
        let (c, f) = vitest(bytes).unwrap();
        assert_eq!((c.passed, c.failed, f.len()), (6, 3, 3));
        assert!(vitest(b"{}").is_err());
    }
}
