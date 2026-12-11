//! Windows timestamp updates using a handle with attribute-only access.

use std::{
    fs::{FileTimes, OpenOptions},
    io,
    os::windows::fs::{FileTimesExt, OpenOptionsExt},
    path::Path,
    time::{Duration, UNIX_EPOCH},
};

use crate::Times;

const FILE_WRITE_ATTRIBUTES: u32 = 0x0000_0100;
const FILE_FLAG_BACKUP_SEMANTICS: u32 = 0x0200_0000;
const FILE_FLAG_OPEN_REPARSE_POINT: u32 = 0x0020_0000;

/// Sets file times, including creation time, on files, directories, and links.
pub(super) fn set_times(path: &Path, times: Times, follow_links: bool) -> io::Result<()> {
    let mut flags = FILE_FLAG_BACKUP_SEMANTICS;
    if !follow_links {
        flags |= FILE_FLAG_OPEN_REPARSE_POINT;
    }
    let file = OpenOptions::new()
        .access_mode(FILE_WRITE_ATTRIBUTES)
        .custom_flags(flags)
        .open(path)?;

    let mut file_times = FileTimes::new();
    if times.birth != 0 {
        file_times = file_times.set_created(UNIX_EPOCH + Duration::from_millis(times.birth as u64));
    }
    if times.modified != 0 {
        file_times =
            file_times.set_modified(UNIX_EPOCH + Duration::from_millis(times.modified as u64));
    }
    if times.accessed != 0 {
        file_times =
            file_times.set_accessed(UNIX_EPOCH + Duration::from_millis(times.accessed as u64));
    }
    file.set_times(file_times)
}
