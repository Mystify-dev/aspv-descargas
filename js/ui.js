export const dom = {
  // Vistas principales
  loginGatekeeper: document.getElementById('loginGatekeeper'),
  portalView: document.getElementById('portalView'),

  // Login Gatekeeper
  loginForm: document.getElementById('loginForm'),
  loginEmailInput: document.getElementById('loginEmail'),
  loginPasswordInput: document.getElementById('loginPassword'),
  loginFeedback: document.getElementById('loginFeedback'),
  loginSubmitBtn: document.getElementById('loginSubmitBtn'),

  // Header sesión activa
  connectedUserName: document.getElementById('connectedUserName'),
  connectedUserRole: document.getElementById('connectedUserRole'),
  logoutBtn: document.getElementById('logoutBtn'),
  navPublishLink: document.getElementById('navPublishLink'),

  // Tarjeta de descarga
  versionBadge: document.getElementById('versionBadge'),
  versionDate: document.getElementById('versionDate'),
  versionNotes: document.getElementById('versionNotes'),
  downloadBtn: document.getElementById('downloadBtn'),
  downloadBtnLabel: document.getElementById('downloadBtnLabel'),
  downloadBtnSub: document.getElementById('downloadBtnSub'),
  refreshVersionBtn: document.getElementById('refreshVersionBtn'),
  downloadProgressWrap: document.getElementById('downloadProgressWrap'),
  downloadProgressLabel: document.getElementById('downloadProgressLabel'),
  downloadProgressPct: document.getElementById('downloadProgressPct'),
  downloadProgressBar: document.getElementById('downloadProgressBar'),
  versionAlert: document.getElementById('versionAlert'),
  statusDot: document.getElementById('statusDot'),

  // Sección de publicación Admin
  adminPublishSection: document.getElementById('publicar'),
  publishAdminRoleChip: document.getElementById('publishAdminRoleChip'),
  publishVersionForm: document.getElementById('publishVersionForm'),
  newVersionNumber: document.getElementById('newVersionNumber'),
  apkFileInput: document.getElementById('apkFileInput'),
  apkDropzone: document.getElementById('apkDropzone'),
  apkFileName: document.getElementById('apkFileName'),
  apkFileSize: document.getElementById('apkFileSize'),
  newVersionNotes: document.getElementById('newVersionNotes'),
  uploadProgressWrap: document.getElementById('uploadProgressWrap'),
  uploadProgressLabel: document.getElementById('uploadProgressLabel'),
  uploadProgressPct: document.getElementById('uploadProgressPct'),
  uploadProgressBar: document.getElementById('uploadProgressBar'),
  publishFeedback: document.getElementById('publishFeedback'),
  publishSubmitBtn: document.getElementById('publishSubmitBtn')
};

/* =========================================================
 * Utilidades de formato
 * ========================================================= */

export function sanitizeVersionNumber(rawVersion) {
  return String(rawVersion || '')
    .trim()
    .replace(/^v+/i, '')
    .replace(/[^0-9A-Za-z._-]/g, '');
}

export function formatVersionLabel(rawVersion) {
  const clean = sanitizeVersionNumber(rawVersion);
  return clean ? `v${clean}` : 'Sin versión';
}

