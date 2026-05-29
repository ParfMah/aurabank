/* ============================================================
   AuraBanca — JavaScript du Dashboard Client
   Fonctionnalités :
   - Authentification JWT (vérification token)
   - Affichage du solde et statistiques
   - Historique des transactions (pagination, filtres)
   - Formulaire de virement (validation IBAN, confirmation)
   - Virements programmés (liste, suppression)
   - Demande de prêt + simulateur
   - Dépôt Stripe (redirection checkout)
   - Relevés de compte PDF
   - Profil et changement de mot de passe
   - Setup et désactivation 2FA (TOTP)
   Commentaires : Français
   ============================================================ */

/* ── Configuration API ────────────────────────────────────── */
const API = window.API_BASE || 'https://aurabanca-backend.onrender.com/api/v1';

/* ── Variables d'état global ──────────────────────────────── */
let currentUser   = null;   // Données de l'utilisateur connecté
let userBalance   = 0;      // Solde courant
let txPage        = 1;      // Page courante de l'historique
let txTotal       = 0;      // Total des transactions
let txPerPage     = 10;     // Transactions par page
let searchTimer   = null;   // Timer pour la recherche (debounce)
let pendingTransferData = null; // Données du virement en attente de confirmation
let twoFAEnabled  = false;  // État du 2FA

/* ══════════════════════════════════════════════════════════
   INITIALISATION
   ══════════════════════════════════════════════════════════ */

// Point d'entrée — exécuté au chargement de la page
document.addEventListener('DOMContentLoaded', () => {
  // Vérifie l'authentification avant tout
  if (!checkAuth()) return;

  // Charge les données de l'utilisateur connecté
  loadUserData();

  // Initialise le dashboard
  init();
});

/* ── Vérification du token JWT ────────────────────────────── */
function checkAuth() {
  const token = localStorage.getItem('token');
  if (!token) {
    window.location.href = 'login.html';
    return false;
  }

  // Vérifie que le token n'est pas expiré (vérification basique côté client)
  try {
    const payload = JSON.parse(atob(token.split('.')[1]));
    if (payload.exp && Date.now() / 1000 > payload.exp) {
      // Token expiré — déconnexion
      handleLogout();
      return false;
    }
  } catch (_) {
    // Token malformé
    handleLogout();
    return false;
  }

  return true;
}

/* ── Charge les données du localStorage ───────────────────── */
function loadUserData() {
  const stored = localStorage.getItem('user');
  if (stored) {
    currentUser = JSON.parse(stored);
    updateUIWithUser(currentUser);
  }
}

/* ── Met à jour l'interface avec les données utilisateur ─── */
function updateUIWithUser(user) {
  if (!user) return;

  // Initiales de l'utilisateur
  const initials = `${(user.firstName||'')[0]||''}${(user.lastName||'')[0]||''}`.toUpperCase() || 'AU';

  // Met à jour tous les avatars
  ['sidebarAvatar','headerAvatar','profileAvatarBig'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = initials;
  });

  // Nom dans la sidebar
  const nameEl = document.getElementById('sidebarName');
  if (nameEl) nameEl.textContent = `${user.firstName||''} ${user.lastName||''}`.trim() || 'Utente';

  // Champs du profil (readonly)
  const fields = {
    profileFirstName: user.firstName,
    profileLastName:  user.lastName,
    profileEmail:     user.email,
    profilePhone:     user.phone || '—',
  };
  Object.entries(fields).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = val || '';
  });
}

/* ── Initialisation globale du dashboard ──────────────────── */
async function init() {
  // Récupère les données du profil depuis l'API (données fraîches)
  await fetchProfile();

  // Charge les données de l'overview
  await Promise.all([
    fetchBalance(),
    loadRecentTransactions(),
    checkActiveLoan(),
  ]);

  // Pré-configure la date d'aujourd'hui dans le formulaire de virement
  const today = new Date().toISOString().split('T')[0];
  const tfDate = document.getElementById('tfDate');
  if (tfDate) tfDate.value = today;

  // Pré-configure les dates pour les relevés
  const stmtTo = document.getElementById('stmtTo');
  const stmtFrom = document.getElementById('stmtFrom');
  if (stmtTo) stmtTo.value = today;
  if (stmtFrom) {
    const monthAgo = new Date();
    monthAgo.setMonth(monthAgo.getMonth() - 1);
    stmtFrom.value = monthAgo.toISOString().split('T')[0];
  }

  // Calcul initial du simulateur de prêt
  updateSimulator();

  // Met à jour le calcul du prêt quand les champs changent
  const loanAmount   = document.getElementById('loanAmount');
  const loanDuration = document.getElementById('loanDuration');
  if (loanAmount)   loanAmount.addEventListener('input', updateLoanModalRate);
  if (loanDuration) loanDuration.addEventListener('change', updateLoanModalRate);

  // Navigation de la sidebar
  setupNavigation();

  // Sidebar mobile
  setupMobileMenu();
}

/* ── Récupère le profil depuis l'API ──────────────────────── */
async function fetchProfile() {
  try {
    const res = await apiGet('/users/me');
    if (res.ok) {
      const data = await res.json();
      const user = data.user || data;
      currentUser = user;
      localStorage.setItem('user', JSON.stringify(user));
      updateUIWithUser(user);
    }
  } catch (_) {
    // Utilise les données du localStorage si l'API est indisponible
  }
}

