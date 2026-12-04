/**
 * GreSoft Automotive · Lógica del Centro de Control OTA y Flota
 * Se comunica vía HTTPS POST con Google Apps Script usando token de sesión.
 */

const STORAGE_URL_KEY = "gresoft_ota_api_url";
const SESSION_TOKEN_KEY = "gresoft_ota_admin_token";

const state = {
  apiUrl: localStorage.getItem(STORAGE_URL_KEY) || "",
  token: sessionStorage.getItem(SESSION_TOKEN_KEY) || "",
  dispositivos: [],
  releases: [],
  logs: [],
  serverTime: "",
  charts: {
    editions: null,
    licenses: null
  }
};

// ============================================================================
// INICIALIZACIÓN
// ============================================================================
document.addEventListener("DOMContentLoaded", () => {
  const urlInput = document.getElementById("login-api-url");
  if (state.apiUrl) {
    urlInput.value = state.apiUrl;
  }

  bindEvents();

  if (state.apiUrl && state.token) {
    enterAppShell();
    loadDashboardData(true);
  } else {
    showLoginScreen();
  }
});

function bindEvents() {
  // Login & Logout
  document.getElementById("login-form").addEventListener("submit", handleLoginSubmit);
  document.getElementById("btn-toggle-pass").addEventListener("click", () => {
    const inp = document.getElementById("login-password");
    inp.type = inp.type === "password" ? "text" : "password";
  });
  document.getElementById("btn-clear-url").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_URL_KEY);
    document.getElementById("login-api-url").value = "";
    state.apiUrl = "";
  });
  document.getElementById("btn-logout").addEventListener("click", handleLogout);

  // Navegación sidebar
  document.querySelectorAll(".nav-item").forEach(btn => {
    btn.addEventListener("click", () => {
      switchView(btn.dataset.view);
      document.getElementById("sidebar").classList.remove("open");
    });
  });

  document.querySelectorAll("[data-goto]").forEach(btn => {
    btn.addEventListener("click", () => switchView(btn.dataset.goto));
  });

  document.getElementById("btn-mobile-menu").addEventListener("click", () => {
    document.getElementById("sidebar").classList.toggle("open");
  });

  // Topbar actions
  document.getElementById("btn-refresh-all").addEventListener("click", () => loadDashboardData(false));
  document.getElementById("btn-quick-release").addEventListener("click", () => openReleaseModal(null));
  document.getElementById("btn-new-release-view").addEventListener("click", () => openReleaseModal(null));
  document.getElementById("btn-new-device").addEventListener("click", () => openDeviceModal(null));

  // Filtros Dispositivos
  ["filter-dev-search", "filter-dev-license", "filter-dev-edition", "filter-dev-channel"].forEach(id => {
    document.getElementById(id).addEventListener("input", renderDevicesTable);
    document.getElementById(id).addEventListener("change", renderDevicesTable);
  });

  // Filtros Releases
  ["filter-rel-search", "filter-rel-edition", "filter-rel-status"].forEach(id => {
    document.getElementById(id).addEventListener("input", renderReleasesTable);
    document.getElementById(id).addEventListener("change", renderReleasesTable);
  });

  // Filtros & Acciones Logs
  document.getElementById("filter-log-search").addEventListener("input", renderLogsTable);
  document.getElementById("btn-export-logs").addEventListener("click", exportLogsCsv);
  document.getElementById("btn-clear-logs").addEventListener("click", handleClearLogs);

  // Modales cerrar
  document.querySelectorAll("[data-close]").forEach(btn => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });

  // Formularios Modales & Deploy
  document.getElementById("form-device").addEventListener("submit", handleSaveDevice);
  document.getElementById("form-release").addEventListener("submit", handleSaveRelease);
  document.getElementById("deploy-form").addEventListener("submit", handleAssignDeploy);
  document.getElementById("btn-select-all-devs").addEventListener("click", toggleSelectAllDeployDevices);

  // Auto-sugerir build number al cambiar edición en modal de release
  document.getElementById("rel-edicion").addEventListener("change", autoSuggestBuildNumber);
}

