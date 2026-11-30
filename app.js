(function () {
  'use strict';

  const API_BASE = 'https://api.aspv.com.mx';
  const ENDPOINTS = {
    login: `${API_BASE}/api/auth/login`,
    version: `${API_BASE}/api/app/version`,
    download: `${API_BASE}/api/app/descargar`,
    publish: `${API_BASE}/api/app/publicar-version`
  };

  const SESSION_STORAGE_KEY = 'aspv_portal_session_v2';
  const ADMIN_ROLES = new Set(['superadmin', 'admin']);
  const UNAUTHORIZED_MSG =
    'Acceso restringido exclusivamente a ajustadores y personal autorizado de ASPV';

  // Vistas principales
  const loginGatekeeper = document.getElementById('loginGatekeeper');
  const portalView = document.getElementById('portalView');

  // Login Gatekeeper DOM
  const loginForm = document.getElementById('loginForm');
  const loginEmailInput = document.getElementById('loginEmail');
  const loginPasswordInput = document.getElementById('loginPassword');
  const loginFeedback = document.getElementById('loginFeedback');
  const loginSubmitBtn = document.getElementById('loginSubmitBtn');

  // Header sesión activa DOM
  const connectedUserName = document.getElementById('connectedUserName');
  const connectedUserRole = document.getElementById('connectedUserRole');
  const logoutBtn = document.getElementById('logoutBtn');
  const navPublishLink = document.getElementById('navPublishLink');

  // Tarjeta de descarga DOM
  const versionBadge = document.getElementById('versionBadge');
  const versionDate = document.getElementById('versionDate');
  const versionNotes = document.getElementById('versionNotes');
  const downloadBtn = document.getElementById('downloadBtn');
  const downloadBtnLabel = document.getElementById('downloadBtnLabel');
  const downloadBtnSub = document.getElementById('downloadBtnSub');
  const refreshVersionBtn = document.getElementById('refreshVersionBtn');
  const downloadProgressWrap = document.getElementById('downloadProgressWrap');
  const downloadProgressLabel = document.getElementById('downloadProgressLabel');
  const downloadProgressPct = document.getElementById('downloadProgressPct');
  const downloadProgressBar = document.getElementById('downloadProgressBar');
  const versionAlert = document.getElementById('versionAlert');
  const statusDot = document.getElementById('statusDot');

  // Sección de publicación Admin DOM
  const adminPublishSection = document.getElementById('publicar');
  const publishAdminRoleChip = document.getElementById('publishAdminRoleChip');
  const publishVersionForm = document.getElementById('publishVersionForm');
  const newVersionNumber = document.getElementById('newVersionNumber');
  const apkFileInput = document.getElementById('apkFileInput');
  const apkDropzone = document.getElementById('apkDropzone');
  const apkFileName = document.getElementById('apkFileName');
  const apkFileSize = document.getElementById('apkFileSize');
  const newVersionNotes = document.getElementById('newVersionNotes');
  const uploadProgressWrap = document.getElementById('uploadProgressWrap');
  const uploadProgressLabel = document.getElementById('uploadProgressLabel');
  const uploadProgressPct = document.getElementById('uploadProgressPct');
  const uploadProgressBar = document.getElementById('uploadProgressBar');
  const publishFeedback = document.getElementById('publishFeedback');
  const publishSubmitBtn = document.getElementById('publishSubmitBtn');

  let currentVersionRaw = '';
  let selectedApkFile = null;
  let isDownloading = false;
  let isUploading = false;

  /* =========================================================
   * Protección básica de vista (inspección y bfcache)
   * ========================================================= */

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

  /* =========================================================
   * Utilidades de formato, JWT y autorización
   * ========================================================= */

  function sanitizeVersionNumber(rawVersion) {
    return String(rawVersion || '')
      .trim()
      .replace(/^v+/i, '')
      .replace(/[^0-9A-Za-z._-]/g, '');
  }

  function formatVersionLabel(rawVersion) {
    const clean = sanitizeVersionNumber(rawVersion);
    return clean ? `v${clean}` : 'Sin versión';
  }

  function formatSpanishDate(rawDate) {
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

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(2)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function decodeJwtPayload(token) {
    try {
      const parts = String(token).split('.');
      if (parts.length < 2) return null;
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
      const jsonStr = new TextDecoder().decode(bytes);
      return JSON.parse(jsonStr);
    } catch {
      return null;
    }
  }

  function isTokenExpired(token) {
    const claims = decodeJwtPayload(token);
    if (!claims?.exp) return false;
    return Date.now() >= claims.exp * 1000;
  }

  function evaluateUserAccess(payload, jwtClaims) {
    const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload || {};
    const userObj = root.usuario || root.Usuario || root.user || payload?.usuario || payload?.user || {};

    const roles = [];
    const collectRole = (val) => {
      if (!val) return;
      if (Array.isArray(val)) {
        val.forEach(collectRole);
      } else if (typeof val === 'string') {
        val.split(',').forEach((part) => {
          const trimmed = part.trim();
          if (trimmed) roles.push(trimmed);
        });
      } else if (typeof val === 'object') {
        if (val.nombre) roles.push(String(val.nombre).trim());
        if (val.Nombre) roles.push(String(val.Nombre).trim());
        if (val.name) roles.push(String(val.name).trim());
      }
    };

    [
      root.Rol,
      root.rol,
      root.Role,
      root.role,
      root.roles,
      userObj.Rol,
      userObj.rol,
      userObj.Role,
      userObj.role,
      userObj.roles,
      userObj.tipoUsuario,
      userObj.TipoUsuario,
      jwtClaims?.Rol,
      jwtClaims?.rol,
      jwtClaims?.role,
      jwtClaims?.roles,
      jwtClaims?.['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']
    ].forEach(collectRole);

    const esAjustadorCandidates = [
      root.EsAjustador,
      root.esAjustador,
      userObj.EsAjustador,
      userObj.esAjustador,
      jwtClaims?.EsAjustador,
      jwtClaims?.esAjustador
    ];

    const hasEsAjustadorFlag = esAjustadorCandidates.some(
      (v) => v === 1 || v === true || v === '1' || String(v).toLowerCase() === 'true'
    );

    let adminRole = null;
    let hasAjustadorRole = false;

    for (const r of roles) {
      const normalized = r.replace(/[\s_-]/g, '').toLowerCase();
      if (ADMIN_ROLES.has(normalized)) {
        adminRole = normalized === 'superadmin' ? 'SuperAdmin' : 'Admin';
      }
      if (normalized === 'ajustador') {
        hasAjustadorRole = true;
      }
    }

    const isAdmin = Boolean(adminRole);
    const isAjustador = hasAjustadorRole || hasEsAjustadorFlag;

    if (isAdmin) {
      return { allowed: true, isAdmin: true, roleLabel: adminRole };
    }
    if (isAjustador) {
      return { allowed: true, isAdmin: false, roleLabel: 'Ajustador' };
    }
    return { allowed: false, isAdmin: false, roleLabel: '' };
  }

  function extractDisplayName(payload, jwtClaims, fallbackEmail) {
    const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload || {};
    const userObj = root.usuario || root.Usuario || root.user || payload?.usuario || payload?.user || {};

    const fullName =
      userObj.NombreCompleto ||
      userObj.nombreCompleto ||
      userObj.Nombre ||
      userObj.nombre ||
      userObj.name ||
      root.Nombre ||
      root.nombre ||
      jwtClaims?.nombre ||
      jwtClaims?.Nombre ||
      jwtClaims?.name ||
      jwtClaims?.unique_name ||
      userObj.Correo ||
      userObj.correo ||
      userObj.email ||
      fallbackEmail;

    return String(fullName || 'Usuario ASPV').trim();
  }

  function setFeedback(el, message, type) {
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

  function setVersionAlert(message, type) {
    if (!message) {
      versionAlert.hidden = true;
      versionAlert.textContent = '';
      versionAlert.className = 'status-banner';
      return;
    }
    versionAlert.textContent = message;
    versionAlert.className = `status-banner ${type ? `is-${type}` : ''}`;
    versionAlert.hidden = false;
  }

  /* =========================================================
   * Gestión de Sesión (sessionStorage)
   * ========================================================= */

  function getActiveSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw);
      if (!session?.token || !session?.roleLabel) return null;
      if (isTokenExpired(session.token)) {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        return null;
      }
      return session;
    } catch {
      return null;
    }
  }

  function saveSession(session) {
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  }

  function clearSessionAndLock(reasonMessage) {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignorar
    }

    currentVersionRaw = '';
    selectedApkFile = null;
    isDownloading = false;
    isUploading = false;

    // Limpiar datos sensibles de la vista desbloqueada antes de ocultarla
    connectedUserName.textContent = '';
    connectedUserRole.textContent = '';
    versionBadge.textContent = 'Consultando...';
    versionDate.textContent = 'Cargando fecha...';
    versionNotes.textContent = '';
    downloadBtn.disabled = true;
    downloadProgressWrap.hidden = true;
    setVersionAlert('', '');
    publishVersionForm.reset();
    updateSelectedApk(null);
    setFeedback(publishFeedback, '', 'error');

    adminPublishSection.hidden = true;
    navPublishLink.hidden = true;
    portalView.hidden = true;
    loginGatekeeper.hidden = false;

    document.title = 'Portal Privado — ASPV Móvil';
    loginPasswordInput.value = '';

    if (reasonMessage) {
      setFeedback(loginFeedback, reasonMessage, 'error');
    } else {
      setFeedback(loginFeedback, '', 'error');
    }

    setTimeout(() => {
      loginEmailInput.focus();
    }, 50);
  }

  function unlockPortal(session) {
    loginGatekeeper.hidden = true;
    portalView.hidden = false;
    document.title = 'ASPV Móvil — Portal Privado de Descargas';

    connectedUserName.textContent = session.name || session.email || 'Usuario ASPV';
    connectedUserRole.textContent = session.roleLabel;
    connectedUserRole.classList.toggle('is-admin', Boolean(session.isAdmin));

    if (session.isAdmin) {
      adminPublishSection.hidden = false;
      navPublishLink.hidden = false;
      publishAdminRoleChip.textContent = `Acceso ${session.roleLabel}`;
    } else {
      adminPublishSection.hidden = true;
      navPublishLink.hidden = true;
    }

    fetchCurrentVersion();
  }

  function initializePortalState() {
    const session = getActiveSession();
    if (session) {
      unlockPortal(session);
    } else {
      clearSessionAndLock('');
    }
  }

  /* =========================================================
   * 1. Login Gatekeeper (POST /api/auth/login)
   * ========================================================= */

  async function sendLoginRequest(email, password) {
    const firstAttempt = await fetch(ENDPOINTS.login, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      cache: 'no-store',
      body: JSON.stringify({ email, password })
    });

    let body = null;
    try {
      body = await firstAttempt.json();
    } catch {
      body = null;
    }

    // Respaldo automático si el DTO del backend requiere "correo"
    if (firstAttempt.status === 400) {
      const msg = JSON.stringify(body || '').toLowerCase();
      if (msg.includes('correo') && !msg.includes('credenciales')) {
        const retryAttempt = await fetch(ENDPOINTS.login, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
          cache: 'no-store',
          body: JSON.stringify({ correo: email, password })
        });
        let retryBody = null;
        try {
          retryBody = await retryAttempt.json();
        } catch {
          retryBody = null;
        }
        return { response: retryAttempt, body: retryBody };
      }
    }

    return { response: firstAttempt, body };
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFeedback(loginFeedback, '', 'error');

    const email = loginEmailInput.value.trim();
    const password = loginPasswordInput.value;

    if (!email || !password) {
      setFeedback(loginFeedback, 'Ingresa tu correo corporativo y contraseña.', 'error');
      return;
    }

    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = 'Verificando credenciales...';

    try {
      const { response, body } = await sendLoginRequest(email, password);

      if (!response.ok) {
        const serverMsg =
          body?.message ||
          body?.mensaje ||
          body?.error ||
          (response.status === 401
            ? 'Correo o contraseña incorrectos. Verifica tus credenciales.'
            : `No se pudo iniciar sesión (código ${response.status}).`);
        throw new Error(Array.isArray(serverMsg) ? serverMsg.join(', ') : serverMsg);
      }

      const root = body?.data && typeof body.data === 'object' ? body.data : body;
      const token =
        root?.token ||
        root?.Token ||
        root?.accessToken ||
        root?.access_token ||
        root?.jwt ||
        body?.token ||
        body?.Token ||
        body?.accessToken;

      if (!token) {
        throw new Error('El servidor no devolvió un token de acceso válido.');
      }

      const claims = decodeJwtPayload(token);
      const access = evaluateUserAccess(body, claims);

      if (!access.allowed) {
        throw new Error(UNAUTHORIZED_MSG);
      }

      const displayName = extractDisplayName(body, claims, email);
      const session = {
        token,
        email,
        name: displayName,
        roleLabel: access.roleLabel,
        isAdmin: access.isAdmin
      };

      saveSession(session);
      loginPasswordInput.value = '';
      unlockPortal(session);
    } catch (err) {
      setFeedback(
        loginFeedback,
        err?.message || 'No fue posible conectar con el servidor de autenticación de ASPV.',
        'error'
      );
    } finally {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.textContent = 'Iniciar sesión';
    }
  });

  logoutBtn.addEventListener('click', () => {
    if (isUploading) return;
    clearSessionAndLock('');
  });

  /* =========================================================
   * 2. Consulta de Versión Autenticada (GET /api/app/version)
   * ========================================================= */

  async function fetchCurrentVersion() {
    const session = getActiveSession();
    if (!session) {
      clearSessionAndLock('Tu sesión expiró. Inicia sesión nuevamente.');
      return;
    }

    refreshVersionBtn.classList.add('is-spinning');
    setVersionAlert('', '');
    versionBadge.classList.add('is-loading');
    versionDate.classList.add('is-loading');
    versionNotes.classList.add('is-loading');

    try {
      const response = await fetch(ENDPOINTS.version, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${session.token}`
        },
        cache: 'no-store'
      });

      if (response.status === 401 || response.status === 403) {
        clearSessionAndLock('Tu sesión ha expirado o no tienes permisos vigentes. Inicia sesión nuevamente.');
        return;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const rawJson = await response.json();
      const data = rawJson?.data && typeof rawJson.data === 'object' ? rawJson.data : rawJson;

      const ver = data.version || data.Version || data.numeroVersion || data.versionNumber || '';
      const pubDate =
        data.fechaPublicacion ||
        data.FechaPublicacion ||
        data.fecha ||
        data.publishedAt ||
        data.updatedAt ||
        data.createdAt ||
        '';
      const notes =
        data.notas ||
        data.Notas ||
        data.notasVersion ||
        data.releaseNotes ||
        data.descripcion ||
        'Actualización oficial de estabilidad y mejoras operativas para ASPV Móvil.';
      const sizeText = data.tamano
        ? ` • ${data.tamano}`
        : data.size
        ? ` • ${formatBytes(Number(data.size)) || data.size}`
        : '';

      currentVersionRaw = sanitizeVersionNumber(ver);

      versionBadge.textContent = formatVersionLabel(ver);
      versionDate.textContent = formatSpanishDate(pubDate);
      versionNotes.textContent = String(notes).trim();

      statusDot.textContent = 'En línea';
      statusDot.classList.remove('is-offline');

      downloadBtn.disabled = false;
      downloadBtnLabel.textContent = '⬇️ Descargar APK para Android';
      downloadBtnSub.textContent = currentVersionRaw
        ? `Archivo seguro ASPV-v${currentVersionRaw}.apk${sizeText}`
        : `Paquete oficial listo para descargar${sizeText}`;
    } catch {
      statusDot.textContent = 'Sin conexión';
      statusDot.classList.add('is-offline');

      versionBadge.textContent = 'No disponible';
      versionDate.textContent = 'Pendiente de sincronización';
      versionNotes.textContent =
        'No fue posible obtener los detalles de la versión actual en este momento. Verifica tu conexión o pulsa el botón de recarga.';

      downloadBtn.disabled = true;
      downloadBtnSub.textContent = 'No se pudo consultar la versión vigente';

      setVersionAlert(
        'No se pudo conectar con api.aspv.com.mx para consultar la versión vigente. Intenta nuevamente en unos segundos.',
        ''
      );
    } finally {
      versionBadge.classList.remove('is-loading');
      versionDate.classList.remove('is-loading');
      versionNotes.classList.remove('is-loading');
      refreshVersionBtn.classList.remove('is-spinning');
    }
  }

  /* =========================================================
   * 3. Descarga Autenticada vía Fetch -> Blob (GET /api/app/descargar)
   * ========================================================= */

  async function handleAuthenticatedDownload() {
    if (isDownloading) return;

    const session = getActiveSession();
    if (!session) {
      clearSessionAndLock('Tu sesión expiró. Inicia sesión nuevamente para descargar el APK.');
      return;
    }

    isDownloading = true;
    downloadBtn.disabled = true;
    refreshVersionBtn.disabled = true;
    setVersionAlert('', '');

    downloadBtnLabel.textContent = '⏳ Descargando APK...';
    downloadBtnSub.textContent = 'Solicitando paquete autenticado al servidor ASPV...';

    downloadProgressWrap.hidden = false;
    downloadProgressLabel.textContent = 'Conectando con el servidor seguro...';
    downloadProgressPct.textContent = '0%';
    downloadProgressBar.classList.remove('is-indeterminate');
    downloadProgressBar.style.width = '0%';

    try {
      const response = await fetch(ENDPOINTS.download, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${session.token}`
        },
        cache: 'no-store'
      });

      if (response.status === 401 || response.status === 403) {
        clearSessionAndLock('Tu sesión expiró o no está autorizada para descargar. Inicia sesión nuevamente.');
        return;
      }

      if (!response.ok) {
        let errorMsg = `No se pudo descargar el APK (HTTP ${response.status}).`;
        try {
          const errJson = await response.json();
          errorMsg = errJson?.message || errJson?.mensaje || errJson?.error || errorMsg;
        } catch {
          // Respuesta no JSON
        }
        throw new Error(errorMsg);
      }

      const contentLengthHeader = response.headers.get('Content-Length');
      const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;
      let apkBlob;

      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks = [];
        let receivedBytes = 0;

        if (!totalBytes || Number.isNaN(totalBytes)) {
          downloadProgressBar.classList.add('is-indeterminate');
        }

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            receivedBytes += value.length;

            if (totalBytes > 0) {
              const pct = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
              downloadProgressBar.style.width = `${pct}%`;
              downloadProgressPct.textContent = `${pct}%`;
              downloadProgressLabel.textContent = `Descargando ${formatBytes(receivedBytes)} de ${formatBytes(totalBytes)}...`;
            } else {
              downloadProgressPct.textContent = formatBytes(receivedBytes);
              downloadProgressLabel.textContent = 'Descargando paquete APK...';
            }
          }
        }

        apkBlob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
      } else {
        downloadProgressBar.classList.add('is-indeterminate');
        downloadProgressLabel.textContent = 'Descargando paquete APK...';
        downloadProgressPct.textContent = 'En curso';
        apkBlob = await response.blob();
      }

      downloadProgressBar.classList.remove('is-indeterminate');
      downloadProgressBar.style.width = '100%';
      downloadProgressPct.textContent = '100%';
      downloadProgressLabel.textContent = 'Preparando archivo para instalación...';

      const fileVersion = currentVersionRaw || 'latest';
      const downloadFilename = `ASPV-v${fileVersion}.apk`;

      const blobUrl = URL.createObjectURL(apkBlob);
      const tempLink = document.createElement('a');
      tempLink.href = blobUrl;
      tempLink.download = downloadFilename;
      tempLink.rel = 'noopener';
      document.body.appendChild(tempLink);
      tempLink.click();
      tempLink.remove();

      setTimeout(() => {
        URL.revokeObjectURL(blobUrl);
      }, 60000);

      setVersionAlert(
        `Descarga completada: ${downloadFilename}. Abre el archivo desde tus notificaciones o la carpeta Descargas para instalarlo.`,
        'success'
      );
    } catch (err) {
      setVersionAlert(
        err?.message || 'Error de red al descargar el archivo APK. Intenta nuevamente.',
        'error'
      );
    } finally {
      isDownloading = false;
      downloadBtn.disabled = false;
      refreshVersionBtn.disabled = false;
      downloadBtnLabel.textContent = '⬇️ Descargar APK para Android';
      downloadBtnSub.textContent = currentVersionRaw
        ? `Archivo seguro ASPV-v${currentVersionRaw}.apk`
        : 'Paquete oficial listo para descargar';
      setTimeout(() => {
        downloadProgressWrap.hidden = true;
      }, 1200);
    }
  }

  downloadBtn.addEventListener('click', handleAuthenticatedDownload);
  refreshVersionBtn.addEventListener('click', fetchCurrentVersion);

  /* =========================================================
   * 4. Panel de Publicación (Solo Admin / SuperAdmin)
   * ========================================================= */

  function updateSelectedApk(file) {
    setFeedback(publishFeedback, '', 'error');

    if (!file) {
      selectedApkFile = null;
      apkDropzone.classList.remove('has-file');
      apkFileName.textContent = 'Haz clic o arrastra aquí el archivo .apk';
      apkFileSize.textContent = 'Solo paquetes Android (.apk) firmados';
      return;
    }

    if (!file.name.toLowerCase().endsWith('.apk')) {
      selectedApkFile = null;
      apkFileInput.value = '';
      apkDropzone.classList.remove('has-file');
      apkFileName.textContent = 'Haz clic o arrastra aquí el archivo .apk';
      apkFileSize.textContent = 'Solo paquetes Android (.apk) firmados';
      setFeedback(
        publishFeedback,
        'El archivo seleccionado no es válido. Debes seleccionar un archivo con extensión .apk.',
        'error'
      );
      return;
    }

    selectedApkFile = file;
    apkDropzone.classList.add('has-file');
    apkFileName.textContent = file.name;
    apkFileSize.textContent = `Tamaño: ${formatBytes(file.size)}`;
  }

  apkFileInput.addEventListener('change', () => {
    const file = apkFileInput.files && apkFileInput.files[0] ? apkFileInput.files[0] : null;
    updateSelectedApk(file);
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    apkDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      apkDropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    apkDropzone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      apkDropzone.classList.remove('is-dragover');
    });
  });

  apkDropzone.addEventListener('drop', (e) => {
    const dtFiles = e.dataTransfer?.files;
    if (dtFiles && dtFiles.length > 0) {
      updateSelectedApk(dtFiles[0]);
    }
  });

  function uploadApkWithProgress({ token, fileFieldName, file, version, notas }) {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append(fileFieldName, file, file.name);
      formData.append('version', version);
      formData.append('notas', notas);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', ENDPOINTS.publish, true);
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      xhr.setRequestHeader('Accept', 'application/json');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
          uploadProgressPct.textContent = `${pct}%`;
          uploadProgressBar.style.width = `${pct}%`;
          uploadProgressLabel.textContent =
            pct < 100
              ? 'Subiendo paquete APK al servidor...'
              : 'Procesando versión y notificando ajustadores...';
        }
      };

      xhr.onload = () => {
        let parsed = null;
        try {
          parsed = xhr.responseText ? JSON.parse(xhr.responseText) : null;
        } catch {
          parsed = null;
        }
        resolve({ status: xhr.status, body: parsed, rawText: xhr.responseText });
      };

      xhr.onerror = () => {
        reject(new Error('Error de red al subir el archivo APK. Verifica tu conexión.'));
      };

      xhr.send(formData);
    });
  }

  publishVersionForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (isUploading) return;

    setFeedback(publishFeedback, '', 'error');

    const session = getActiveSession();
    if (!session || !session.isAdmin) {
      clearSessionAndLock('Tu sesión administrativa ha expirado. Inicia sesión nuevamente.');
      return;
    }

    const cleanVersion = sanitizeVersionNumber(newVersionNumber.value);
    const cleanNotes = newVersionNotes.value.trim();

    if (!cleanVersion) {
      setFeedback(publishFeedback, 'Ingresa el número de la nueva versión (ej. 1.2.0).', 'error');
      newVersionNumber.focus();
      return;
    }

    if (!selectedApkFile) {
      setFeedback(publishFeedback, 'Selecciona el archivo instalador (.apk) que deseas publicar.', 'error');
      return;
    }

    if (!cleanNotes) {
      setFeedback(publishFeedback, 'Escribe las notas o novedades de esta versión.', 'error');
      newVersionNotes.focus();
      return;
    }

    isUploading = true;
    publishSubmitBtn.disabled = true;
    logoutBtn.disabled = true;

    uploadProgressWrap.hidden = false;
    uploadProgressPct.textContent = '0%';
    uploadProgressBar.style.width = '0%';
    uploadProgressLabel.textContent = 'Iniciando subida...';

    try {
      const candidateFields = ['apk', 'archivo', 'file'];
      let result = null;

      for (let i = 0; i < candidateFields.length; i++) {
        const fieldName = candidateFields[i];
        result = await uploadApkWithProgress({
          token: session.token,
          fileFieldName: fieldName,
          file: selectedApkFile,
          version: cleanVersion,
          notas: cleanNotes
        });

        if (result.status >= 200 && result.status < 300) {
          break;
        }

        const errText = JSON.stringify(result.body || result.rawText || '').toLowerCase();
        const isFieldMismatch =
          result.status === 400 &&
          (errText.includes('unexpected field') ||
            errText.includes('archivo') ||
            errText.includes('file') ||
            errText.includes('apk'));

        if (!isFieldMismatch) {
          break;
        }
      }

      if (result.status === 401 || result.status === 403) {
        clearSessionAndLock('Tu sesión expiró o no cuenta con permisos administrativos.');
        return;
      }

      if (result.status < 200 || result.status >= 300) {
        const serverErr =
          result.body?.message ||
          result.body?.mensaje ||
          result.body?.error ||
          `No se pudo publicar la versión (HTTP ${result.status}).`;
        throw new Error(Array.isArray(serverErr) ? serverErr.join(', ') : serverErr);
      }

      publishVersionForm.reset();
      updateSelectedApk(null);

      setFeedback(
        publishFeedback,
        `¡Versión v${cleanVersion} publicada correctamente! El paquete ASPV-v${cleanVersion}.apk ya está disponible y se ha notificado a los ajustadores.`,
        'success'
      );

      await fetchCurrentVersion();
    } catch (err) {
      setFeedback(
        publishFeedback,
        err?.message || 'Ocurrió un error inesperado al publicar la nueva versión.',
        'error'
      );
    } finally {
      isUploading = false;
      publishSubmitBtn.disabled = false;
      logoutBtn.disabled = false;
      uploadProgressWrap.hidden = true;
    }
  });

  /* =========================================================
   * Inicialización del Gatekeeper
   * ========================================================= */

  initializePortalState();
})();