export function formatSpanishDate(rawDate) {
  if (!rawDate) return 'Fecha no disponible';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) {
    return String(rawDate);
  }
  return new Intl.DateTimeFormat('es-MX', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(parsed);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

/* =========================================================
 * Feedback y Alertas
 * ========================================================= */

export function setFeedback(el, message, type = 'error') {
  if (!message) {
    el.hidden = true;
    el.textContent = '';
    el.className = 'form-feedback';
    return;
  }
  el.textContent = message;
  el.className = `form-feedback ${type === 'success' ? 'is-success' : 'is-error'}`;
  el.hidden = false;
}

export function setVersionAlert(message, type = '') {
  if (!message) {
    dom.versionAlert.hidden = true;
    dom.versionAlert.textContent = '';
    dom.versionAlert.className = 'status-banner';
    return;
  }
  dom.versionAlert.textContent = message;
  dom.versionAlert.className = `status-banner ${type ? `is-${type}` : ''}`;
  dom.versionAlert.hidden = false;
}

/* =========================================================
 * Transiciones de Vista (Login Gatekeeper <-> Portal)
 * ========================================================= */

export function setLoginSubmitting(isSubmitting) {
  dom.loginSubmitBtn.disabled = isSubmitting;
  dom.loginSubmitBtn.textContent = isSubmitting ? 'Verificando credenciales...' : 'Iniciar sesión';
}

export function showLockedView(reasonMessage = '') {
  dom.connectedUserName.textContent = '';
  dom.connectedUserRole.textContent = '';
  dom.versionBadge.textContent = 'Consultando...';
  dom.versionDate.textContent = 'Cargando fecha...';
  dom.versionNotes.textContent = '';
  dom.downloadBtn.disabled = true;
  dom.downloadProgressWrap.hidden = true;
  setVersionAlert('', '');
  dom.publishVersionForm.reset();
  renderSelectedApk(null);
  setFeedback(dom.publishFeedback, '', 'error');

  dom.adminPublishSection.hidden = true;
  dom.navPublishLink.hidden = true;
  dom.portalView.hidden = true;
  dom.loginGatekeeper.hidden = false;

  document.title = 'Portal Privado — ASPV Móvil';
  dom.loginPasswordInput.value = '';

  setFeedback(dom.loginFeedback, reasonMessage, 'error');

  setTimeout(() => {
    dom.loginEmailInput.focus();
  }, 50);
}

export function showUnlockedView(session) {
  dom.loginGatekeeper.hidden = true;
  dom.portalView.hidden = false;
  document.title = 'ASPV Móvil — Portal Privado de Descargas';

  const isSuperAdmin = Boolean(session.isAdmin && session.roleLabel === 'SuperAdmin');

  dom.connectedUserName.textContent = session.name || session.email || 'Usuario ASPV';
  dom.connectedUserRole.textContent = session.roleLabel;
  dom.connectedUserRole.classList.toggle('is-admin', isSuperAdmin);

  if (isSuperAdmin) {
    dom.adminPublishSection.hidden = false;
    dom.navPublishLink.hidden = false;
    dom.publishAdminRoleChip.textContent = 'Acceso SuperAdmin';
  } else {
    dom.adminPublishSection.hidden = true;
    dom.navPublishLink.hidden = true;
  }
}

/* =========================================================
 * Renderizado de Versión y Descarga
 * ========================================================= */

export function setVersionLoading(isLoading) {
  dom.refreshVersionBtn.classList.toggle('is-spinning', isLoading);
  dom.versionBadge.classList.toggle('is-loading', isLoading);
  dom.versionDate.classList.toggle('is-loading', isLoading);
  dom.versionNotes.classList.toggle('is-loading', isLoading);
  if (isLoading) {
    setVersionAlert('', '');
  }
}

export function renderVersionInfo(meta) {
  const cleanVersion = sanitizeVersionNumber(meta.version);
  const sizeText = meta.tamano
    ? ` • ${meta.tamano}`
    : meta.size
    ? ` • ${formatBytes(Number(meta.size)) || meta.size}`
    : '';

  dom.versionBadge.textContent = formatVersionLabel(meta.version);
  dom.versionDate.textContent = formatSpanishDate(meta.fechaPublicacion);
  dom.versionNotes.textContent = String(meta.notas).trim();

  dom.statusDot.textContent = 'En línea';
  dom.statusDot.classList.remove('is-offline');

  dom.downloadBtn.disabled = false;
  dom.downloadBtnLabel.textContent = '⬇️ Descargar APK para Android';
  dom.downloadBtnSub.textContent = cleanVersion
    ? `Archivo seguro ASPV-v${cleanVersion}.apk${sizeText}`
    : `Paquete oficial listo para descargar${sizeText}`;

  return cleanVersion;
}

export function renderVersionError() {
  dom.statusDot.textContent = 'Sin conexión';
  dom.statusDot.classList.add('is-offline');

  dom.versionBadge.textContent = 'No disponible';
  dom.versionDate.textContent = 'Pendiente de sincronización';
  dom.versionNotes.textContent =
    'No fue posible obtener los detalles de la versión actual en este momento. Verifica tu conexión o pulsa el botón de recarga.';

  dom.downloadBtn.disabled = true;
  dom.downloadBtnSub.textContent = 'No se pudo consultar la versión vigente';

  setVersionAlert(
    'No se pudo conectar con api.aspv.com.mx para consultar la versión vigente. Intenta nuevamente en unos segundos.',
    ''
  );
}

export function setDownloadBusy(isBusy, currentVersionRaw = '') {
  dom.downloadBtn.disabled = isBusy;
  dom.refreshVersionBtn.disabled = isBusy;

  if (isBusy) {
    setVersionAlert('', '');
    dom.downloadBtnLabel.textContent = '⏳ Descargando APK...';
    dom.downloadBtnSub.textContent = 'Solicitando paquete autenticado al servidor ASPV...';
  } else {
    dom.downloadBtnLabel.textContent = '⬇️ Descargar APK para Android';
    dom.downloadBtnSub.textContent = currentVersionRaw
      ? `Archivo seguro ASPV-v${currentVersionRaw}.apk`
      : 'Paquete oficial listo para descargar';
  }
}

export function updateDownloadProgress({
  visible = true,
  label = 'Descargando paquete APK...',
  pctText = '0%',
  widthPct = 0,
  indeterminate = false
} = {}) {
  dom.downloadProgressWrap.hidden = !visible;
  if (!visible) return;

  dom.downloadProgressLabel.textContent = label;
  dom.downloadProgressPct.textContent = pctText;
  dom.downloadProgressBar.classList.toggle('is-indeterminate', indeterminate);
  if (!indeterminate) {
    dom.downloadProgressBar.style.width = `${widthPct}%`;
  }
}

export function triggerBlobDownload(blob, filename) {
  const blobUrl = URL.createObjectURL(blob);
  const tempLink = document.createElement('a');
  tempLink.href = blobUrl;
  tempLink.download = filename;
  tempLink.rel = 'noopener';
  document.body.appendChild(tempLink);
  tempLink.click();
  tempLink.remove();

  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 60000);
}

