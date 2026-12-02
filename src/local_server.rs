//! Embedded web assets plus a token-guarded bridge to local Spine projects.

use std::{
    collections::HashSet,
    ffi::OsStr,
    fs,
    io::Cursor,
    net::{IpAddr, Ipv4Addr, TcpListener},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result, bail};
use include_dir::{Dir, include_dir};
use serde::Serialize;
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};
use url::form_urlencoded;
use walkdir::WalkDir;

static WEB: Dir<'static> = include_dir!("$CARGO_MANIFEST_DIR/web");

const RELEVANT_EXTENSIONS: &[&str] = &[
    "atlas", "json", "skel", "spine", "txt", "png", "webp", "jpg", "jpeg",
];
const MAX_FILES: usize = 50_000;

#[derive(Clone)]
pub struct LocalServer {
    inner: Arc<ServerInner>,
}

struct ServerInner {
    base_url: String,
    token: String,
    allowed_roots: Mutex<HashSet<PathBuf>>,
}

#[derive(Serialize)]
struct ScanFile {
    path: String,
    size: u64,
    url: String,
}

#[derive(Serialize)]
struct ScanResponse {
    root_name: String,
    files: Vec<ScanFile>,
}

impl LocalServer {
    pub fn start() -> Result<Self> {
        let listener = TcpListener::bind((IpAddr::V4(Ipv4Addr::LOCALHOST), 0))
            .context("bind the embedded preview server")?;
        let address = listener.local_addr()?;
        let server = Server::from_listener(listener, None)
            .map_err(|error| anyhow::anyhow!("start the embedded preview server: {error}"))?;
        let token = make_token();
        let inner = Arc::new(ServerInner {
            base_url: format!("http://{address}/"),
            token: token.clone(),
            allowed_roots: Mutex::new(HashSet::new()),
        });
        let this = Self {
            inner: inner.clone(),
        };
        log::info!("preview server listening at {}", this.inner.base_url);
        thread::Builder::new()
            .name("spine-lab-http".into())
            .spawn(move || serve(server, inner))
            .context("spawn the embedded preview server")?;
        Ok(this)
    }

    pub fn base_url(&self) -> &str {
        &self.inner.base_url
    }

    pub fn token(&self) -> &str {
        &self.inner.token
    }

