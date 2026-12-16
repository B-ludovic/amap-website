const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export class ApiError extends Error {
  /* `code` vient du serveur et reste stable quand le message est réécrit : c'est
     lui qu'on teste pour reconnaître un refus précis, jamais le texte affiché. */
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/* fetch ne rejette que sur échec réseau : serveur éteint, DNS, CORS bloqué.
   C'est alors le TypeError du navigateur qui remonte, dont le message varie
   selon le moteur (« Failed to fetch », « Load failed », « NetworkError… ») et
   s'affiche tel quel à l'utilisateur. On le remplace ici, une fois pour toutes,
   pour que le message porté par l'erreur soit toujours présentable.
   Statut 0 : convention pour « la réponse n'a jamais existé ». */
async function safeFetch(url, config) {
  try {
    return await fetch(url, config);
  } catch {
    throw new ApiError('Serveur injoignable. Vérifiez votre connexion et réessayez.', 0);
  }
}

function redirectToExpiredSessionLogin() {
  if (typeof window === 'undefined') {
    return;
  }

  localStorage.removeItem('auth_known');
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- hors composant, sans routeur ; le rechargement vide l'état de la session expirée.
  window.location.href = '/auth/login?expired=1';
}

async function fetchAPI(endpoint, options = {}) {
  const { method = 'GET', body, requiresAuth = false } = options;

  const headers = {
    'Content-Type': 'application/json',
  };

  const config = {
    method,
    headers,
    credentials: 'include',
  };

  if (body) {
    config.body = JSON.stringify(body);
  }

  const response = await safeFetch(`${API_URL}${endpoint}`, config);

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new ApiError(
      payload.error?.message || payload.message || 'Une erreur est survenue',
      response.status,
      payload.error?.code
    );

    if (response.status === 401 && requiresAuth) {
      redirectToExpiredSessionLogin();
    }

    throw error;
  }

  return response.json();
}

/* Déclenche le téléchargement d'un fichier renvoyé par l'API. Le nom vient de
   l'en-tête Content-Disposition posé par le serveur et n'est reconstruit ici que
   s'il manque : c'est le serveur qui sait ce qu'il envoie, le navigateur ne fait
   que le ranger. Le lien est créé, cliqué, puis retiré du document — sans ce
   nettoyage, chaque export laisserait une ancre morte et une URL blob non
   révoquée, donc son contenu en mémoire jusqu'au rechargement de la page. */