// ============================================================================
// COMUNICACIÓN CON GOOGLE APPS SCRIPT
// ============================================================================
async function apiRequest(payload) {
  if (!state.apiUrl) {
    throw new Error("URL de Apps Script no configurada.");
  }
  const bodyObj = Object.assign({}, payload);
  if (state.token && !bodyObj.token) {
    bodyObj.token = state.token;
  }

  // text/plain evita preflight CORS OPTIONS en Google Apps Script manteniendo el JSON intacto
  const resp = await fetch(state.apiUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(bodyObj),
    redirect: "follow"
  });

  if (!resp.ok) {
    throw new Error("Error HTTP " + resp.status + " al conectar con Google Sheets.");
  }

  const data = await resp.json();
  if (data.auth_error) {
    sessionStorage.removeItem(SESSION_TOKEN_KEY);
    state.token = "";
    showLoginScreen(data.error || "Tu sesión expiró. Vuelve a ingresar.");
    throw new Error(data.error || "Sesión expirada");
  }
  if (!data.ok) {
    throw new Error(data.error || "Operación rechazada por el servidor.");
  }
  return data;
}

// ============================================================================
// LOGIN & NAVEGACIÓN
// ============================================================================
async function handleLoginSubmit(e) {
  e.preventDefault();
  const urlVal = document.getElementById("login-api-url").value.trim();
  const passVal = document.getElementById("login-password").value;
  const errBox = document.getElementById("login-error");
  const submitBtn = document.getElementById("btn-login-submit");

  errBox.classList.add("hidden");
  submitBtn.disabled = true;
  submitBtn.querySelector("span").textContent = "Verificando credenciales...";

  try {
    state.apiUrl = urlVal;
    const res = await apiRequest({
      action: "admin_login",
      password: passVal
    });

    state.token = res.token;
    localStorage.setItem(STORAGE_URL_KEY, urlVal);
    sessionStorage.setItem(SESSION_TOKEN_KEY, res.token);
    document.getElementById("login-password").value = "";

    enterAppShell();
    await loadDashboardData(true);
    showToast("Sesión iniciada correctamente");
  } catch (err) {
    errBox.textContent = err.message;
    errBox.classList.remove("hidden");
  } finally {
    submitBtn.disabled = false;
    submitBtn.querySelector("span").textContent = "Iniciar sesión en la nube";
  }
}

async function handleLogout() {
  try {
    if (state.token && state.apiUrl) {
      await apiRequest({ action: "admin_logout" });
    }
  } catch (_) {
    // Ignorar errores al cerrar sesión
  }
  sessionStorage.removeItem(SESSION_TOKEN_KEY);
  state.token = "";
  showLoginScreen();
}

function showLoginScreen(errorMsg) {
  document.getElementById("app-shell").classList.add("hidden");
  document.getElementById("login-screen").classList.remove("hidden");
  if (errorMsg) {
    const errBox = document.getElementById("login-error");
    errBox.textContent = errorMsg;
    errBox.classList.remove("hidden");
  }
}

function enterAppShell() {
  document.getElementById("login-screen").classList.add("hidden");
  document.getElementById("app-shell").classList.remove("hidden");
}

function switchView(viewName) {
  const titles = {
    dashboard: ["Dashboard General", "Resumen en tiempo real de unidades, licencias y versiones"],
    devices:   ["Dispositivos y Clientes", "Administra radios registrados, licencias, ediciones y packs gráficos"],
    releases:  ["Actualizaciones (Releases APK)", "Publica, pausa o edita compilaciones por cada edición de cliente"],
    deploy:    ["Asignar OTA y Mensajes", "Despliega una edición o envía un mensaje a dispositivos seleccionados"],
    logs:      ["Auditoría y Logs", "Historial en vivo de conexiones desde los vehículos y cambios web"]
  };

  document.querySelectorAll(".nav-item").forEach(el => {
    el.classList.toggle("active", el.dataset.view === viewName);
  });
  document.querySelectorAll(".view-section").forEach(sec => {
    sec.classList.toggle("hidden", sec.id !== "view-" + viewName);
  });

  if (titles[viewName]) {
    document.getElementById("view-title").textContent = titles[viewName][0];
    document.getElementById("view-subtitle").textContent = titles[viewName][1];
  }
}