/* ── Récupère le solde depuis l'API ──────────────────────── */
async function fetchBalance() {
  try {
    const res = await apiGet('/accounts/balance');
    if (!res.ok) return;
    const data = await res.json();

    userBalance = data.balance ?? 0;

    // Met à jour l'affichage du solde
    const formatted = formatAmount(userBalance);
    const balVal = document.getElementById('balanceValue');
    if (balVal) balVal.textContent = formatted;

    // Met à jour le hint de solde dans le formulaire de virement
    const hint = document.getElementById('transferBalanceHint');
    if (hint) hint.textContent = `€ ${formatted}`;

    // Statistiques du mois
    const incomeEl  = document.getElementById('incomeDisplay');
    const expenseEl = document.getElementById('expenseDisplay');
    const txCountEl = document.getElementById('txCountDisplay');

    if (incomeEl  && data.monthlyIncome  !== undefined) incomeEl.textContent  = `€ ${formatAmount(data.monthlyIncome)}`;
    if (expenseEl && data.monthlyExpense !== undefined) expenseEl.textContent = `€ ${formatAmount(data.monthlyExpense)}`;
    if (txCountEl && data.txCount        !== undefined) txCountEl.textContent = data.txCount;

    // Met à jour l'IBAN affiché
    if (data.iban) {
      const ibanEl = document.getElementById('ibanDisplay');
      if (ibanEl) ibanEl.textContent = formatIBANDisplay(data.iban);
    }

  } catch (_) {}
}

/* ══════════════════════════════════════════════════════════
   NAVIGATION
   ══════════════════════════════════════════════════════════ */

/* ── Configuration de la navigation de la sidebar ─────────── */
function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', e => {
      e.preventDefault();
      const section = item.dataset.section;
      if (section) toggleSection(section);
    });
  });
}

/* ── Affiche une section et cache les autres ──────────────── */
function toggleSection(sectionName) {
  // Cache toutes les sections
  document.querySelectorAll('.content-section').forEach(s => {
    s.classList.remove('active');
  });

  // Affiche la section cible
  const target = document.getElementById(`section-${sectionName}`);
  if (target) target.classList.add('active');

  // Met à jour les éléments actifs dans la sidebar
  document.querySelectorAll('.nav-item').forEach(item => {
    item.classList.toggle('active', item.dataset.section === sectionName);
  });

  // Met à jour le titre de la page
  const titles = {
    overview:     'Panoramica',
    transactions: 'Movimenti',
    transfer:     'Bonifico',
    scheduled:    'Bonifici Programmati',
    loans:        'Prestiti',
    deposit:      'Ricarica Conto',
    statements:   'Estratti Conto',
    security:     'Sicurezza',
  };
  const titleEl = document.getElementById('pageTitle');
  if (titleEl) titleEl.textContent = titles[sectionName] || '';

  // Ferme la sidebar mobile
  closeMobileSidebar();

  // Charge les données de la section si nécessaire
  onSectionActivate(sectionName);

  // Scroll en haut
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── Charge les données selon la section activée ─────────── */
function onSectionActivate(section) {
  switch (section) {
    case 'transactions': loadTransactions(); break;
    case 'scheduled':    loadScheduled();    break;
    case 'loans':        loadLoans();        break;
    case 'statements':   loadStatements();   break;
    case 'security':     loadSecurityInfo(); break;
  }
}

/* ── Menu mobile (hamburger) ──────────────────────────────── */
function setupMobileMenu() {
  const toggleBtn = document.getElementById('mobileSidebarToggle');
  const sidebar   = document.getElementById('sidebar');

  // Crée l'overlay de fond
  let overlay = document.querySelector('.sidebar-overlay');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.className = 'sidebar-overlay';
    document.body.appendChild(overlay);
  }

  toggleBtn?.addEventListener('click', () => {
    sidebar.classList.toggle('open');
    overlay.classList.toggle('show');
  });

  // Ferme en cliquant sur l'overlay
  overlay.addEventListener('click', closeMobileSidebar);
}

function closeMobileSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.querySelector('.sidebar-overlay')?.classList.remove('show');
}

/* ══════════════════════════════════════════════════════════
   TRANSACTIONS
   ══════════════════════════════════════════════════════════ */

/* ── Charge les transactions récentes (overview) ──────────── */
async function loadRecentTransactions() {
  const container = document.getElementById('recentTxList');
  if (!container) return;

  try {
    const res  = await apiGet('/transactions?limit=6&page=1');
    const data = await res.json();
    const txs  = data.transactions || data.data || [];

    if (txs.length === 0) {
      container.innerHTML = emptyState('Nessun movimento', 'Le tue transazioni appariranno qui');
      return;
    }

    container.innerHTML = txs.map(tx => renderTxItem(tx)).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Charge l'historique complet (avec filtres et pagination) */
async function loadTransactions() {
  const tbody = document.getElementById('txTableBody');
  if (!tbody) return;

  tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:32px;">
    <div class="loading-zone" style="padding:20px; justify-content:center;">
      <div class="spinner"></div>
    </div></td></tr>`;

  const filter = document.getElementById('txFilter')?.value || '';
  const search = document.getElementById('txSearch')?.value.trim() || '';

  let url = `/transactions?page=${txPage}&limit=${txPerPage}`;
  if (filter) url += `&type=${filter}`;
  if (search) url += `&search=${encodeURIComponent(search)}`;

  try {
    const res  = await apiGet(url);
    const data = await res.json();
    const txs  = data.transactions || data.data || [];
    txTotal    = data.total || txs.length;

    if (txs.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5">${emptyState('Nessun movimento trovato', 'Prova a cambiare i filtri di ricerca')}</td></tr>`;
      document.getElementById('txPagination').innerHTML = '';
      return;
    }

    // Rend les lignes du tableau
    tbody.innerHTML = txs.map(tx => `
      <tr>
        <td>${formatDate(tx.createdAt)}</td>
        <td><strong>${escHtml(tx.description || '—')}</strong></td>
        <td>${renderTxBadge(tx.type)}</td>
        <td style="text-align:right;">
          <span style="font-family:'Cormorant Garamond',serif; font-size:1rem; font-weight:700;
            color:${tx.type === 'credit' ? 'var(--teal)' : 'var(--red-light)'};">
            ${tx.type === 'credit' ? '+' : '-'}€${formatAmount(tx.amount)}
          </span>
        </td>
        <td style="text-align:right; color:var(--text2);">
          €${formatAmount(tx.balanceAfter ?? 0)}
        </td>
      </tr>
    `).join('');

    // Rendu de la pagination
    renderPagination('txPagination', txPage, Math.ceil(txTotal / txPerPage), (p) => {
      txPage = p;
      loadTransactions();
    });

  } catch (_) {
    tbody.innerHTML = `<tr><td colspan="5">${errorState()}</td></tr>`;
  }
}

