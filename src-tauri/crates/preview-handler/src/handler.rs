use std::cell::RefCell;
use std::ffi::{c_void, OsString};
use std::os::windows::ffi::OsStringExt;
use std::path::PathBuf;

use windows::Win32::Foundation::{
    COLORREF, ERROR_ALREADY_INITIALIZED, E_FAIL, E_NOTIMPL, E_POINTER, E_UNEXPECTED, HWND, RECT,
    S_FALSE,
};
use windows::Win32::Graphics::Gdi::LOGFONTW;
use windows::Win32::System::Ole::{
    IObjectWithSite, IObjectWithSite_Impl, IOleWindow, IOleWindow_Impl,
};
use windows::Win32::UI::Input::KeyboardAndMouse::GetFocus;
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithFile, IInitializeWithFile_Impl};
use windows::Win32::UI::Shell::{
    IPreviewHandler, IPreviewHandlerVisuals, IPreviewHandlerVisuals_Impl, IPreviewHandler_Impl,
};
use windows::Win32::UI::WindowsAndMessaging::MSG;
use windows_core::{implement, IUnknown, Interface, Ref, BOOL, GUID, HRESULT, PCWSTR};

use crate::document::host_message;
use crate::hosts::DOCUMENT_BASE_URL;
use crate::webview;
use crate::worker::{Show, Worker};

#[implement(
    IPreviewHandler,
    IPreviewHandlerVisuals,
    IInitializeWithFile,
    IObjectWithSite,
    IOleWindow
)]
#[derive(Default)]
pub struct PreviewHandler {
    state: RefCell<State>,
}

#[derive(Default)]
struct State {
    path: Option<PathBuf>,
    parent: HWND,
    bounds: RECT,
    site: Option<IUnknown>,
    // Started on the first preview: the WebView2 thread (see worker.rs).
    worker: Option<Worker>,
}

fn rect(prc: *const RECT) -> windows_core::Result<RECT> {
    unsafe { prc.as_ref() }.copied().ok_or(E_POINTER.into())
}

impl IInitializeWithFile_Impl for PreviewHandler_Impl {
    fn Initialize(&self, path: &PCWSTR, _mode: u32) -> windows_core::Result<()> {
        let mut state = self.state.borrow_mut();
        if state.path.is_some() {
            return Err(HRESULT::from_win32(ERROR_ALREADY_INITIALIZED.0).into());
        }
        let path = OsString::from_wide(unsafe { path.as_wide() });
        state.path = Some(PathBuf::from(path));
        Ok(())
    }
}

impl IPreviewHandler_Impl for PreviewHandler_Impl {
    fn SetWindow(&self, hwnd: HWND, prc: *const RECT) -> windows_core::Result<()> {
        let bounds = rect(prc)?;
        let mut state = self.state.borrow_mut();
        state.parent = hwnd;
        state.bounds = bounds;
        if let Some(worker) = &state.worker {
            worker.set_window(hwnd, bounds);
        }
        Ok(())
    }

    fn SetRect(&self, prc: *const RECT) -> windows_core::Result<()> {
        let bounds = rect(prc)?;
        let mut state = self.state.borrow_mut();
        state.bounds = bounds;
        if let Some(worker) = &state.worker {
            worker.set_bounds(bounds);
        }
        Ok(())
    }

    fn DoPreview(&self) -> windows_core::Result<()> {
        let mut state = self.state.borrow_mut();
        let path = state.path.clone().ok_or(E_UNEXPECTED)?;
        let show = Show {
            parent: state.parent.0 as isize,
            bounds: state.bounds,
            web_dir: webview::web_dir()?,
            document_dir: path.parent().map(PathBuf::from),
            message: host_message(&path, DOCUMENT_BASE_URL),
        };
        if state.worker.is_none() {
            state.worker = Worker::start();
        }
        state.worker.as_ref().ok_or(E_FAIL)?.show(show);
        Ok(())
    }

    fn Unload(&self) -> windows_core::Result<()> {
        let mut state = self.state.borrow_mut();
        state.path = None;
        if let Some(worker) = &state.worker {
            worker.unload();
        }
        Ok(())
    }

    fn SetFocus(&self) -> windows_core::Result<()> {
        if let Some(worker) = &self.state.borrow().worker {
            worker.focus();
        }
        Ok(())
    }

    fn QueryFocus(&self) -> windows_core::Result<HWND> {
        let focused = unsafe { GetFocus() };
        if focused.is_invalid() {
            return Err(E_FAIL.into());
        }
        Ok(focused)
    }

    // ponytail: never handled here. Keystrokes go to WebView2's own window, and
    // its browser shortcuts are off; forward to IPreviewHandlerFrame if Tab
    // navigation out of the pane is ever needed.
    fn TranslateAccelerator(&self, _msg: *const MSG) -> windows_core::Result<()> {
        Err(S_FALSE.into())
    }
}

impl IPreviewHandlerVisuals_Impl for PreviewHandler_Impl {
    // The pane is painted in the page's own surface color (theme.rs) rather
    // than Explorer's, so there is no second color change once the page loads.
    fn SetBackgroundColor(&self, _color: COLORREF) -> windows_core::Result<()> {
        Ok(())
    }

    fn SetFont(&self, _font: *const LOGFONTW) -> windows_core::Result<()> {
        Ok(())
    }

    fn SetTextColor(&self, _color: COLORREF) -> windows_core::Result<()> {
        Ok(())
    }
}

