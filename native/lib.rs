//! Node-API bindings for synchronous and worker-thread timestamp updates.

use std::{io, path::Path};

use napi::{Env, Error, Result, Task, bindgen_prelude::AsyncTask};
use napi_derive::napi;

#[cfg(target_os = "macos")]
#[path = "macos.rs"]
mod platform;
#[cfg(all(unix, not(target_os = "macos")))]
#[path = "unix.rs"]
mod platform;
#[cfg(windows)]
#[path = "windows.rs"]
mod platform;

/// Milliseconds since the Unix epoch. A zero value leaves that field alone.
#[derive(Clone, Copy)]
struct Times {
    #[cfg_attr(not(any(target_os = "macos", windows)), allow(dead_code))]
    birth: i64,
    modified: i64,
    accessed: i64,
}

/// A batch processed in order, stopping at the first filesystem error.
pub struct SetTimes {
    paths: Vec<String>,
    times: Times,
    follow_links: bool,
}

impl SetTimes {
    /// Applies the batch and adds the public operation and path to any error.
    fn run(&self) -> Result<()> {
        for path in &self.paths {
            platform::set_times(Path::new(path), self.times, self.follow_links)
                .map_err(|error| self.path_error(error, path))?;
        }
        Ok(())
    }

    /// Preserves the public error message format without Rust's OS code suffix.
    fn path_error(&self, error: io::Error, path: &str) -> Error {
        let operation = if self.follow_links {
            "utimes"
        } else {
            "lutimes"
        };
        let message = error.to_string();
        let message = match error.raw_os_error() {
            Some(code) => message
                .strip_suffix(&format!(" (os error {code})"))
                .unwrap_or(&message),
            None => &message,
        };
        let message = message.trim().trim_end_matches('.');
        Error::from_reason(format!("{message}, {operation} '{path}'"))
    }
}

impl Task for SetTimes {
    type Output = ();
    type JsValue = ();

    /// Runs filesystem calls on the libuv worker pool.
    fn compute(&mut self) -> Result<Self::Output> {
        self.run()
    }

    /// Resolves the JavaScript promise after every path succeeds.
    fn resolve(&mut self, _env: Env, output: Self::Output) -> Result<Self::JsValue> {
        Ok(output)
    }
}

/// Queues a validated batch on a libuv worker.
#[napi]
pub fn set_times(
    paths: Vec<String>,
    birth: i64,
    modified: i64,
    accessed: i64,
    follow_links: bool,
) -> AsyncTask<SetTimes> {
    AsyncTask::new(SetTimes {
        paths,
        times: Times {
            birth,
            modified,
            accessed,
        },
        follow_links,
    })
}

/// Applies a validated batch on the calling thread.
#[napi]
pub fn set_times_sync(
    paths: Vec<String>,
    birth: i64,
    modified: i64,
    accessed: i64,
    follow_links: bool,
) -> Result<()> {
    SetTimes {
        paths,
        times: Times {
            birth,
            modified,
            accessed,
        },
        follow_links,
    }
    .run()
}