async function downloadResponse(response, { mimeType, fallbackName }) {
  const raw = await response.blob();
  const blob = new Blob([raw], { type: mimeType });

  const contentDisposition = response.headers.get('Content-Disposition');
  let filename = fallbackName;

  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
    if (filenameMatch && filenameMatch[1]) {
      filename = filenameMatch[1].replace(/['"]/g, '');
    }
  }

  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();

  setTimeout(() => {
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
  }, 100);
}

async function downloadCsv(endpoint, fallbackName) {
  const response = await safeFetch(`${API_URL}${endpoint}`, {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new ApiError(
      payload.error?.message || payload.message || 'Erreur lors de l\'export',
      response.status
    );
    if (response.status === 401) {
      redirectToExpiredSessionLogin();
    }
    throw error;
  }

  await downloadResponse(response, { mimeType: 'text/csv;charset=utf-8;', fallbackName });
}

// CORS n'expose pas Content-Disposition : le nom donné ici est celui du fichier.
async function downloadPdf(endpoint, fileName) {
  const response = await safeFetch(`${API_URL}${endpoint}`, {
    method: 'GET',
    credentials: 'include',
  });

  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const error = new ApiError(
      payload.error?.message || payload.message || 'Erreur lors de la génération du contrat',
      response.status
    );
    if (response.status === 401) {
      redirectToExpiredSessionLogin();
    }
    throw error;
  }

  await downloadResponse(response, { mimeType: 'application/pdf', fallbackName: fileName });
}

export const admin = {
  // Producteurs
  producers: {
    getAll: async () => {
      return fetchAPI('/admin/producers', {
        requiresAuth: true,
      });
    },

    create: async (producerData) => {
      return fetchAPI('/admin/producers', {
        method: 'POST',
        body: producerData,
        requiresAuth: true,
      });
    },

    update: async (id, producerData) => {
      return fetchAPI(`/admin/producers/${id}`, {
        method: 'PUT',
        body: producerData,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/admin/producers/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Produits
  products: {
    getAll: async () => {
      return fetchAPI('/admin/products', {
        requiresAuth: true,
      });
    },

    create: async (productData) => {
      return fetchAPI('/admin/products', {
        method: 'POST',
        body: productData,
        requiresAuth: true,
      });
    },

    update: async (id, productData) => {
      return fetchAPI(`/admin/products/${id}`, {
        method: 'PUT',
        body: productData,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/admin/products/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Recettes
  recipes: {
    getAll: async () => {
      return fetchAPI('/admin/recipes', {
        requiresAuth: true,
      });
    },

    getOptions: async () => {
      return fetchAPI('/admin/recipes/options', {
        requiresAuth: true,
      });
    },

    get: async (id) => {
      return fetchAPI(`/admin/recipes/${id}`, {
        requiresAuth: true,
      });
    },

    create: async (recipeData) => {
      return fetchAPI('/admin/recipes', {
        method: 'POST',
        body: recipeData,
        requiresAuth: true,
      });
    },

    update: async (id, recipeData) => {
      return fetchAPI(`/admin/recipes/${id}`, {
        method: 'PUT',
        body: recipeData,
        requiresAuth: true,
      });
    },

    publish: async (id) => {
      return fetchAPI(`/admin/recipes/${id}/publish`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    unpublish: async (id) => {
      return fetchAPI(`/admin/recipes/${id}/unpublish`, {
        method: 'POST',
        requiresAuth: true,
      });
    },
  },

  // Utilisateurs
  users: {
    getAll: async (params = {}) => {
      const queryParams = new URLSearchParams();
      if (params.page) queryParams.append('page', params.page);
      if (params.limit) queryParams.append('limit', params.limit);
      if (params.role) queryParams.append('role', params.role);
      if (params.search) queryParams.append('search', params.search);

      const query = queryParams.toString() ? `?${queryParams.toString()}` : '';
      return fetchAPI(`/admin/users${query}`, {
        requiresAuth: true,
      });
    },

    directory: async () => {
      return fetchAPI('/admin/users/directory', {
        requiresAuth: true,
      });
    },

    changeRole: async (userId, role, password) => {
      return fetchAPI(`/admin/users/${userId}/role`, {
        method: 'PUT',
        body: { role, password },
        requiresAuth: true,
      });
    },

    resetTotp: async (userId, password) => {
      return fetchAPI(`/admin/users/${userId}/totp`, {
        method: 'DELETE',
        body: { password },
        requiresAuth: true,
      });
    },

    delete: async (userId, password) => {
      return fetchAPI(`/admin/users/${userId}`, {
        method: 'DELETE',
        body: { password },
        requiresAuth: true,
      });
    },
  },

  // Blog
  blog: {
    create: async (postData) => {
      return fetchAPI('/admin/blog', {
        method: 'POST',
        body: postData,
        requiresAuth: true,
      });
    },

    update: async (id, postData) => {
      return fetchAPI(`/admin/blog/${id}`, {
        method: 'PUT',
        body: postData,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/admin/blog/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Statistiques
  stats: {
    get: async () => {
      return fetchAPI('/admin/stats', {
        requiresAuth: true,
      });
    },
  },

  // Recherche globale
  search: async (q) => {
    return fetchAPI(`/admin/search?q=${encodeURIComponent(q)}`, {
      requiresAuth: true,
    });
  },

  // Exemples
  examples: {
    getStats: async () => {
      return fetchAPI('/admin/examples/stats', {
        requiresAuth: true,
      });
    },

    deleteAll: async () => {
      return fetchAPI('/admin/examples', {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Journal d'audit
  auditLogs: {
    getAll: async (params = {}) => {
      const query = new URLSearchParams();
      if (params.severity) query.set('severity', params.severity);
      if (params.action)   query.set('action',   params.action);
      if (params.page)     query.set('page',     params.page);
      if (params.limit)    query.set('limit',    params.limit);
      return fetchAPI(`/admin/audit-logs?${query.toString()}`, {
        requiresAuth: true,
      });
    },
  },

  // Points de retrait
  pickupLocations: {
    getAll: async () => {
      return fetchAPI('/admin/pickup-locations', {
        requiresAuth: true,
      });
    },

    create: async (data) => {
      return fetchAPI('/admin/pickup-locations', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    update: async (id, data) => {
      return fetchAPI(`/admin/pickup-locations/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/admin/pickup-locations/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },
};

// Routes d'authentification (publiques)
export const auth = {
  register: async (userData) => {
    return fetchAPI('/auth/register', {
      method: 'POST',
      body: userData,
    });
  },

  login: async (credentials) => {
    return fetchAPI('/auth/login', {
      method: 'POST',
      body: credentials,
    });
  },

  // { code } ou { recoveryCode }, après un mot de passe accepté.
  loginTotp: async (facteur) => {
    return fetchAPI('/auth/login/totp', {
      method: 'POST',
      body: facteur,
    });
  },

  totpSetup: async (password) => {
    return fetchAPI('/auth/totp/setup', {
      method: 'POST',
      body: { password },
    });
  },

  totpEnable: async (code) => {
    return fetchAPI('/auth/totp/enable', {
      method: 'POST',
      body: { code },
    });
  },

  // { password, code } ou { password, recoveryCode }
  totpDisable: async (body) => {
    return fetchAPI('/auth/totp/disable', {
      method: 'POST',
      body,
    });
  },

  logout: async () => {
    return fetchAPI('/auth/logout', {
      method: 'POST',
    });
  },

  me: async () => {
    return fetchAPI('/auth/me');
  },

  updateMe: async (profile) => {
    return fetchAPI('/auth/me', {
      method: 'PATCH',
      body: profile,
    });
  },

  requestEmailChange: async (email, password) => {
    return fetchAPI('/auth/me/email', {
      method: 'POST',
      body: { email, password },
    });
  },

  confirmEmailChange: async (token) => {
    return fetchAPI(`/auth/confirm-email-change/${encodeURIComponent(token)}`, {
      method: 'POST',
    });
  },

  acceptCgu: async (version) => {
    return fetchAPI('/auth/cgu', {
      method: 'POST',
      body: { version },
    });
  },

  // POST : une passerelle de messagerie qui inspecte le lien ne le consomme pas.
  confirmEmail: async (token) => {
    return fetchAPI(`/auth/confirm/${token}`, { method: 'POST' });
  },

  resendConfirmation: async (email) => {
    return fetchAPI('/auth/resend-confirmation', {
      method: 'POST',
      body: { email },
    });
  },

  forgotPassword: async (email) => {
    return fetchAPI('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  resetPassword: async (token, password) => {
    return fetchAPI('/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    });
  },

  exportMe: async () => {
    return fetchAPI('/auth/me/export', {
      requiresAuth: true,
    });
  },

  deleteMe: async (password) => {
    return fetchAPI('/auth/me', {
      method: 'DELETE',
      body: { password },
      requiresAuth: true,
    });
  },
};

/* Le désabonnement, vu des deux côtés de la porte.

   Les trois premières fonctions travaillent sans session : elles présentent le
   sceau reçu dans l'URL de l'email, seule pièce d'identité de quelqu'un qui a
   peut-être oublié son mot de passe. La quatrième est l'inverse — la personne
   est connectée, c'est sa session qui répond d'elle. */
export const newsletterPreferences = {
  status: async ({ u, t }) => {
    return fetchAPI(`/newsletters/unsubscribe?${new URLSearchParams({ u, t })}`);
  },

  unsubscribe: async ({ u, t }) => {
    return fetchAPI(`/newsletters/unsubscribe?${new URLSearchParams({ u, t })}`, {
      method: 'POST',
    });
  },

  resubscribe: async ({ u, t }) => {
    return fetchAPI(`/newsletters/resubscribe?${new URLSearchParams({ u, t })}`, {
      method: 'POST',
    });
  },

  setMine: async (optIn) => {
    return fetchAPI('/newsletters/preferences', {
      method: 'PUT',
      body: { optIn },
      requiresAuth: true,
    });
  },
};

const api = {
  admin,
  auth,
  newsletterPreferences,

  newsletters: {
    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/newsletters${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getStats: async () => {
      return fetchAPI('/newsletters/stats', {
        requiresAuth: true,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/newsletters/${id}`, {
        requiresAuth: true,
      });
    },

    create: async (data) => {
      return fetchAPI('/newsletters', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    update: async (id, data) => {
      return fetchAPI(`/newsletters/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/newsletters/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    send: async (id) => {
      return fetchAPI(`/newsletters/${id}/send`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    schedule: async (id, data) => {
      return fetchAPI(`/newsletters/${id}/schedule`, {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    unschedule: async (id) => {
      return fetchAPI(`/newsletters/${id}/schedule`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Suivi des envois : la trace de chaque message et les adresses écartées.
  emails: {
    getLogs: async (params = {}) => {
      const query = new URLSearchParams();
      if (params.status)   query.set('status',   params.status);
      if (params.delivery) query.set('delivery', params.delivery);
      if (params.kind)     query.set('kind',     params.kind);
      if (params.email)    query.set('email',    params.email);
      if (params.probleme) query.set('probleme', 'true');
      if (params.page)     query.set('page',     params.page);
      if (params.limit)    query.set('limit',    params.limit);

      return fetchAPI(`/emails?${query.toString()}`, { requiresAuth: true });
    },

    getSummary: async () => {
      return fetchAPI('/emails/summary', { requiresAuth: true });
    },

    getSuppressions: async () => {
      return fetchAPI('/emails/suppressions', { requiresAuth: true });
    },

    liftSuppression: async (id) => {
      return fetchAPI(`/emails/suppressions/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  shifts: {
    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/shifts${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/shifts/${id}`, {
        requiresAuth: true,
      });
    },

    getMyShifts: async () => {
      return fetchAPI('/shifts/my-shifts', {
        requiresAuth: true,
      });
    },

    create: async (data) => {
      return fetchAPI('/shifts', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    update: async (id, data) => {
      return fetchAPI(`/shifts/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/shifts/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    propose: async (id) => {
      return fetchAPI(`/shifts/${id}/propose`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    leave: async (id) => {
      return fetchAPI(`/shifts/${id}/leave`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    getPendingProposals: async () => {
      return fetchAPI('/shifts/proposals', {
        requiresAuth: true,
      });
    },

    acceptProposal: async (shiftId, userId) => {
      return fetchAPI(`/shifts/${shiftId}/volunteers/${userId}/accept`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    refuseProposal: async (shiftId, userId) => {
      return fetchAPI(`/shifts/${shiftId}/volunteers/${userId}/refuse`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    setVolunteerStatus: async (shiftId, userId, data) => {
      return fetchAPI(`/shifts/${shiftId}/volunteers/${userId}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    duplicate: async (id, data) => {
      return fetchAPI(`/shifts/${id}/duplicate`, {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },
  },

  weeklyBaskets: {
    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/weekly-baskets${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getCurrent: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/weekly-baskets/current${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getPrevious: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/weekly-baskets/previous${queryString ? `?${queryString}` : ''}`);
    },

    getById: async (id) => {
      return fetchAPI(`/weekly-baskets/${id}`, {
        requiresAuth: true,
      });
    },

    getStall: async (id) => fetchAPI(`/weekly-baskets/${id}/stall`, { requiresAuth: true }),

    create: async (data) => {
      return fetchAPI('/weekly-baskets', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    update: async (id, data) => {
      return fetchAPI(`/weekly-baskets/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/weekly-baskets/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    publish: async (id, data = {}) => {
      return fetchAPI(`/weekly-baskets/${id}/publish`, {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    duplicate: async (id, data) => {
      return fetchAPI(`/weekly-baskets/${id}/duplicate`, {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    addProduct: async (id, data) => {
      return fetchAPI(`/weekly-baskets/${id}/products`, {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    updateProduct: async (id, productId, data) => {
      return fetchAPI(`/weekly-baskets/${id}/products/${productId}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    removeProduct: async (id, productId) => {
      return fetchAPI(`/weekly-baskets/${id}/products/${productId}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  distribution: {
    getBasket: async () => fetchAPI('/distribution/basket', { requiresAuth: true }),

    getList: async (weeklyBasketId, params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/distribution/list/${weeklyBasketId}${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    markAsPickedUp: async (pickupId, data) => {
      return fetchAPI(`/distribution/pickup/${pickupId}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    getStats: async (weeklyBasketId) => {
      return fetchAPI(`/distribution/stats/${weeklyBasketId}`, {
        requiresAuth: true,
      });
    },

    /* L'API renvoie un CSV, pas du JSON : fetchAPI ne convient pas puisqu'il
       termine par response.json(). On récupère donc la réponse brute et on la
       remet au navigateur. Passer par le serveur plutôt que fabriquer le CSV
       ici n'est pas un détail de forme : c'est là que l'export est journalisé
       et que la liste est complète, indépendamment du filtre de recherche
       affiché à l'écran. */
    export: async (weeklyBasketId) => {
      const response = await safeFetch(`${API_URL}/distribution/export/${weeklyBasketId}`, {
        method: 'GET',
        credentials: 'include',
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const error = new ApiError(
          payload.error?.message || payload.message || 'Erreur lors de l\'export de la liste',
          response.status
        );
        if (response.status === 401) {
          redirectToExpiredSessionLogin();
        }
        throw error;
      }

      await downloadResponse(response, {
        mimeType: 'text/csv;charset=utf-8;',
        fallbackName: 'distribution.csv',
      });
    },
  },

  subscriptions: {
    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/subscriptions${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/subscriptions/${id}`, {
        requiresAuth: true,
      });
    },

    getStats: async () => {
      return fetchAPI('/subscriptions/stats', {
        requiresAuth: true,
      });
    },

    create: async (data) => {
      return fetchAPI('/subscriptions', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    /* Remise des chèques : c'est elle qui active l'abonnement. Elle remplace
       l'ancien « activate », qui basculait le statut sans qu'aucun règlement ne
       soit enregistré en face. Le nombre de chèques suffit — le serveur en
       déduit les montants et les échéances. */
    recordCheques: async (id, { paymentType, receivedAt, checkNumbers } = {}) => {
      return fetchAPI(`/subscriptions/${id}/cheques`, {
        method: 'POST',
        requiresAuth: true,
        body: { paymentType, receivedAt, checkNumbers },
      });
    },

    // Échéancier de virements : il active le contrat, chaque virement naît attendu.
    recordTransfers: async (id, { paymentType } = {}) => {
      return fetchAPI(`/subscriptions/${id}/transfers`, {
        method: 'POST',
        requiresAuth: true,
        body: { paymentType },
      });
    },

    /* Tous les chèques de l'association, pour la page de trésorerie. La fiche
       d'abonnement répond « où en est ce contrat » ; celle-ci répond « qu'est-ce
       que je porte à la banque lundi ». */
    getTreasuryCheques: async () => {
      return fetchAPI('/subscriptions/cheques', {
        requiresAuth: true,
      });
    },

    /* Déplacer un chèque. Avancer — pochette vers banque, banque vers compte —
       ne demande rien. Revenir en arrière, constater un rejet ou rendre le
       chèque exige le mot de passe : ces mouvements retirent de l'argent au
       contrat ou effacent un fait déjà consigné. */
    updateCheque: async (subscriptionId, paymentId, changes) => {
      return fetchAPI(`/subscriptions/${subscriptionId}/cheques/${paymentId}`, {
        method: 'PATCH',
        requiresAuth: true,
        body: changes,
      });
    },

    remitCheques: async (subscriptionId) => {
      return fetchAPI(`/subscriptions/${subscriptionId}/cheques/remit`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    cancel: async (id) => {
      return fetchAPI(`/subscriptions/${id}/cancel`, {
        method: 'PUT',
        requiresAuth: true,
      });
    },

    getMySubscription: async () => {
      return fetchAPI('/subscriptions/me', {
        requiresAuth: true,
      });
    },

    // Même chemin que l'export de distribution : le serveur fabrique et journalise.
    exportList: async ({ status, type, search } = {}) => {
      const params = new URLSearchParams({
        ...(status && { status }),
        ...(type && { type }),
        ...(search && { search }),
      }).toString();
      await downloadCsv(`/subscriptions/export${params ? `?${params}` : ''}`, 'abonnements.csv');
    },

    exportOne: async (id) => {
      await downloadCsv(`/subscriptions/${id}/export`, 'abonnement.csv');
    },

    getContractBlobUrl: async (id) => {
      const response = await safeFetch(`${API_URL}/subscriptions/${id}/contract`, {
        method: 'GET',
        credentials: 'include',
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const error = new ApiError(
          payload.error?.message || payload.message || 'Erreur lors de la génération du contrat',
          response.status
        );
        if (response.status === 401) {
          redirectToExpiredSessionLogin();
        }
        throw error;
      }
      const blob = await response.blob();
      return URL.createObjectURL(blob);
    },
  },

  producers: {
    getAll: async () => {
      return fetchAPI('/producers', {
        requiresAuth: false,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/producers/${id}`, {
        requiresAuth: false,
      });
    },
  },

  subscriptionRequests: {
    // Public - formules ouvertes aujourd'hui, période et prix
    getCalendar: async () => {
      return fetchAPI('/subscription-requests/calendar');
    },

    // Protégé - Submit a subscription request (auth required)
    submitRequest: async (data) => {
      return fetchAPI('/subscription-requests', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/subscription-requests${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/subscription-requests/${id}`, {
        requiresAuth: true,
      });
    },

    updateStatus: async (id, data) => {
      return fetchAPI(`/subscription-requests/${id}/status`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    approve: async (id, adminNotes = '', pricingType) => {
      return fetchAPI(`/subscription-requests/${id}/approve`, {
        method: 'POST',
        body: { adminNotes, pricingType },
        requiresAuth: true,
      });
    },

    downloadContract: async (id) => {
      const response = await safeFetch(`${API_URL}/subscription-requests/${id}/contract`, {
        method: 'GET',
        credentials: 'include',
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const error = new ApiError(
          payload.error?.message || payload.message || 'Erreur lors de la génération du contrat',
          response.status
        );
        if (response.status === 401) {
          redirectToExpiredSessionLogin();
        }
        throw error;
      }

      await downloadResponse(response, {
        mimeType: 'application/pdf',
        fallbackName: 'contrat.pdf',
      });
    }
  },

  extraContracts: {
    getMine: async () => {
      return fetchAPI('/extra-contracts/me', {
        requiresAuth: true,
      });
    },

    expressInterest: async (slug) => {
      return fetchAPI(`/extra-contracts/${slug}/interest`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    withdrawInterest: async (slug) => {
      return fetchAPI(`/extra-contracts/${slug}/interest`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    getOpenSeason: async (slug) => fetchAPI(`/extra-contracts/${slug}/season`, { requiresAuth: true }),

    // Le contrat de la cliente rempli, en HTML, avant la case ; rien ne s'écrit.
    previewOrder: async (slug, order) => fetchAPI(`/extra-contracts/${slug}/orders/preview`, {
      method: 'POST',
      body: order,
      requiresAuth: true,
    }),

    // expectedTotalCents : le total affiché ; s'il ne correspond plus aux prix, le serveur répond SEASON_CHANGED.
    createOrder: async (slug, order) => fetchAPI(`/extra-contracts/${slug}/orders`, {
      method: 'POST',
      body: order,
      requiresAuth: true,
    }),

    downloadContract: async (order) => downloadPdf(`/extra-contracts/me/orders/${order.id}/contract`, `contrat-${order.number}.pdf`),

    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/extra-contracts${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    // Contrats, côté équipe, par leur adresse.
    getContract: async (slug) => fetchAPI(`/extra-contracts/${slug}`, { requiresAuth: true }),

    createContract: async (data) => fetchAPI('/extra-contracts', {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    updateContract: async (slug, data) => fetchAPI(`/extra-contracts/${slug}`, {
      method: 'PUT',
      body: data,
      requiresAuth: true,
    }),

    deleteContract: async (slug) => fetchAPI(`/extra-contracts/${slug}`, {
      method: 'DELETE',
      requiresAuth: true,
    }),

    updateStatus: async (id, { status, adminNotes }) => {
      return fetchAPI(`/extra-contracts/${id}/status`, {
        method: 'PUT',
        body: { status, adminNotes },
        requiresAuth: true,
      });
    },
  },

  // Saisons des contrats œufs et épicerie : dates, produits et prix, saisis par l'équipe.
  extraContractSeasons: {
    getOrders: async (id) => fetchAPI(`/extra-contract-seasons/${id}/orders`, { requiresAuth: true }),

    // Trésorerie : tous les règlements des contrats annexes.
    getPayments: async () => fetchAPI('/extra-contract-seasons/payments', { requiresAuth: true }),

    // Les chèques en main de la saison passent ensemble « remis à la ferme ».
    remitCheques: async (id) => fetchAPI(`/extra-contract-seasons/${id}/payments/remit`, {
      method: 'POST',
      requiresAuth: true,
    }),

    cancelOrder: async (id, orderId, password) => fetchAPI(`/extra-contract-seasons/${id}/orders/${orderId}/cancel`, {
      method: 'POST',
      body: { password },
      requiresAuth: true,
    }),
    reopenOrder: async (id, orderId, password) => fetchAPI(`/extra-contract-seasons/${id}/orders/${orderId}/reopen`, {
      method: 'POST',
      body: { password },
      requiresAuth: true,
    }),

    /* Pointer un règlement : un pas en avant sans rien, toute autre destination
       avec le mot de passe de la session. */
    updateOrderPayment: async (id, orderId, paymentId, changes) => fetchAPI(`/extra-contract-seasons/${id}/orders/${orderId}/payments/${paymentId}`, {
      method: 'PATCH',
      body: changes,
      requiresAuth: true,
    }),

    // Commandes acceptées seulement : quantités et montants par produit et par livraison.
    downloadOrderContract: async (id, order) => downloadPdf(`/extra-contract-seasons/${id}/orders/${order.id}/contract`, `contrat-${order.number}.pdf`),

    getSummary: async (id) => fetchAPI(`/extra-contract-seasons/${id}/summary`, { requiresAuth: true }),

    exportSummary: async (id) => downloadCsv(`/extra-contract-seasons/${id}/summary/export`, 'recapitulatif.csv'),

    getAll: async () => fetchAPI('/extra-contract-seasons', { requiresAuth: true }),

    getOne: async (id) => fetchAPI(`/extra-contract-seasons/${id}`, { requiresAuth: true }),

    create: async (data) => fetchAPI('/extra-contract-seasons', {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    update: async (id, data) => fetchAPI(`/extra-contract-seasons/${id}`, {
      method: 'PUT',
      body: data,
      requiresAuth: true,
    }),

    setStatus: async (id, status) => fetchAPI(`/extra-contract-seasons/${id}/status`, {
      method: 'PUT',
      body: { status },
      requiresAuth: true,
    }),

    addDate: async (id, date) => fetchAPI(`/extra-contract-seasons/${id}/dates`, {
      method: 'POST',
      body: { date },
      requiresAuth: true,
    }),

    updateDate: async (id, dateId, date) => fetchAPI(`/extra-contract-seasons/${id}/dates/${dateId}`, {
      method: 'PUT',
      body: { date },
      requiresAuth: true,
    }),

    deleteDate: async (id, dateId) => fetchAPI(`/extra-contract-seasons/${id}/dates/${dateId}`, {
      method: 'DELETE',
      requiresAuth: true,
    }),

    addProduct: async (id, data) => fetchAPI(`/extra-contract-seasons/${id}/products`, {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    updateProduct: async (id, productId, data) => fetchAPI(`/extra-contract-seasons/${id}/products/${productId}`, {
      method: 'PUT',
      body: data,
      requiresAuth: true,
    }),

    deleteProduct: async (id, productId) => fetchAPI(`/extra-contract-seasons/${id}/products/${productId}`, {
      method: 'DELETE',
      requiresAuth: true,
    }),

    reorderProducts: async (id, productIds) => fetchAPI(`/extra-contract-seasons/${id}/products/order`, {
      method: 'PUT',
      body: { productIds },
      requiresAuth: true,
    }),
  },

  producerInquiries: {
    submit: async (data) => {
      return fetchAPI('/producer-inquiries', {
        method: 'POST',
        body: data,
        requiresAuth: false,
      });
    },

    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/producer-inquiries${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    getById: async (id) => {
      return fetchAPI(`/producer-inquiries/${id}`, {
        requiresAuth: true,
      });
    },

    updateStatus: async (id, data) => {
      return fetchAPI(`/producer-inquiries/${id}/status`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/producer-inquiries/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Espace producteur : la ferme vient du compte côté serveur, jamais d'ici
  producerSpace: {
    getFarm: async () => {
      return fetchAPI('/producer/farm', {
        requiresAuth: true,
      });
    },

    updateFarm: async (data) => {
      return fetchAPI('/producer/farm', {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    getCatalogue: async () => {
      return fetchAPI('/producer/catalogue', {
        requiresAuth: true,
      });
    },

    getProducts: async () => {
      return fetchAPI('/producer/products', {
        requiresAuth: true,
      });
    },

    createProduct: async (data) => {
      return fetchAPI('/producer/products', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    updateProduct: async (id, data) => {
      return fetchAPI(`/producer/products/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    requestProductDeletion: async (id) => {
      return fetchAPI(`/producer/products/${id}/deletion-request`, {
        method: 'POST',
        requiresAuth: true,
      });
    },

    cancelProductDeletion: async (id) => {
      return fetchAPI(`/producer/products/${id}/deletion-request`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },

    getAbsences: async () => {
      return fetchAPI('/producer/absences', {
        requiresAuth: true,
      });
    },

    createAbsence: async (data) => {
      return fetchAPI('/producer/absences', {
        method: 'POST',
        body: data,
        requiresAuth: true,
      });
    },

    updateAbsence: async (id, data) => {
      return fetchAPI(`/producer/absences/${id}`, {
        method: 'PUT',
        body: data,
        requiresAuth: true,
      });
    },

    deleteAbsence: async (id) => {
      return fetchAPI(`/producer/absences/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Demande d'accès à l'espace producteur, portée par le compte connecté
  producerAccessRequests: {
    submit: async (farmClaim) => {
      return fetchAPI('/producer-access-requests', {
        method: 'POST',
        body: { farmClaim },
        requiresAuth: true,
      });
    },

    getMine: async () => {
      return fetchAPI('/producer-access-requests/me', {
        requiresAuth: true,
      });
    },

    getAll: async (params = {}) => {
      const queryString = new URLSearchParams(params).toString();
      return fetchAPI(`/producer-access-requests${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    approve: async (id, { producerId, adminNotes, password }) => {
      return fetchAPI(`/producer-access-requests/${id}/approve`, {
        method: 'POST',
        body: { producerId, adminNotes, password },
        requiresAuth: true,
      });
    },

    reject: async (id, { adminNotes }) => {
      return fetchAPI(`/producer-access-requests/${id}/reject`, {
        method: 'POST',
        body: { adminNotes },
        requiresAuth: true,
      });
    },

    revoke: async (id, password) => {
      return fetchAPI(`/producer-access-requests/${id}/revoke`, {
        method: 'POST',
        body: { password },
        requiresAuth: true,
      });
    },

    reassign: async (id, { producerId, password }) => {
      return fetchAPI(`/producer-access-requests/${id}/reassign`, {
        method: 'POST',
        body: { producerId, password },
        requiresAuth: true,
      });
    },

    restore: async (id, password) => {
      return fetchAPI(`/producer-access-requests/${id}/restore`, {
        method: 'POST',
        body: { password },
        requiresAuth: true,
      });
    },

    reopen: async (id, password) => {
      return fetchAPI(`/producer-access-requests/${id}/reopen`, {
        method: 'POST',
        body: { password },
        requiresAuth: true,
      });
    },
  },

  // Messages de contact
  contactMessages: {
    getAll: async (filters = {}) => {
      const queryString = new URLSearchParams(filters).toString();
      return fetchAPI(`/admin/contact${queryString ? `?${queryString}` : ''}`, {
        requiresAuth: true,
      });
    },

    updateStatus: async (id, status) => {
      return fetchAPI(`/admin/contact/${id}/status`, {
        method: 'PUT',
        body: { status },
        requiresAuth: true,
      });
    },

    delete: async (id) => {
      return fetchAPI(`/admin/contact/${id}`, {
        method: 'DELETE',
        requiresAuth: true,
      });
    },
  },

  // Recettes
  recipes: {
    search: async (query) => {
      const params = new URLSearchParams({ query });
      return fetchAPI(`/recipes/search?${params}`, { requiresAuth: false });
    },

    findByIngredients: async (ingredients) => {
      const params = new URLSearchParams({ ingredients });
      return fetchAPI(`/recipes/ingredients?${params}`, { requiresAuth: false });
    },

    getById: async (id) => {
      return fetchAPI(`/recipes/${id}`, {
        requiresAuth: false,
      });
    },

    getSuggestions: async (weeklyBasketId) => {
      return fetchAPI(`/recipes/suggestions/weekly-basket/${weeklyBasketId}`, {
        requiresAuth: false,
      });
    },
  },
  // Chiffres publics de l'association (foyers adhérents, fermes partenaires)
  stats: {
    getPublic: async () => {
      return fetchAPI('/stats', {
        requiresAuth: false,
      });
    },
  },

  closures: {
    getAll: async () => fetchAPI('/closures', { requiresAuth: true }),

    create: async (data) => fetchAPI('/closures', {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    update: async (id, data) => fetchAPI(`/closures/${id}`, {
      method: 'PUT',
      body: data,
      requiresAuth: true,
    }),

    delete: async (id) => fetchAPI(`/closures/${id}`, {
      method: 'DELETE',
      requiresAuth: true,
    }),
  },

  // Grilles tarifaires : prix du panier par date d'effet, mot de passe exigé à l'écriture.
  pricingGrids: {
    getAll: async () => fetchAPI('/pricing-grids', { requiresAuth: true }),

    preview: async (prices) => fetchAPI('/pricing-grids/preview', {
      method: 'POST',
      body: prices,
      requiresAuth: true,
    }),

    create: async (data) => fetchAPI('/pricing-grids', {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    delete: async (id, password) => fetchAPI(`/pricing-grids/${id}`, {
      method: 'DELETE',
      body: { password },
      requiresAuth: true,
    }),
  },

  /* Absences des fermes : une ferme en congés reste partenaire, mais ses
     produits ne sont pas proposés sur l'étal le temps de la période déclarée. */
  producerAbsences: {
    getAll: async (producerId) => fetchAPI(
      producerId ? `/producer-absences?producerId=${encodeURIComponent(producerId)}` : '/producer-absences',
      { requiresAuth: true }
    ),

    create: async (data) => fetchAPI('/producer-absences', {
      method: 'POST',
      body: data,
      requiresAuth: true,
    }),

    update: async (id, data) => fetchAPI(`/producer-absences/${id}`, {
      method: 'PUT',
      body: data,
      requiresAuth: true,
    }),

    delete: async (id) => fetchAPI(`/producer-absences/${id}`, {
      method: 'DELETE',
      requiresAuth: true,
    }),
  },
};

export default api;