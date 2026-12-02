//! The small native status surface drawn by nsh.dev's Rust runtime.

use nsh_base::theme;
use nsh_core::prelude::*;

/// Native Rust UI embedded in the GPUI Kit title strip.
#[component]
pub fn RuntimeStatus() -> impl IntoElement {
    view()
        .h_full()
        .flex_row()
        .items_center()
        .gap_2()
        .px_3()
        .rounded(px(999.0))
        .bg(move || theme().muted.opacity(0.32))
        .child(
            view()
                .w(px(7.0))
                .h(px(7.0))
                .rounded(px(4.0))
                .bg(move || theme().primary),
        )
        .child(
            text("NSH 0.6.1")
                .text_size(px(11.0))
                .font_weight(FontWeight::SEMIBOLD)
                .text_color(move || theme().foreground),
        )
        .child(
            text("Rust")
                .text_size(px(10.0))
                .text_color(move || theme().muted_foreground),
        )
}