impl IObjectWithSite_Impl for PreviewHandler_Impl {
    fn SetSite(&self, site: Ref<'_, IUnknown>) -> windows_core::Result<()> {
        self.state.borrow_mut().site = site.cloned();
        Ok(())
    }

    fn GetSite(&self, riid: *const GUID, ppv: *mut *mut c_void) -> windows_core::Result<()> {
        if ppv.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *ppv = std::ptr::null_mut() };
        match &self.state.borrow().site {
            Some(site) => unsafe { site.query(riid, ppv).ok() },
            None => Err(E_FAIL.into()),
        }
    }
}

impl IOleWindow_Impl for PreviewHandler_Impl {
    fn GetWindow(&self) -> windows_core::Result<HWND> {
        let parent = self.state.borrow().parent;
        if parent.is_invalid() {
            return Err(E_FAIL.into());
        }
        Ok(parent)
    }

    fn ContextSensitiveHelp(&self, _enter_mode: BOOL) -> windows_core::Result<()> {
        Err(E_NOTIMPL.into())
    }
}

// Explorer's side of the conversation, up to the first preview: that starts
// WebView2, which `examples/host.rs` drives by hand.
#[cfg(test)]
mod tests {
    use super::*;
    use windows_core::w;

    fn handler() -> IPreviewHandler {
        PreviewHandler::default().into()
    }

    fn initialize(handler: &IPreviewHandler) -> windows_core::Result<()> {
        let init: IInitializeWithFile = handler.cast()?;
        unsafe { init.Initialize(w!(r"C:\notes\Index.md"), 0) }
    }

    #[test]
    fn takes_one_file_until_it_is_unloaded() {
        let handler = handler();
        assert_eq!(
            unsafe { handler.DoPreview() }.unwrap_err().code(),
            E_UNEXPECTED
        );
        initialize(&handler).unwrap();
        assert_eq!(
            initialize(&handler).unwrap_err().code(),
            HRESULT::from_win32(ERROR_ALREADY_INITIALIZED.0)
        );
        unsafe { handler.Unload() }.unwrap();
        assert_eq!(
            unsafe { handler.DoPreview() }.unwrap_err().code(),
            E_UNEXPECTED
        );
        initialize(&handler).unwrap();
    }

    #[test]
    fn reports_the_window_it_was_given() {
        let handler = handler();
        let window: IOleWindow = handler.cast().unwrap();
        assert_eq!(unsafe { window.GetWindow() }.unwrap_err().code(), E_FAIL);

        let bounds = RECT {
            left: 0,
            top: 0,
            right: 640,
            bottom: 480,
        };
        // Only kept: nothing is drawn into it before the first preview.
        let parent = HWND(0x1234 as *mut c_void);
        for refused in unsafe {
            [
                handler.SetWindow(parent, std::ptr::null()),
                handler.SetRect(std::ptr::null()),
            ]
        } {
            assert_eq!(refused.unwrap_err().code(), E_POINTER);
        }
        assert_eq!(unsafe { window.GetWindow() }.unwrap_err().code(), E_FAIL);
        unsafe { handler.SetWindow(parent, &bounds) }.unwrap();
        unsafe { handler.SetRect(&bounds) }.unwrap();
        assert_eq!(unsafe { window.GetWindow() }.unwrap(), parent);
        assert_eq!(
            unsafe { window.ContextSensitiveHelp(true) }
                .unwrap_err()
                .code(),
            E_NOTIMPL
        );
    }

    #[test]
    fn hands_back_the_site_it_was_given() {
        let with_site: IObjectWithSite = handler().cast().unwrap();
        let get_site = |ppv: *mut *mut c_void| unsafe {
            (Interface::vtable(&with_site).GetSite)(
                Interface::as_raw(&with_site),
                &IUnknown::IID,
                ppv,
            )
        };
        let mut site = std::ptr::dangling_mut();
        assert_eq!(get_site(&raw mut site), E_FAIL);
        assert!(site.is_null());
        assert_eq!(get_site(std::ptr::null_mut()), E_POINTER);

        let explorer: IUnknown = PreviewHandler::default().into();
        unsafe { with_site.SetSite(&explorer) }.unwrap();
        assert_eq!(
            unsafe { with_site.GetSite::<IUnknown>() }.unwrap(),
            explorer
        );
        // The host takes its site back this way before it releases the handler.
        unsafe { with_site.SetSite(None::<&IUnknown>) }.unwrap();
        assert_eq!(get_site(&raw mut site), E_FAIL);
    }

    #[test]
    fn leaves_focus_keys_and_colors_to_the_page() {
        let handler = handler();
        unsafe { handler.SetFocus() }.unwrap();
        // No window of this test's thread has the focus.
        assert_eq!(unsafe { handler.QueryFocus() }.unwrap_err().code(), E_FAIL);
        let translated = unsafe {
            (Interface::vtable(&handler).TranslateAccelerator)(
                Interface::as_raw(&handler),
                std::ptr::null(),
            )
        };
        assert_eq!(translated, S_FALSE);

        let visuals: IPreviewHandlerVisuals = handler.cast().unwrap();
        unsafe {
            visuals.SetBackgroundColor(COLORREF(0)).unwrap();
            visuals.SetTextColor(COLORREF(0)).unwrap();
            visuals.SetFont(&LOGFONTW::default()).unwrap();
        }
    }
}