    pub fn initialization_script(&self, pending_paths: &[PathBuf]) -> String {
        let paths = pending_paths
            .iter()
            .map(|path| path.to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        let paths = serde_json::to_string(&paths).unwrap_or_else(|_| "[]".into());
        format!(
            "window.__SPINE_LAB_NATIVE__={};window.__SPINE_LAB_PENDING_PATHS__={};",
            serde_json::json!({
                "token": self.inner.token,
                "desktop": true,
            }),
            paths
        )
    }
}

fn serve(server: Server, inner: Arc<ServerInner>) {
    for request in server.incoming_requests() {
        if let Err(error) = handle(request, &inner) {
            log::warn!("preview server: {error:#}");
        }
    }
}

fn handle(request: Request, inner: &ServerInner) -> Result<()> {
    if request.method() != &Method::Get && request.method() != &Method::Head {
        return respond_text(request, StatusCode(405), "method not allowed");
    }

    let url = request.url().to_owned();
    let (path_part, query_part) = url.split_once('?').unwrap_or((&url, ""));
    let path = percent_encoding::percent_decode_str(path_part)
        .decode_utf8_lossy()
        .into_owned();
    let query = form_urlencoded::parse(query_part.as_bytes())
        .into_owned()
        .collect::<std::collections::HashMap<_, _>>();

    match path.as_str() {
        "/__scan" => {
            if !token_matches(&query, inner) {
                return respond_text(request, StatusCode(403), "invalid server token");
            }
            let path = query.get("path").context("missing path")?;
            scan(request, path, inner)
        }
        "/__local" => {
            if !token_matches(&query, inner) {
                return respond_text(request, StatusCode(403), "invalid server token");
            }
            let path = query.get("path").context("missing path")?;
            local_file(request, path, inner)
        }
        "/" | "/index.html" => {
            let bytes = WEB
                .get_file("index.html")
                .context("embedded index.html")?
                .contents();
            let html = String::from_utf8_lossy(bytes).replace(
                "<head>",
                &format!(
                    "<head><script>window.__SPINE_LAB_NATIVE__={};</script>",
                    serde_json::json!({
                        "token": inner.token,
                        "desktop": true,
                    })
                ),
            );
            response(
                request,
                StatusCode(200),
                "text/html; charset=utf-8",
                html.into_bytes(),
            )
        }
        _ => {
            let relative = path.trim_start_matches('/');
            let Some(file) = WEB.get_file(relative) else {
                return respond_text(request, StatusCode(404), "not found");
            };
            response(
                request,
                StatusCode(200),
                content_type(relative),
                file.contents().to_vec(),
            )
        }
    }
}

fn token_matches(query: &std::collections::HashMap<String, String>, inner: &ServerInner) -> bool {
    query.get("token").map(String::as_str) == Some(inner.token.as_str())
}

fn scan(request: Request, path: &str, inner: &ServerInner) -> Result<()> {
    let body = match scan_body(path, inner) {
        Ok(body) => body,
        Err(error) => {
            return respond_text(
                request,
                StatusCode(400),
                &format!("could not scan project: {error:#}"),
            );
        }
    };
    response(
        request,
        StatusCode(200),
        "application/json; charset=utf-8",
        body,
    )
}

fn scan_body(path: &str, inner: &ServerInner) -> Result<Vec<u8>> {
    let requested = canonical_existing(Path::new(path))?;
    let root = scan_root(&requested)?;
    inner
        .allowed_roots
        .lock()
        .expect("preview roots lock")
        .insert(root.clone());

    let mut files = Vec::new();
    for entry in WalkDir::new(&root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| !is_ignored(entry.path()))
        .filter_map(Result::ok)
    {
        if files.len() >= MAX_FILES {
            bail!("project has more than {MAX_FILES} relevant files");
        }
        if !entry.file_type().is_file() || !is_relevant(entry.path()) {
            continue;
        }
        let absolute = entry.path();
        let relative = absolute
            .strip_prefix(&root)
            .unwrap_or(absolute)
            .to_string_lossy()
            .replace('\\', "/");
        let size = entry.metadata().map(|metadata| metadata.len()).unwrap_or(0);
        let encoded = urlencoding(absolute.to_string_lossy().as_ref());
        files.push(ScanFile {
            path: relative,
            size,
            url: format!(
                "{}__local?token={}&path={encoded}",
                inner.base_url, inner.token
            ),
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));

    Ok(serde_json::to_vec(&ScanResponse {
        root_name: root
            .file_name()
            .and_then(OsStr::to_str)
            .unwrap_or("Spine")
            .to_owned(),
        files,
    })?)
}

fn local_file(request: Request, path: &str, inner: &ServerInner) -> Result<()> {
    let (status, bytes, content_type) = match read_local_file(path, inner) {
        Ok((bytes, content_type)) => (StatusCode(200), bytes, content_type),
        Err(error) if error.to_string().contains("outside a selected project") => (
            StatusCode(403),
            b"path is outside a selected project".to_vec(),
            "text/plain; charset=utf-8",
        ),
        Err(error) => (
            StatusCode(400),
            format!("could not read project file: {error:#}").into_bytes(),
            "text/plain; charset=utf-8",
        ),
    };
    response(request, status, content_type, bytes)
}

fn read_local_file(path: &str, inner: &ServerInner) -> Result<(Vec<u8>, &'static str)> {
    let requested = canonical_existing(Path::new(path))?;
    let allowed = inner
        .allowed_roots
        .lock()
        .expect("preview roots lock")
        .iter()
        .any(|root| requested.starts_with(root));
    if !allowed {
        bail!("path is outside a selected project");
    }
    let bytes = fs::read(&requested).context("read local project file")?;
    Ok((bytes, content_type(&requested.to_string_lossy())))
}

fn scan_root(path: &Path) -> Result<PathBuf> {
    if path.is_dir() {
        return Ok(path.to_path_buf());
    }
    path.parent()
        .map(Path::to_path_buf)
        .context("a selected file has no parent directory")
}

fn canonical_existing(path: &Path) -> Result<PathBuf> {
    path.canonicalize()
        .with_context(|| format!("open {}", path.display()))
}

fn is_relevant(path: &Path) -> bool {
    let Some(extension) = path.extension().and_then(OsStr::to_str) else {
        return false;
    };
    RELEVANT_EXTENSIONS
        .iter()
        .any(|candidate| extension.eq_ignore_ascii_case(candidate))
}

fn is_ignored(path: &Path) -> bool {
    path.file_name()
        .and_then(OsStr::to_str)
        .is_some_and(|name| {
            name.starts_with('.')
                || matches!(
                    name,
                    "node_modules" | "预览视频" | "__MACOSX" | "target" | "build"
                )
        })
}

fn response(
    request: Request,
    status: StatusCode,
    content_type: &str,
    bytes: Vec<u8>,
) -> Result<()> {
    let length = bytes.len();
    let mut response = Response::new(status, Vec::new(), Cursor::new(bytes), Some(length), None);
    response.add_header(
        Header::from_bytes("Content-Type", content_type)
            .map_err(|_| anyhow::anyhow!("invalid content type header"))?,
    );
    response.add_header(
        Header::from_bytes("Cache-Control", "no-store")
            .map_err(|_| anyhow::anyhow!("invalid cache header"))?,
    );
    response.add_header(
        Header::from_bytes("Access-Control-Allow-Origin", "*")
            .map_err(|_| anyhow::anyhow!("invalid CORS header"))?,
    );
    request.respond(response)?;
    Ok(())
}

fn respond_text(request: Request, status: StatusCode, body: &str) -> Result<()> {
    response(
        request,
        status,
        "text/plain; charset=utf-8",
        body.as_bytes().to_vec(),
    )
}

fn content_type(path: &str) -> &'static str {
    let extension = path
        .rsplit_once('.')
        .map(|(_, extension)| extension.to_ascii_lowercase())
        .unwrap_or_default();
    match extension.as_str() {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "txt" | "atlas" => "text/plain; charset=utf-8",
        "png" => "image/png",
        "webp" => "image/webp",
        "jpg" | "jpeg" => "image/jpeg",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

fn urlencoding(value: &str) -> String {
    percent_encoding::utf8_percent_encode(value, percent_encoding::NON_ALPHANUMERIC).to_string()
}

fn make_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    format!("{:x}{:x}", std::process::id(), nanos)
}

#[cfg(test)]
mod tests {
    use std::{
        io::{Read as _, Write as _},
        net::TcpStream,
        time::Duration,
    };

    use super::*;

    fn sample_root() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("web/samples/水母罐")
    }

    fn request(base_url: &str, url: &str) -> (u16, Vec<u8>) {
        let address = base_url
            .trim_end_matches('/')
            .strip_prefix("http://")
            .expect("http base URL");
        let mut stream = TcpStream::connect(address).expect("connect to preview server");
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .expect("set read timeout");
        write!(
            stream,
            "GET {url} HTTP/1.0\r\nHost: {address}\r\nConnection: close\r\n\r\n"
        )
        .expect("write request");
        let mut response = Vec::new();
        stream.read_to_end(&mut response).expect("read response");
        let split = response
            .windows(4)
            .position(|window| window == b"\r\n\r\n")
            .expect("response headers");
        let headers = String::from_utf8_lossy(&response[..split]);
        let status = headers
            .lines()
            .next()
            .and_then(|line| line.split_whitespace().nth(1))
            .and_then(|status| status.parse().ok())
            .expect("response status");
        (status, response[split + 4..].to_vec())
    }

    #[test]
    fn scans_a_project_and_serves_its_files() {
        let server = LocalServer::start().expect("start preview server");
        let path = sample_root();
        let scan_url = format!(
            "/__scan?token={}&path={}",
            server.token(),
            urlencoding(path.to_string_lossy().as_ref())
        );
        let (status, body) = request(server.base_url(), &scan_url);
        assert_eq!(status, 200);

        let scan: serde_json::Value = serde_json::from_slice(&body).expect("scan JSON");
        assert_eq!(scan["root_name"], "水母罐");
        let files = scan["files"].as_array().expect("scan files");
        assert!(files.iter().any(|file| file["path"] == "水母罐.json"));
        assert!(files.iter().any(|file| file["path"] == "水母罐.atlas.txt"));
        assert!(files.iter().any(|file| file["path"] == "水母罐.png"));

        let png = files
            .iter()
            .find(|file| file["path"] == "水母罐.png")
            .expect("atlas page");
        let png_url = png["url"].as_str().expect("texture URL");
        let relative = png_url
            .strip_prefix(server.base_url())
            .expect("texture URL on local server");
        let (status, bytes) = request(server.base_url(), &format!("/{relative}"));
        assert_eq!(status, 200);
        assert!(
            bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
            "unexpected body: {:?}",
            &bytes[..bytes.len().min(80)]
        );
    }

    #[test]
    fn rejects_an_invalid_token() {
        let server = LocalServer::start().expect("start preview server");
        let path = sample_root();
        let scan_url = format!(
            "/__scan?token=wrong&path={}",
            urlencoding(path.to_string_lossy().as_ref())
        );
        let (status, body) = request(server.base_url(), &scan_url);
        assert_eq!(status, 403);
        assert_eq!(body, b"invalid server token");
    }

    #[test]
    fn rejects_a_file_outside_the_selected_project() {
        let server = LocalServer::start().expect("start preview server");
        let path = sample_root();
        let scan_url = format!(
            "/__scan?token={}&path={}",
            server.token(),
            urlencoding(path.to_string_lossy().as_ref())
        );
        assert_eq!(request(server.base_url(), &scan_url).0, 200);

        let outside = if cfg!(windows) {
            PathBuf::from(r"C:\Windows\win.ini")
        } else {
            PathBuf::from("/etc/hosts")
        };
        let local_url = format!(
            "/__local?token={}&path={}",
            server.token(),
            urlencoding(outside.to_string_lossy().as_ref())
        );
        let (status, body) = request(server.base_url(), &local_url);
        assert_eq!(status, 403);
        assert_eq!(body, b"path is outside a selected project");
    }
}
