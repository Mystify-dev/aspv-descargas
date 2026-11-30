(function () {
  'use strict';

  const API_BASE = 'https://api.aspv.com.mx';
  const ENDPOINTS = {
    version: `${API_BASE}/api/app/version`,
    login: `${API_BASE}/api/auth/login`,
    publish: `${API_BASE}/api/app/publicar-version`
  };

  const SESSION_STORAGE_KEY = 'aspv_admin_session_v1';
  const ALLOWED_ROLES = new Set(['superadmin', 'admin']);

  // Elementos del DOM - Tarjeta de descarga
  const versionBadge = document.getElementById('versionBadge');
  const versionDate = document.getElementById('versionDate');
  const versionNotes = document.getElementById('versionNotes');
  const downloadBtn = document.getElementById('downloadBtn');
  const downloadBtnSub = document.getElementById('downloadBtnSub');
  const refreshVersionBtn = document.getElementById('refreshVersionBtn');
  const versionAlert = document.getElementById('versionAlert');
  const statusDot = document.getElementById('statusDot');

  // Elementos del DOM - Modal Admin
  const openAdminModalBtn = document.getElementById('openAdminModalBtn');
  const closeAdminModalBtn = document.getElementById('closeAdminModalBtn');
  const adminModal = document.getElementById('adminModal');

  // Elementos del DOM - Login Admin
  const adminLoginForm = document.getElementById('adminLoginForm');
  const adminEmailInput = document.getElementById('adminEmail');
  const adminPasswordInput = document.getElementById('adminPassword');
  const loginFeedback = document.getElementById('loginFeedback');
  const loginSubmitBtn = document.getElementById('loginSubmitBtn');

  // Elementos del DOM - Publicar Versión
  const publishVersionForm = document.getElementById('publishVersionForm');
  const adminUserDisplay = document.getElementById('adminUserDisplay');
  const adminRoleBadge = document.getElementById('adminRoleBadge');
  const adminLogoutBtn = document.getElementById('adminLogoutBtn');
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

  let selectedApkFile = null;
  let isUploading = false;

  /* =========================================================
   * Utilidades de formato y decodificación
   * ========================================================= */

  function formatVersionLabel(rawVersion) {
    if (!rawVersion) return 'Sin versión';
    const clean = String(rawVersion).trim();
    if (!clean) return 'Sin versión';
    return /^v/i.test(clean) ? `v${clean.slice(1)}` : `v${clean}`;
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
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return `${mb.toFixed(2)} MB`;
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  function resolveDownloadUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/')) return `${API_BASE}${trimmed}`;
    return `${API_BASE}/${trimmed}`;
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

  function extractRoles(payload, jwtClaims) {
    const candidates = [];
    const collect = (val) => {
      if (!val) return;
      if (Array.isArray(val)) {
        val.forEach(collect);
      } else if (typeof val === 'string') {
        val.split(',').forEach((part) => {
          const trimmed = part.trim();
          if (trimmed) candidates.push(trimmed);
        });
      } else if (typeof val === 'object' && val.nombre) {
        candidates.push(String(val.nombre).trim());
      } else if (typeof val === 'object' && val.name) {
        candidates.push(String(val.name).trim());
      }
    };

    const root = payload?.data ?? payload ?? {};
    const userObj = root.usuario || root.user || payload?.usuario || payload?.user || {};

    collect(root.rol);
    collect(root.role);
    collect(root.roles);
    collect(userObj.rol);
    collect(userObj.role);
    collect(userObj.roles);
    collect(userObj.tipoUsuario);

    if (jwtClaims) {
      collect(jwtClaims.rol);
      collect(jwtClaims.role);
      collect(jwtClaims.roles);
      collect(jwtClaims['http://schemas.microsoft.com/ws/2008/06/identity/claims/role']);
    }

    return candidates;
  }

  function findAuthorizedRole(roles) {
    for (const r of roles) {
      const normalized = r.replace(/[\s_-]/g, '').toLowerCase();
      if (ALLOWED_ROLES.has(normalized)) {
        return normalized === 'superadmin' ? 'SuperAdmin' : 'Admin';
      }
    }
    return null;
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

  /* =========================================================
   * 1. Consulta de Versión Actual (GET /api/app/version)
   * ========================================================= */

  async function fetchCurrentVersion() {
    refreshVersionBtn.classList.add('is-spinning');
    versionAlert.hidden = true;
    versionBadge.classList.add('is-loading');
    versionDate.classList.add('is-loading');
    versionNotes.classList.add('is-loading');

    try {
      const response = await fetch(ENDPOINTS.version, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store'
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const rawJson = await response.json();
      const data = rawJson?.data && typeof rawJson.data === 'object' ? rawJson.data : rawJson;

      const ver = data.version || data.numeroVersion || data.versionNumber || '';
      const pubDate =
        data.fechaPublicacion ||
        data.fecha ||
        data.publishedAt ||
        data.updatedAt ||
        data.createdAt ||
        '';
      const notes =
        data.notas ||
        data.notasVersion ||
        data.releaseNotes ||
        data.descripcion ||
        'Actualización oficial de estabilidad y mejoras operativas para ASPV Móvil.';
      const downloadUrl = resolveDownloadUrl(
        data.urlDescarga || data.downloadUrl || data.apkUrl || data.url || ''
      );
      const sizeText = data.tamano ? ` • ${data.tamano}` : data.size ? ` • ${formatBytes(Number(data.size)) || data.size}` : '';

      versionBadge.textContent = formatVersionLabel(ver);
      versionDate.textContent = formatSpanishDate(pubDate);
      versionNotes.textContent = String(notes).trim();

      statusDot.textContent = 'En línea';
      statusDot.classList.remove('is-offline');

      if (downloadUrl) {
        downloadBtn.href = downloadUrl;
        downloadBtn.classList.remove('is-disabled');
        downloadBtn.setAttribute('aria-disabled', 'false');
        downloadBtnSub.textContent = `Paquete oficial ${formatVersionLabel(ver)} listo para instalar${sizeText}`;
      } else {
        downloadBtn.href = '#';
        downloadBtn.classList.add('is-disabled');
        downloadBtn.setAttribute('aria-disabled', 'true');
        downloadBtnSub.textContent = 'Enlace de descarga aún no disponible';
      }
    } catch (err) {
      statusDot.textContent = 'Sin conexión';
      statusDot.classList.add('is-offline');

      versionBadge.textContent = 'No disponible';
      versionDate.textContent = 'Pendiente de sincronización';
      versionNotes.textContent =
        'No fue posible obtener los detalles de la versión actual en este momento. Verifica tu conexión a internet o intenta actualizar con el botón de recarga.';

      downloadBtn.href = '#';
      downloadBtn.classList.add('is-disabled');
      downloadBtn.setAttribute('aria-disabled', 'true');
      downloadBtnSub.textContent = 'No se pudo consultar el servidor de actualizaciones';

      versionAlert.textContent =
        'Aviso: No se pudo conectar con api.aspv.com.mx para consultar la versión vigente. Intenta nuevamente en unos segundos.';
      versionAlert.hidden = false;
    } finally {
      versionBadge.classList.remove('is-loading');
      versionDate.classList.remove('is-loading');
      versionNotes.classList.remove('is-loading');
      refreshVersionBtn.classList.remove('is-spinning');
    }
  }

  /* =========================================================
   * Gestión de Sesión de Administrador (sessionStorage)
   * ========================================================= */

  function getSavedAdminSession() {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed?.token || !parsed?.role) return null;

      const claims = decodeJwtPayload(parsed.token);
      if (claims?.exp && Date.now() >= claims.exp * 1000) {
        sessionStorage.removeItem(SESSION_STORAGE_KEY);
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function saveAdminSession(session) {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    } catch {
      // Ignorar si sessionStorage está restringido
    }
  }

  function clearAdminSession() {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignorar
    }
  }

  function syncModalView() {
    const session = getSavedAdminSession();
    setFeedback(loginFeedback, '', 'error');
    setFeedback(publishFeedback, '', 'error');

    if (session) {
      adminLoginForm.hidden = true;
      publishVersionForm.hidden = false;
      adminUserDisplay.textContent = session.email || session.name || 'Administrador';
      adminRoleBadge.textContent = session.role;
    } else {
      adminLoginForm.hidden = false;
      publishVersionForm.hidden = true;
    }
  }

  /* =========================================================
   * Apertura / Cierre del Modal de Administración
   * ========================================================= */

  function openAdminModal() {
    syncModalView();
    adminModal.hidden = false;
    document.body.style.overflow = 'hidden';

    const session = getSavedAdminSession();
    setTimeout(() => {
      if (session) {
        newVersionNumber.focus();
      } else {
        adminEmailInput.focus();
      }
    }, 50);
  }

  function closeAdminModal() {
    if (isUploading) return;
    adminModal.hidden = true;
    document.body.style.overflow = '';
  }

  openAdminModalBtn.addEventListener('click', openAdminModal);
  closeAdminModalBtn.addEventListener('click', closeAdminModal);

  adminModal.addEventListener('click', (event) => {
    if (event.target === adminModal) {
      closeAdminModal();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !adminModal.hidden) {
      closeAdminModal();
    }
  });

  /* =========================================================
   * 2. Autenticación Admin / SuperAdmin (POST /api/auth/login)
   * ========================================================= */

  async function sendLoginRequest(email, password) {
    const firstAttempt = await fetch(ENDPOINTS.login, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ email, password })
    });

    let body = null;
    try {
      body = await firstAttempt.json();
    } catch {
      body = null;
    }

    // Respaldo automático si el DTO del servidor espera "correo" en lugar de "email"
    if (firstAttempt.status === 400) {
      const msg = JSON.stringify(body || '').toLowerCase();
      if (msg.includes('correo') && !msg.includes('credenciales')) {
        const retryAttempt = await fetch(ENDPOINTS.login, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json'
          },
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

  adminLoginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    setFeedback(loginFeedback, '', 'error');

    const email = adminEmailInput.value.trim();
    const password = adminPasswordInput.value;

    if (!email || !password) {
      setFeedback(loginFeedback, 'Ingresa tu correo corporativo y contraseña.', 'error');
      return;
    }

    loginSubmitBtn.disabled = true;
    loginSubmitBtn.textContent = 'Verificando acceso...';

    try {
      const { response, body } = await sendLoginRequest(email, password);

      if (!response.ok) {
        const serverMsg =
          body?.message ||
          body?.mensaje ||
          body?.error ||
          (response.status === 401
            ? 'Credenciales incorrectas. Verifica tu correo y contraseña.'
            : `Error al iniciar sesión (código ${response.status}).`);
        throw new Error(Array.isArray(serverMsg) ? serverMsg.join(', ') : serverMsg);
      }

      const root = body?.data && typeof body.data === 'object' ? body.data : body;
      const token =
        root?.token ||
        root?.accessToken ||
        root?.access_token ||
        root?.jwt ||
        body?.token ||
        body?.accessToken;

      if (!token) {
        throw new Error('El servidor no devolvió un token de autenticación válido.');
      }

      const claims = decodeJwtPayload(token);
      const roles = extractRoles(body, claims);
      const authorizedRole = findAuthorizedRole(roles);

      if (!authorizedRole) {
        clearAdminSession();
        throw new Error(
          'Acceso denegado: Se requiere rol SuperAdmin o Admin para publicar nuevas versiones.'
        );
      }

      const userObj = root?.usuario || root?.user || body?.usuario || body?.user || {};
      const displayName =
        userObj.correo ||
        userObj.email ||
        userObj.nombre ||
        claims?.email ||
        claims?.unique_name ||
        email;

      saveAdminSession({
        token,
        role: authorizedRole,
        email: displayName
      });

      adminPasswordInput.value = '';
      syncModalView();
    } catch (err) {
      setFeedback(
        loginFeedback,
        err?.message || 'No fue posible iniciar sesión con el servidor de ASPV.',
        'error'
      );
    } finally {
      loginSubmitBtn.disabled = false;
      loginSubmitBtn.textContent = 'Validar credenciales';
    }
  });

  adminLogoutBtn.addEventListener('click', () => {
    if (isUploading) return;
    clearAdminSession();
    syncModalView();
  });

  /* =========================================================
   * Selección / Drag & Drop de archivo .APK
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

  /* =========================================================
   * 3. Publicar Nueva Versión (POST /api/app/publicar-version)
   * ========================================================= */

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

    const session = getSavedAdminSession();
    if (!session?.token) {
      syncModalView();
      setFeedback(loginFeedback, 'Tu sesión ha expirado. Inicia sesión nuevamente.', 'error');
      return;
    }

    const cleanVersion = newVersionNumber.value.trim().replace(/^v/i, '');
    const cleanNotes = newVersionNotes.value.trim();

    if (!cleanVersion) {
      setFeedback(publishFeedback, 'Ingresa el número de la nueva versión (ej. 1.1.0).', 'error');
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
    adminLogoutBtn.disabled = true;
    closeAdminModalBtn.disabled = true;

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

        // Si el backend responde 400 por nombre de campo multipart distinto (ej. Multer Unexpected field o archivo requerido), reintenta con el siguiente alias estándar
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
        clearAdminSession();
        syncModalView();
        setFeedback(
          loginFeedback,
          'Tu sesión expiró o tu cuenta no cuenta con permisos para publicar versiones.',
          'error'
        );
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

      // Éxito: limpiar campos, refrescar tarjeta pública y mostrar confirmación
      publishVersionForm.reset();
      updateSelectedApk(null);

      setFeedback(
        publishFeedback,
        `¡Versión v${cleanVersion} publicada correctamente! El enlace de descarga ha sido actualizado y se ha enviado la notificación automática a los ajustadores.`,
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
      adminLogoutBtn.disabled = false;
      closeAdminModalBtn.disabled = false;
      uploadProgressWrap.hidden = true;
    }
  });

  /* =========================================================
   * Inicialización
   * ========================================================= */

  refreshVersionBtn.addEventListener('click', fetchCurrentVersion);
  fetchCurrentVersion();
})();
