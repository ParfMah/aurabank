# 🏛 AuraBanca — Frontend

> Neobank italiana di nuova generazione — Interfaccia utente completa  
> HTML5 · CSS3 · JavaScript Vanilla (zero framework)

---

## 📁 Struttura dei file

```
frontend/
├── index.html            # Landing page pubblica
├── login.html            # Pagina di accesso (+ flusso 2FA)
├── register.html         # Registrazione multi-step (3 fasi)
├── forgot-password.html  # Recupero password
├── reset-password.html   # Reimpostazione password (via link email)
├── verify-email.html     # Verifica indirizzo email
├── dashboard.html        # Dashboard cliente completo
├── deposit.html          # Pagina ricarica conto (Stripe)
├── admin.html            # Pannello amministratore
├── css/
│   ├── style.css         # Stili globali (variabili, componenti, utility)
│   ├── dashboard.css     # Stili specifici dashboard cliente
│   └── admin.css         # Stili pannello admin
└── js/
    ├── dashboard.js      # Logica dashboard (balance, tx, bonifici, 2FA…)
    └── admin.js          # Logica admin (utenti, prestiti, stats…)
```

---

## 🎨 Design

| Elemento | Valore |
|----------|--------|
| Colore principale | `#C9A84C` (oro caldo) |
| Colore secondario | `#E8364A` (rosso italiano) |
| Sfondo | `#07090F` (nero profondo) |
| Font titoli | Cormorant Garamond (serif elegante) |
| Font testo | Inter (sans-serif moderno) |

---

## ⚙️ Configurazione API

Tutte le pagine usano la variabile `window.API_BASE` per comunicare col backend.

**Opzione 1 — Variabile globale (consigliata per produzione):**

Aggiungi questo tag `<script>` prima di tutti gli altri script in ogni pagina HTML:

```html
<script>
  window.API_BASE = 'https://aurabanca-backend.onrender.com/api/v1';
</script>
```

**Opzione 2 — Modifica il fallback predefinito:**

In ogni file JS, la costante `API` è definita così:
```js
const API = window.API_BASE || 'https://aurabanca-backend.onrender.com/api/v1';
```
Modifica l'URL di fallback con quello del tuo backend.

---

## 🚀 Deploy su Render (Static Site)

### 1. Carica il frontend su GitHub

```bash
git init
git add .
git commit -m "AuraBanca frontend v1.0"
git remote add origin https://github.com/TUO-USERNAME/aurabanca-frontend.git
git push -u origin main
```

### 2. Crea un nuovo Static Site su Render

1. Accedi a [render.com](https://render.com) → **New → Static Site**
2. Collega il repository GitHub
3. Configura il servizio:

| Campo | Valore |
|-------|--------|
| **Name** | `aurabanca-frontend` |
| **Root Directory** | *(lascia vuoto)* |
| **Build Command** | *(lascia vuoto — nessun build necessario)* |
| **Publish Directory** | `.` |

4. Clicca **Create Static Site**

### 3. Configura l'URL del backend

Dopo il deploy, modifica ogni file HTML aggiungendo prima del tag `</head>`:

```html
<script>
  window.API_BASE = 'https://IL-TUO-BACKEND.onrender.com/api/v1';
</script>
```

---

## 💻 Sviluppo locale

Per lavorare in locale, usa un server HTTP semplice:

**Con Python:**
```bash
cd frontend
python3 -m http.server 3000
# Apri: http://localhost:3000
```

**Con Node.js (npx):**
```bash
npx serve .
```

**Con VS Code:**  
Installa l'estensione **Live Server** → click destro su `index.html` → *Open with Live Server*

---

## 📄 Pagine e funzionalità

### Pagine pubbliche
| Pagina | Descrizione |
|--------|-------------|
| `index.html` | Landing page con hero animata, features, pricing, sicurezza |
| `login.html` | Login email/password con supporto 2FA TOTP |
| `register.html` | Registrazione in 3 step con indicatore forza password |
| `forgot-password.html` | Richiesta link di recupero password |
| `reset-password.html` | Reimpostazione password con token dall'email |
| `verify-email.html` | Verifica email con auto-redirect |

### Area cliente (richiede login)
| Pagina | Descrizione |
|--------|-------------|
| `dashboard.html` | Saldo, movimenti, bonifici, programmati, prestiti, estratti, sicurezza |
| `deposit.html` | Ricarica conto tramite Stripe Checkout |

### Area admin (richiede ruolo admin)
| Pagina | Descrizione |
|--------|-------------|
| `admin.html` | KPI, gestione utenti, transazioni globali, approvazione prestiti, depositi, impostazioni |

---

## 🔐 Sicurezza implementata

- Token JWT salvato in `localStorage` (rimosso al logout)
- Redirect automatico se non autenticato
- Verifica ruolo admin lato frontend
- Validazione IBAN algoritmo MOD-97
- Indicatore forza password
- Protezione XSS con escape HTML in tutti i rendering dinamici

---

## 📱 Responsive

Il frontend è completamente responsive con breakpoint a:
- **1024px** — layout a griglia ridotto
- **768px** — sidebar mobile con hamburger menu
- **480px** — ottimizzazione per smartphone

---

*AuraBanca © 2025 — Design: Dark luxury gold/red — Lingua: Italiano*
