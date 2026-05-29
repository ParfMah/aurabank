/* ============================================================
   AuraBanca — JavaScript du Panel Admin
   Fonctionnalités :
   - Authentification admin (vérification rôle)
   - KPIs et statistiques générales
   - Gestion des utilisateurs (liste, détail, actions)
   - Historique global des transactions
   - Approbation/rejet des demandes de prêt
   - Historique des dépôts Stripe
   - Paramètres système
   - Logs système
   Commentaires : Français
   ============================================================ */

const API = window.API_BASE || 'https://aurabanca-backend.onrender.com/api/v1';

/* ── Variables d'état ─────────────────────────────────────── */
let selectedUserId  = null;   // ID de l'utilisateur sélectionné dans la modale
let selectedLoanId  = null;   // ID du prêt sélectionné dans la modale
let usersPage       = 1;      // Page courante des utilisateurs
let txAdminPage     = 1;      // Page courante des transactions admin
let loansAdminPage  = 1;      // Page courante des prêts admin
let depositsPage    = 1;      // Page courante des dépôts admin
let userSearchTimer = null;   // Timer debounce recherche utilisateurs
let txAdminTimer    = null;   // Timer debounce recherche transactions

/* ══════════════════════════════════════════════════════════
   INITIALISATION
   ══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
  // Vérifie l'authentification admin
  if (!checkAdminAuth()) return;

  // Lance l'horloge dans le header
  startClock();

  // Configure la navigation
  setupAdminNav();

  // Configure le menu mobile
  setupAdminMobile();

  // Charge les données de l'overview
  loadAdminOverview();
});

/* ── Vérification du rôle admin ───────────────────────────── */
function checkAdminAuth() {
  const token = localStorage.getItem('token');
  const user  = JSON.parse(localStorage.getItem('user') || '{}');

  if (!token) {
    window.location.href = 'login.html';
    return false;
  }

  // Vérifie que l'utilisateur a le rôle admin
  if (user.role !== 'admin') {
    showToast('Accesso non autorizzato', 'error');
    setTimeout(() => window.location.href = 'dashboard.html', 1500);
    return false;
  }

  return true;
}

/* ── Horloge en temps réel ────────────────────────────────── */
function startClock() {
  const update = () => {
    const now = new Date();
    const el  = document.getElementById('adminClock');
    if (el) {
      el.textContent = now.toLocaleTimeString('it-IT', {
        hour:   '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    }
  };
  update();
  setInterval(update, 1000);
}

/* ── Navigation admin ─────────────────────────────────────── */
function setupAdminNav() {
  document.querySelectorAll('.anav-item[data-section]').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      switchSection(item.dataset.section);
    });
  });
}

/* ── Bascule vers une section ─────────────────────────────── */
function switchSection(name) {
  // Cache toutes les sections
  document.querySelectorAll('.admin-section').forEach(s => s.classList.remove('active'));
  const target = document.getElementById(`asection-${name}`);
  if (target) target.classList.add('active');

  // Met à jour la navigation active
  document.querySelectorAll('.anav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.section === name);
  });

  // Mise à jour des titres
  const titles = {
    overview:     ['Panoramica',        'Dashboard'],
    users:        ['Gestione Utenti',   'Utenti'],
    transactions: ['Transazioni',       'Transazioni'],
    loans:        ['Gestione Prestiti', 'Prestiti'],
    deposits:     ['Depositi Stripe',   'Depositi'],
    settings:     ['Impostazioni',      'Impostazioni'],
    logs:         ['Log di Sistema',    'Log'],
  };
  const [title, breadcrumb] = titles[name] || [name, name];
  const pageTitle = document.getElementById('adminPageTitle');
  const bc        = document.getElementById('adminBreadcrumb');
  if (pageTitle) pageTitle.textContent = title;
  if (bc)        bc.textContent        = breadcrumb;

  // Ferme le menu mobile
  closeAdminMobile();

  // Charge les données de la section
  onAdminSectionLoad(name);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── Charge les données selon la section ──────────────────── */
function onAdminSectionLoad(section) {
  switch (section) {
    case 'users':        loadAdminUsers();    break;
    case 'transactions': loadAdminTx();       break;
    case 'loans':        loadAdminLoans();    break;
    case 'deposits':     loadAdminDeposits(); break;
    case 'settings':     loadSystemStatus();  break;
    case 'logs':         loadLogs();          break;
  }
}

/* ── Menu mobile ──────────────────────────────────────────── */
function setupAdminMobile() {
  const toggle  = document.getElementById('adminMobileToggle');
  const sidebar = document.getElementById('adminSidebar');

  // Crée l'overlay
  const overlay = document.createElement('div');
  overlay.className = 'sidebar-overlay';
  document.body.appendChild(overlay);

  toggle?.addEventListener('click', () => {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('show');
  });
  overlay.addEventListener('click', closeAdminMobile);
}

function closeAdminMobile() {
  document.getElementById('adminSidebar')?.classList.remove('open');
  document.querySelector('.sidebar-overlay')?.classList.remove('show');
}

/* ══════════════════════════════════════════════════════════
   OVERVIEW — KPIs et listes rapides
   ══════════════════════════════════════════════════════════ */

async function loadAdminOverview() {
  await Promise.all([
    loadKPIs(),
    loadRecentUsers(),
    loadRecentTxAdmin(),
    loadPendingLoansOverview(),
  ]);
}