// ============================================================================
// CARGA Y RENDERIZADO GLOBAL
// ============================================================================
async function loadDashboardData(silent) {
  const btn = document.getElementById("btn-refresh-all");
  btn.disabled = true;
  try {
    const data = await apiRequest({ action: "admin_dashboard" });
    applyServerState(data);
    if (!silent) showToast("Datos sincronizados con Google Sheets");
  } catch (err) {
    if (!silent) showToast(err.message, true);
  } finally {
    btn.disabled = false;
  }
}

function applyServerState(data) {
  state.dispositivos = data.dispositivos || [];
  state.releases = data.releases || [];
  state.logs = data.logs || [];
  state.serverTime = data.server_time || "";

  document.getElementById("badge-devices-count").textContent = state.dispositivos.length;
  document.getElementById("badge-releases-count").textContent = state.releases.length;
  document.getElementById("last-sync-time").textContent = "Sincronizado: " + (state.serverTime || "Ahora");

  populateEditionSelectors();
  renderDashboard();
  renderDevicesTable();
  renderReleasesTable();
  renderDeployChecklist();
  renderLogsTable();
}

function getUniqueEditions() {
  const set = new Set(["CORSA_SAKURA", "TABLET_DEV", "TODAS"]);
  state.releases.forEach(r => { if (r.edicion) set.add(r.edicion); });
  state.dispositivos.forEach(d => { if (d.edicion && d.edicion !== "SIN_ASIGNAR") set.add(d.edicion); });
  return Array.from(set).sort();
}

