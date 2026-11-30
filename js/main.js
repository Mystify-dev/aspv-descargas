import {
  ApiAuthError,
  downloadApkBlob,
  fetchVersionMetadata,
  loginRequest,
  publishNewVersion
} from './api.js?v=1.1.0';
import { clearSession, createAuthorizedSession, getActiveSession } from './auth.js?v=1.1.0';
import {
  dom,
  formatBytes,
  renderSelectedApk,
  renderVersionError,
  renderVersionInfo,
  resetPublishForm,
  sanitizeVersionNumber,
  setDownloadBusy,
  setFeedback,
  setLoginSubmitting,
  setUploadBusy,
  setVersionAlert,
  setVersionLoading,
  showLockedView,
  showUnlockedView,
  triggerBlobDownload,
  updateDownloadProgress,
  updateUploadProgress
} from './ui.js?v=1.1.0';

let currentVersionRaw = '';
let selectedApkFile = null;
let isDownloading = false;
let isUploading = false;

/* =========================================================
 * Protección básica de vista (inspección y bfcache)
 * ========================================================= */

function registerViewSecurityGuards() {
  document.addEventListener('contextmenu', (event) => {
    const tag = event.target?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
      event.preventDefault();
    }
  });

  document.addEventListener('keydown', (event) => {
    const key = (event.key || '').toUpperCase();
    const ctrlOrMeta = event.ctrlKey || event.metaKey;
    if (
      key === 'F12' ||
      (ctrlOrMeta && event.shiftKey && ['I', 'J', 'C'].includes(key)) ||
      (ctrlOrMeta && key === 'U')
    ) {
      event.preventDefault();
    }
  });

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      initializePortalState();
    }
  });
}

/* =========================================================
 * Flujo de Sesión y Gatekeeper
 * ========================================================= */

function lockPortal(reasonMessage = '') {
  clearSession();
  currentVersionRaw = '';
  selectedApkFile = null;
  isDownloading = false;
  isUploading = false;
  showLockedView(reasonMessage);
}

function initializePortalState() {
  const session = getActiveSession();
  if (session) {
    showUnlockedView(session);
    loadCurrentVersion();
  } else {
    lockPortal('');
  }
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  setFeedback(dom.loginFeedback, '', 'error');

  const email = dom.loginEmailInput.value.trim();
  const password = dom.loginPasswordInput.value;

  if (!email || !password) {
    setFeedback(dom.loginFeedback, 'Ingresa tu correo corporativo y contraseña.', 'error');
    return;
  }

  setLoginSubmitting(true);

  try {
    const body = await loginRequest(email, password);
    const session = createAuthorizedSession(body, email);
    dom.loginPasswordInput.value = '';
    showUnlockedView(session);
    await loadCurrentVersion();
  } catch (err) {
    setFeedback(
      dom.loginFeedback,
      err?.message || 'No fue posible conectar con el servidor de autenticación de ASPV.',
      'error'
    );
  } finally {
    setLoginSubmitting(false);
  }
}

function handleLogout() {
  if (isUploading) return;
  lockPortal('');
}

/* =========================================================
 * Consulta de Versión y Descarga Autenticada
 * ========================================================= */

async function loadCurrentVersion() {
  if (!getActiveSession()) {
    lockPortal('Tu sesión expiró. Inicia sesión nuevamente.');
    return;
  }

  setVersionLoading(true);

  try {
    const meta = await fetchVersionMetadata();
    currentVersionRaw = renderVersionInfo(meta);
  } catch (err) {
    if (err instanceof ApiAuthError) {
      lockPortal(err.message);
      return;
    }
    renderVersionError();
  } finally {
    setVersionLoading(false);
  }
}

