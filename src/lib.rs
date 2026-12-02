pub mod local_server;
pub mod nsh_ui;

use nsh_core::prelude::*;

#[native_module("spinelab/native")]
fn native(registry: &mut Registry) {
    registry.register::<nsh_ui::RuntimeStatus>();
}
