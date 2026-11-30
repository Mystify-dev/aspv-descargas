import { ADMIN_ROLES, SESSION_STORAGE_KEY, UNAUTHORIZED_MSG } from './config.js?v=1.1.0';

export function decodeJwtPayload(token) {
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

export function isTokenExpired(token) {
  const claims = decodeJwtPayload(token);
  if (!claims?.exp) return false;
  return Date.now() >= claims.exp * 1000;
}

export function evaluateUserAccess(payload, jwtClaims) {
  const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload || {};
  const userObj =
    root.usuario || root.Usuario || root.user || payload?.usuario || payload?.user || {};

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

  let isSuperAdmin = false;
  let hasAdminRole = false;
  let hasAjustadorRole = false;

  for (const r of roles) {
    const normalized = r.replace(/[\s_-]/g, '').toLowerCase();
    if (ADMIN_ROLES.has(normalized)) {
      isSuperAdmin = true;
    } else if (normalized === 'admin') {
      hasAdminRole = true;
    }
    if (normalized === 'ajustador') {
      hasAjustadorRole = true;
    }
  }

  const isAjustador = hasAjustadorRole || hasEsAjustadorFlag;

  if (isSuperAdmin) {
    return { allowed: true, isAdmin: true, roleLabel: 'SuperAdmin' };
  }
  if (hasAdminRole) {
    return { allowed: true, isAdmin: false, roleLabel: 'Admin' };
  }
  if (isAjustador) {
    return { allowed: true, isAdmin: false, roleLabel: 'Ajustador' };
  }
  return { allowed: false, isAdmin: false, roleLabel: '' };
}

export function extractDisplayName(payload, jwtClaims, fallbackEmail) {
  const root = payload?.data && typeof payload.data === 'object' ? payload.data : payload || {};
  const userObj =
    root.usuario || root.Usuario || root.user || payload?.usuario || payload?.user || {};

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

export function getActiveSession() {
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

export function saveSession(session) {
  sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function clearSession() {
  try {
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignorar errores de almacenamiento restringido
  }
}

export function createAuthorizedSession(body, email) {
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

  const session = {
    token,
    email,
    name: extractDisplayName(body, claims, email),
    roleLabel: access.roleLabel,
    isAdmin: access.isAdmin
  };

  saveSession(session);
  return session;
}