async function handleDownloadClick() {
  if (isDownloading) return;

  if (!getActiveSession()) {
    lockPortal('Tu sesión expiró. Inicia sesión nuevamente para descargar el APK.');
    return;
  }

  isDownloading = true;
  setDownloadBusy(true, currentVersionRaw);
  updateDownloadProgress({
    visible: true,
    label: 'Conectando con el servidor seguro...',
    pctText: '0%',
    widthPct: 0,
    indeterminate: false
  });

  try {
    const apkBlob = await downloadApkBlob({
      onProgress: ({ receivedBytes, totalBytes, percent, indeterminate }) => {
        if (!indeterminate && totalBytes > 0) {
          updateDownloadProgress({
            visible: true,
            label: `Descargando ${formatBytes(receivedBytes)} de ${formatBytes(totalBytes)}...`,
            pctText: `${percent}%`,
            widthPct: percent,
            indeterminate: false
          });
        } else {
          updateDownloadProgress({
            visible: true,
            label: 'Descargando paquete APK...',
            pctText: receivedBytes > 0 ? formatBytes(receivedBytes) : 'En curso',
            indeterminate: true
          });
        }
      }
    });

    updateDownloadProgress({
      visible: true,
      label: 'Preparando archivo para instalación...',
      pctText: '100%',
      widthPct: 100,
      indeterminate: false
    });

    const fileVersion = currentVersionRaw || 'latest';
    const downloadFilename = `ASPV-v${fileVersion}.apk`;
    triggerBlobDownload(apkBlob, downloadFilename);

    setVersionAlert(
      `Descarga completada: ${downloadFilename}. Abre el archivo desde tus notificaciones o la carpeta Descargas para instalarlo.`,
      'success'
    );
  } catch (err) {
    if (err instanceof ApiAuthError) {
      lockPortal(err.message);
      return;
    }
    setVersionAlert(
      err?.message || 'Error de red al descargar el archivo APK. Intenta nuevamente.',
      'error'
    );
  } finally {
    isDownloading = false;
    setDownloadBusy(false, currentVersionRaw);
    setTimeout(() => {
      updateDownloadProgress({ visible: false });
    }, 1200);
  }
}

/* =========================================================
 * Publicación de Nueva Versión (Admin / SuperAdmin)
 * ========================================================= */

function registerApkDropzone() {
  dom.apkFileInput.addEventListener('change', () => {
    const file =
      dom.apkFileInput.files && dom.apkFileInput.files[0] ? dom.apkFileInput.files[0] : null;
    selectedApkFile = renderSelectedApk(file);
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    dom.apkDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.apkDropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    dom.apkDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      dom.apkDropzone.classList.remove('is-dragover');
    });
  });

  dom.apkDropzone.addEventListener('drop', (e) => {
    const dtFiles = e.dataTransfer?.files;
    if (dtFiles && dtFiles.length > 0) {
      selectedApkFile = renderSelectedApk(dtFiles[0]);
    }
  });
}

async function handlePublishSubmit(event) {
  event.preventDefault();
  if (isUploading) return;

  setFeedback(dom.publishFeedback, '', 'error');

  const session = getActiveSession();
  const isSuperAdmin = Boolean(session && session.isAdmin && session.roleLabel === 'SuperAdmin');
  if (!isSuperAdmin) {
    lockPortal('Solo usuarios con rol SuperAdmin pueden publicar nuevas versiones.');
    return;
  }

  const cleanVersion = sanitizeVersionNumber(dom.newVersionNumber.value);
  const cleanNotes = dom.newVersionNotes.value.trim();

  if (!cleanVersion) {
    setFeedback(dom.publishFeedback, 'Ingresa el número de la nueva versión (ej. 1.2.0).', 'error');
    dom.newVersionNumber.focus();
    return;
  }

  if (!selectedApkFile) {
    setFeedback(
      dom.publishFeedback,
      'Selecciona el archivo instalador (.apk) que deseas publicar.',
      'error'
    );
    return;
  }

  if (!cleanNotes) {
    setFeedback(dom.publishFeedback, 'Escribe las notas o novedades de esta versión.', 'error');
    dom.newVersionNotes.focus();
    return;
  }

  isUploading = true;
  setUploadBusy(true);
  updateUploadProgress(0, 'Iniciando subida...');

  try {
    await publishNewVersion({
      file: selectedApkFile,
      version: cleanVersion,
      notas: cleanNotes,
      onProgress: (pct) => updateUploadProgress(pct)
    });

    selectedApkFile = null;
    resetPublishForm();

    setFeedback(
      dom.publishFeedback,
      `¡Versión v${cleanVersion} publicada correctamente! El paquete ASPV-v${cleanVersion}.apk ya está disponible y se ha notificado a los ajustadores.`,
      'success'
    );

    await loadCurrentVersion();
  } catch (err) {
    if (err instanceof ApiAuthError) {
      lockPortal(err.message);
      return;
    }
    setFeedback(
      dom.publishFeedback,
      err?.message || 'Ocurrió un error inesperado al publicar la nueva versión.',
      'error'
    );
  } finally {
    isUploading = false;
    setUploadBusy(false);
  }
}

/* =========================================================
 * Inicialización de Event Listeners y Arranque
 * ========================================================= */

function bootstrap() {
  registerViewSecurityGuards();
  registerApkDropzone();

  dom.loginForm.addEventListener('submit', handleLoginSubmit);
  dom.logoutBtn.addEventListener('click', handleLogout);
  dom.downloadBtn.addEventListener('click', handleDownloadClick);
  dom.refreshVersionBtn.addEventListener('click', loadCurrentVersion);
  dom.publishVersionForm.addEventListener('submit', handlePublishSubmit);

  initializePortalState();
}

bootstrap();
