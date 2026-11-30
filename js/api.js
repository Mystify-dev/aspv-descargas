import { APK_UPLOAD_FIELD_CANDIDATES, ENDPOINTS } from './config.js';
import { getActiveSession } from './auth.js';

export class ApiAuthError extends Error {
  constructor(message = 'Tu sesión ha expirado. Inicia sesión nuevamente.') {
    super(message);
    this.name = 'ApiAuthError';
  }
}

async function parseJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function extractErrorMessage(body, fallback) {
  const serverMsg = body?.message || body?.mensaje || body?.error;
  if (!serverMsg) return fallback;
  return Array.isArray(serverMsg) ? serverMsg.join(', ') : String(serverMsg);
}

export async function loginRequest(email, password) {
  const firstAttempt = await fetch(ENDPOINTS.login, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    cache: 'no-store',
    body: JSON.stringify({ email, password })
  });

  let response = firstAttempt;
  let body = await parseJsonSafe(firstAttempt);

  // Respaldo automático si el DTO del backend requiere "correo"
  if (firstAttempt.status === 400) {
    const msg = JSON.stringify(body || '').toLowerCase();
    if (msg.includes('correo') && !msg.includes('credenciales')) {
      response = await fetch(ENDPOINTS.login, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        cache: 'no-store',
        body: JSON.stringify({ correo: email, password })
      });
      body = await parseJsonSafe(response);
    }
  }

  if (!response.ok) {
    const fallback =
      response.status === 401
        ? 'Correo o contraseña incorrectos. Verifica tus credenciales.'
        : `No se pudo iniciar sesión (código ${response.status}).`;
    throw new Error(extractErrorMessage(body, fallback));
  }

  return body;
}

export async function apiFetch(url, options = {}) {
  const session = getActiveSession();
  if (!session?.token) {
    throw new ApiAuthError('Tu sesión expiró. Inicia sesión nuevamente.');
  }

  const headers = new Headers(options.headers || {});
  headers.set('Authorization', `Bearer ${session.token}`);

  const response = await fetch(url, {
    ...options,
    headers,
    cache: 'no-store'
  });

  if (response.status === 401 || response.status === 403) {
    throw new ApiAuthError(
      'Tu sesión ha expirado o no tienes permisos vigentes. Inicia sesión nuevamente.'
    );
  }

  return response;
}

export async function fetchVersionMetadata() {
  const response = await apiFetch(ENDPOINTS.version, {
    method: 'GET',
    headers: { Accept: 'application/json' }
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const rawJson = await response.json();
  const data = rawJson?.data && typeof rawJson.data === 'object' ? rawJson.data : rawJson;

  return {
    version: data.version || data.Version || data.numeroVersion || data.versionNumber || '',
    fechaPublicacion:
      data.fechaPublicacion ||
      data.FechaPublicacion ||
      data.fecha ||
      data.publishedAt ||
      data.updatedAt ||
      data.createdAt ||
      '',
    notas:
      data.notas ||
      data.Notas ||
      data.notasVersion ||
      data.releaseNotes ||
      data.descripcion ||
      'Actualización oficial de estabilidad y mejoras operativas para ASPV Móvil.',
    tamano: data.tamano || '',
    size: data.size || ''
  };
}

export async function downloadApkBlob({ onProgress } = {}) {
  const response = await apiFetch(ENDPOINTS.download, { method: 'GET' });

  if (!response.ok) {
    const errJson = await parseJsonSafe(response);
    throw new Error(
      extractErrorMessage(errJson, `No se pudo descargar el APK (HTTP ${response.status}).`)
    );
  }

  const contentLengthHeader = response.headers.get('Content-Length');
  const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let receivedBytes = 0;

    if (!totalBytes || Number.isNaN(totalBytes)) {
      onProgress?.({ receivedBytes: 0, totalBytes: 0, percent: null, indeterminate: true });
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        receivedBytes += value.length;

        if (totalBytes > 0) {
          const percent = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
          onProgress?.({ receivedBytes, totalBytes, percent, indeterminate: false });
        } else {
          onProgress?.({ receivedBytes, totalBytes: 0, percent: null, indeterminate: true });
        }
      }
    }

    return new Blob(chunks, { type: 'application/vnd.android.package-archive' });
  }

  onProgress?.({ receivedBytes: 0, totalBytes: 0, percent: null, indeterminate: true });
  return await response.blob();
}

function sendMultipartUpload({ token, fileFieldName, file, version, notas, onProgress }) {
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
        onProgress?.(pct);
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

export async function publishNewVersion({ file, version, notas, onProgress }) {
  const session = getActiveSession();
  if (!session?.token || !session.isAdmin) {
    throw new ApiAuthError('Tu sesión administrativa ha expirado. Inicia sesión nuevamente.');
  }

  let result = null;

  for (const fieldName of APK_UPLOAD_FIELD_CANDIDATES) {
    result = await sendMultipartUpload({
      token: session.token,
      fileFieldName: fieldName,
      file,
      version,
      notas,
      onProgress
    });

    if (result.status >= 200 && result.status < 300) {
      return result.body;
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
    throw new ApiAuthError('Tu sesión expiró o no cuenta con permisos administrativos.');
  }

  throw new Error(
    extractErrorMessage(
      result.body,
      `No se pudo publicar la versión (HTTP ${result.status}).`
    )
  );
}