/* ── Rend un élément de transaction (liste courte) ────────── */
function renderTxItem(tx) {
  const isCredit = tx.type === 'credit';
  const icons = { credit: '↑', debit: '↓', transfer: '→' };
  const icon  = icons[tx.type] || '·';

  return `
    <div class="tx-item">
      <div class="tx-icon ${tx.type}">${icon}</div>
      <div class="tx-info">
        <div class="tx-desc">${escHtml(tx.description || 'Transazione')}</div>
        <div class="tx-date">${formatDate(tx.createdAt)}</div>
      </div>
      <div class="tx-amount ${isCredit ? 'positive' : 'negative'}">
        ${isCredit ? '+' : '-'}€${formatAmount(tx.amount)}
      </div>
    </div>
  `;
}

/* ── Rend le badge de type de transaction ─────────────────── */
function renderTxBadge(type) {
  const map = {
    credit:   ['badge-teal', 'Entrata'],
    debit:    ['badge-red',  'Uscita'],
    transfer: ['badge-gold', 'Bonifico'],
    deposit:  ['badge-blue', 'Deposito'],
    loan:     ['badge-blue', 'Prestito'],
  };
  const [cls, label] = map[type] || ['badge-gray', type || '—'];
  return `<span class="badge ${cls}">${label}</span>`;
}

/* ── Debounce pour la barre de recherche ──────────────────── */
function debounceSearch() {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    txPage = 1;
    loadTransactions();
  }, 350);
}

