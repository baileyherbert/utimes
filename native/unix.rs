//! Timestamp updates on Unix systems that expose utimensat.

use std::{io, path::Path};

use rustix::fs::{self, AtFlags, CWD, Timespec, Timestamps, UTIME_OMIT};

use crate::Times;

/// Sets access and modification times, preserving omitted fields in the kernel.
pub(super) fn set_times(path: &Path, times: Times, follow_links: bool) -> io::Result<()> {
    if times.accessed == 0 && times.modified == 0 {
        return Ok(());
    }

    let timestamps = Timestamps {
        last_access: timespec(times.accessed),
        last_modification: timespec(times.modified),
    };
    let flags = if follow_links {
        AtFlags::empty()
    } else {
        AtFlags::SYMLINK_NOFOLLOW
    };
    fs::utimensat(CWD, path, &timestamps, flags)?;
    Ok(())
}

/// Converts milliseconds to a timespec or uses the kernel's omit sentinel.
fn timespec(time: i64) -> Timespec {
    Timespec {
        tv_sec: time / 1_000,
        tv_nsec: if time == 0 {
            UTIME_OMIT
        } else {
            ((time % 1_000) * 1_000_000) as _
        },
    }
}
