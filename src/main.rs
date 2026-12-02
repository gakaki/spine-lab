#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::path::PathBuf;

use gpui_kit::{
    base::StyledExt as _,
    component::{
        ActiveTheme as _, IconName, Sizable as _, Theme, ThemeMode,
        button::{Button, ButtonVariants as _},
        h_flex, v_flex,
    },
    *,
};
use gpui_webview::WebView;
use nsh_platform_gpui::{
    App as NshApp, AppOptions as NshAppOptions, AppView as NshAppView, Appearance as NshAppearance,
    Root as NshRoot,
};
use spine_lab::{local_server::LocalServer, nsh_ui};

struct SpineLab {
    webview: Entity<WebView>,
    nsh_status: Entity<NshAppView>,
    _server: LocalServer,
}

impl SpineLab {
    fn new(
        pending_paths: Vec<PathBuf>,
        window: &mut Window,
        cx: &mut App,
    ) -> anyhow::Result<Entity<Self>> {
        let server = LocalServer::start()?;
        let initialization_script = server.initialization_script(&pending_paths);
        let url = server.base_url().to_owned();
        let webview = cx.new(|cx| {
            let builder = wry::WebViewBuilder::new()
                .with_url(&url)
                .with_initialization_script(&initialization_script);
            #[cfg(debug_assertions)]
            let builder = builder.with_devtools(true);
            WebView::build(builder, window, cx).expect("build the preview WebView")
        });

        nsh_platform_gpui::set_ui_sets(vec![nsh_base::registry(), spine_lab::registry()]);
        let nsh_status = cx.new(|cx| {
            let options = NshAppOptions {
                appearance: NshAppearance::Light,
                ..Default::default()
            };
            let view = NshAppView::new(options, window, cx);
            view.load(NshApp::Rust(NshRoot::of::<nsh_ui::RuntimeStatus>()));
            view
        });

        Ok(cx.new(|_| Self {
            webview,
            nsh_status,
            _server: server,
        }))
    }

    fn evaluate(&self, script: &str, cx: &App) {
        if let Err(error) = self.webview.read(cx).raw().evaluate_script(script) {
            log::warn!("run preview command: {error}");
        }
    }

    fn open_paths(&mut self, paths: Vec<PathBuf>, cx: &mut Context<Self>) {
        if paths.is_empty() {
            return;
        }
        let paths = paths
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        let Ok(paths) = serde_json::to_string(&paths) else {
            return;
        };
        self.evaluate(
            &format!("window.SpineLab&&window.SpineLab.openNativePaths({paths})"),
            cx,
        );
        cx.notify();
    }

    fn open_folder(&mut self, cx: &mut Context<Self>) {
        if let Some(path) = rfd::FileDialog::new()
            .set_title("选择 Spine 工程文件夹")
            .pick_folder()
        {
            self.open_paths(vec![path], cx);
        }
    }

    fn open_spine_file(&mut self, cx: &mut Context<Self>) {
        if let Some(path) = rfd::FileDialog::new()
            .set_title("选择 .spine 工程")
            .add_filter("Spine project", &["spine"])
            .pick_file()
        {
            self.open_paths(vec![path], cx);
        }
    }

    fn replay(&mut self, cx: &mut Context<Self>) {
        self.evaluate("window.SpineLab&&window.SpineLab.replay()", cx);
    }

    fn handle_drop(&mut self, paths: &ExternalPaths, _window: &mut Window, cx: &mut Context<Self>) {
        self.open_paths(paths.paths().to_vec(), cx);
    }
}