/* =========================================================
 * Panel de Publicación (Dropzone y Progreso)
 * ========================================================= */

export function renderSelectedApk(file) {
  setFeedback(dom.publishFeedback, '', 'error');

  if (!file) {
    dom.apkDropzone.classList.remove('has-file');
    dom.apkFileName.textContent = 'Haz clic o arrastra aquí el archivo .apk';
    dom.apkFileSize.textContent = 'Solo paquetes Android (.apk) firmados';
    return null;
  }

  if (!file.name.toLowerCase().endsWith('.apk')) {
    dom.apkFileInput.value = '';
    dom.apkDropzone.classList.remove('has-file');
    dom.apkFileName.textContent = 'Haz clic o arrastra aquí el archivo .apk';
    dom.apkFileSize.textContent = 'Solo paquetes Android (.apk) firmados';
    setFeedback(
      dom.publishFeedback,
      'El archivo seleccionado no es válido. Debes seleccionar un archivo con extensión .apk.',
      'error'
    );
    return null;
  }

  dom.apkDropzone.classList.add('has-file');
  dom.apkFileName.textContent = file.name;
  dom.apkFileSize.textContent = `Tamaño: ${formatBytes(file.size)}`;
  return file;
}

export function setUploadBusy(isBusy) {
  dom.publishSubmitBtn.disabled = isBusy;
  dom.logoutBtn.disabled = isBusy;
  if (!isBusy) {
    dom.uploadProgressWrap.hidden = true;
  }
}

export function updateUploadProgress(pct, customLabel) {
  dom.uploadProgressWrap.hidden = false;
  dom.uploadProgressPct.textContent = `${pct}%`;
  dom.uploadProgressBar.style.width = `${pct}%`;
  dom.uploadProgressLabel.textContent =
    customLabel ||
    (pct < 100
      ? 'Subiendo paquete APK al servidor...'
      : 'Procesando versión y notificando ajustadores...');
}

export function resetPublishForm() {
  dom.publishVersionForm.reset();
  renderSelectedApk(null);
}
