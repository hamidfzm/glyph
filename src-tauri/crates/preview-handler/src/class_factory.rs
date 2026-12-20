use std::ffi::c_void;

use windows::Win32::Foundation::{CLASS_E_NOAGGREGATION, E_POINTER};
use windows::Win32::System::Com::{IClassFactory, IClassFactory_Impl};
use windows_core::{implement, IUnknown, Interface, Ref, BOOL, GUID};

use crate::handler::PreviewHandler;

#[implement(IClassFactory)]
pub struct ClassFactory;

impl IClassFactory_Impl for ClassFactory_Impl {
    fn CreateInstance(
        &self,
        outer: Ref<'_, IUnknown>,
        riid: *const GUID,
        ppv: *mut *mut c_void,
    ) -> windows_core::Result<()> {
        if ppv.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *ppv = std::ptr::null_mut() };
        if outer.is_some() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let handler: IUnknown = PreviewHandler::default().into();
        unsafe { handler.query(riid, ppv).ok() }
    }

    fn LockServer(&self, _lock: BOOL) -> windows_core::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Foundation::E_NOINTERFACE;
    use windows::Win32::UI::Shell::IPreviewHandler;

    #[test]
    fn makes_preview_handlers_and_nothing_else() {
        let factory: IClassFactory = ClassFactory.into();
        unsafe {
            factory
                .CreateInstance::<_, IPreviewHandler>(None::<&IUnknown>)
                .unwrap();
            let other = factory.CreateInstance::<_, IClassFactory>(None::<&IUnknown>);
            assert_eq!(other.unwrap_err().code(), E_NOINTERFACE);
            factory.LockServer(true).unwrap();
        }
    }

    #[test]
    fn refuses_aggregation_and_a_null_out_pointer() {
        let factory: IClassFactory = ClassFactory.into();
        let outer: IUnknown = ClassFactory.into();
        let aggregated = unsafe { factory.CreateInstance::<_, IUnknown>(Some(&outer)) };
        assert_eq!(aggregated.unwrap_err().code(), CLASS_E_NOAGGREGATION);
        let no_out = unsafe {
            (Interface::vtable(&factory).CreateInstance)(
                Interface::as_raw(&factory),
                std::ptr::null_mut(),
                &IUnknown::IID,
                std::ptr::null_mut(),
            )
        };
        assert_eq!(no_out, E_POINTER);
    }
}