impl Render for SpineLab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = cx.theme();
        v_flex()
            .size_full()
            .bg(theme.background)
            .text_color(theme.foreground)
            .child(
                h_flex()
                    .h(px(54.0))
                    .flex_none()
                    .items_center()
                    .gap_3()
                    .px_3()
                    .border_b_1()
                    .border_color(theme.border)
                    .bg(theme.background)
                    .child(
                        h_flex()
                            .w(px(196.0))
                            .gap_2()
                            .items_center()
                            .child(
                                div()
                                    .flex()
                                    .items_center()
                                    .justify_center()
                                    .size(px(30.0))
                                    .rounded(px(9.0))
                                    .bg(theme.primary.opacity(0.12))
                                    .text_color(theme.primary)
                                    .child("S"),
                            )
                            .child(
                                v_flex()
                                    .gap_0p5()
                                    .child(div().font_semibold().child("Spine Lab"))
                                    .child(
                                        div()
                                            .text_size(px(10.0))
                                            .text_color(theme.muted_foreground)
                                            .child("动作与换装预览"),
                                    ),
                            ),
                    )
                    .child(
                        h_flex()
                            .id("native-drop-zone")
                            .flex_1()
                            .h_full()
                            .min_w_0()
                            .items_center()
                            .justify_center()
                            .gap_2()
                            .rounded(px(9.0))
                            .border_1()
                            .border_dashed()
                            .border_color(theme.border)
                            .text_size(px(12.0))
                            .text_color(theme.muted_foreground)
                            .drag_over::<ExternalPaths>(|this, _, _, cx| {
                                this.bg(cx.theme().primary.opacity(0.10))
                                    .border_color(cx.theme().primary)
                                    .text_color(cx.theme().foreground)
                            })
                            .on_drop(cx.listener(Self::handle_drop))
                            .child(div().font_semibold().child("拖入 .spine 或整个工程文件夹"))
                            .child(
                                div()
                                    .text_size(px(10.0))
                                    .child("整个文件夹也可以拖到下方画面中"),
                            ),
                    )
                    .child(
                        div()
                            .w(px(190.0))
                            .h(px(31.0))
                            .child(self.nsh_status.clone()),
                    )
                    .child(
                        Button::new("open-folder")
                            .small()
                            .icon(IconName::FolderOpen)
                            .label("文件夹")
                            .on_click(cx.listener(|this, _, _, cx| this.open_folder(cx))),
                    )
                    .child(
                        Button::new("open-spine")
                            .small()
                            .label(".spine")
                            .on_click(cx.listener(|this, _, _, cx| this.open_spine_file(cx))),
                    )
                    .child(
                        Button::new("replay")
                            .small()
                            .primary()
                            .icon(IconName::Redo)
                            .label("重播")
                            .on_click(cx.listener(|this, _, _, cx| this.replay(cx))),
                    ),
            )
            .child(div().flex_1().min_h_0().child(self.webview.clone()))
    }
}

fn pending_paths_from_args() -> Vec<PathBuf> {
    std::env::args_os()
        .skip(1)
        .map(PathBuf::from)
        .filter(|path| path.exists())
        .collect()
}

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    #[cfg(target_os = "windows")]
    unsafe {
        std::env::set_var("GPUI_DISABLE_DIRECT_COMPOSITION", "true");
    }

    let pending_paths = pending_paths_from_args();
    let app = gpui_kit::application();
    app.with_assets(gpui_kit::assets::Assets).run(move |cx| {
        gpui_kit::init(cx);
        Theme::change(ThemeMode::Light, None, cx);
        cx.on_window_closed(|cx, _| {
            if cx.windows().is_empty() {
                cx.quit();
            }
        })
        .detach();

        let options = WindowOptions {
            window_bounds: Some(WindowBounds::centered(
                None,
                size(px(1440.0), px(920.0)),
                cx,
            )),
            titlebar: Some(TitlebarOptions {
                title: Some("Spine Lab · 动作与换装预览".into()),
                ..Default::default()
            }),
            inactive_frame_interval: None,
            ..Default::default()
        };
        let paths = pending_paths.clone();
        gpui_kit::open_window(options, cx, move |window, cx| {
            SpineLab::new(paths.clone(), window, cx).expect("start Spine Lab")
        })
        .expect("open the Spine Lab window");
        cx.activate(true);
    });
}
