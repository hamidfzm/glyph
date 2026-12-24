// Process-terminating half of the CLI export pipeline. `std::process::exit`
// never returns and only a real webview reports that its page process ended,
// so none of this can run inside a unit test; it lives in its own file,
// excluded from codecov, the same way `menu_runtime.rs` holds the untestable
// half of the menu pipeline. The testable pieces (the request state and the
// stdout/stderr routing) live in [`super::export`] with direct tests.

use super::export::{cli_export_output, write_cli_export_outcome, CliExport};
use tauri::State;
#[cfg(desktop)]
use tauri::{Manager, Runtime};

/// Report the outcome of a CLI export and terminate the process, making the
/// app scriptable: the message always goes to stderr, success also prints the
/// output path to stdout, and a nonzero code fails the CI step. Exits via
/// `std::process::exit` rather than `AppHandle::exit`: the latter unwinds the
/// event loop and the process then reports 0 regardless of the requested code.
/// Refused, with the process left alone, when no CLI export is in progress:
/// the command is registered in every session, and a renderer could otherwise
/// end an interactive one with a message of its choosing on stderr.
#[tauri::command]
pub fn finish_cli_export(
    state: State<'_, CliExport>,
    code: i32,
    message: String,
) -> Result<(), String> {
    // The path printed is the one parsed from argv, never one the renderer names.
    let output = cli_export_output(&state)?;
    let written = write_cli_export_outcome(
        code,
        Some(&output),
        &message,
        &mut std::io::stdout(),
        &mut std::io::stderr(),
    );
    if let Err(err) = written {
        eprintln!("Export failed: could not write the output path: {err}");
        std::process::exit(1);
    }
    std::process::exit(code);
}

/// End a CLI export whose page process ended. Only the page reports how an
/// export went, so without it this process would wait forever, or on macOS,
/// where Tauri reloads the page, start over for as long as the page keeps
/// dying. Returns when no export is in progress.
#[cfg(desktop)]
pub fn fail_export_without_page<R: Runtime>(app: &impl Manager<R>) {
    if cli_export_output(&app.state::<CliExport>()).is_ok() {
        eprintln!("Export failed: the web page process ended unexpectedly");
        std::process::exit(1);
    }
}

/// Call [`fail_export_without_page`] when the page process of an export's
/// window ends. macOS reports it through Tauri's own hook instead (see
/// `run()` in src/lib.rs).
#[cfg(target_os = "linux")]
pub fn watch_export_page<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use gtk::prelude::ObjectExt;

    let app = window.app_handle().clone();
    let _ = window.with_webview(move |webview| {
        webview
            .inner()
            .connect_local("web-process-terminated", false, move |_| {
                fail_export_without_page(&app);
                None
            });
    });
}

#[cfg(target_os = "windows")]
pub fn watch_export_page<R: Runtime>(window: &tauri::WebviewWindow<R>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PROCESS_FAILED_KIND, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;

    let app = window.app_handle().clone();
    let _ = window.with_webview(move |webview| {
        let on_failed = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            // SAFETY: WebView2 hands the handler live event arguments.
            unsafe { args.ProcessFailedKind(&mut kind)? };
            // A page that is only slow to answer is reported here too, and so
            // are helper processes that WebView2 starts again by itself.
            if matches!(
                kind,
                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                    | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED
            ) {
                fail_export_without_page(&app);
            }
            Ok(())
        }));
        let mut token = 0;
        // SAFETY: COM calls on the live controller, on the thread that owns it.
        let watched = unsafe {
            webview
                .controller()
                .CoreWebView2()
                .and_then(|page| page.add_ProcessFailed(&on_failed, &mut token))
        };
        if let Err(err) = watched {
            eprintln!("could not watch the export's page process: {err}");
        }
    });
}
