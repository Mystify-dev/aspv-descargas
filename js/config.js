export const API_BASE_URL = 'https://api.aspv.com.mx';

export const ENDPOINTS = {
  login: `${API_BASE_URL}/api/auth/login`,
  version: `${API_BASE_URL}/api/app/version`,
  download: `${API_BASE_URL}/api/app/descargar`,
  publish: `${API_BASE_URL}/api/app/publicar-version`
};

export const SESSION_STORAGE_KEY = 'aspv_portal_session_v2';

export const ADMIN_ROLES = new Set(['superadmin', 'admin']);
export const ALLOWED_ROLES = new Set(['superadmin', 'admin', 'ajustador']);

export const APK_UPLOAD_FIELD_CANDIDATES = ['apk', 'archivo', 'file'];

export const UNAUTHORIZED_MSG =
  'Acceso restringido exclusivamente a ajustadores y personal autorizado de ASPV';