function populateEditionSelectors() {
  const editions = getUniqueEditions();

  // Filtro Dispositivos
  const fDevEd = document.getElementById("filter-dev-edition");
  const curDevEd = fDevEd.value;
  fDevEd.innerHTML = `<option value="">Todas las ediciones</option><option value="SIN_ASIGNAR">SIN_ASIGNAR</option>` +
    editions.map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");
  fDevEd.value = curDevEd;

  // Filtro Releases
  const fRelEd = document.getElementById("filter-rel-edition");
  const curRelEd = fRelEd.value;
  fRelEd.innerHTML = `<option value="">Todas las ediciones</option>` +
    editions.map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");
  fRelEd.value = curRelEd;

  // Selector Deploy
  const depEd = document.getElementById("deploy-edition");
  depEd.innerHTML = `<option value="">— Mantener edición actual de cada dispositivo —</option>` +
    editions.filter(e => e !== "TODAS").map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");

  // Modal Device select + Datalist Release
  const modalDevSel = document.getElementById("dev-edicion-select");
  modalDevSel.innerHTML = `<option value="SIN_ASIGNAR">SIN_ASIGNAR</option>` +
    editions.filter(e => e !== "TODAS").map(e => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join("");

  const dl = document.getElementById("ediciones-datalist");
  dl.innerHTML = editions.map(e => `<option value="${escapeHtml(e)}"></option>`).join("");
}

// ============================================================================
// DASHBOARD & GRÁFICOS
// ============================================================================
function renderDashboard() {
  const devs = state.dispositivos;
  const rels = state.releases;

  const activeDevs = devs.filter(d => d.estado_licencia === "ACTIVO").length;
  const restrictedDevs = devs.filter(d => d.estado_licencia !== "ACTIVO").length;
  const unassignedDevs = devs.filter(d => !d.edicion || d.edicion === "SIN_ASIGNAR").length;
  const activeRels = rels.filter(r => r.estado === "ACTIVA").length;
  const betaCount = devs.filter(d => d.canal_ota === "BETA").length;
  const stableCount = devs.filter(d => d.canal_ota === "STABLE").length;
  const distinctEds = new Set(rels.filter(r => r.estado === "ACTIVA").map(r => r.edicion)).size;

  document.getElementById("kpi-total-devices").textContent = devs.length;
  document.getElementById("kpi-active-devices").textContent = `${activeDevs} activos`;
  document.getElementById("kpi-restricted-devices").textContent = restrictedDevs;
  document.getElementById("kpi-unassigned-devices").textContent = `${unassignedDevs} sin edición`;
  document.getElementById("kpi-active-releases").textContent = activeRels;
  document.getElementById("kpi-total-editions").textContent = `${distinctEds} ediciones activas`;
  document.getElementById("kpi-channels").textContent = `${betaCount} / ${stableCount}`;

  // Tabla resumen por edición
  const edCounts = {};
  devs.forEach(d => {
    const key = d.edicion || "SIN_ASIGNAR";
    edCounts[key] = (edCounts[key] || 0) + 1;
  });
  rels.forEach(r => {
    if (r.edicion && !(r.edicion in edCounts)) edCounts[r.edicion] = 0;
  });

  const tbody = document.getElementById("dash-editions-tbody");
  const edKeys = Object.keys(edCounts).sort();
  if (edKeys.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="sub-text">Sin datos registrados aún.</td></tr>`;
  } else {
    tbody.innerHTML = edKeys.map(ed => {
      const matchingRels = rels.filter(r => r.estado === "ACTIVA" && (r.edicion === ed || r.edicion === "TODAS"));
      matchingRels.sort((a, b) => b.version_code - a.version_code);
      const top = matchingRels[0];
      return `
        <tr>
          <td><span class="mono-id">${escapeHtml(ed)}</span></td>
          <td>${edCounts[ed]} unidad(es)</td>
          <td>${top ? `v${escapeHtml(top.version_name)} (build ${top.version_code})` : `<span class="sub-text">Sin release</span>`}</td>
          <td>${top ? renderChannelBadge(top.canal) : "—"}</td>
        </tr>
      `;
    }).join("");
  }

  // Actividad reciente
  const recentLogs = state.logs.slice(0, 6);
  const actContainer = document.getElementById("dash-recent-logs");
  if (recentLogs.length === 0) {
    actContainer.innerHTML = `<div class="sub-text">No hay conexiones registradas todavía.</div>`;
  } else {
    actContainer.innerHTML = recentLogs.map(l => `
      <div class="activity-item">
        <div>
          <span class="mono-id">${escapeHtml(l.device_id)}</span> · <strong>${escapeHtml(l.cliente)}</strong>
          <span class="sub-text">${escapeHtml(l.detalle)} (${escapeHtml(l.ota_ofrecida)})</span>
        </div>
        <span class="sub-text">${escapeHtml(l.fecha_hora.split(" ")[1] || l.fecha_hora)}</span>
      </div>
    `).join("");
  }

  renderCharts(edCounts, activeDevs, devs);
}

function renderCharts(edCounts, activeDevs, devs) {
  if (typeof Chart === "undefined") return;

  const edLabels = Object.keys(edCounts);
  const edValues = edLabels.map(k => edCounts[k]);

  const ctxEd = document.getElementById("chart-editions");
  if (state.charts.editions) state.charts.editions.destroy();
  state.charts.editions = new Chart(ctxEd, {
    type: "bar",
    data: {
      labels: edLabels.length ? edLabels : ["Sin datos"],
      datasets: [{
        label: "Dispositivos",
        data: edValues.length ? edValues : [0],
        backgroundColor: ["#10b981", "#38bdf8", "#a855f7", "#f59e0b", "#f43f5e"],
        borderRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { ticks: { color: "#94a3b8" }, grid: { display: false } },
        y: { beginAtZero: true, ticks: { color: "#94a3b8", stepSize: 1 }, grid: { color: "rgba(148,163,184,0.1)" } }
      }
    }
  });

  const trialDevs = devs.filter(d => d.estado_licencia === "PRUEBA").length;
  const suspDevs = devs.filter(d => d.estado_licencia === "SUSPENDIDO").length;

  const ctxLic = document.getElementById("chart-licenses");
  if (state.charts.licenses) state.charts.licenses.destroy();
  state.charts.licenses = new Chart(ctxLic, {
    type: "doughnut",
    data: {
      labels: ["ACTIVO", "PRUEBA", "SUSPENDIDO"],
      datasets: [{
        data: [activeDevs, trialDevs, suspDevs],
        backgroundColor: ["#10b981", "#f59e0b", "#f43f5e"],
        borderWidth: 0
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "68%",
      plugins: {
        legend: { position: "bottom", labels: { color: "#cbd5e1", padding: 14 } }
      }
    }
  });
}

// ============================================================================
// TABLA Y CRUD DE DISPOSITIVOS
// ============================================================================
function renderDevicesTable() {
  const q = document.getElementById("filter-dev-search").value.trim().toLowerCase();
  const fLic = document.getElementById("filter-dev-license").value;
  const fEd = document.getElementById("filter-dev-edition").value;
  const fCh = document.getElementById("filter-dev-channel").value;

  const filtered = state.dispositivos.filter(d => {
    if (fLic && d.estado_licencia !== fLic) return false;
    if (fEd && d.edicion !== fEd) return false;
    if (fCh && d.canal_ota !== fCh) return false;
    if (q) {
      const hay = `${d.device_id} ${d.cliente} ${d.vehiculo} ${d.telefono} ${d.edicion}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("devices-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="sub-text">No se encontraron dispositivos con esos filtros.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(d => `
    <tr>
      <td><span class="mono-id">${escapeHtml(d.device_id)}</span></td>
      <td>
        <strong>${escapeHtml(d.cliente || "Sin asignar")}</strong>
        <span class="sub-text">${escapeHtml(d.vehiculo || "Vehículo no especificado")} ${d.telefono ? "· " + escapeHtml(d.telefono) : ""}</span>
      </td>
      <td>${renderLicenseBadge(d.estado_licencia)}</td>
      <td>
        <span class="badge ${d.edicion === "SIN_ASIGNAR" ? "badge-red" : "badge-sky"}">${escapeHtml(d.edicion)}</span>
      </td>
      <td>${renderChannelBadge(d.canal_ota)}</td>
      <td>
        <strong>${escapeHtml(d.version_instalada || "—")}</strong>
        <span class="sub-text">${escapeHtml(d.ultima_conexion || "Sin conexión")}</span>
      </td>
      <td>${d.mensaje ? `<span class="badge badge-amber" title="${escapeHtml(d.mensaje)}">💬 Activo</span>` : `<span class="sub-text">—</span>`}</td>
      <td class="text-right">
        <div class="action-group">
          <button class="btn btn-secondary btn-sm" onclick="quickTargetDevice('${escapeHtml(d.device_id)}')" title="Asignar actualización o mensaje">🎯 OTA</button>
          <button class="btn btn-secondary btn-sm" onclick="openDeviceModal('${escapeHtml(d.device_id)}')">Editar</button>
          <button class="btn btn-danger btn-sm" onclick="handleDeleteDevice('${escapeHtml(d.device_id)}')">✕</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function openDeviceModal(deviceId) {
  const modal = document.getElementById("modal-device");
  const title = document.getElementById("modal-device-title");
  document.getElementById("dev-edicion-custom").value = "";

  if (!deviceId) {
    title.textContent = "Registrar Nuevo Dispositivo";
    document.getElementById("dev-original-id").value = "";
    document.getElementById("dev-id").value = "";
    document.getElementById("dev-cliente").value = "";
    document.getElementById("dev-vehiculo").value = "";
    document.getElementById("dev-telefono").value = "";
    document.getElementById("dev-licencia").value = "ACTIVO";
    document.getElementById("dev-canal").value = "STABLE";
    document.getElementById("dev-edicion-select").value = "SIN_ASIGNAR";
    document.getElementById("dev-pack-url").value = "";
    document.getElementById("dev-pack-ver").value = "0";
    document.getElementById("dev-mensaje").value = "";
  } else {
    const dev = state.dispositivos.find(x => x.device_id === deviceId);
    if (!dev) return;
    title.textContent = "Editar Dispositivo · " + dev.device_id;
    document.getElementById("dev-original-id").value = dev.device_id;
    document.getElementById("dev-id").value = dev.device_id;
    document.getElementById("dev-cliente").value = dev.cliente;
    document.getElementById("dev-vehiculo").value = dev.vehiculo;
    document.getElementById("dev-telefono").value = dev.telefono;
    document.getElementById("dev-licencia").value = dev.estado_licencia;
    document.getElementById("dev-canal").value = dev.canal_ota;
    const sel = document.getElementById("dev-edicion-select");
    if (Array.from(sel.options).some(o => o.value === dev.edicion)) {
      sel.value = dev.edicion;
    } else {
      sel.value = "SIN_ASIGNAR";
      document.getElementById("dev-edicion-custom").value = dev.edicion;
    }
    document.getElementById("dev-pack-url").value = dev.pack_url;
    document.getElementById("dev-pack-ver").value = dev.pack_version || 0;
    document.getElementById("dev-mensaje").value = dev.mensaje || "";
  }

  modal.classList.remove("hidden");
}

async function handleSaveDevice(e) {
  e.preventDefault();
  const customEd = document.getElementById("dev-edicion-custom").value.trim().toUpperCase().replace(/\s+/g, "_");
  const selectedEd = document.getElementById("dev-edicion-select").value;

  const payload = {
    action: "save_device",
    original_id: document.getElementById("dev-original-id").value,
    device: {
      device_id: document.getElementById("dev-id").value.trim().toUpperCase(),
      cliente: document.getElementById("dev-cliente").value.trim(),
      vehiculo: document.getElementById("dev-vehiculo").value.trim(),
      telefono: document.getElementById("dev-telefono").value.trim(),
      estado_licencia: document.getElementById("dev-licencia").value,
      edicion: customEd || selectedEd || "SIN_ASIGNAR",
      canal_ota: document.getElementById("dev-canal").value,
      pack_url: document.getElementById("dev-pack-url").value.trim(),
      pack_version: parseInt(document.getElementById("dev-pack-ver").value || "0", 10) || 0,
      mensaje: document.getElementById("dev-mensaje").value.trim()
    }
  };

  try {
    const data = await apiRequest(payload);
    applyServerState(data);
    closeModal("modal-device");
    showToast("Dispositivo guardado en Google Sheets");
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteDevice(deviceId) {
  if (!confirm(`¿Seguro que deseas eliminar el dispositivo ${deviceId} de Google Sheets?`)) return;
  try {
    const data = await apiRequest({ action: "delete_device", device_id: deviceId });
    applyServerState(data);
    showToast("Dispositivo eliminado");
  } catch (err) {
    showToast(err.message, true);
  }
}

// ============================================================================
// TABLA Y CRUD DE RELEASES (ACTUALIZACIONES)
// ============================================================================
function renderReleasesTable() {
  const q = document.getElementById("filter-rel-search").value.trim().toLowerCase();
  const fEd = document.getElementById("filter-rel-edition").value;
  const fSt = document.getElementById("filter-rel-status").value;

  const sorted = [...state.releases].sort((a, b) => b.version_code - a.version_code);
  const filtered = sorted.filter(r => {
    if (fEd && r.edicion !== fEd) return false;
    if (fSt && r.estado !== fSt) return false;
    if (q) {
      const hay = `${r.version_code} ${r.version_name} ${r.edicion} ${r.notas_version}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = document.getElementById("releases-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="sub-text">No hay releases registradas con estos filtros.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(r => `
    <tr>
      <td>
        <span class="mono-id">v${escapeHtml(r.version_name)}</span>
        <span class="sub-text">Build #${r.version_code}</span>
      </td>
      <td><span class="badge badge-sky">${escapeHtml(r.edicion)}</span></td>
      <td>${renderChannelBadge(r.canal)}</td>
      <td>
        <span class="badge ${r.estado === "ACTIVA" ? "badge-green" : "badge-red"}">${escapeHtml(r.estado)}</span>
      </td>
      <td>
        <span>${escapeHtml(r.notas_version || "Sin notas")}</span>
        <a href="${escapeHtml(r.apk_url)}" target="_blank" rel="noopener" class="sub-text text-sky">↗ Ver APK en GitHub</a>
      </td>
      <td>${escapeHtml(r.fecha_publicacion || "—")}</td>
      <td class="text-right">
        <div class="action-group">
          <button class="btn btn-secondary btn-sm" onclick="toggleReleaseStatus(${r.row_index})">
            ${r.estado === "ACTIVA" ? "Pausar" : "Activar"}
          </button>
          <button class="btn btn-secondary btn-sm" onclick="openReleaseModal(${r.row_index})">Editar</button>
          <button class="btn btn-danger btn-sm" onclick="handleDeleteRelease(${r.row_index})">✕</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function openReleaseModal(rowIndex) {
  const modal = document.getElementById("modal-release");
  const title = document.getElementById("modal-release-title");

  if (!rowIndex) {
    title.textContent = "Publicar Nueva Actualización (APK)";
    document.getElementById("rel-row-index").value = "0";
    document.getElementById("rel-code").value = "";
    document.getElementById("rel-name").value = "";
    document.getElementById("rel-edicion").value = "";
    document.getElementById("rel-canal").value = "BETA";
    document.getElementById("rel-estado").value = "ACTIVA";
    document.getElementById("rel-url").value = "";
    document.getElementById("rel-notas").value = "";
    document.getElementById("rel-fecha").value = new Date().toISOString().slice(0, 10);
  } else {
    const rel = state.releases.find(x => x.row_index === rowIndex);
    if (!rel) return;
    title.textContent = `Editar Release v${rel.version_name} (${rel.edicion})`;
    document.getElementById("rel-row-index").value = rel.row_index;
    document.getElementById("rel-code").value = rel.version_code;
    document.getElementById("rel-name").value = rel.version_name;
    document.getElementById("rel-edicion").value = rel.edicion;
    document.getElementById("rel-canal").value = rel.canal;
    document.getElementById("rel-estado").value = rel.estado;
    document.getElementById("rel-url").value = rel.apk_url;
    document.getElementById("rel-notas").value = rel.notas_version;
    document.getElementById("rel-fecha").value = rel.fecha_publicacion || new Date().toISOString().slice(0, 10);
  }
  modal.classList.remove("hidden");
}

function autoSuggestBuildNumber() {
  const rowIndex = parseInt(document.getElementById("rel-row-index").value || "0", 10);
  if (rowIndex > 0) return;
  const ed = document.getElementById("rel-edicion").value.trim().toUpperCase();
  if (!ed) return;
  const sameEd = state.releases.filter(r => r.edicion === ed);
  const maxCode = sameEd.reduce((acc, r) => Math.max(acc, r.version_code), 0);
  const nextCode = maxCode + 1;
  document.getElementById("rel-code").value = nextCode;
  document.getElementById("rel-name").value = nextCode + ".0";
}

async function handleSaveRelease(e) {
  e.preventDefault();
  const payload = {
    action: "save_release",
    row_index: parseInt(document.getElementById("rel-row-index").value || "0", 10),
    release: {
      version_code: parseInt(document.getElementById("rel-code").value, 10),
      version_name: document.getElementById("rel-name").value.trim(),
      edicion: document.getElementById("rel-edicion").value.trim().toUpperCase().replace(/\s+/g, "_"),
      canal: document.getElementById("rel-canal").value,
      estado: document.getElementById("rel-estado").value,
      apk_url: document.getElementById("rel-url").value.trim(),
      notas_version: document.getElementById("rel-notas").value.trim(),
      fecha_publicacion: document.getElementById("rel-fecha").value
    }
  };

  try {
    const data = await apiRequest(payload);
    applyServerState(data);
    closeModal("modal-release");
    showToast("Release guardada correctamente");
  } catch (err) {
    showToast(err.message, true);
  }
}

async function toggleReleaseStatus(rowIndex) {
  const rel = state.releases.find(x => x.row_index === rowIndex);
  if (!rel) return;
  const nextStatus = rel.estado === "ACTIVA" ? "PAUSADA" : "ACTIVA";
  try {
    const data = await apiRequest({
      action: "save_release",
      row_index: rowIndex,
      release: Object.assign({}, rel, { estado: nextStatus })
    });
    applyServerState(data);
    showToast(`Release v${rel.version_name} marcada como ${nextStatus}`);
  } catch (err) {
    showToast(err.message, true);
  }
}

async function handleDeleteRelease(rowIndex) {
  if (!confirm("¿Eliminar esta release del catálogo en Google Sheets?")) return;
  try {
    const data = await apiRequest({ action: "delete_release", row_index: rowIndex });
    applyServerState(data);
    showToast("Release eliminada");
  } catch (err) {
    showToast(err.message, true);
  }
}

// ============================================================================
// DESPLIEGUE DIRIGIDO A DISPOSITIVOS ESPECÍFICOS & MENSAJES
// ============================================================================
function renderDeployChecklist(preselectedId) {
  const container = document.getElementById("deploy-device-checklist");
  if (state.dispositivos.length === 0) {
    container.innerHTML = `<div class="sub-text">No hay dispositivos registrados.</div>`;
    return;
  }

  container.innerHTML = state.dispositivos.map(d => `
    <label class="check-device-row">
      <div class="check-left">
        <input type="checkbox" class="deploy-dev-cb" value="${escapeHtml(d.device_id)}" ${preselectedId === d.device_id ? "checked" : ""} />
        <div>
          <span class="mono-id">${escapeHtml(d.device_id)}</span> · <strong>${escapeHtml(d.cliente)}</strong>
          <span class="sub-text">${escapeHtml(d.vehiculo || "Sin vehículo")} · Actual: ${escapeHtml(d.edicion)} (${escapeHtml(d.canal_ota)})</span>
        </div>
      </div>
      ${renderLicenseBadge(d.estado_licencia)}
    </label>
  `).join("");
}

function quickTargetDevice(deviceId) {
  switchView("deploy");
  renderDeployChecklist(deviceId);
  const dev = state.dispositivos.find(d => d.device_id === deviceId);
  if (dev) {
    document.getElementById("deploy-message").value = dev.mensaje || "";
  }
}

function toggleSelectAllDeployDevices() {
  const boxes = Array.from(document.querySelectorAll(".deploy-dev-cb"));
  const allChecked = boxes.every(b => b.checked);
  boxes.forEach(b => { b.checked = !allChecked; });
}

async function handleAssignDeploy(e) {
  e.preventDefault();
  const selectedIds = Array.from(document.querySelectorAll(".deploy-dev-cb:checked")).map(b => b.value);
  if (selectedIds.length === 0) {
    showToast("Selecciona al menos un dispositivo de la lista izquierda", true);
    return;
  }

  const payload = {
    action: "assign_ota",
    device_ids: selectedIds,
    edicion: document.getElementById("deploy-edition").value,
    canal: document.getElementById("deploy-channel").value,
    mensaje: document.getElementById("deploy-message").value.trim(),
    clear_mensaje: document.getElementById("deploy-clear-message").checked
  };

  try {
    const data = await apiRequest(payload);
    applyServerState(data);
    document.getElementById("deploy-message").value = "";
    document.getElementById("deploy-clear-message").checked = false;
    showToast(`Configuración aplicada a ${selectedIds.length} dispositivo(s)`);
  } catch (err) {
    showToast(err.message, true);
  }
}

// ============================================================================
// LOGS Y AUDITORÍA
// ============================================================================
function renderLogsTable() {
  const q = document.getElementById("filter-log-search").value.trim().toLowerCase();
  const filtered = state.logs.filter(l => {
    if (!q) return true;
    return `${l.fecha_hora} ${l.device_id} ${l.cliente} ${l.version_reportada} ${l.ota_ofrecida} ${l.detalle}`.toLowerCase().includes(q);
  });

  const tbody = document.getElementById("logs-tbody");
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="6" class="sub-text">No hay registros en la bitácora.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(l => `
    <tr>
      <td><span class="sub-text">${escapeHtml(l.fecha_hora)}</span></td>
      <td><span class="mono-id">${escapeHtml(l.device_id)}</span></td>
      <td>${escapeHtml(l.cliente)}</td>
      <td>${escapeHtml(l.version_reportada)}</td>
      <td>${escapeHtml(l.ota_ofrecida)}</td>
      <td>${escapeHtml(l.detalle)}</td>
    </tr>
  `).join("");
}

function exportLogsCsv() {
  if (state.logs.length === 0) {
    showToast("No hay logs para exportar", true);
    return;
  }
  const headers = ["fecha_hora", "device_id", "cliente", "version_reportada", "ota_ofrecida", "detalle"];
  const lines = [headers.join(",")].concat(
    state.logs.map(l => headers.map(h => `"${String(l[h] || "").replace(/"/g, '""')}"`).join(","))
  );
  const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `GreSoft_Logs_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
}

async function handleClearLogs() {
  if (!confirm("¿Vaciar toda la pestaña Logs en Google Sheets?")) return;
  try {
    const data = await apiRequest({ action: "clear_logs" });
    applyServerState(data);
    showToast("Historial de logs limpiado");
  } catch (err) {
    showToast(err.message, true);
  }
}

// ============================================================================
// UTILIDADES VISUALES
// ============================================================================
function renderLicenseBadge(status) {
  if (status === "ACTIVO") return `<span class="badge badge-green">ACTIVO</span>`;
  if (status === "PRUEBA") return `<span class="badge badge-amber">PRUEBA</span>`;
  return `<span class="badge badge-red">${escapeHtml(status || "SUSPENDIDO")}</span>`;
}

function renderChannelBadge(ch) {
  if (ch === "BETA") return `<span class="badge badge-purple">BETA</span>`;
  return `<span class="badge badge-green">STABLE</span>`;
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

function showToast(msg, isError) {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = "toast" + (isError ? " error" : "");
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