/* ── Export CSV des transactions ──────────────────────────── */
async function exportCSV() {
  try {
    const res  = await apiGet('/transactions/export/csv');
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `aurabanca_movimenti_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Esportazione CSV completata', 'success');
  } catch (_) {
    showToast('Errore durante l\'esportazione', 'error');
  }
}

/* ══════════════════════════════════════════════════════════
   BONIFICO (VIREMENT)
   ══════════════════════════════════════════════════════════ */

/* ── Formate l'IBAN en groupes de 4 caractères ─────────────── */
function formatIBAN(input) {
  let val = input.value.replace(/\s/g, '').toUpperCase();
  val = val.replace(/[^A-Z0-9]/g, '');
  // Insère des espaces tous les 4 caractères
  val = val.match(/.{1,4}/g)?.join(' ') || val;
  input.value = val;

  // Validation de base de l'IBAN
  const raw = val.replace(/\s/g, '');
  const hint = document.getElementById('ibanValidity');
  if (!hint) return;

  if (raw.length >= 15) {
    const valid = validateIBAN(raw);
    hint.className  = `iban-validity ${valid ? 'valid' : 'invalid'}`;
    hint.textContent = valid ? '✓ IBAN valido' : '⚠ Formato IBAN non valido';
  } else {
    hint.className   = 'iban-validity';
    hint.textContent = '';
  }
}

/* ── Validation de l'IBAN (algorithme MOD 97) ─────────────── */
function validateIBAN(iban) {
  const cleaned = iban.replace(/\s/g, '').toUpperCase();
  if (cleaned.length < 15 || cleaned.length > 34) return false;

  // Déplace les 4 premiers caractères à la fin
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);

  // Convertit les lettres en chiffres (A=10, B=11, etc.)
  const numeric = rearranged.split('').map(c => {
    const code = c.charCodeAt(0);
    return code >= 65 ? String(code - 55) : c;
  }).join('');

  // Calcul MOD 97
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + parseInt(digit)) % 97;
  }
  return remainder === 1;
}

/* ── Formate l'IBAN pour l'affichage ─────────────────────── */
function formatIBANDisplay(iban) {
  const clean = iban.replace(/\s/g, '');
  return clean.match(/.{1,4}/g)?.join(' ') || iban;
}

/* ── Toggle option de récurrence ─────────────────────────── */
function toggleScheduled() {
  const cb   = document.getElementById('tfScheduled');
  const opts = document.getElementById('scheduledOptions');
  if (opts) opts.style.display = cb?.checked ? 'block' : 'none';
}

/* ── Validation du formulaire de virement ─────────────────── */
function validateTransferForm() {
  const recipient = document.getElementById('tfRecipientName')?.value.trim();
  const iban      = document.getElementById('tfIban')?.value.replace(/\s/g, '');
  const amount    = parseFloat(document.getElementById('tfAmount')?.value || 0);

  if (!recipient) {
    showFormAlert('transferAlert', 'Inserisci il nome del beneficiario.'); return false;
  }
  if (!iban || iban.length < 15) {
    showFormAlert('transferAlert', 'Inserisci un IBAN valido.');           return false;
  }
  if (!validateIBAN(iban)) {
    showFormAlert('transferAlert', 'L\'IBAN inserito non è valido.');      return false;
  }
  if (!amount || amount <= 0) {
    showFormAlert('transferAlert', 'Inserisci un importo valido.');        return false;
  }
  if (amount > userBalance) {
    showFormAlert('transferAlert', 'Saldo insufficiente per questo bonifico.'); return false;
  }
  if (amount < 0.01) {
    showFormAlert('transferAlert', 'L\'importo minimo è €0,01.');          return false;
  }
  return true;
}

/* ── Prépare la confirmation du virement ─────────────────── */
function handleTransfer() {
  hideFormAlert('transferAlert');
  if (!validateTransferForm()) return;

  const recipient = document.getElementById('tfRecipientName').value.trim();
  const iban      = document.getElementById('tfIban').value.replace(/\s/g, '');
  const amount    = parseFloat(document.getElementById('tfAmount').value);
  const currency  = document.getElementById('tfCurrency').value;
  const desc      = document.getElementById('tfDescription').value.trim() || 'Bonifico AuraBanca';
  const date      = document.getElementById('tfDate').value;
  const scheduled = document.getElementById('tfScheduled').checked;
  const frequency = document.getElementById('tfFrequency')?.value;
  const endDate   = document.getElementById('tfEndDate')?.value;

  // Stocke les données en attente
  pendingTransferData = { recipient, iban, amount, currency, description: desc, date, scheduled, frequency, endDate };

  // Remplit le résumé de confirmation
  const summary = document.getElementById('transferSummary');
  if (summary) {
    summary.innerHTML = `
      <div class="confirm-row"><span>Beneficiario</span><strong>${escHtml(recipient)}</strong></div>
      <div class="confirm-row"><span>IBAN</span><strong style="font-family:monospace; font-size:0.8rem;">${formatIBANDisplay(iban)}</strong></div>
      <div class="confirm-row"><span>Causale</span><strong>${escHtml(desc)}</strong></div>
      <div class="confirm-row"><span>Data esecuzione</span><strong>${date || 'Oggi'}</strong></div>
      ${scheduled ? `<div class="confirm-row"><span>Ricorrenza</span><strong>${translateFrequency(frequency)}</strong></div>` : ''}
      <div class="confirm-row total"><span>Importo totale</span><strong>€${formatAmount(amount)} ${currency}</strong></div>
    `;
  }

  openModal('transferModal');
}

/* ── Exécute le virement après confirmation ───────────────── */
async function confirmTransfer() {
  if (!pendingTransferData) return;

  const btn  = document.getElementById('confirmTransferBtn');
  const txt  = document.getElementById('confirmTransferTxt');
  const spin = document.getElementById('confirmTransferSpin');
  btn.disabled = true;
  txt.style.display = 'none';
  spin.style.display = 'block';

  try {
    const endpoint = pendingTransferData.scheduled ? '/transfers/scheduled' : '/transfers';
    const res = await apiPost(endpoint, pendingTransferData);
    const data = await res.json();

    if (!res.ok) {
      closeModal('transferModal');
      showFormAlert('transferAlert', data.message || 'Errore durante il bonifico.');
      return;
    }

    // Succès
    closeModal('transferModal');
    showToast('Bonifico eseguito con successo!', 'success');

    // Réinitialise le formulaire
    resetTransferForm();

    // Met à jour le solde
    await fetchBalance();
    await loadRecentTransactions();

    // Redirige vers l'overview
    setTimeout(() => toggleSection('overview'), 800);

  } catch (_) {
    closeModal('transferModal');
    showFormAlert('transferAlert', 'Servizio non disponibile. Riprova più tardi.');
  } finally {
    btn.disabled = false;
    txt.style.display = '';
    spin.style.display = 'none';
    pendingTransferData = null;
  }
}

/* ── Réinitialise le formulaire de virement ──────────────── */
function resetTransferForm() {
  ['tfRecipientName','tfIban','tfAmount','tfDescription'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  const ibanValidity = document.getElementById('ibanValidity');
  if (ibanValidity) { ibanValidity.className = 'iban-validity'; ibanValidity.textContent = ''; }
  const tfScheduled = document.getElementById('tfScheduled');
  if (tfScheduled) { tfScheduled.checked = false; toggleScheduled(); }
  const tfCurrency = document.getElementById('tfCurrency');
  if (tfCurrency) tfCurrency.value = 'EUR';
  const today = new Date().toISOString().split('T')[0];
  const tfDate = document.getElementById('tfDate');
  if (tfDate) tfDate.value = today;
}

/* ── Copie l'IBAN dans le presse-papiers ─────────────────── */
document.getElementById('copyIbanBtn')?.addEventListener('click', () => {
  const iban = document.getElementById('ibanDisplay')?.textContent;
  if (iban) {
    navigator.clipboard.writeText(iban.replace(/\s/g, '')).then(() => {
      showToast('IBAN copiato negli appunti', 'success');
    });
  }
});

/* ══════════════════════════════════════════════════════════
   VIREMENTS PROGRAMMÉS
   ══════════════════════════════════════════════════════════ */

/* ── Charge les virements programmés ─────────────────────── */
async function loadScheduled() {
  const container = document.getElementById('scheduledList');
  if (!container) return;
  container.innerHTML = loadingState();

  try {
    const res  = await apiGet('/transfers/scheduled');
    const data = await res.json();
    const list = data.scheduled || data || [];

    if (list.length === 0) {
      container.innerHTML = emptyState('Nessun bonifico programmato', 'Crea un bonifico ricorrente dalla sezione Bonifico');
      return;
    }

    container.innerHTML = list.map(s => `
      <div class="scheduled-item">
        <div class="sched-icon">⏱</div>
        <div class="sched-info">
          <div class="sched-name">${escHtml(s.recipientName || 'Beneficiario')}</div>
          <div class="sched-meta">
            ${formatIBANDisplay(s.iban || '')} · ${formatDate(s.nextExecution || s.startDate)}
          </div>
          <div style="font-size:0.75rem; color:var(--text3); margin-top:2px;">
            ${escHtml(s.description || '')}
          </div>
        </div>
        <div>
          <div class="sched-amount">-€${formatAmount(s.amount)}</div>
          <div class="sched-freq">${translateFrequency(s.frequency)}</div>
        </div>
        <button class="sched-delete" onclick="deleteScheduled('${s._id || s.id}')">✕</button>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Supprime un virement programmé ──────────────────────── */
async function deleteScheduled(id) {
  if (!confirm('Sei sicuro di voler annullare questo bonifico programmato?')) return;
  try {
    const res = await apiDelete(`/transfers/scheduled/${id}`);
    if (res.ok) {
      showToast('Bonifico programmato annullato', 'success');
      loadScheduled();
    } else {
      showToast('Errore durante la cancellazione', 'error');
    }
  } catch (_) {
    showToast('Servizio non disponibile', 'error');
  }
}

/* ══════════════════════════════════════════════════════════
   PRESTITI
   ══════════════════════════════════════════════════════════ */

/* ── Vérifie s'il y a un prêt actif (pour l'overview) ──────── */
async function checkActiveLoan() {
  try {
    const res  = await apiGet('/loans?status=active&limit=1');
    const data = await res.json();
    const loans = data.loans || data || [];

    const panel = document.getElementById('activeLoanPanel');
    const summ  = document.getElementById('activeLoanSummary');
    if (!panel || !summ) return;

    if (loans.length > 0) {
      const loan = loans[0];
      const pct  = loan.amountPaid ? Math.round((loan.amountPaid / loan.totalAmount) * 100) : 0;
      summ.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <div>
            <div style="font-size:0.88rem; font-weight:600; color:var(--text);">${loan.purpose || 'Prestito personale'}</div>
            <div style="font-size:0.75rem; color:var(--text2); margin-top:2px;">
              Rata mensile: <strong style="color:var(--blue);">€${formatAmount(loan.monthlyPayment||0)}</strong>
            </div>
          </div>
          <div style="text-align:right;">
            <div style="font-family:'Cormorant Garamond',serif; font-size:1.2rem; font-weight:700; color:var(--text);">
              €${formatAmount(loan.remainingAmount || loan.amount)}
            </div>
            <div style="font-size:0.72rem; color:var(--text3);">residuo</div>
          </div>
        </div>
        <div class="loan-progress">
          <div style="display:flex; justify-content:space-between; font-size:0.72rem; color:var(--text3); margin-bottom:4px;">
            <span>Rimborso</span><span>${pct}%</span>
          </div>
          <div class="loan-progress-bar">
            <div class="loan-progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
      panel.style.display = 'block';
    }
  } catch (_) {}
}

/* ── Charge la liste complète des prêts ──────────────────── */
async function loadLoans() {
  const container = document.getElementById('loansList');
  if (!container) return;
  container.innerHTML = loadingState();

  try {
    const res  = await apiGet('/loans');
    const data = await res.json();
    const loans = data.loans || data || [];

    if (loans.length === 0) {
      container.innerHTML = emptyState('Nessun prestito attivo', 'Usa il simulatore per calcolare la tua rata e richiedere un prestito');
      return;
    }

    container.innerHTML = loans.map(loan => {
      const pct = loan.amountPaid ? Math.round((loan.amountPaid / loan.totalAmount) * 100) : 0;
      const statusMap = {
        active:   ['badge-blue', 'Attivo'],
        pending:  ['badge-gold', 'In attesa'],
        approved: ['badge-teal', 'Approvato'],
        rejected: ['badge-red',  'Rifiutato'],
        paid:     ['badge-gray', 'Rimborsato'],
      };
      const [statusClass, statusLabel] = statusMap[loan.status] || ['badge-gray', loan.status];

      return `
        <div class="loan-item">
          <div class="loan-icon">🏦</div>
          <div class="loan-info">
            <div class="loan-name">${escHtml(loan.purpose || 'Prestito personale')}</div>
            <div class="loan-meta">
              ${loan.durationMonths} mesi · ${loan.interestRate || 6.5}% TAN
              · Prossima rata: ${loan.nextPaymentDate ? formatDate(loan.nextPaymentDate) : '—'}
            </div>
            ${loan.status === 'active' ? `
              <div class="loan-progress" style="margin-top:8px;">
                <div class="loan-progress-bar">
                  <div class="loan-progress-fill" style="width:${pct}%"></div>
                </div>
              </div>
            ` : ''}
          </div>
          <div>
            <div class="loan-amount">€${formatAmount(loan.amount)}</div>
            <div class="loan-monthly">€${formatAmount(loan.monthlyPayment||0)}/mese</div>
            <div style="margin-top:4px; text-align:right;">
              <span class="badge ${statusClass}" style="font-size:0.65rem;">${statusLabel}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Simulateur de prêt ───────────────────────────────────── */
function updateSimulator() {
  const amount   = parseInt(document.getElementById('simAmount')?.value || 5000);
  const months   = parseInt(document.getElementById('simDuration')?.value || 24);
  const rate     = 6.5; // TAN annuel (%)

  // Formule de calcul de la mensualité
  const monthly = calcMonthlyPayment(amount, rate, months);
  const total   = monthly * months;

  // Met à jour l'affichage
  const amtVal  = document.getElementById('simAmountVal');
  const durVal  = document.getElementById('simDurationVal');
  const mthEl   = document.getElementById('simMonthly');
  const totEl   = document.getElementById('simTotal');
  const rateEl  = document.getElementById('simRate');

  if (amtVal) amtVal.textContent  = `€${amount.toLocaleString('it-IT')}`;
  if (durVal) durVal.textContent  = `${months} mesi`;
  if (mthEl)  mthEl.textContent   = `€${formatAmount(monthly)}`;
  if (totEl)  totEl.textContent   = `€${formatAmount(total)}`;
  if (rateEl) rateEl.textContent  = `${rate}%`;
}

/* ── Calcule la mensualité (formule d'amortissement) ─────── */
function calcMonthlyPayment(principal, annualRate, months) {
  if (annualRate === 0) return principal / months;
  const r = annualRate / 100 / 12;
  return principal * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
}

/* ── Affiche la modale de demande de prêt ─────────────────── */
function showLoanModal() {
  // Pré-remplit depuis le simulateur
  const simAmt = document.getElementById('simAmount')?.value;
  const simDur = document.getElementById('simDuration')?.value;
  if (simAmt && document.getElementById('loanAmount')) {
    document.getElementById('loanAmount').value = simAmt;
  }
  if (simDur && document.getElementById('loanDuration')) {
    document.getElementById('loanDuration').value = simDur;
  }
  updateLoanModalRate();
  openModal('loanModal');
}

/* ── Met à jour la rata stimata dans la modale ────────────── */
function updateLoanModalRate() {
  const amount  = parseFloat(document.getElementById('loanAmount')?.value || 5000);
  const months  = parseInt(document.getElementById('loanDuration')?.value || 24);
  const monthly = calcMonthlyPayment(amount, 6.5, months);
  const el = document.getElementById('loanModalRate');
  if (el) el.textContent = isNaN(monthly) ? '€ —' : `€${formatAmount(monthly)}`;
}

/* ── Soumet la demande de prêt ────────────────────────────── */
async function handleLoanRequest() {
  const amount   = parseFloat(document.getElementById('loanAmount')?.value || 0);
  const duration = parseInt(document.getElementById('loanDuration')?.value || 24);
  const purpose  = document.getElementById('loanPurpose')?.value;
  const notes    = document.getElementById('loanNotes')?.value.trim();

  if (!amount || amount < 500) {
    showFormAlert('loanAlert', 'Inserisci un importo minimo di €500.'); return;
  }
  if (amount > 50000) {
    showFormAlert('loanAlert', 'L\'importo massimo richiedibile è €50.000.'); return;
  }

  const btn  = document.getElementById('loanSubmitBtn');
  const txt  = document.getElementById('loanSubmitTxt');
  const spin = document.getElementById('loanSubmitSpin');
  btn.disabled = true; txt.style.display = 'none'; spin.style.display = 'block';

  try {
    const res  = await apiPost('/loans', { amount, durationMonths: duration, purpose, notes });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('loanAlert', data.message || 'Errore durante la richiesta.');
      return;
    }

    closeModal('loanModal');
    showToast('Richiesta prestito inviata con successo!', 'success');
    loadLoans();

  } catch (_) {
    showFormAlert('loanAlert', 'Servizio non disponibile. Riprova più tardi.');
  } finally {
    btn.disabled = false; txt.style.display = ''; spin.style.display = 'none';
  }
}

/* ══════════════════════════════════════════════════════════
   DEPOSITO (STRIPE)
   ══════════════════════════════════════════════════════════ */

/* ── Sélectionne un montant rapide ───────────────────────── */
function selectAmount(amount) {
  document.querySelectorAll('.amount-btn').forEach(b => b.classList.remove('active-amount'));

  if (amount > 0) {
    const amountInput = document.getElementById('depositAmount');
    if (amountInput) amountInput.value = amount;
    event.target.classList.add('active-amount');
  } else {
    document.getElementById('customAmountBtn')?.classList.add('active-amount');
    document.getElementById('depositAmount')?.focus();
  }
}

/* ── Lance le checkout Stripe ─────────────────────────────── */
async function handleDeposit() {
  const amount = parseFloat(document.getElementById('depositAmount')?.value || 0);

  if (!amount || amount < 10) {
    showFormAlert('depositAlert', 'L\'importo minimo di ricarica è €10.');
    return;
  }
  if (amount > 50000) {
    showFormAlert('depositAlert', 'L\'importo massimo per transazione è €50.000.');
    return;
  }

  const btn  = document.getElementById('depositBtn');
  const txt  = document.getElementById('depositBtnText');
  const spin = document.getElementById('depositSpinner');
  btn.disabled = true; txt.style.display = 'none'; spin.style.display = 'block';

  try {
    const res  = await apiPost('/deposits/create-checkout', {
      amount:     Math.round(amount * 100), // Stripe attend les centimes
      currency:   'eur',
      successUrl: window.location.origin + '/dashboard.html?deposit=success',
      cancelUrl:  window.location.origin + '/dashboard.html?deposit=cancel',
    });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('depositAlert', data.message || 'Errore durante la creazione del pagamento.');
      return;
    }

    // Redirige vers la page de paiement Stripe
    if (data.url) {
      window.location.href = data.url;
    }

  } catch (_) {
    showFormAlert('depositAlert', 'Servizio non disponibile. Riprova più tardi.');
  } finally {
    btn.disabled = false; txt.style.display = ''; spin.style.display = 'none';
  }
}

// Vérifie le résultat d'un dépôt Stripe au retour
(function checkDepositResult() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('deposit') === 'success') {
    showToast('Ricarica completata con successo!', 'success');
    fetchBalance();
    // Nettoie l'URL
    history.replaceState({}, '', 'dashboard.html');
  } else if (params.get('deposit') === 'cancel') {
    showToast('Ricarica annullata', 'info');
    history.replaceState({}, '', 'dashboard.html');
  }
})();

/* ══════════════════════════════════════════════════════════
   ESTRATTI CONTO
   ══════════════════════════════════════════════════════════ */

/* ── Charge la liste des relevés mensuels ─────────────────── */
async function loadStatements() {
  const container = document.getElementById('statementsList');
  if (!container) return;
  container.innerHTML = loadingState();

  try {
    const res  = await apiGet('/statements');
    const data = await res.json();
    const list = data.statements || data || [];

    if (list.length === 0) {
      container.innerHTML = emptyState('Nessun estratto disponibile', 'Gli estratti mensili saranno disponibili a partire dal mese successivo all\'apertura del conto');
      return;
    }

    container.innerHTML = list.map(s => `
      <div class="statement-item">
        <div>
          <div class="stmt-period">${escHtml(s.period || `${s.month}/${s.year}`)}</div>
          <div class="stmt-meta">
            ${s.txCount || 0} transazioni · Saldo finale: €${formatAmount(s.closingBalance || 0)}
          </div>
        </div>
        <button class="btn btn-ghost btn-sm" onclick="downloadStatement('${s._id || s.id}')">
          📄 Scarica PDF
        </button>
      </div>
    `).join('');

  } catch (_) {
    container.innerHTML = errorState();
  }
}

/* ── Télécharge un relevé PDF ─────────────────────────────── */
async function downloadStatement(id) {
  try {
    const res  = await apiGet(`/statements/${id}/pdf`);
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `estratto_conto_${id}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (_) {
    showToast('Errore durante il download del PDF', 'error');
  }
}

/* ── Génère un relevé PDF personnalisé ───────────────────── */
async function generateStatement() {
  const from = document.getElementById('stmtFrom')?.value;
  const to   = document.getElementById('stmtTo')?.value;

  if (!from || !to) {
    showToast('Seleziona un intervallo di date', 'error'); return;
  }
  if (new Date(from) > new Date(to)) {
    showToast('La data di inizio deve essere precedente alla data di fine', 'error'); return;
  }

  const btn  = document.getElementById('stmtBtn');
  const txt  = document.getElementById('stmtBtnText');
  const spin = document.getElementById('stmtSpinner');
  btn.disabled = true; txt.style.display = 'none'; spin.style.display = 'block';

  try {
    const res  = await apiGet(`/statements/generate?from=${from}&to=${to}`);
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `estratto_${from}_${to}.pdf`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Estratto PDF generato con successo!', 'success');
  } catch (_) {
    showToast('Errore nella generazione del PDF', 'error');
  } finally {
    btn.disabled = false; txt.style.display = ''; spin.style.display = 'none';
  }
}

/* ══════════════════════════════════════════════════════════
   SICUREZZA — Profilo et 2FA
   ══════════════════════════════════════════════════════════ */

/* ── Charge les informations de sécurité ─────────────────── */
async function loadSecurityInfo() {
  await load2FAStatus();
}

/* ── Changement de mot de passe ──────────────────────────── */
async function handleChangePassword() {
  const current  = document.getElementById('currentPwd')?.value;
  const newPwd   = document.getElementById('newPwd')?.value;
  const confirm  = document.getElementById('confirmNewPwd')?.value;

  hideFormAlert('pwdChangeAlert');

  if (!current) { showFormAlert('pwdChangeAlert', 'Inserisci la password attuale.'); return; }
  if (!newPwd || newPwd.length < 8) { showFormAlert('pwdChangeAlert', 'La nuova password deve avere almeno 8 caratteri.'); return; }
  if (newPwd !== confirm) { showFormAlert('pwdChangeAlert', 'Le password non corrispondono.'); return; }

  const btn  = document.getElementById('changePwdBtn');
  const txt  = document.getElementById('changePwdTxt');
  const spin = document.getElementById('changePwdSpin');
  btn.disabled = true; txt.style.display = 'none'; spin.style.display = 'block';

  try {
    const res  = await apiPost('/auth/change-password', { currentPassword: current, newPassword: newPwd });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('pwdChangeAlert', data.message || 'Errore durante il cambio password.');
      return;
    }

    showFormAlert('pwdChangeAlert', 'Password aggiornata con successo!', 'success');
    // Réinitialise les champs
    ['currentPwd','newPwd','confirmNewPwd'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

  } catch (_) {
    showFormAlert('pwdChangeAlert', 'Servizio non disponibile.');
  } finally {
    btn.disabled = false; txt.style.display = ''; spin.style.display = 'none';
  }
}

/* ── Charge le statut du 2FA ──────────────────────────────── */
async function load2FAStatus() {
  const content = document.getElementById('twoFaContent');
  const badge   = document.getElementById('twoFaBadge');
  if (!content) return;

  try {
    const res  = await apiGet('/auth/2fa/status');
    const data = await res.json();
    twoFAEnabled = data.enabled;

    if (badge) {
      badge.className = `badge ${twoFAEnabled ? 'badge-teal' : 'badge-gray'}`;
      badge.textContent = twoFAEnabled ? '✓ Attivo' : 'Non attivo';
    }

    if (twoFAEnabled) {
      content.innerHTML = `
        <div style="display:flex; align-items:center; gap:12px; padding:14px 16px; background:rgba(45,212,191,0.05); border:1px solid rgba(45,212,191,0.15); border-radius:var(--r-md); margin-bottom:16px;">
          <span style="font-size:1.2rem;">✅</span>
          <div>
            <div style="font-size:0.88rem; font-weight:600; color:var(--teal);">Autenticazione a due fattori attiva</div>
            <div style="font-size:0.78rem; color:var(--text2); margin-top:2px;">Il tuo conto è protetto da un secondo livello di sicurezza.</div>
          </div>
        </div>
        <button class="btn btn-danger btn-sm" onclick="handleDisable2FA()">Disattiva 2FA</button>
      `;
    } else {
      content.innerHTML = `
        <button class="btn btn-primary" onclick="handleEnable2FA()">
          🔐 Attiva il 2FA
        </button>
      `;
    }

  } catch (_) {
    if (content) content.innerHTML = errorState('piccolo');
  }
}

/* ── Lance l'activation du 2FA ───────────────────────────── */
async function handleEnable2FA() {
  const qrContainer = document.getElementById('qrCodeContainer');
  const secretEl    = document.getElementById('secretKey');
  if (qrContainer) qrContainer.innerHTML = `<div class="loading-zone" style="width:150px; height:150px; padding:0; display:flex; align-items:center; justify-content:center;"><div class="spinner"></div></div>`;

  openModal('setup2faModal');

  try {
    const res  = await apiPost('/auth/2fa/setup', {});
    const data = await res.json();

    if (data.qrCode && qrContainer) {
      qrContainer.innerHTML = `<img src="${data.qrCode}" alt="QR Code 2FA" style="width:150px; height:150px; border-radius:8px;"/>`;
    }
    if (data.secret && secretEl) {
      secretEl.textContent = data.secret;
    }

  } catch (_) {
    if (qrContainer) qrContainer.innerHTML = '<div style="color:var(--red-light); font-size:0.82rem; padding:20px; text-align:center;">Errore nel caricamento del QR Code</div>';
  }
}

/* ── Confirme l'activation du 2FA ─────────────────────────── */
async function confirmEnable2FA() {
  const code = document.getElementById('setup2faCode')?.value.trim();
  if (!code || code.length !== 6) {
    showFormAlert('setup2faAlert', 'Inserisci il codice a 6 cifre.'); return;
  }

  const btn  = document.getElementById('confirm2faBtn');
  const txt  = document.getElementById('confirm2faTxt');
  const spin = document.getElementById('confirm2faSpin');
  btn.disabled = true; txt.style.display = 'none'; spin.style.display = 'block';

  try {
    const res  = await apiPost('/auth/2fa/enable', { code });
    const data = await res.json();

    if (!res.ok) {
      showFormAlert('setup2faAlert', data.message || 'Codice non valido.');
      return;
    }

    closeModal('setup2faModal');
    showToast('2FA attivato con successo!', 'success');
    document.getElementById('setup2faCode').value = '';
    await load2FAStatus();

  } catch (_) {
    showFormAlert('setup2faAlert', 'Errore durante la verifica.');
  } finally {
    btn.disabled = false; txt.style.display = ''; spin.style.display = 'none';
  }
}

/* ── Désactive le 2FA ─────────────────────────────────────── */
async function handleDisable2FA() {
  if (!confirm('Sei sicuro di voler disattivare l\'autenticazione a due fattori? Il tuo conto sarà meno sicuro.')) return;

  const code = prompt('Inserisci il codice 2FA dalla tua app per confermare la disattivazione:');
  if (!code) return;

  try {
    const res  = await apiPost('/auth/2fa/disable', { code });
    const data = await res.json();

    if (!res.ok) {
      showToast(data.message || 'Codice non valido', 'error'); return;
    }

    showToast('2FA disattivato', 'info');
    await load2FAStatus();

  } catch (_) {
    showToast('Servizio non disponibile', 'error');
  }
}

/* ══════════════════════════════════════════════════════════
   DÉCONNEXION
   ══════════════════════════════════════════════════════════ */
function handleLogout() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'login.html';
}

/* ══════════════════════════════════════════════════════════
   UTILITAIRES — Requêtes API
   ══════════════════════════════════════════════════════════ */

/* ── En-têtes d'authentification ─────────────────────────── */
function authHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${localStorage.getItem('token') || ''}`,
  };
}

/* ── GET authentifié ──────────────────────────────────────── */
function apiGet(path) {
  return fetch(`${API}${path}`, { headers: authHeaders() });
}

/* ── POST authentifié ─────────────────────────────────────── */
function apiPost(path, body) {
  return fetch(`${API}${path}`, {
    method:  'POST',
    headers: authHeaders(),
    body:    JSON.stringify(body),
  });
}

/* ── DELETE authentifié ───────────────────────────────────── */
function apiDelete(path) {
  return fetch(`${API}${path}`, { method: 'DELETE', headers: authHeaders() });
}

/* ══════════════════════════════════════════════════════════
   UTILITAIRES — Interface
   ══════════════════════════════════════════════════════════ */

/* ── Formate un montant en virgola ───────────────────────── */
function formatAmount(amount) {
  return parseFloat(amount || 0).toLocaleString('it-IT', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/* ── Formate une date en italiano ────────────────────────── */
function formatDate(dateStr) {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString('it-IT', {
    day:   '2-digit',
    month: '2-digit',
    year:  'numeric',
  });
}

/* ── Traduit la fréquence en italien ─────────────────────── */
function translateFrequency(freq) {
  const map = {
    weekly:    'Settimanale',
    monthly:   'Mensile',
    quarterly: 'Trimestrale',
    yearly:    'Annuale',
  };
  return map[freq] || freq || '—';
}

/* ── Échappe le HTML pour éviter les injections ──────────── */
function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ── Affiche un toast de notification ────────────────────── */
function showToast(msg, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  const icons = { success: '✓', error: '⚠', info: '✦' };
  toast.innerHTML = `<span>${icons[type]||'✦'}</span><span>${escHtml(msg)}</span>`;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; toast.style.transition = 'opacity 0.4s'; }, 3500);
  setTimeout(() => toast.remove(), 4000);
}

/* ── Affiche une alerte dans un formulaire ───────────────── */
function showFormAlert(id, msg, type = 'error') {
  const el = document.getElementById(id);
  if (!el) return;
  el.className = `alert alert-${type} show`;
  el.innerHTML = (type === 'error' ? '⚠ ' : '✓ ') + escHtml(msg);
}

function hideFormAlert(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('show');
}

/* ── Ouvre une modale ─────────────────────────────────────── */
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('open');
  document.body.style.overflow = 'hidden';
}

/* ── Ferme une modale ─────────────────────────────────────── */
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('open');
  document.body.style.overflow = '';
}

// Ferme la modale en cliquant sur l'overlay
document.querySelectorAll('.modal-overlay').forEach(overlay => {
  overlay.addEventListener('click', e => {
    if (e.target === overlay) closeModal(overlay.id);
  });
});

/* ── Rendu de la pagination ────────────────────────────────── */
function renderPagination(containerId, current, total, onPageChange) {
  const container = document.getElementById(containerId);
  if (!container || total <= 1) { if(container) container.innerHTML = ''; return; }

  let html = '';

  // Bouton précédent
  if (current > 1) html += `<button class="page-btn" onclick="(${onPageChange.toString()})(${current-1})">←</button>`;

  // Pages numérotées
  for (let i = 1; i <= total; i++) {
    if (i === 1 || i === total || (i >= current - 2 && i <= current + 2)) {
      html += `<button class="page-btn ${i === current ? 'active' : ''}" onclick="(${onPageChange.toString()})(${i})">${i}</button>`;
    } else if (i === current - 3 || i === current + 3) {
      html += `<span style="color:var(--text3); padding:0 4px;">…</span>`;
    }
  }

  // Bouton suivant
  if (current < total) html += `<button class="page-btn" onclick="(${onPageChange.toString()})(${current+1})">→</button>`;

  container.innerHTML = html;
}

/* ── État de chargement ────────────────────────────────────── */
function loadingState() {
  return `<div class="loading-zone"><div class="spinner"></div> Caricamento…</div>`;
}

/* ── État vide ─────────────────────────────────────────────── */
function emptyState(title, desc = '') {
  return `
    <div class="empty-state">
      <div class="empty-state-icon">◈</div>
      <strong style="color:var(--text2); font-size:0.9rem;">${escHtml(title)}</strong>
      ${desc ? `<p>${escHtml(desc)}</p>` : ''}
    </div>
  `;
}

/* ── État d'erreur ─────────────────────────────────────────── */
function errorState() {
  return `
    <div class="empty-state">
      <div class="empty-state-icon" style="color:var(--red-light);">⚠</div>
      <strong style="color:var(--text2);">Errore nel caricamento</strong>
      <p>Riprova tra qualche istante</p>
    </div>
  `;
}
