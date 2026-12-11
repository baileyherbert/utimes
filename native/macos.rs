//! Darwin timestamp updates through the attribute-list system calls.

use std::{
    ffi::CString,
    io,
    mem::{size_of, size_of_val},
    os::unix::ffi::OsStrExt,
    path::Path,
    ptr,
};

use crate::Times;

/// Sets the supplied attributes on the path or the final symlink.
pub(super) fn set_times(path: &Path, times: Times, follow_links: bool) -> io::Result<()> {
    let path = CString::new(path.as_os_str().as_bytes())?;
    let options = if follow_links {
        0
    } else {
        libc::FSOPT_NOFOLLOW
    };
    let mut attributes = attrlist(0);
    let mut values = [timespec(0); 3];
    let mut count = 0;

    // Darwin filesystems can infer an earlier creation time from mtime. Include
    // the existing creation time when changing mtime to preserve it on APFS.
    if times.birth != 0 || times.modified != 0 {
        attributes.commonattr |= libc::ATTR_CMN_CRTIME;
        values[count] = if times.birth != 0 {
            timespec(times.birth)
        } else {
            creation_time(&path, options)?
        };
        count += 1;
    }
    for (time, field) in [
        (times.modified, libc::ATTR_CMN_MODTIME),
        (times.accessed, libc::ATTR_CMN_ACCTIME),
    ] {
        if time != 0 {
            attributes.commonattr |= field;
            values[count] = timespec(time);
            count += 1;
        }
    }
    if count == 0 {
        return Ok(());
    }

    let values = &values[..count];
    // SAFETY: The buffer contains one timespec per selected attribute in
    // attribute order. The path and buffer remain live for the entire call.
    let status = unsafe {
        libc::setattrlist(
            path.as_ptr(),
            ptr::from_mut(&mut attributes).cast(),
            values.as_ptr().cast_mut().cast(),
            size_of_val(values),
            options,
        )
    };
    if status == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// Reads the current creation timestamp with its full filesystem precision.
fn creation_time(path: &CString, options: u32) -> io::Result<libc::timespec> {
    #[repr(C, packed(4))]
    struct AttributeBuffer {
        length: u32,
        value: libc::timespec,
    }

    let mut attributes = attrlist(libc::ATTR_CMN_CRTIME);
    let mut buffer = AttributeBuffer {
        length: 0,
        value: timespec(0),
    };
    // SAFETY: getattrlist writes a four-byte length and the requested timespec
    // to the supplied buffer. The structure uses the kernel's four-byte packing.
    let status = unsafe {
        libc::getattrlist(
            path.as_ptr(),
            ptr::from_mut(&mut attributes).cast(),
            ptr::from_mut(&mut buffer).cast(),
            size_of::<AttributeBuffer>(),
            options,
        )
    };
    if status != 0 {
        return Err(io::Error::last_os_error());
    }
    if buffer.length as usize != size_of::<AttributeBuffer>() {
        return Err(io::Error::other("Unexpected creation time attribute size"));
    }
    Ok(buffer.value)
}

/// Selects common file attributes for a Darwin attribute-list call.
fn attrlist(commonattr: libc::attrgroup_t) -> libc::attrlist {
    libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr,
        volattr: 0,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    }
}

/// Converts milliseconds since the Unix epoch to the Darwin timespec layout.
fn timespec(time: i64) -> libc::timespec {
    libc::timespec {
        tv_sec: time / 1_000,
        tv_nsec: (time % 1_000) * 1_000_000,
    }
}
