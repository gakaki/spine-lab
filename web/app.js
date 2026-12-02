/* Spine Lab viewer: the same file powers the desktop WebView and the standalone web build. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const canvas = $("spine-canvas");
  const stage = $("stage");
  const stageEmpty = $("stage-empty");
  const projectList = $("project-list");
  const animationList = $("animation-list");
  const skinList = $("skin-list");
  const timeline = $("timeline");
  const playToggle = $("play-toggle");
  const playIcon = $("play-icon");
  const speedInput = $("speed");
  const speedReadout = $("speed-readout");
  const loopInput = $("loop");
  const projectSearch = $("project-search");
  const stageLoading = $("stage-loading");
  const loadingLabel = $("loading-label");
  const stageBadge = $("stage-badge");
  const stageProject = $("stage-project");
  const stageVersion = $("stage-version");
  const statusText = $("status-text");
  const statusDot = $("status-dot");
  const fpsLabel = $("fps");
  const dropOverlay = $("drop-overlay");
  const folderInput = $("folder-input");
  const spineInput = $("spine-input");

  const state = {
    projects: [],
    source: "samples",
    active: null,
    filter: "",
    glCtx: null,
    gl: null,
    shader: null,
    batcher: null,
    skeletonRenderer: null,
    debugRenderer: null,
    debugShader: null,
    shapes: null,
    mvp: null,
    skeleton: null,
    animState: null,
    currentTrack: null,
    atlas: null,
    bounds: null,
    playing: true,
    speed: 1,
    loop: true,
    zoom: 1,
    cameraX: 0,
    cameraY: 0,
    showBones: false,
    transparent: false,
    grid: true,
    slowMotion: false,
    dragging: false,
    dragX: 0,
    dragY: 0,
    seekDragging: false,
    lastFrame: performance.now(),
    fpsFrames: 0,
    fpsStarted: performance.now(),
    loadToken: 0,
    loadedAt: 0,
    objectUrls: [],
  };

  function normalizePath(path) {
    return String(path || "")
      .replace(/\\/g, "/")
      .replace(/^\.\/+/, "")
      .replace(/^\/+/, "")
      .replace(/\/+/g, "/");
  }

  function dirname(path) {
    const normalized = normalizePath(path);
    const index = normalized.lastIndexOf("/");
    return index < 0 ? "" : normalized.slice(0, index + 1);
  }

  function basename(path) {
    const normalized = normalizePath(path);
    return normalized.slice(normalized.lastIndexOf("/") + 1);
  }

  function stem(path) {
    const name = basename(path);
    return name.replace(/\.(json|skel|spine)$/i, "");
  }

  function joinUrl(base, relative) {
    const root = String(base || "").replace(/\/+$/, "");
    const parts = normalizePath(relative).split("/").filter(Boolean);
    return root + "/" + parts.map((part) => encodeURIComponent(part)).join("/");
  }

  function setStatus(text, kind) {
    if (statusText) statusText.textContent = text;
    if (statusDot) {
      statusDot.classList.toggle("busy", kind === "busy");
      statusDot.classList.toggle("error", kind === "error");
    }
  }

  function toast(message, kind) {
    const node = document.createElement("div");
    node.className = "toast" + (kind ? " " + kind : "");
    node.textContent = message;
    $("toast-stack").appendChild(node);
    window.setTimeout(() => node.remove(), kind === "error" ? 7000 : 3600);
  }

  function showLoading(label) {
    loadingLabel.textContent = label || "正在载入";
    stageLoading.hidden = false;
    setStatus(label || "正在载入", "busy");
  }

  function hideLoading() {
    stageLoading.hidden = true;
  }

  function disposeAtlas(atlas) {
    if (!atlas) return;
    for (const page of atlas.pages) {
      try {
        page.texture && page.texture.dispose();
      } catch (_) {}
    }
  }

  function clearStageFrame() {
    if (!state.gl) return;
    if (state.transparent) {
      state.gl.clearColor(0, 0, 0, 0);
    } else {
      state.gl.clearColor(0.973, 0.98, 0.988, 1);
    }
    state.gl.clear(state.gl.COLOR_BUFFER_BIT);
  }

  function showEmptyState() {
    hideLoading();
    disposeCurrent();
    state.playing = false;
    state.active = null;
    state.currentTrack = null;
    updatePlayButton();
    stageEmpty.classList.remove("hidden");
    stageBadge.hidden = true;
    stageProject.textContent = "";
    stageVersion.textContent = "";
    $("current-animation").textContent = "未载入";
    $("time-readout").textContent = "0.00 / 0.00s";
    timeline.value = "0";
    timeline.style.setProperty("--progress", "0%");
    $("animation-list").innerHTML = "";
    $("skin-list").innerHTML = "";
    $("animation-count").textContent = "0";
    $("skin-count").textContent = "0";
    $("meta-skeleton").textContent = "—";
    $("meta-version").textContent = "—";
    $("meta-pages").textContent = "—";
    $("meta-regions").textContent = "—";
    $("source-path").textContent = "等待载入素材";
    renderList();
  }

  function loadImage(url) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("纹理载入失败：" + url));
      image.src = url;
    });
  }

  async function fetchText(url) {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status + " · " + url);
    return response.text();
  }

  function installRuntimeFixes() {
    const prototype = spine.Skeleton && spine.Skeleton.prototype;
    if (!prototype || prototype.__spineLabConstraintFix) return;
    const findConstraint = prototype.findConstraint;
    prototype.findConstraint = function (name, type) {
      if (name == null) throw new Error("constraintName cannot be null.");
      if (type == null) throw new Error("type cannot be null.");
      for (const constraint of this.constraints) {
        if (
          (constraint instanceof type || constraint.data instanceof type) &&
          constraint.data.name === name
        ) {
          return constraint;
        }
      }
      return findConstraint ? findConstraint.call(this, name, type) : null;
    };
    prototype.__spineLabConstraintFix = true;
  }

  function normalizeSkeletonDocument(document) {
    if (!document || typeof document !== "object" || Array.isArray(document)) {
      return document;
    }
    const legacyGroups = [
      ["ik", "ik"],
      ["transform", "transform"],
      ["path", "path"],
      ["physics", "physics"],
    ];
    let constraints = Array.isArray(document.constraints)
      ? document.constraints.slice()
      : [];
    for (const [key, type] of legacyGroups) {
      if (!Array.isArray(document[key])) continue;
      for (const constraint of document[key]) {
        if (!constraint || typeof constraint !== "object") continue;
        let normalized = constraint.type ? { ...constraint } : { ...constraint, type };
        if (type === "transform" && normalized.source == null && normalized.target != null) {
          normalized.source = normalized.target;
        }
        if (type === "path" && normalized.slot == null && normalized.target != null) {
          normalized.slot = normalized.target;
        }
        if (type === "transform" && !normalized.properties) {
          const properties = {};
          const mappings = [
            ["rotation", "rotate", "mixRotate"],
            ["x", "x", "mixX"],
            ["y", "y", "mixY"],
            ["scaleX", "scaleX", "mixScaleX"],
            ["scaleY", "scaleY", "mixScaleY"],
            ["shearY", "shearY", "mixShearY"],
          ];
          for (const [legacyKey, property, mixKey] of mappings) {
            if (normalized[legacyKey] == null && normalized[mixKey] == null) continue;
            properties[property] = {
              offset: 0,
              to: {
                [property]: { offset: 0, max: 1, scale: 1 },
              },
            };
          }
          if (Object.keys(properties).length) normalized.properties = properties;
        }
        constraints.push(normalized);
      }
    }
    if (!constraints.length) return document;
    return { ...document, constraints };
  }

  function initGl() {
    try {
      state.glCtx = new spine.ManagedWebGLRenderingContext(canvas, {
        alpha: true,
        antialias: true,
        premultipliedAlpha: true,
      });
      state.gl = state.glCtx.gl;
      if (!state.gl) throw new Error("浏览器没有可用的 WebGL 上下文");

      state.shader = spine.Shader.newTwoColoredTextured(state.glCtx);
      state.batcher = new spine.PolygonBatcher(state.glCtx);
      state.skeletonRenderer = new spine.SkeletonRenderer(state.glCtx);
      state.debugRenderer = new spine.SkeletonDebugRenderer(state.glCtx);
      state.debugRenderer.drawBones = true;
      state.debugRenderer.drawRegionAttachments = false;
      state.debugRenderer.drawBoundingBoxes = false;
      state.debugRenderer.drawMeshTriangles = false;
      state.debugRenderer.drawPaths = false;
      state.debugRenderer.drawSkeletonXY = false;
      state.debugShader = spine.Shader.newColored(state.glCtx);
      state.shapes = new spine.ShapeRenderer(state.glCtx);
      state.mvp = new spine.Matrix4();
      return true;
    } catch (error) {
      toast(error.message || String(error), "error");
      setStatus("WebGL 初始化失败", "error");
      return false;
    }
  }

  function disposeCurrent() {
    disposeAtlas(state.atlas);
    state.atlas = null;
    state.skeleton = null;
    state.animState = null;
    state.currentTrack = null;
    state.bounds = null;
    for (const url of state.objectUrls) URL.revokeObjectURL(url);
    state.objectUrls = [];
    clearStageFrame();
  }

  function getProjectFile(project, relative) {
    if (project.kind !== "local") return null;
    const wanted = normalizePath(relative);
    const base = project.basePath || "";
    const candidates = [
      base + wanted,
      wanted,
      base + basename(wanted),
      basename(wanted),
    ];
    for (const candidate of candidates) {
      if (project.files.has(candidate)) return project.files.get(candidate);
    }
    const suffix = "/" + wanted;
    for (const [path, file] of project.files) {
      if (path.endsWith(suffix) || path.endsWith("/" + basename(wanted))) return file;
    }
    return null;
  }

  async function projectText(project, relative) {
    if (project.kind === "local") {
      const file = getProjectFile(project, relative);
      if (!file) throw new Error("缺少文件：" + relative);
      return file.text();
    }
    return fetchText(joinUrl(project.base_url, relative));
  }

  async function projectBytes(project, relative) {
    if (project.kind === "local") {
      const file = getProjectFile(project, relative);
      if (!file) throw new Error("缺少文件：" + relative);
      return new Uint8Array(await file.arrayBuffer());
    }
    const response = await fetch(joinUrl(project.base_url, relative), { cache: "no-store" });
    if (!response.ok) throw new Error("HTTP " + response.status + " · " + relative);
    return new Uint8Array(await response.arrayBuffer());
  }

  function projectAssetUrl(project, relative) {
    if (project.kind === "local") {
      const file = getProjectFile(project, relative);
      if (!file) throw new Error("缺少图集纹理：" + relative);
      if (file.url) return file.url;
      const url = URL.createObjectURL(file);
      state.objectUrls.push(url);
      return url;
    }
    return joinUrl(project.base_url, relative);
  }

  function setupBounds(skeleton) {
    skeleton.setupPose();
    skeleton.updateWorldTransform(spine.Physics.update);
    const offset = new spine.Vector2();
    const size = new spine.Vector2();
    skeleton.getBounds(offset, size, []);
    if (!Number.isFinite(size.x) || size.x <= 0 || !Number.isFinite(size.y) || size.y <= 0) {
      const data = skeleton.data || {};
      const hasDocumentBounds =
        Number.isFinite(data.x) &&
        Number.isFinite(data.y) &&
        Number.isFinite(data.width) &&
        data.width > 0 &&
        Number.isFinite(data.height) &&
        data.height > 0;
      if (hasDocumentBounds) {
        offset.set(data.x, data.y);
        size.set(data.width, data.height);
      } else {
        offset.set(0, 0);
        size.set(1, 1);
      }
    }
    return { offset, size };
  }

  function skinCoverage(data, skin) {
    let count = 0;
    for (const slot of data.slots) {
      if (!slot.attachmentName) continue;
      if (skin.getAttachment(slot.index, slot.attachmentName)) count += 1;
    }
    return count;
  }

  function chooseInitialSkin(data) {
    const skins = data.skins || [];
    if (!skins.length) return null;
    const ranked = skins.map((skin) => ({ skin, coverage: skinCoverage(data, skin) }));
    const maxCoverage = Math.max(...ranked.map((item) => item.coverage));
    const usable = ranked.find(
      (item) => item.coverage > 0 && item.coverage * 2 >= maxCoverage,
    );
    return usable ? usable.skin : ranked[0].skin;
  }

  function updateProjection() {
    if (!state.bounds || !state.gl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const { offset, size } = state.bounds;
    const fit = Math.max(size.x / (width * 0.68), size.y / (height * 0.64));
    const scale = fit / state.zoom;
    const viewWidth = width * scale;
    const viewHeight = height * scale;
    const centerX = offset.x + size.x / 2 + state.cameraX;
    const centerY = offset.y + size.y / 2 + state.cameraY;

    state.mvp.ortho2d(
      centerX - viewWidth / 2,
      centerY - viewHeight / 2,
      viewWidth,
      viewHeight,
    );
    state.gl.viewport(0, 0, width, height);
    $("zoom-readout").textContent = Math.round(state.zoom * 100) + "%";
  }

  function currentEntry() {
    return state.currentTrack || null;
  }

  function updateTransport() {
    const entry = currentEntry();
    if (!entry) {
      $("current-animation").textContent = "未载入";
      $("time-readout").textContent = "0.00 / 0.00s";
      timeline.value = "0";
      timeline.style.setProperty("--progress", "0%");
      return;
    }
    const duration = Math.max(0.001, entry.animation.duration || 0.001);
    let time = entry.trackTime || 0;
    if (entry.loop) time = ((time % duration) + duration) % duration;
    else time = Math.min(time, duration);
    const progress = Math.max(0, Math.min(1, time / duration));
    if (!state.seekDragging) timeline.value = String(progress);
    timeline.style.setProperty("--progress", (progress * 100).toFixed(2) + "%");
    $("current-animation").textContent = entry.animation.name;
    $("time-readout").textContent = time.toFixed(2) + " / " + duration.toFixed(2) + "s";
  }

  function applyAnimation(name, loop) {
    if (!state.animState || !state.skeleton) return;
    state.skeleton.setupPose();
    state.animState.clearTracks();
    state.currentTrack = state.animState.setAnimation(0, name, Boolean(loop));
    state.animState.apply(state.skeleton);
    state.skeleton.updateWorldTransform(spine.Physics.update);
    state.playing = true;
    updatePlayButton();
    updateAnimationButtons();
  }

  function updateAnimationButtons() {
    const activeName = currentEntry() && currentEntry().animation.name;
    for (const node of animationList.querySelectorAll(".animation-item")) {
      node.classList.toggle("active", node.dataset.name === activeName);
    }
  }

  function updatePlayButton() {
    playIcon.textContent = state.playing ? "Ⅱ" : "▶";
    playToggle.setAttribute("aria-label", state.playing ? "暂停" : "播放");
  }

  function setSkin(name) {
    if (!state.skeleton || !state.active) return;
    try {
      state.skeleton.setSkinByName(name);
      state.bounds = setupBounds(state.skeleton);
      if (state.animState) {
        state.animState.apply(state.skeleton);
        state.skeleton.updateWorldTransform(spine.Physics.update);
      }
      updateProjection();
      state.active.skin = name;
      for (const node of skinList.querySelectorAll(".skin-card")) {
        node.classList.toggle("active", node.dataset.name === name);
      }
      setStatus("已换装 · " + name);
    } catch (error) {
      toast("换装失败：" + error.message, "error");
    }
  }

  function renderList() {
    const query = state.filter.trim().toLowerCase();
    const visible = state.projects.filter((project) => {
      if (!query) return true;
      return [project.name, project.family, project.version, ...(project.animations || []), ...(project.skins || [])]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });
    projectList.innerHTML = "";
    $("project-count").textContent = String(visible.length);
    for (const project of visible) {
      const button = document.createElement("button");
      button.className = "project-card" + (state.active && state.active.id === project.id ? " active" : "");
      button.type = "button";
      button.setAttribute("role", "listitem");
      const glyph = project.family && project.family.includes("桌面") ? "◈" : "◉";
      button.innerHTML =
        '<span class="project-thumb">' + glyph + "</span>" +
        "<span>" +
        '<span class="project-name"></span>' +
        '<span class="project-meta"></span>' +
        "</span>";
      button.querySelector(".project-name").textContent = project.name;
      const animCount = (project.animations || []).length;
      const skinCount = (project.skins || []).length;
      button.querySelector(".project-meta").textContent =
        (project.family ? project.family + " · " : "") +
        animCount + " 动作 · " + skinCount + " 皮肤";
      button.addEventListener("click", () => loadProject(project));
      projectList.appendChild(button);
    }
    if (!visible.length) {
      const empty = document.createElement("div");
      empty.className = "project-meta";
      empty.style.padding = "14px 9px";
      empty.textContent = state.projects.length ? "没有匹配的工程" : "尚未载入工程";
      projectList.appendChild(empty);
    }
  }

  function renderInspector(data) {
    animationList.innerHTML = "";
    const animations = (data.animations || []).map((animation) => ({
      name: animation.name,
      duration: animation.duration,
    }));
    $("animation-count").textContent = String(animations.length);
    animations.forEach((animation, index) => {
      const button = document.createElement("button");
      button.className = "animation-item" + (index === 0 ? " active" : "");
      button.type = "button";
      button.dataset.name = animation.name;
      button.innerHTML =
        '<span class="animation-play">▶</span>' +
        "<span></span>" +
        '<span class="animation-duration"></span>';
      button.children[1].textContent = animation.name;
      button.children[2].textContent = (animation.duration || 0).toFixed(2) + "s";
      button.addEventListener("click", () => {
        applyAnimation(animation.name, state.loop);
        setStatus("播放动作 · " + animation.name);
      });
      animationList.appendChild(button);
    });

    skinList.innerHTML = "";
    const allSkins = data.skins || [];
    const usableSkins = allSkins.filter((skin) => skinCoverage(data, skin) > 0);
    const skins = (usableSkins.length ? usableSkins : allSkins)
      .map((skin) => (typeof skin === "string" ? skin : skin.name));
    const visibleSkins = skins.length ? skins : ["default"];
    $("skin-count").textContent = String(visibleSkins.length);
    visibleSkins.forEach((name, index) => {
      const button = document.createElement("button");
      button.className = "skin-card" + (index === 0 ? " active" : "");
      button.type = "button";
      button.dataset.name = name;
      button.innerHTML = '<span class="skin-swatch"></span><span></span>';
      button.children[1].textContent = name;
      button.addEventListener("click", () => setSkin(name));
      skinList.appendChild(button);
    });
    state.active.skin = visibleSkins[0];
  }

  async function loadProject(project) {
    if (!project) return;
    const token = ++state.loadToken;
    let loadingAtlas = null;
    const abandonLoading = () => {
      disposeAtlas(loadingAtlas);
      loadingAtlas = null;
    };
    state.active = project;
    state.playing = true;
    state.zoom = 1;
    state.cameraX = 0;
    state.cameraY = 0;
    disposeCurrent();
    renderList();
    showLoading("正在读取 " + project.name);
    stageEmpty.classList.add("hidden");
    stageBadge.hidden = false;
    stageProject.textContent = project.name;
    stageVersion.textContent = "Spine " + (project.version || "4.3");
    $("meta-skeleton").textContent = project.name;
    $("meta-version").textContent = project.version || "—";
    $("source-path").textContent = project.spine_file || project.json_file || "内存素材";

    try {
      const atlasText = await projectText(project, project.atlas_file);
      if (token !== state.loadToken) return abandonLoading();
      const atlas = new spine.TextureAtlas(atlasText);
      loadingAtlas = atlas;
      for (const page of atlas.pages) {
        if (token !== state.loadToken) return abandonLoading();
        const image = await loadImage(projectAssetUrl(project, page.name.trim()));
        page.setTexture(new spine.GLTexture(state.glCtx, image, false));
      }
      if (token !== state.loadToken) return abandonLoading();

      const atlasLoader = new spine.AtlasAttachmentLoader(atlas);
      let data;
      if (/\.skel$/i.test(project.json_file)) {
        const bytes = await projectBytes(project, project.json_file);
        if (token !== state.loadToken) return abandonLoading();
        data = new spine.SkeletonBinary(atlasLoader).readSkeletonData(bytes);
      } else {
        const dataText = await projectText(project, project.json_file);
        if (token !== state.loadToken) return abandonLoading();
        const document = normalizeSkeletonDocument(JSON.parse(dataText));
        data = new spine.SkeletonJson(atlasLoader).readSkeletonData(document);
      }
      if (token !== state.loadToken) return abandonLoading();

      const skeleton = new spine.Skeleton(data);
      const animData = new spine.AnimationStateData(data);
      animData.defaultMix = 0.18;
      const animState = new spine.AnimationState(animData);
      const usableSkins = data.skins.filter((skin) => skinCoverage(data, skin) > 0);
      const skinNames = (usableSkins.length ? usableSkins : data.skins)
        .map((skin) => skin.name);
      const initialSkin = chooseInitialSkin(data);
      const preferredSkin = initialSkin ? initialSkin.name : null;
      if (preferredSkin) skeleton.setSkinByName(preferredSkin);
      state.skeleton = skeleton;
      state.animState = animState;
      state.atlas = atlas;
      loadingAtlas = null;
      state.bounds = setupBounds(skeleton);

      project.animations = data.animations.map((animation) => animation.name);
      project.skins = skinNames;
      project.version = data.version || project.version;
      renderList();
      renderInspector(data);
      $("animation-count").textContent = String(project.animations.length);
      $("skin-count").textContent = String(project.skins.length || 1);
      $("meta-version").textContent = project.version || "—";
      $("meta-pages").textContent = String(atlas.pages.length);
      $("meta-regions").textContent = String(atlas.regions.length);
      $("stage-version").textContent = "Spine " + (project.version || "4.3");

      const preferred = project.animations.includes("idle")
        ? "idle"
        : project.animations[0];
      if (preferred) applyAnimation(preferred, state.loop);
      if (preferredSkin) setSkin(preferredSkin);
      updateProjection();
      state.lastFrame = performance.now();
      state.loadedAt = performance.now();
      hideLoading();
      setStatus("已载入 · " + project.name);
      toast("已载入 " + project.name + " · " + project.animations.length + " 个动作", "success");
    } catch (error) {
      if (token !== state.loadToken) {
        abandonLoading();
        return;
      }
      abandonLoading();
      showEmptyState();
      setStatus("载入失败", "error");
      toast(error.message || String(error), "error");
    }
  }

  function render(now) {
    requestAnimationFrame(render);
    const dt = Math.min(0.08, Math.max(0, (now - state.lastFrame) / 1000));
    state.lastFrame = now;
    if (!state.gl || !state.skeleton || !state.animState) return;

    updateProjection();
    if (state.playing) {
      const effectiveSpeed = state.slowMotion ? Math.min(0.3, state.speed) : state.speed;
      state.animState.update(dt * effectiveSpeed);
      state.animState.apply(state.skeleton);
      state.skeleton.updateWorldTransform(spine.Physics.update);
    }

    const gl = state.gl;
    clearStageFrame();

    state.shader.bind();
    state.shader.setUniformi(spine.Shader.SAMPLER, 0);
    state.shader.setUniform4x4f(spine.Shader.MVP_MATRIX, state.mvp.values);
    state.batcher.begin(state.shader);
    state.skeletonRenderer.draw(state.batcher, state.skeleton);
    state.batcher.end();
    state.shader.unbind();

    if (state.showBones) {
      state.debugShader.bind();
      state.debugShader.setUniform4x4f(spine.Shader.MVP_MATRIX, state.mvp.values);
      state.shapes.begin(state.debugShader);
      state.debugRenderer.draw(state.shapes, state.skeleton);
      state.shapes.end();
      state.debugShader.unbind();
    }

    updateTransport();
    state.fpsFrames += 1;
    if (now - state.fpsStarted > 500) {
      const fps = (state.fpsFrames * 1000) / (now - state.fpsStarted);
      fpsLabel.textContent = Math.round(fps).toString();
      state.fpsFrames = 0;
      state.fpsStarted = now;
    }
  }

  function fitView() {
    state.zoom = 1;
    state.cameraX = 0;
    state.cameraY = 0;
    updateProjection();
    setStatus("已适应窗口");
  }

  function setPlayback(playing) {
    state.playing = playing;
    updatePlayButton();
    setStatus(playing ? "播放中" : "已暂停");
  }

  function pickFolder() {
    folderInput.click();
  }

  function collectFiles(entries) {
    const files = [];
    const walk = (entry, prefix) => {
      if (entry.isFile) {
        return new Promise((resolve) => {
          entry.file((file) => {
            file._relativePath = prefix + entry.name;
            files.push(file);
            resolve();
          }, resolve);
        });
      }
      if (entry.isDirectory) {
        const reader = entry.createReader();
        const read = () => new Promise((resolve) => {
          reader.readEntries(async (batch) => {
            if (!batch.length) return resolve();
            await Promise.all(batch.map((child) => walk(child, prefix + entry.name + "/")));
            resolve();
          }, resolve);
        });
        return read();
      }
      return Promise.resolve();
    };
    return Promise.all(entries.map((entry) => walk(entry, ""))).then(() => files);
  }

  async function filesFromDataTransfer(dataTransfer) {
    const entries = [];
    if (dataTransfer.items) {
      for (const item of dataTransfer.items) {
        const entry = item.webkitGetAsEntry && item.webkitGetAsEntry();
        if (entry) entries.push(entry);
      }
    }
    if (entries.length) return collectFiles(entries);
    return Array.from(dataTransfer.files || []);
  }

  function findAtlasFor(jsonPath, map) {
    const directory = dirname(jsonPath);
    const base = stem(jsonPath);
    const candidates = [
      directory + base + ".atlas.txt",
      directory + base + ".atlas",
      directory + "atlas.txt",
    ];
    for (const candidate of candidates) {
      if (map.has(candidate)) return candidate;
    }
    const inDir = [...map.keys()].filter((path) =>
      dirname(path) === directory && /\.atlas(?:\.txt)?$/i.test(path));
    if (inDir.length) return inDir[0];
    const parent = directory.replace(/[^/]+\/$/, "");
    const nearParent = [...map.keys()].filter((path) =>
      dirname(path) === parent && /\.atlas(?:\.txt)?$/i.test(path));
    return nearParent.length ? nearParent[0] : null;
  }

  async function projectsFromFiles(files) {
    const map = new Map();
    for (const file of files || []) {
      const path = normalizePath(file._relativePath || file.webkitRelativePath || file.name);
      if (path) map.set(path, file);
    }
    const projects = [];
    const spineFiles = [...map.keys()].filter((path) => /\.spine$/i.test(path));
    const skeletonFiles = [...map.keys()].filter((path) => /\.(json|skel)$/i.test(path));
    const parsed = [];
    for (const path of skeletonFiles) {
      if (!/\.json$/i.test(path)) {
        parsed.push({ path, data: null });
        continue;
      }
      try {
        const file = map.get(path);
        if (file.size > 8 * 1024 * 1024) continue;
        const data = JSON.parse(await file.text());
        if (data && data.skeleton && Array.isArray(data.bones)) parsed.push({ path, data });
      } catch (_) {}
    }
    for (const item of parsed) {
      const atlasPath = findAtlasFor(item.path, map);
      if (!atlasPath) continue;
      const data = item.data || {};
      const animations = data.animations && typeof data.animations === "object"
        ? Object.keys(data.animations)
        : [];
      let skins = [];
      if (Array.isArray(data.skins)) skins = data.skins.map((skin) => typeof skin === "string" ? skin : skin.name);
      else if (data.skins && typeof data.skins === "object") skins = Object.keys(data.skins);
      const name = stem(item.path);
      const id = "local:" + item.path;
      projects.push({
        id,
        kind: "local",
        name,
        family: dirname(item.path).split("/").filter(Boolean).slice(-2).join(" · ") || "本地素材",
        basePath: dirname(item.path),
        json_file: item.path,
        atlas_file: atlasPath,
        spine_file: spineFiles.find((spine) => dirname(spine) === dirname(item.path)) || "",
        files: map,
        animations,
        skins,
        version: (data.skeleton && data.skeleton.spine) || "本地",
      });
    }
    return { projects, spineFiles };
  }

  async function loadLocalFiles(files) {
    const { projects, spineFiles } = await projectsFromFiles(files);
    if (!projects.length) {
      if (spineFiles.length) {
        toast("已识别 .spine 工程。运行时还需要同目录的导出 JSON / atlas / 纹理，请拖入整个文件夹。", "error");
        setStatus("需要导出文件", "error");
      } else {
        toast("没有找到可播放的 Spine 导出。请拖入包含 .json、.atlas.txt 和纹理的文件夹。", "error");
        setStatus("未找到 Spine 导出", "error");
      }
      if (!state.skeleton) showEmptyState();
      return;
    }
    state.projects = projects;
    state.source = "local";
    state.filter = "";
    projectSearch.value = "";
    renderList();
    setStatus("已发现 " + projects.length + " 个本地工程");
    await loadProject(projects[0]);
  }

  function nativeFile(entry) {
    return {
      name: basename(entry.path),
      _relativePath: normalizePath(entry.path),
      size: Number(entry.size) || 0,
      url: entry.url,
      text: async () => {
        const response = await fetch(entry.url, { cache: "no-store" });
        if (!response.ok) throw new Error("读取本地文件失败：" + entry.path);
        return response.text();
      },
      arrayBuffer: async () => {
        const response = await fetch(entry.url, { cache: "no-store" });
        if (!response.ok) throw new Error("读取本地文件失败：" + entry.path);
        return response.arrayBuffer();
      },
    };
  }

  async function scanNativePath(path) {
    const native = window.__SPINE_LAB_NATIVE__;
    if (!native || !native.token) throw new Error("桌面文件桥接未初始化");
    const url = "/__scan?token=" + encodeURIComponent(native.token) +
      "&path=" + encodeURIComponent(path);
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) {
      throw new Error("无法读取路径：" + path + "（" + response.status + "）");
    }
    return response.json();
  }

  async function openNativePaths(paths) {
    const list = Array.isArray(paths) ? paths.filter(Boolean) : [];
    if (!list.length) return;
    dropOverlay.hidden = true;
    showLoading("正在读取本地工程");
    setStatus("正在扫描 " + list.length + " 个路径", "busy");
    try {
      const files = [];
      for (const path of list) {
        const manifest = await scanNativePath(path);
        for (const entry of manifest.files || []) files.push(nativeFile(entry));
      }
      if (!files.length) throw new Error("文件夹里没有找到 Spine 导出文件");
      await loadLocalFiles(files);
    } catch (error) {
      hideLoading();
      setStatus("载入失败", "error");
      toast(error.message || String(error), "error");
      if (!state.skeleton) showEmptyState();
    }
  }

  function replay() {
    const entry = currentEntry();
    if (!entry) return false;
    applyAnimation(entry.animation.name, state.loop);
    setStatus("已重播 · " + entry.animation.name);
    return true;
  }

  async function loadSamples() {
    try {
      const manifestUrl = new URL("samples/manifest.json", document.baseURI).href;
      const response = await fetch(manifestUrl, { cache: "no-store" });
      if (!response.ok) throw new Error("内置示例清单不可用");
      const manifest = await response.json();
      state.projects = (manifest.projects || []).map((project) => ({ ...project, kind: "sample" }));
      state.source = "samples";
      renderList();
      if (state.projects.length) {
        const requested = new URLSearchParams(location.search).get("project");
        const chosen = state.projects.find((project) => project.id === requested) || state.projects[0];
        await loadProject(chosen);
      } else {
        showEmptyState();
      }
    } catch (error) {
      toast("内置示例载入失败：" + error.message, "error");
      if (!state.skeleton) showEmptyState();
    }
  }

  async function boot() {
    if (window.__SPINE_LAB_NATIVE__ && window.__SPINE_LAB_NATIVE__.desktop) {
      document.documentElement.classList.add("desktop");
    }
    if (!initGl()) return;
    installRuntimeFixes();
    await loadSamples();
    const pending = window.__SPINE_LAB_PENDING_PATHS__;
    if (Array.isArray(pending) && pending.length) {
      window.__SPINE_LAB_PENDING_PATHS__ = [];
      await openNativePaths(pending);
    }
  }

  function wireUi() {
    $("open-folder").addEventListener("click", pickFolder);
    $("empty-folder").addEventListener("click", pickFolder);
    $("open-spine").addEventListener("click", () => spineInput.click());
    $("load-samples").addEventListener("click", loadSamples);
    $("empty-samples").addEventListener("click", loadSamples);
    $("restart").addEventListener("click", replay);
    $("fit").addEventListener("click", fitView);
    $("toggle-grid").addEventListener("click", () => {
      state.grid = !state.grid;
      stage.classList.toggle("grid-off", !state.grid);
    });
    $("zoom-in").addEventListener("click", () => {
      state.zoom = Math.min(4, state.zoom * 1.2);
      updateProjection();
    });
    $("zoom-out").addEventListener("click", () => {
      state.zoom = Math.max(0.25, state.zoom / 1.2);
      updateProjection();
    });
    $("zoom-readout").addEventListener("click", fitView);
    playToggle.addEventListener("click", () => setPlayback(!state.playing));
    speedInput.addEventListener("input", () => {
      state.speed = Number(speedInput.value) || 1;
      speedReadout.textContent = state.speed.toFixed(1) + "×";
    });
    loopInput.addEventListener("change", () => {
      state.loop = loopInput.checked;
      const entry = currentEntry();
      if (entry) applyAnimation(entry.animation.name, state.loop);
    });
    $("show-bones").addEventListener("change", (event) => {
      state.showBones = event.target.checked;
    });
    $("transparent-bg").addEventListener("change", (event) => {
      state.transparent = event.target.checked;
      stage.classList.toggle("transparent", state.transparent);
    });
    $("slow-motion").addEventListener("change", (event) => {
      state.slowMotion = event.target.checked;
    });
    projectSearch.addEventListener("input", () => {
      state.filter = projectSearch.value;
      renderList();
    });
    timeline.addEventListener("pointerdown", () => {
      state.seekDragging = true;
    });
    timeline.addEventListener("input", () => {
      const entry = currentEntry();
      if (!entry) return;
      const duration = Math.max(0.001, entry.animation.duration || 0.001);
      entry.trackTime = Number(timeline.value) * duration;
      state.animState.apply(state.skeleton);
      state.skeleton.updateWorldTransform(spine.Physics.update);
      state.seekDragging = true;
    });
    timeline.addEventListener("change", () => {
      state.seekDragging = false;
    });
    folderInput.addEventListener("change", async () => {
      const files = Array.from(folderInput.files || []);
      folderInput.value = "";
      if (files.length) await loadLocalFiles(files);
    });
    spineInput.addEventListener("change", async () => {
      const files = Array.from(spineInput.files || []);
      spineInput.value = "";
      if (files.length) await loadLocalFiles(files);
    });

    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      const factor = event.deltaY > 0 ? 0.9 : 1.1;
      state.zoom = Math.max(0.25, Math.min(4, state.zoom * factor));
      updateProjection();
    }, { passive: false });
    canvas.addEventListener("pointerdown", (event) => {
      state.dragging = true;
      state.dragX = event.clientX;
      state.dragY = event.clientY;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!state.dragging || !state.bounds) return;
      const dx = event.clientX - state.dragX;
      const dy = event.clientY - state.dragY;
      state.dragX = event.clientX;
      state.dragY = event.clientY;
      const { size } = state.bounds;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const width = Math.max(1, canvas.clientWidth * dpr);
      const height = Math.max(1, canvas.clientHeight * dpr);
      const fit = Math.max(size.x / (width * 0.68), size.y / (height * 0.64));
      const scale = fit / state.zoom;
      state.cameraX -= dx * dpr * scale;
      state.cameraY += dy * dpr * scale;
      updateProjection();
    });
    canvas.addEventListener("pointerup", () => {
      state.dragging = false;
    });
    canvas.addEventListener("pointercancel", () => {
      state.dragging = false;
    });

    window.addEventListener("keydown", (event) => {
      const tag = (event.target && event.target.tagName) || "";
      if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
      if (event.code === "Space") {
        event.preventDefault();
        setPlayback(!state.playing);
      } else if (event.key.toLowerCase() === "f") {
        fitView();
      } else if (event.key.toLowerCase() === "r") {
        const entry = currentEntry();
        if (entry) applyAnimation(entry.animation.name, state.loop);
      }
    });

    document.addEventListener("dragover", (event) => {
      event.preventDefault();
      dropOverlay.hidden = false;
    });
    document.addEventListener("dragleave", (event) => {
      if (!event.relatedTarget) dropOverlay.hidden = true;
    });
    document.addEventListener("drop", async (event) => {
      event.preventDefault();
      dropOverlay.hidden = true;
      const files = await filesFromDataTransfer(event.dataTransfer);
      if (files.length) await loadLocalFiles(files);
    });

    new ResizeObserver(() => updateProjection()).observe(stage);
  }

  wireUi();
  requestAnimationFrame(render);
  boot();

  window.SpineLab = {
    openNativePaths,
    replay,
    loadFiles: loadLocalFiles,
    getProjects: () => state.projects.slice(),
    getActive: () => state.active,
    version: "0.1.0",
  };
})();