/* ── Charge les KPIs ──────────────────────────────────────── */
async function loadKPIs() {
  try {
    const res  = await apiGet('/admin/stats');
    const data = await res.json();

    setEl('kpiTotalUsers',  data.totalUsers  ?? '—');
    setEl('kpiTotalVolume', data.totalVolume  !== undefined ? `€${fmtAmt(data.totalVolume)}` : '—');
    setEl('kpiActiveLoans', data.activeLoans  ?? '—');
    setEl('kpiTxToday',     data.txToday      ?? '—');

    // Deltas d'évolution
    if (data.newUsersThisMonth !== undefined) {
      setEl('kpiNewUsers', `+${data.newUsersThisMonth} questo mese`);
      document.getElementById('kpiNewUsers')?.classList.add('positive');
    }
    if (data.pendingLoans !== undefined && data.pendingLoans > 0) {
      setEl('kpiPendingLoans', `${data.pendingLoans} in attesa`);
      document.getElementById('kpiPendingLoans')?.classList.add('negative');
      // Met à jour les badges dans la sidebar
      const badge = document.getElementById('pendingLoansCount');
      if (badge) { badge.textContent = data.pendingLoans; badge.style.display = ''; }
    }

  } catch (_) {}
}

/* ── Charge les derniers utilisateurs inscrits ────────────── */
async function loadRecentUsers() {
  const container = document.getElementById('recentUsersList');
  if (!container) return;

  try {
    const res  = await apiGet('/admin/users?limit=6&sort=createdAt&order=desc');
    const data = await res.json();
    const users = data.users || data || [];

    if (!users.length) {
      container.innerHTML = emptyState('Nessun utente registrato');
      return;
    }

    container.innerHTML = users.map(u => `
      <div class="recent-user-item">
        <div class="user-table-avatar">${initials(u)}</div>
        <div>
          <div class="rui-name">${esc(u.firstName)} ${esc(u.lastName)}</div>
          <div class="rui-email">${esc(u.email)}</div>
        </div>
        <div class="rui-balance">€${fmtAmt(u.balance || 0)}</div>
        <span class="badge ${statusBadge(u.status)}" style="margin-left:8px; font-size:0.62rem;">${statusLabel(u.status)}</span>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Charge les transactions récentes (admin) ─────────────── */
async function loadRecentTxAdmin() {
  const container = document.getElementById('recentTxAdminList');
  if (!container) return;

  try {
    const res  = await apiGet('/admin/transactions?limit=6&sort=createdAt&order=desc');
    const data = await res.json();
    const txs  = data.transactions || data || [];

    if (!txs.length) {
      container.innerHTML = emptyState('Nessuna transazione recente');
      return;
    }

    container.innerHTML = txs.map(tx => `
      <div class="tx-item">
        <div class="tx-icon ${tx.type || 'debit'}">${tx.type === 'credit' ? '↑' : '↓'}</div>
        <div class="tx-info">
          <div class="tx-desc">${esc(tx.description || '—')}</div>
          <div class="tx-date" style="display:flex; gap:8px;">
            <span>${fmtDate(tx.createdAt)}</span>
            <span style="color:var(--text3);">· ${esc((tx.user?.firstName||'') + ' ' + (tx.user?.lastName||''))}</span>
          </div>
        </div>
        <div class="tx-amount ${tx.type === 'credit' ? 'positive' : 'negative'}">
          ${tx.type === 'credit' ? '+' : '-'}€${fmtAmt(tx.amount)}
        </div>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Charge les prêts en attente (overview) ───────────────── */
async function loadPendingLoansOverview() {
  const container = document.getElementById('pendingLoansList');
  if (!container) return;

  try {
    const res  = await apiGet('/admin/loans?status=pending&limit=5');
    const data = await res.json();
    const loans = data.loans || data || [];

    if (!loans.length) {
      container.innerHTML = emptyState('Nessuna richiesta in attesa', 'Tutte le richieste sono state elaborate');
      return;
    }

    container.innerHTML = loans.map(l => `
      <div class="pending-loan-item">
        <div class="pli-icon">🏦</div>
        <div class="pli-info">
          <div class="pli-name">${esc((l.user?.firstName||'') + ' ' + (l.user?.lastName||''))}</div>
          <div class="pli-meta">${l.durationMonths} mesi · ${esc(l.purpose||'Personale')} · ${fmtDate(l.createdAt)}</div>
        </div>
        <div class="pli-amount">€${fmtAmt(l.amount)}</div>
        <div class="table-actions">
          <button class="tbl-action-btn success-btn" title="Approva" onclick="openLoanModal('${l._id||l.id}')">✓</button>
          <button class="tbl-action-btn danger" title="Rifiuta" onclick="openLoanModal('${l._id||l.id}')">✕</button>
        </div>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ══════════════════════════════════════════════════════════
   GESTIONE UTENTI
   ══════════════════════════════════════════════════════════ */

/* ── Charge la liste des utilisateurs ────────────────────── */
async function loadAdminUsers() {
  const tbody = document.getElementById('usersTableBody');
  if (!tbody) return;
  tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:32px;">
    <div class="loading-zone" style="justify-content:center;"><div class="spinner"></div></div>
  </td></tr>`;

  const search = document.getElementById('userSearchInput')?.value.trim() || '';
  const status = document.getElementById('userStatusFilter')?.value || '';

  let url = `/admin/users?page=${usersPage}&limit=12`;
  if (search) url += `&search=${encodeURIComponent(search)}`;
  if (status) url += `&status=${status}`;

  try {
    const res  = await apiGet(url);
    const data = await res.json();
    const users = data.users || data || [];
    const total = data.total || users.length;

    if (!users.length) {
      tbody.innerHTML = `<tr><td colspan="6">${emptyState('Nessun utente trovato')}</td></tr>`;
      document.getElementById('usersPagination').innerHTML = '';
      return;
    }

    tbody.innerHTML = users.map(u => `
      <tr>
        <td>
          <div style="display:flex; align-items:center; gap:10px;">
            <div class="user-table-avatar" style="width:28px; height:28px; font-size:0.6rem;">${initials(u)}</div>
            <div>
              <div style="font-weight:600; color:var(--text); font-size:0.84rem;">${esc(u.firstName)} ${esc(u.lastName)}</div>
              <div style="font-size:0.72rem; color:var(--text3);">
                ${u.twoFactorEnabled ? '<span style="color:var(--teal);">🔐 2FA</span>' : ''}
                ${u.emailVerified ? '' : '<span style="color:var(--gold);">✉ Non verificata</span>'}
              </div>
            </div>
          </div>
        </td>
        <td style="font-size:0.83rem; color:var(--text2);">${esc(u.email)}</td>
        <td>
          <span style="font-family:'Cormorant Garamond',serif; font-size:1rem; font-weight:700; color:var(--gold);">
            €${fmtAmt(u.balance||0)}
          </span>
        </td>
        <td><span class="badge ${statusBadge(u.status)}" style="font-size:0.65rem;">${statusLabel(u.status)}</span></td>
        <td style="font-size:0.78rem; color:var(--text2);">${fmtDate(u.createdAt)}</td>
        <td>
          <div class="table-actions">
            <button class="tbl-action-btn" title="Dettagli" onclick="openUserDetail('${u._id||u.id}')">👁</button>
            <button class="tbl-action-btn ${u.status==='suspended'?'success-btn':'danger'}" title="${u.status==='suspended'?'Riattiva':'Sospendi'}"
              onclick="quickSuspend('${u._id||u.id}','${u.status}')">
              ${u.status === 'suspended' ? '✓' : '⊘'}
            </button>
          </div>
        </td>
      </tr>
    `).join('');

    renderPagination('usersPagination', usersPage, Math.ceil(total/12), p => { usersPage = p; loadAdminUsers(); });

  } catch (_) {
    tbody.innerHTML = `<tr><td colspan="6">${errorState()}</td></tr>`;
  }
}

/* ── Debounce recherche utilisateurs ─────────────────────── */
function debounceUserSearch() {
  clearTimeout(userSearchTimer);
  userSearchTimer = setTimeout(() => { usersPage = 1; loadAdminUsers(); }, 350);
}

/* ── Ouvre le détail d'un utilisateur ────────────────────── */
async function openUserDetail(userId) {
  selectedUserId = userId;
  switchModalTab('tabInfo');
  openAdminModal('userDetailModal');
  document.getElementById('userDetailTitle').textContent = 'Caricamento…';
  document.getElementById('userDetailContent').innerHTML = loadingState();
  document.getElementById('modalCurrentBalance').textContent = '€ —';
  document.getElementById('modalTxCount').textContent = '—';

  try {
    const res  = await apiGet(`/admin/users/${userId}`);
    const data = await res.json();
    const u    = data.user || data;

    document.getElementById('userDetailTitle').textContent = `${u.firstName} ${u.lastName}`;

    // Contenu de l'onglet Info
    document.getElementById('userDetailContent').innerHTML = `
      <div class="user-detail-grid">
        <div class="udetail-item">
          <div class="udetail-label">Nome completo</div>
          <div class="udetail-val">${esc(u.firstName)} ${esc(u.lastName)}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Email</div>
          <div class="udetail-val">${esc(u.email)}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Telefono</div>
          <div class="udetail-val">${esc(u.phone || '—')}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Ruolo</div>
          <div class="udetail-val">${u.role === 'admin' ? '🛡 Amministratore' : '👤 Utente'}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Email verificata</div>
          <div class="udetail-val">${u.emailVerified ? '<span style="color:var(--teal);">✓ Sì</span>' : '<span style="color:var(--red-light);">✕ No</span>'}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">2FA attivo</div>
          <div class="udetail-val">${u.twoFactorEnabled ? '<span style="color:var(--teal);">🔐 Sì</span>' : '<span style="color:var(--text3);">No</span>'}</div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Stato account</div>
          <div class="udetail-val"><span class="badge ${statusBadge(u.status)}">${statusLabel(u.status)}</span></div>
        </div>
        <div class="udetail-item">
          <div class="udetail-label">Registrato il</div>
          <div class="udetail-val">${fmtDate(u.createdAt)}</div>
        </div>
        ${u.iban ? `
        <div class="udetail-item" style="grid-column: 1/-1;">
          <div class="udetail-label">IBAN</div>
          <div class="udetail-val" style="font-family:monospace; font-size:0.82rem;">${fmtIBANDisplay(u.iban)}</div>
        </div>` : ''}
      </div>
    `;

    // Onglet Balance
    document.getElementById('modalCurrentBalance').textContent = `€ ${fmtAmt(u.balance||0)}`;
    document.getElementById('modalTxCount').textContent = u.txCount ?? '—';

    // Met à jour le bouton de suspension
    const suspBtn = document.getElementById('suspendBtn');
    if (suspBtn) {
      suspBtn.textContent = u.status === 'suspended' ? '✓ Riattiva' : '⊘ Sospendi';
      suspBtn.className   = u.status === 'suspended' ? 'btn btn-success btn-sm' : 'btn btn-danger btn-sm';
    }

  } catch (_) {
    document.getElementById('userDetailContent').innerHTML = errorState();
  }
}

/* ── Bascule la suspension rapide (depuis le tableau) ─────── */
async function quickSuspend(userId, currentStatus) {
  const action = currentStatus === 'suspended' ? 'reactivate' : 'suspend';
  const label  = currentStatus === 'suspended' ? 'Riattivazione' : 'Sospensione';
  if (!confirm(`${label} account confermata?`)) return;

  try {
    const res = await apiPost(`/admin/users/${userId}/${action}`, {});
    if (res.ok) {
      showToast(`${label} eseguita con successo`, 'success');
      loadAdminUsers();
    } else {
      showToast('Errore durante l\'operazione', 'error');
    }
  } catch (_) {
    showToast('Servizio non disponibile', 'error');
  }
}

/* ── Actions admin depuis la modale détail ────────────────── */

// Vérifie l'email manuellement
async function adminVerifyEmail() {
  try {
    const res = await apiPost(`/admin/users/${selectedUserId}/verify-email`, {});
    if (res.ok) {
      showToast('Email verificata con successo', 'success');
      openUserDetail(selectedUserId);
    } else {
      showFormAlert('userActionAlert', 'Errore durante la verifica');
    }
  } catch (_) { showFormAlert('userActionAlert', 'Servizio non disponibile'); }
}

// Bascule la suspension depuis la modale
async function toggleSuspendUser() {
  try {
    const res  = await apiGet(`/admin/users/${selectedUserId}`);
    const data = await res.json();
    const u    = data.user || data;
    await quickSuspend(selectedUserId, u.status);
    closeAdminModal('userDetailModal');
  } catch (_) {}
}

// Envoie un lien de reset password
async function adminResetUserPwd() {
  try {
    const res = await apiPost(`/admin/users/${selectedUserId}/reset-password`, {});
    if (res.ok) {
      showToast('Link di reset inviato via email', 'success');
    } else {
      showFormAlert('userActionAlert', 'Errore durante l\'invio');
    }
  } catch (_) { showFormAlert('userActionAlert', 'Servizio non disponibile'); }
}

// Désactive le 2FA d'un utilisateur
async function adminDisable2FA() {
  if (!confirm('Vuoi davvero disattivare il 2FA per questo utente?')) return;
  try {
    const res = await apiPost(`/admin/users/${selectedUserId}/disable-2fa`, {});
    if (res.ok) {
      showToast('2FA disattivato', 'success');
      openUserDetail(selectedUserId);
    } else {
      showFormAlert('userActionAlert', 'Errore durante la disattivazione');
    }
  } catch (_) { showFormAlert('userActionAlert', 'Servizio non disponibile'); }
}

// Supprime un compte utilisateur
async function adminDeleteUser() {
  if (!confirm('ATTENZIONE: Questa azione è irreversibile. Eliminare definitivamente l\'account?')) return;
  if (!confirm('Sei assolutamente sicuro? Tutti i dati verranno eliminati permanentemente.')) return;
  try {
    const res = await apiDelete(`/admin/users/${selectedUserId}`);
    if (res.ok) {
      closeAdminModal('userDetailModal');
      showToast('Account eliminato definitivamente', 'info');
      loadAdminUsers();
    } else {
      showFormAlert('userActionAlert', 'Impossibile eliminare l\'account');
    }
  } catch (_) { showFormAlert('userActionAlert', 'Servizio non disponibile'); }
}

/* ── Ajustement manuel du solde ───────────────────────────── */
async function adjustBalance() {
  const type   = document.getElementById('balanceAdjustType')?.value;
  const amount = parseFloat(document.getElementById('balanceAdjustAmount')?.value || 0);
  const desc   = document.getElementById('balanceAdjustDesc')?.value.trim();

  if (!amount || amount <= 0) {
    showFormAlert('balanceAdjustAlert', 'Inserisci un importo valido.'); return;
  }
  if (!desc) {
    showFormAlert('balanceAdjustAlert', 'Inserisci una causale per l\'aggiustamento.'); return;
  }

  setLoading('balanceAdjustBtn', 'balanceAdjustTxt', 'balanceAdjustSpin', true);

  try {
    const res  = await apiPost(`/admin/users/${selectedUserId}/adjust-balance`, { type, amount, description: desc });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('balanceAdjustAlert', data.message || 'Errore durante l\'aggiustamento.');
      return;
    }

    showToast('Saldo aggiornato con successo', 'success');
    document.getElementById('balanceAdjustAmount').value = '';
    document.getElementById('balanceAdjustDesc').value   = '';

    // Met à jour le solde affiché
    if (data.newBalance !== undefined) {
      document.getElementById('modalCurrentBalance').textContent = `€ ${fmtAmt(data.newBalance)}`;
    }

    // Recharge la liste des utilisateurs
    loadAdminUsers();

  } catch (_) {
    showFormAlert('balanceAdjustAlert', 'Servizio non disponibile');
  } finally {
    setLoading('balanceAdjustBtn', 'balanceAdjustTxt', 'balanceAdjustSpin', false);
  }
}

/* ── Création d'un nouvel utilisateur ────────────────────── */
function openCreateUserModal() {
  openAdminModal('createUserModal');
  // Réinitialise le formulaire
  ['cuFirstName','cuLastName','cuEmail','cuPhone','cuPassword','cuInitialBalance'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('cuRole').value = 'user';
}

async function createNewUser() {
  const firstName      = document.getElementById('cuFirstName')?.value.trim();
  const lastName       = document.getElementById('cuLastName')?.value.trim();
  const email          = document.getElementById('cuEmail')?.value.trim().toLowerCase();
  const phone          = document.getElementById('cuPhone')?.value.trim();
  const password       = document.getElementById('cuPassword')?.value;
  const role           = document.getElementById('cuRole')?.value;
  const initialBalance = parseFloat(document.getElementById('cuInitialBalance')?.value || 0);

  if (!firstName || !lastName) { showFormAlert('createUserAlert', 'Inserisci nome e cognome.'); return; }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showFormAlert('createUserAlert', 'Email non valida.'); return; }
  if (!password || password.length < 8) { showFormAlert('createUserAlert', 'Password di almeno 8 caratteri.'); return; }

  setLoading('createUserBtn', 'createUserTxt', 'createUserSpin', true);

  try {
    const res  = await apiPost('/admin/users', { firstName, lastName, email, phone, password, role, initialBalance });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('createUserAlert', data.message || 'Errore durante la creazione.');
      return;
    }

    closeAdminModal('createUserModal');
    showToast('Utente creato con successo!', 'success');
    loadAdminUsers();

  } catch (_) {
    showFormAlert('createUserAlert', 'Servizio non disponibile.');
  } finally {
    setLoading('createUserBtn', 'createUserTxt', 'createUserSpin', false);
  }
}

/* ══════════════════════════════════════════════════════════
   TRANSAZIONI ADMIN
   ══════════════════════════════════════════════════════════ */

async function loadAdminTx() {
  const tbody = document.getElementById('txAdminTableBody');
  if (!tbody) return;
  tbody.innerHTML = loadingRow(6);

  const search = document.getElementById('txAdminSearch')?.value.trim() || '';
  const filter = document.getElementById('txAdminFilter')?.value || '';

  let url = `/admin/transactions?page=${txAdminPage}&limit=15`;
  if (search) url += `&search=${encodeURIComponent(search)}`;
  if (filter) url += `&type=${filter}`;

  try {
    const res   = await apiGet(url);
    const data  = await res.json();
    const txs   = data.transactions || data || [];
    const total = data.total || txs.length;

    if (!txs.length) {
      tbody.innerHTML = `<tr><td colspan="6">${emptyState('Nessuna transazione trovata')}</td></tr>`;
      document.getElementById('txAdminPagination').innerHTML = '';
      return;
    }

    tbody.innerHTML = txs.map(tx => `
      <tr>
        <td style="font-size:0.8rem; color:var(--text2); white-space:nowrap;">${fmtDate(tx.createdAt)}</td>
        <td>
          <div style="font-size:0.82rem; font-weight:600; color:var(--text);">
            ${esc((tx.user?.firstName||'') + ' ' + (tx.user?.lastName||''))}
          </div>
          <div style="font-size:0.7rem; color:var(--text3);">${esc(tx.user?.email||'')}</div>
        </td>
        <td style="font-size:0.82rem; color:var(--text2);">${esc(tx.description||'—')}</td>
        <td>${txBadge(tx.type)}</td>
        <td style="text-align:right;">
          <span style="font-family:'Cormorant Garamond',serif; font-size:1rem; font-weight:700;
            color:${tx.type==='credit'?'var(--teal)':'var(--red-light)'};">
            ${tx.type==='credit'?'+':'-'}€${fmtAmt(tx.amount)}
          </span>
        </td>
        <td style="text-align:right; font-size:0.82rem; color:var(--text2);">€${fmtAmt(tx.balanceAfter||0)}</td>
      </tr>
    `).join('');

    renderPagination('txAdminPagination', txAdminPage, Math.ceil(total/15), p => { txAdminPage = p; loadAdminTx(); });

  } catch (_) {
    tbody.innerHTML = `<tr><td colspan="6">${errorState()}</td></tr>`;
  }
}

function debounceAdminTxSearch() {
  clearTimeout(txAdminTimer);
  txAdminTimer = setTimeout(() => { txAdminPage = 1; loadAdminTx(); }, 350);
}

async function exportAdminCSV() {
  try {
    const res  = await apiGet('/admin/transactions/export/csv');
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `aurabanca_transazioni_admin_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Esportazione CSV completata', 'success');
  } catch (_) {
    showToast('Errore durante l\'esportazione', 'error');
  }
}

/* ══════════════════════════════════════════════════════════
   PRESTITI ADMIN
   ══════════════════════════════════════════════════════════ */

async function loadAdminLoans() {
  const tbody = document.getElementById('loansAdminTableBody');
  if (!tbody) return;
  tbody.innerHTML = loadingRow(7);

  const status = document.getElementById('loanAdminFilter')?.value || '';
  let url = `/admin/loans?page=${loansAdminPage}&limit=12`;
  if (status) url += `&status=${status}`;

  try {
    const res   = await apiGet(url);
    const data  = await res.json();
    const loans = data.loans || data || [];
    const total = data.total || loans.length;

    if (!loans.length) {
      tbody.innerHTML = `<tr><td colspan="7">${emptyState('Nessun prestito trovato')}</td></tr>`;
      document.getElementById('loansAdminPagination').innerHTML = '';
      return;
    }

    const loanStatusMap = {
      pending:  ['badge-gold',  'In attesa'],
      approved: ['badge-teal',  'Approvato'],
      active:   ['badge-blue',  'Attivo'],
      rejected: ['badge-red',   'Rifiutato'],
      paid:     ['badge-gray',  'Rimborsato'],
    };

    tbody.innerHTML = loans.map(l => {
      const [badgeCls, badgeLbl] = loanStatusMap[l.status] || ['badge-gray', l.status];
      const isPending = l.status === 'pending';
      return `
        <tr>
          <td>
            <div style="font-weight:600; color:var(--text); font-size:0.84rem;">
              ${esc((l.user?.firstName||'') + ' ' + (l.user?.lastName||''))}
            </div>
            <div style="font-size:0.72rem; color:var(--text3);">${esc(l.user?.email||'')}</div>
          </td>
          <td>
            <span style="font-family:'Cormorant Garamond',serif; font-size:1rem; font-weight:700; color:var(--blue);">
              €${fmtAmt(l.amount)}
            </span>
          </td>
          <td style="font-size:0.82rem; color:var(--text2);">${l.durationMonths} mesi</td>
          <td style="font-size:0.82rem; color:var(--text2);">${esc(l.purpose||'—')}</td>
          <td><span class="badge ${badgeCls}" style="font-size:0.65rem;">${badgeLbl}</span></td>
          <td style="font-size:0.78rem; color:var(--text2);">${fmtDate(l.createdAt)}</td>
          <td>
            <div class="table-actions">
              ${isPending ? `
                <button class="tbl-action-btn success-btn" title="Approva" onclick="openLoanModal('${l._id||l.id}')">✓</button>
                <button class="tbl-action-btn danger" title="Rifiuta" onclick="openLoanModal('${l._id||l.id}')">✕</button>
              ` : `
                <button class="tbl-action-btn" title="Dettagli" onclick="openLoanModal('${l._id||l.id}')">👁</button>
              `}
            </div>
          </td>
        </tr>
      `;
    }).join('');

    renderPagination('loansAdminPagination', loansAdminPage, Math.ceil(total/12), p => { loansAdminPage = p; loadAdminLoans(); });

  } catch (_) {
    tbody.innerHTML = `<tr><td colspan="7">${errorState()}</td></tr>`;
  }
}

/* ── Ouvre la modale de gestion d'un prêt ─────────────────── */
async function openLoanModal(loanId) {
  selectedLoanId = loanId;
  openAdminModal('loanActionModal');
  document.getElementById('loanActionDetail').innerHTML = loadingState();

  try {
    const res  = await apiGet(`/admin/loans/${loanId}`);
    const data = await res.json();
    const l    = data.loan || data;

    const isPending = l.status === 'pending';
    const btnDiv = document.getElementById('loanActionBtns');
    if (btnDiv) btnDiv.style.display = isPending ? 'flex' : 'none';

    document.getElementById('loanActionDetail').innerHTML = `
      <div style="background:var(--surf); border:1px solid var(--border2); border-radius:var(--r-md); padding:16px; margin-bottom:16px;">
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
          <div class="udetail-item">
            <div class="udetail-label">Richiedente</div>
            <div class="udetail-val">${esc((l.user?.firstName||'') + ' ' + (l.user?.lastName||''))}</div>
          </div>
          <div class="udetail-item">
            <div class="udetail-label">Email</div>
            <div class="udetail-val">${esc(l.user?.email||'—')}</div>
          </div>
          <div class="udetail-item">
            <div class="udetail-label">Importo richiesto</div>
            <div class="udetail-val" style="color:var(--blue); font-family:'Cormorant Garamond',serif; font-size:1.2rem; font-weight:700;">
              €${fmtAmt(l.amount)}
            </div>
          </div>
          <div class="udetail-item">
            <div class="udetail-label">Durata</div>
            <div class="udetail-val">${l.durationMonths} mesi</div>
          </div>
          <div class="udetail-item">
            <div class="udetail-label">Rata mensile</div>
            <div class="udetail-val">€${fmtAmt(l.monthlyPayment||0)}</div>
          </div>
          <div class="udetail-item">
            <div class="udetail-label">Tasso (TAN)</div>
            <div class="udetail-val">${l.interestRate||6.5}%</div>
          </div>
          <div class="udetail-item" style="grid-column:1/-1;">
            <div class="udetail-label">Motivazione</div>
            <div class="udetail-val">${esc(l.purpose||'—')}</div>
          </div>
          ${l.notes ? `
          <div class="udetail-item" style="grid-column:1/-1;">
            <div class="udetail-label">Note aggiuntive</div>
            <div class="udetail-val" style="color:var(--text2);">${esc(l.notes)}</div>
          </div>` : ''}
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; color:var(--text2);">
        <span>Richiesto il ${fmtDate(l.createdAt)}</span>
        <span>Saldo utente: <strong style="color:var(--gold);">€${fmtAmt(l.user?.balance||0)}</strong></span>
      </div>
    `;

  } catch (_) {
    document.getElementById('loanActionDetail').innerHTML = errorState();
  }
}

/* ── Approuve ou rejette un prêt ─────────────────────────── */
async function handleLoanDecision(decision) {
  const isApprove = decision === 'approve';
  const btnId     = isApprove ? 'approveLoanBtn' : 'rejectLoanBtn';
  const txtId     = isApprove ? 'approveLoanTxt' : 'rejectLoanTxt';
  const spinId    = isApprove ? 'approveLoanSpin' : 'rejectLoanSpin';

  setLoading(btnId, txtId, spinId, true);

  try {
    const res  = await apiPost(`/admin/loans/${selectedLoanId}/${decision}`, {});
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('loanActionAlert', data.message || 'Errore durante l\'elaborazione.');
      return;
    }

    closeAdminModal('loanActionModal');
    showToast(
      isApprove ? 'Prestito approvato con successo!' : 'Richiesta rifiutata.',
      isApprove ? 'success' : 'info'
    );

    // Recharge les listes
    loadAdminLoans();
    loadPendingLoansOverview();
    loadKPIs();

  } catch (_) {
    showFormAlert('loanActionAlert', 'Servizio non disponibile.');
  } finally {
    setLoading(btnId, txtId, spinId, false);
  }
}

/* ══════════════════════════════════════════════════════════
   DEPOSITI ADMIN
   ══════════════════════════════════════════════════════════ */

async function loadAdminDeposits() {
  const tbody = document.getElementById('depositsAdminTableBody');
  if (!tbody) return;
  tbody.innerHTML = loadingRow(6);

  try {
    const res   = await apiGet(`/admin/deposits?page=${depositsPage}&limit=15`);
    const data  = await res.json();
    const deps  = data.deposits || data || [];
    const total = data.total || deps.length;

    if (!deps.length) {
      tbody.innerHTML = `<tr><td colspan="6">${emptyState('Nessun deposito registrato')}</td></tr>`;
      document.getElementById('depositsAdminPagination').innerHTML = '';
      return;
    }

    // Mapping des statuts Stripe
    const stripeStatus = {
      'complete':           ['badge-teal', 'Completato'],
      'paid':               ['badge-teal', 'Pagato'],
      'unpaid':             ['badge-gold', 'In attesa'],
      'expired':            ['badge-red',  'Scaduto'],
      'open':               ['badge-blue', 'Aperto'],
      'no_payment_required':['badge-gray', 'Non richiesto'],
    };

    tbody.innerHTML = deps.map(d => {
      const [cls, lbl] = stripeStatus[d.stripeStatus || d.status] || ['badge-gray', d.stripeStatus||'—'];
      return `
        <tr>
          <td style="font-size:0.8rem; color:var(--text2);">${fmtDate(d.createdAt)}</td>
          <td>
            <div style="font-size:0.82rem; font-weight:600; color:var(--text);">
              ${esc((d.user?.firstName||'') + ' ' + (d.user?.lastName||''))}
            </div>
            <div style="font-size:0.7rem; color:var(--text3);">${esc(d.user?.email||'')}</div>
          </td>
          <td style="text-align:right;">
            <span style="font-family:'Cormorant Garamond',serif; font-size:1rem; font-weight:700; color:var(--teal);">
              €${fmtAmt((d.amount||0)/100)}
            </span>
          </td>
          <td style="font-size:0.8rem; color:var(--text2); text-transform:uppercase;">${d.currency||'EUR'}</td>
          <td><span class="badge ${cls}" style="font-size:0.65rem;">${lbl}</span></td>
          <td style="font-size:0.7rem; color:var(--text3); font-family:monospace; word-break:break-all;">
            ${esc((d.stripeSessionId||d.sessionId||'—').substring(0,24))}…
          </td>
        </tr>
      `;
    }).join('');

    renderPagination('depositsAdminPagination', depositsPage, Math.ceil(total/15), p => { depositsPage = p; loadAdminDeposits(); });

  } catch (_) {
    tbody.innerHTML = `<tr><td colspan="6">${errorState()}</td></tr>`;
  }
}

/* ══════════════════════════════════════════════════════════
   IMPOSTAZIONI E SISTEMA
   ══════════════════════════════════════════════════════════ */

/* ── Sauvegarde les paramètres généraux ───────────────────── */
async function saveGeneralSettings() {
  const payload = {
    bankName:      document.getElementById('setBankName')?.value.trim(),
    supportEmail:  document.getElementById('setSupportEmail')?.value.trim(),
    loanRate:      parseFloat(document.getElementById('setLoanRate')?.value || 6.5),
    transferLimit: parseFloat(document.getElementById('setTransferLimit')?.value || 50000),
    allowRegistrations: document.getElementById('toggleRegistrations')?.checked,
    maintenanceMode:    document.getElementById('toggleMaintenance')?.checked,
    emailNotifications: document.getElementById('toggleEmails')?.checked,
  };

  setLoading('', 'settingsTxt', 'settingsSpin', true);
  const btn = document.querySelector('[onclick="saveGeneralSettings()"]');
  if (btn) btn.disabled = true;

  try {
    const res  = await apiPost('/admin/settings', payload);
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('settingsAlert', data.message || 'Errore durante il salvataggio.');
      return;
    }

    showFormAlert('settingsAlert', 'Impostazioni salvate con successo!', 'success');

  } catch (_) {
    showFormAlert('settingsAlert', 'Servizio non disponibile.');
  } finally {
    setLoading('', 'settingsTxt', 'settingsSpin', false);
    if (btn) btn.disabled = false;
  }
}

/* ── Charge le statut du système ─────────────────────────── */
async function loadSystemStatus() {
  const container = document.getElementById('systemStatus');
  if (!container) return;

  try {
    const res  = await apiGet('/admin/system-status');
    const data = await res.json();

    container.innerHTML = `
      <div class="system-status-grid">
        <div class="sys-stat-item">
          <span class="sys-stat-name"><span class="status-dot online"></span>API Server</span>
          <span class="sys-stat-val">Online</span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name"><span class="status-dot ${data.dbStatus==='connected'?'online':'offline'}"></span>MongoDB</span>
          <span class="sys-stat-val" style="color:${data.dbStatus==='connected'?'var(--teal)':'var(--red-light)'};">
            ${data.dbStatus==='connected'?'Connesso':'Disconnesso'}
          </span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name"><span class="status-dot ${data.stripeConfigured?'online':'offline'}"></span>Stripe</span>
          <span class="sys-stat-val" style="color:${data.stripeConfigured?'var(--teal)':'var(--red-light)'};">
            ${data.stripeConfigured?'Configurato':'Non configurato'}
          </span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name"><span class="status-dot ${data.emailConfigured?'online':'offline'}"></span>Email Service</span>
          <span class="sys-stat-val" style="color:${data.emailConfigured?'var(--teal)':'var(--gold)'};">
            ${data.emailConfigured?'Attivo':'Non configurato'}
          </span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name">Versione Backend</span>
          <span class="sys-stat-val" style="color:var(--text2);">${data.version||'1.0.0'}</span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name">Uptime</span>
          <span class="sys-stat-val" style="color:var(--text2);">${data.uptime||'—'}</span>
        </div>
      </div>
    `;

  } catch (_) {
    container.innerHTML = `
      <div class="system-status-grid">
        <div class="sys-stat-item">
          <span class="sys-stat-name"><span class="status-dot online"></span>API Server</span>
          <span class="sys-stat-val">Online</span>
        </div>
        <div class="sys-stat-item">
          <span class="sys-stat-name">Stato sistema</span>
          <span class="sys-stat-val" style="color:var(--text3);">Caricamento…</span>
        </div>
      </div>
    `;
  }
}

/* ── Charge les logs système ──────────────────────────────── */
async function loadLogs() {
  const container = document.getElementById('logsList');
  if (!container) return;
  container.innerHTML = loadingState();

  const level = document.getElementById('logLevelFilter')?.value || '';
  let url = '/admin/logs?limit=50';
  if (level) url += `&level=${level}`;

  try {
    const res  = await apiGet(url);
    const data = await res.json();
    const logs = data.logs || data || [];

    if (!logs.length) {
      container.innerHTML = emptyState('Nessun log disponibile');
      return;
    }

    container.innerHTML = logs.map(log => `
      <div class="log-item ${log.level||'info'}">
        <span class="log-time">${fmtDateTime(log.timestamp||log.createdAt)}</span>
        <span class="log-level">${(log.level||'INFO').toUpperCase()}</span>
        <span class="log-msg">${esc(log.message||'—')}</span>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ══════════════════════════════════════════════════════════
   DÉCONNEXION ADMIN
   ══════════════════════════════════════════════════════════ */

function handleAdminLogout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'login.html';
}

/* ══════════════════════════════════════════════════════════
   UTILITAIRES — Requêtes API
   ══════════════════════════════════════════════════════════ */

function authHeaders() {
  return {
    'Content-Type':  'application/json',
    'Authorization': `Bearer ${localStorage.getItem('token')||''}`,
  };
}
const apiGet    = path => fetch(`${API}${path}`, { headers: authHeaders() });
const apiPost   = (path, body) => fetch(`${API}${path}`, { method:'POST', headers: authHeaders(), body: JSON.stringify(body) });
const apiDelete = path => fetch(`${API}${path}`, { method:'DELETE', headers: authHeaders() });

/* ══════════════════════════════════════════════════════════
   UTILITAIRES — Interface
   ══════════════════════════════════════════════════════════ */

const fmtAmt = n => parseFloat(n||0).toLocaleString('it-IT', { minimumFractionDigits:2, maximumFractionDigits:2 });
const fmtDate = d => d ? new Date(d).toLocaleDateString('it-IT', { day:'2-digit', month:'2-digit', year:'numeric' }) : '—';
const fmtDateTime = d => d ? new Date(d).toLocaleString('it-IT', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit' }) : '—';
const esc = s => String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const setEl = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
const initials = u => `${(u.firstName||'')[0]||''}${(u.lastName||'')[0]||''}`.toUpperCase() || 'AU';
const fmtIBANDisplay = iban => (iban||'').replace(/\s/g,'').match(/.{1,4}/g)?.join(' ') || iban;

/* ── Badge de statut utilisateur ─────────────────────────── */
function statusBadge(s) {
  return { active:'badge-teal', suspended:'badge-red', pending:'badge-gold' }[s] || 'badge-gray';
}
function statusLabel(s) {
  return { active:'Attivo', suspended:'Sospeso', pending:'In attesa' }[s] || s || '—';
}

/* ── Badge de type de transaction ────────────────────────── */
function txBadge(type) {
  const map = {
    credit:   ['badge-teal', 'Entrata'],
    debit:    ['badge-red',  'Uscita'],
    transfer: ['badge-gold', 'Bonifico'],
    deposit:  ['badge-blue', 'Deposito'],
    loan:     ['badge-blue', 'Prestito'],
  };
  const [cls, lbl] = map[type] || ['badge-gray', type||'—'];
  return `<span class="badge ${cls}" style="font-size:0.65rem;">${lbl}</span>`;
}

/* ── Toast ────────────────────────────────────────────────── */
function showToast(msg, type='info') {
  const c = document.getElementById('toast-container');
  if (!c) return;
  const t = document.createElement('div');
  t.className = `toast toast-${type}`;
  t.innerHTML = `<span>${{success:'✓',error:'⚠',info:'✦'}[type]||'✦'}</span><span>${esc(msg)}</span>`;
  c.appendChild(t);
  setTimeout(() => { t.style.opacity='0'; t.style.transition='opacity 0.4s'; }, 3500);
  setTimeout(() => t.remove(), 4000);
}

/* ── Alerte dans un formulaire ────────────────────────────── */
function showFormAlert(id, msg, type='error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `alert alert-${type} show`;
  el.innerHTML = (type==='error' ? '⚠ ' : '✓ ') + esc(msg);
  setTimeout(() => { if (type==='success') el.classList.remove('show'); }, 4000);
}

/* ── Gestion des modales admin ────────────────────────────── */
function openAdminModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('open');
  document.body.style.overflow = 'hidden';
}
function closeAdminModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open');
  document.body.style.overflow = '';
}
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeAdminModal(overlay.id);
  });
});

/* ── Bascule les onglets de la modale détail ──────────────── */
function switchModalTab(tabId) {
  document.querySelectorAll('.modal-tab-content').forEach(c => c.classList.remove('active'));
  document.querySelectorAll('.mtab').forEach(t => t.classList.remove('active'));

  document.getElementById(tabId)?.classList.add('active');

  const tabMap = { tabInfo:'tab-info', tabBalance:'tab-balance', tabActions:'tab-actions' };
  document.getElementById(tabMap[tabId])?.classList.add('active');
}

/* ── État de chargement d'un bouton ──────────────────────── */
function setLoading(btnId, txtId, spinId, loading) {
  if (btnId) { const el = document.getElementById(btnId); if (el) el.disabled = loading; }
  const txt  = document.getElementById(txtId);
  const spin = document.getElementById(spinId);
  if (txt)  txt.style.display  = loading ? 'none' : '';
  if (spin) spin.style.display = loading ? 'block' : 'none';
}

/* ── Rendu de la pagination ───────────────────────────────── */
function renderPagination(containerId, current, total, onPageChange) {
  const el = document.getElementById(containerId);
  if (!el || total <= 1) { if (el) el.innerHTML = ''; return; }
  let html = '';
  if (current > 1) html += `<button class="page-btn" onclick="(${onPageChange.toString()})(${current-1})">←</button>`;
  for (let i = 1; i <= total; i++) {
    if (i===1 || i===total || (i>=current-2 && i<=current+2)) {
      html += `<button class="page-btn ${i===current?'active':''}" onclick="(${onPageChange.toString()})(${i})">${i}</button>`;
    } else if (i===current-3 || i===current+3) {
      html += `<span style="color:var(--text3); padding:0 4px;">…</span>`;
    }
  }
  if (current < total) html += `<button class="page-btn" onclick="(${onPageChange.toString()})(${current+1})">→</button>`;
  el.innerHTML = html;
}

/* ── États génériques ─────────────────────────────────────── */
const loadingState = () => `<div class="loading-zone"><div class="spinner"></div> Caricamento…</div>`;
const loadingRow   = cols => `<tr><td colspan="${cols}" style="text-align:center; padding:28px;"><div class="loading-zone" style="justify-content:center;"><div class="spinner"></div></div></td></tr>`;
const emptyState   = (t, d='') => `<div class="empty-state"><div class="empty-state-icon" style="opacity:0.3;">◈</div><strong style="color:var(--text2); font-size:0.88rem;">${esc(t)}</strong>${d?`<p>${esc(d)}</p>`:''}</div>`;
const errorState   = () => `<div class="empty-state"><div class="empty-state-icon" style="color:var(--red-light);">⚠</div><strong style="color:var(--text2);">Errore nel caricamento</strong><p>Riprova tra qualche istante</p></div>`;
